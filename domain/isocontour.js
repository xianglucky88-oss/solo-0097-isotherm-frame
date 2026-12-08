// 等阈轮廓（g=threshold 的边界曲线）提取与拼接。
//
// 统一在 N×N 细分网格上做 marching squares，双线性零曲线以折线逼近：
//   细分步长 1/N 像素（N=8），零穿越点线性内插，位置误差远小于规格上限 1/4 像素。
//
// 拓扑与退化规则：
//   - 半边按共享单元边穿越端口配对拼成链，闭合轮廓成环。
//   - 内部鞍点 s>t：过阈通路连通两热角，两条轮廓弧在鞍点 junction 相接。
//   - 内部鞍点 s=t：热岛仅在等阈点相接，两条轮廓各自终止于该 junction、热岛保持分开。
//   - 等阈平坦（零角/零边）只在热区边界描线：零边仅当一侧热、另一侧非热时成线；
//     零角点吸附为格点端口，使相邻单元与零边段在该点正确拼接。
//   - 链端点区分图幅截边(cut)、缺测边界(missing)与有效可测域内等温端点(isotherm)。
import { signOf } from './bilinear.js';

const N = 8;
const EPS = 1e-9;
const CORNER_UV = [[0, 0], [1, 0], [0, 1], [1, 1]]; // 角 0左下 1右下 2左上 3右上
const EDGE_CORNERS = [[0, 1], [1, 3], [2, 3], [0, 2]]; // 边 0底 1右 2顶 3左
const OPPOSITE = [2, 3, 0, 1];

export function buildContours(analysis) {
    const { width, height, cells } = analysis;
    const cellW = Math.max(0, width - 1), cellH = Math.max(0, height - 1);
    const cellAt = (cx, cy) => (cx >= 0 && cy >= 0 && cx < cellW && cy < cellH)
        ? cells.grid[cy * cellW + cx] : null;

    const halves = new Map();
    const arcs = [];
    const addArc = (startKey, endKey, points, kind = 'normal') => {
        if (points.length < 2)
            return;
        const arc = { arcId: arcs.length, start: { key: startKey }, end: { key: endKey }, points, kind };
        arcs.push(arc);
        for (const [key, end] of [[startKey, 0], [endKey, 1]]) {
            if (!halves.has(key))
                halves.set(key, []);
            halves.get(key).push({ arc, end });
        }
    };

    for (const cell of cells)
        emitCell(cell, addArc, cellAt);
    emitAllZeroEdges(cells, addArc, cellAt);
    const missingNodePorts = emitMissingBoundaries(cells, addArc, cellAt, width, height);

    const chains = traceChains(arcs, halves, cellAt, width, height, missingNodePorts);
    return chains;
}

// 缺测/无效边界：可测单元的某条边外侧不是可测单元（图幅内部的缺测洞/无效区），
// 且该边位于热区中时，沿边描出热区开口轮廓。返回落在缺测边界上的格点节点键集合。
function emitMissingBoundaries(cells, addArc, cellAt, width, height) {
    const cellW = width - 1, cellH = height - 1;
    const seen = new Set();
    const missingNodes = new Set();
    for (const cell of cells) {
        const { cx, cy } = cell;
        for (let side = 0; side < 4; side++) {
            // 图幅外缘（越出单元网格）属于 cut 范畴，不在此处理。
            const outside = side === 0 ? cy === 0
                : side === 1 ? cx === cellW - 1
                    : side === 2 ? cy === cellH - 1
                        : cx === 0;
            if (outside)
                continue;
            const nb = neighborCell(cx, cy, side, cellAt);
            if (nb)
                continue; // 外侧仍是可测单元
            const anchor = edgeAnchor(cx, cy, side);
            if (seen.has(anchor))
                continue;
            seen.add(anchor);
            if (!edgeIsHot(cell, side))
                continue;
            const [a, b] = EDGE_CORNERS[side];
            const p0 = CORNER_UV[a], p1 = CORNER_UV[b];
            const ka = nodeKey(cell.nodes[a]), kb = nodeKey(cell.nodes[b]);
            missingNodes.add(ka);
            missingNodes.add(kb);
            addArc(ka, kb,
                [global(cx, cy, { u: p0[0], v: p0[1] }), global(cx, cy, { u: p1[0], v: p1[1] })],
                'missing');
        }
    }
    return missingNodes;
}

// 判断单元边是否落在热区中：两端热，或边上中点过热。
function edgeIsHot(cell, side) {
    const [a, b] = EDGE_CORNERS[side];
    if (cell.corners[a] > 0 && cell.corners[b] > 0)
        return true;
    const midUV = [{ u: 0.5, v: 0 }, { u: 1, v: 0.5 }, { u: 0.5, v: 1 }, { u: 0, v: 0.5 }][side];
    return cell.coef.c00 + cell.coef.bx * midUV.u + cell.coef.by * midUV.v + cell.coef.bxy * midUV.u * midUV.v > 0;
}

// ---------- 端口键 ----------
// 共享单元边用全局网格坐标与统一方向编码：水平边按 +x 计参数，竖直边按 +y 计参数。
// 这样相邻两个单元对同一条边生成完全相同的键。
function crossingKey(cx, cy, side, w) {
    switch (side) {
        case 0: return `E:h:${cx}:${cy}:${Math.round(w * 1e7)}`;          // 底边 y=cy
        case 2: return `E:h:${cx}:${cy + 1}:${Math.round(w * 1e7)}`;      // 顶边 y=cy+1
        case 1: return `E:v:${cx + 1}:${cy}:${Math.round(w * 1e7)}`;      // 右边 x=cx+1
        default: return `E:v:${cx}:${cy}:${Math.round(w * 1e7)}`;         // 左边 x=cx
    }
}
function edgeAnchor(cx, cy, side) {
    return [
        `${cx},${cy},H`, `${cx + 1},${cy},V`, `${cx},${cy + 1},H`, `${cx},${cy},V`,
    ][side];
}
const nodeKey = node => `N:${node}`;
const innerKey = (cellIndex, tag) => `I:${cellIndex}:${tag}`;
const isInner = key => key.startsWith('I:');

// ---------- 单元轮廓 ----------
function emitCell(cell, addArc, cellAt) {
    const signs = cell.corners.map(signOf);
    if (!signs.some(s => s > 0))
        return;
    // 所有单元统一走细分 marching squares：对角鞍点在细分网格中自然形成四叉端口，
    // 热岛的分合已在连通层（DSU）按鞍点符号判定，轮廓层只负责精确几何与端点分类。
    emitFineMarching(cell, signs, addArc);
}

const global = (cx, cy, p) => ({ x: cx + p.u, y: cy + p.v });

// 一般单元：细分 marching squares。统一处理两类零曲线：
//   (1) 异号细边：线性内插穿越点；
//   (2) 零值细边（含整数对齐等温线、零角、零边）：仅当分隔热与非热时描成线段。
// 粗角零节点吸附为格点端口，保证跨单元与零边段在该点正确拼接。
function emitFineMarching(cell, signs, addArc) {
    const { coef, cx, cy } = cell;
    const vals = new Float64Array((N + 1) * (N + 1));
    const at = (i, j) => j * (N + 1) + i;
    for (let j = 0; j <= N; j++)
        for (let i = 0; i <= N; i++)
            vals[at(i, j)] = coef.c00 + coef.bx * (i / N) + coef.by * (j / N) + coef.bxy * (i / N) * (j / N);

    // 粗角零节点 → 格点端口。
    const zeroNodes = new Map();
    [[0, 0, 0], [N, 0, 1], [0, N, 2], [N, N, 3]].forEach(([i, j, k]) => {
        if (signs[k] === 0 && signs.some(s => s > 0))
            zeroNodes.set(`${i},${j}`, nodeKey(cell.nodes[k]));
    });
    const snap = (i, j) => zeroNodes.get(`${i},${j}`) || null;
    const isHot = (i, j) => vals[at(i, j)] > 0;

    const pointOf = new Map(), keyOf = new Map();
    const hKey = (i, j) => `h:${i}:${j}`;
    const vKey = (i, j) => `v:${i}:${j}`;

    // 细顶点端口：粗角零节点用格点键，其余内部/边界顶点用稳定的内部/穿越键。
    const vertexPort = (i, j) => {
        const sp = snap(i, j);
        if (sp)
            return sp;
        if (j === 0) return crossingKey(cx, cy, 0, i / N);
        if (j === N) return crossingKey(cx, cy, 2, i / N);
        if (i === 0) return crossingKey(cx, cy, 3, j / N);
        if (i === N) return crossingKey(cx, cy, 1, j / N);
        return innerKey(cell.index, `vtx:${i}:${j}`);
    };
    const vertexUV = (i, j) => ({ u: i / N, v: j / N });

    // (1) 异号细边穿越。
    const crossingOn = (tag, i, j) => {
        const key = tag === 'h' ? hKey(i, j) : vKey(i, j);
        const p = tag === 'h' ? at(i, j) : at(i, j);
        const q = tag === 'h' ? at(i + 1, j) : at(i, j + 1);
        const zp = vals[p], zq = vals[q];
        if (!(zp * zq < 0))
            return null;
        const w = zp / (zp - zq);
        let port, uv;
        if (tag === 'h') {
            uv = { u: (i + w) / N, v: j / N };
            port = j === 0 ? crossingKey(cx, cy, 0, uv.u)
                : j === N ? crossingKey(cx, cy, 2, uv.u)
                    : innerKey(cell.index, key);
        } else {
            uv = { u: i / N, v: (j + w) / N };
            port = i === 0 ? crossingKey(cx, cy, 3, uv.v)
                : i === N ? crossingKey(cx, cy, 1, uv.v)
                    : innerKey(cell.index, key);
        }
        pointOf.set(key, uv);
        keyOf.set(key, port);
        return port;
    };

    const halfList = [];
    for (let j = 0; j < N; j++) {
        for (let i = 0; i < N; i++) {
            const edges = [
                { tag: 'h', i, j }, { tag: 'v', i: i + 1, j },
                { tag: 'h', i, j: j + 1 }, { tag: 'v', i, j },
            ];
            const active = [];
            for (const e of edges) {
                const key = e.tag === 'h' ? hKey(e.i, e.j) : vKey(e.i, e.j);
                const port = keyOf.has(key) ? keyOf.get(key) : crossingOn(e.tag, e.i, e.j);
                if (port)
                    active.push({ key, port });
            }
            if (active.length === 2)
                halfList.push([active[0], active[1]]);
            else if (active.length === 4) {
                const zc = vals[at(i, j)] + vals[at(i + 1, j)] + vals[at(i, j + 1)] + vals[at(i + 1, j + 1)];
                if (zc > 0)
                    halfList.push([active[0], active[3]], [active[1], active[2]]);
                else
                    halfList.push([active[0], active[1]], [active[2], active[3]]);
            }
        }
    }

    // (2) 零值细边：两端皆零，且分隔热与非热时描线（等阈平坦只在热区边界成线）。
    const zeroSegments = [];
    const considerZero = (tag, i, j) => {
        const [i1, j1] = tag === 'h' ? [i + 1, j] : [i, j + 1];
        if (!(vals[at(i, j)] === 0 && vals[at(i1, j1)] === 0))
            return;
        // 粗单元边上的零边（两端都是粗角格点）交由全局 emitAllZeroEdges 统一处理，避免重复。
        if (snap(i, j) && snap(i1, j1))
            return;
        // 取该边两侧的代表顶点判断热/非热。
        let hotA, hotB;
        if (tag === 'h') {
            hotA = j > 0 ? isHot(i, j - 1) || isHot(i1, j - 1) : false;
            hotB = j < N ? isHot(i, j + 1) || isHot(i1, j + 1) : false;
        } else {
            hotA = i > 0 ? isHot(i - 1, j) || isHot(i - 1, j1) : false;
            hotB = i < N ? isHot(i + 1, j) || isHot(i + 1, j1) : false;
        }
        if (hotA === hotB)
            return; // 两侧同热（零边埋于热区）或皆非热 → 不描
        const pa = vertexPort(i, j), pb = vertexPort(i1, j1);
        pointOf.set(`z:${tag}:${i}:${j}:a`, vertexUV(i, j));
        zeroSegments.push([pa, pb, [global(cx, cy, vertexUV(i, j)), global(cx, cy, vertexUV(i1, j1))]]);
    };
    for (let j = 0; j <= N; j++)
        for (let i = 0; i < N; i++)
            considerZero('h', i, j);
    for (let i = 0; i <= N; i++)
        for (let j = 0; j < N; j++)
            considerZero('v', i, j);

    // 单元内半边沿内部端口续接成弧。
    const localHalf = new Map();
    halfList.forEach((pair, id) => pair.forEach((h, end) => {
        if (!localHalf.has(h.port))
            localHalf.set(h.port, []);
        localHalf.get(h.port).push({ id, end });
    }));
    const used = new Uint8Array(halfList.length);
    for (let id = 0; id < halfList.length; id++) {
        if (used[id])
            continue;
        const chainKeys = [];
        used[id] = 1;
        chainKeys.push(halfList[id][0].key, halfList[id][1].key);
        let exitPort = halfList[id][1].port;
        const guard = { n: 0 };
        while (guard.n++ < 1e5) {
            if (!isInner(exitPort))
                break;
            const nxt = (localHalf.get(exitPort) || []).find(h => !used[h.id]);
            if (!nxt)
                break;
            used[nxt.id] = 1;
            const outEnd = nxt.end === 0 ? 1 : 0;
            chainKeys.push(halfList[nxt.id][outEnd].key);
            exitPort = halfList[nxt.id][outEnd].port;
        }
        const startPort = keyOf.get(chainKeys[0]);
        const endPort = keyOf.get(chainKeys[chainKeys.length - 1]);
        const points = chainKeys.map(k => pointOf.get(k)).filter(Boolean).map(p => global(cx, cy, p));
        addArc(startPort, endPort, points);
    }

    // 零边线段直接成弧（端点为格点/穿越端口，交由全局拼接）。
    for (const [pa, pb, pts] of zeroSegments)
        addArc(pa, pb, pts);
}

// ---------- 零边（等阈平坦）：仅一侧热、另一侧非热时描线 ----------
function emitAllZeroEdges(cells, addArc, cellAt) {
    const seen = new Set();
    for (const cell of cells) {
        const { cx, cy, corners } = cell;
        const signs = corners.map(signOf);
        for (let side = 0; side < 4; side++) {
            const [a, b] = EDGE_CORNERS[side];
            if (!(signs[a] === 0 && signs[b] === 0))
                continue;
            const anchor = edgeAnchor(cx, cy, side);
            if (seen.has(anchor))
                continue;
            seen.add(anchor);
            const hotHere = innerCorners(side).some(k => corners[k] > 0);
            const nb = neighborCell(cx, cy, side, cellAt);
            const hotThere = nb ? innerCorners(OPPOSITE[side]).some(k => nb.corners[k] > 0) : false;
            if (hotHere === hotThere)
                continue;
            const p0 = CORNER_UV[a], p1 = CORNER_UV[b];
            addArc(nodeKey(cell.nodes[a]), nodeKey(cell.nodes[b]),
                [global(cx, cy, { u: p0[0], v: p0[1] }), global(cx, cy, { u: p1[0], v: p1[1] })]);
        }
    }
}
const innerCorners = side => ({ 0: [2, 3], 1: [2, 3], 2: [0, 1], 3: [0, 1] }[side]);
function neighborCell(cx, cy, side, cellAt) {
    return [cellAt(cx, cy - 1), cellAt(cx + 1, cy), cellAt(cx, cy + 1), cellAt(cx - 1, cy)][side];
}

// ---------- 半边拼接成链 ----------
// 标准半边配对：每个端口持有若干半边，度 2 端口把两条半边缝合成同一条链；
// 度 1 端口（图幅截边、缺测、等温端点）是链端点；全度 2 的连通分量成闭合环。
function traceChains(arcs, halves, cellAt, width, height, missingNodes = new Set()) {
    const used = new Uint8Array(arcs.length);
    const chains = [];
    const kindOf = (key) => {
        const list = halves.get(key) || [];
        if (key.startsWith('N:')) {
            if (missingNodes.has(key))
                return { terminal: list.length !== 2, boundary: 'missing' };
            return list.length !== 2
                ? { terminal: true, boundary: nodeBoundary(Number(key.slice(2)), cellAt, width, height) }
                : { terminal: false };
        }
        if (isInner(key))
            return list.length === 2 ? { terminal: false } : { terminal: true, boundary: 'isotherm' };
        return list.length === 2 ? { terminal: false } : { terminal: true, boundary: crossingBoundary(key, width, height) };
    };

    // 一条链是否由缺测边界弧构成（闭合缺测洞环也据此标记为 missing 而非普通闭合等温环）。
    const chainTouchesMissing = (firstArcId) => {
        const seenArc = new Set();
        const stack = [firstArcId];
        while (stack.length) {
            const id = stack.pop();
            if (seenArc.has(id))
                continue;
            seenArc.add(id);
            if (arcs[id].kind === 'missing')
                return true;
            for (const k of [arcs[id].start.key, arcs[id].end.key])
                for (const h of halves.get(k) || [])
                    if (!seenArc.has(h.arc.arcId))
                        stack.push(h.arc.arcId);
        }
        return false;
    };

    // 从某条未用弧的指定端（halfEnd）出发，沿度 2 端口一直缝合，直到度 1 端口或回到起点。
    const walk = (firstArcId, firstHalfEnd) => {
        const points = [];
        let arc = arcs[firstArcId];
        let reverse = firstHalfEnd === 1; // 从弧的 end 端进入 → 逆序
        used[arc.arcId] = 1;
        pushPoints(points, arc, reverse);
        const startKey = reverse ? arc.end.key : arc.start.key;
        let exitKey = reverse ? arc.start.key : arc.end.key;
        let endBoundary = null, closed = false;

        const guard = { n: 0 };
        while (guard.n++ < 1e6) {
            const list = halves.get(exitKey) || [];
            const nxt = list.find(h => !used[h.arc.arcId]);
            if (!nxt) {
                if (exitKey === startKey) {
                    points.pop();
                    closed = true;
                    endBoundary = 'closed';
                } else {
                    endBoundary = kindOf(exitKey).boundary || 'isotherm';
                }
                break;
            }
            used[nxt.arc.arcId] = 1;
            const rev = nxt.end === 1;
            arc = nxt.arc;
            pushPoints(points, arc, rev);
            exitKey = rev ? arc.start.key : arc.end.key;
        }
        return {
            points, closed,
            isMissing: chainTouchesMissing(firstArcId),
            startBoundary: closed ? 'closed' : (kindOf(startKey).boundary || 'isotherm'),
            endBoundary: closed ? 'closed' : endBoundary,
        };
    };

    // 先从所有「度 1（终止）」端口所在的未用弧起链，保证开放链不被截断。
    const terminalKeys = [...halves.keys()].filter(k => kindOf(k).terminal);
    for (const key of terminalKeys) {
        for (const half of halves.get(key)) {
            if (used[half.arc.arcId])
                continue;
            const chain = walk(half.arc.arcId, half.end);
            if (chain.isMissing && chain.closed)
                chain.startBoundary = chain.endBoundary = 'missing';
            chains.push(chain);
        }
    }
    // 剩余未用弧属于闭合环（所有端口度 2）。
    for (let i = 0; i < arcs.length; i++)
        if (!used[i]) {
            const chain = walk(i, 0);
            if (chain.isMissing)
                chain.startBoundary = chain.endBoundary = 'missing';
            chains.push(chain);
        }

    return chains;
}

function pushPoints(points, arc, reverse) {
    const pts = reverse ? [...arc.points].reverse() : arc.points;
    if (points.length)
        pts.shift();
    points.push(...pts);
}

function nodeBoundary(node, cellAt, width, height) {
    const x = node % width, y = Math.floor(node / width);
    if (nodeTouchesInvalid(node, cellAt, width, height))
        return 'missing';
    if (x === 0 || y === 0 || x === width - 1 || y === height - 1)
        return 'cut';
    return 'isotherm';
}
function nodeTouchesInvalid(node, cellAt, width, height) {
    const x = node % width, y = Math.floor(node / width);
    for (const [dx, dy] of [[0, 0], [-1, 0], [0, -1], [-1, -1]]) {
        const cx = x + dx, cy = y + dy;
        if (cx < 0 || cy < 0 || cx >= width - 1 || cy >= height - 1)
            continue;
        if (!cellAt(cx, cy))
            return true;
    }
    return false;
}
function crossingBoundary(key, width, height) {
    // 键格式 E:h:x:y:w 或 E:v:x:y:w。
    const parts = key.split(':');
    const dir = parts[1], a = Number(parts[2]), b = Number(parts[3]);
    const onFrame = dir === 'h'
        ? (b === 0 || b === height - 1)
        : (a === 0 || a === width - 1);
    return onFrame ? 'cut' : 'missing';
}
