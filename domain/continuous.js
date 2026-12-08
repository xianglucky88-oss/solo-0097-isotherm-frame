// 连续等温判读核心：以像素中心为格点建立双线性场，构造可测单元、热区连通、热面积与等阈轮廓。
import { DSU } from './dsu.js';
import { coefficients, hotArea, hotAreaInRect, saddlePoint } from './bilinear.js';

const EPS = 1e-9;

// 由有效温度格点构造连续分析结果。
//   width/height：格点列数/行数；degrees：每格点温度（NaN 表示无效格点）；threshold：热阈。
export function analyzeGrid(width, height, degrees, threshold) {
    const cells = buildCells(width, height, degrees, threshold);
    const labeled = labelComponents(width, height, degrees, cells);
    return { width, height, degrees, threshold, cells, ...labeled };
}

// 可测单元：四角格点全部有效。每个单元记录相对阈值的四角值、双线性系数与自身热面积。
function buildCells(width, height, degrees, threshold) {
    const cellW = width - 1, cellH = height - 1;
    const cells = [];
    cells.grid = cellW > 0 && cellH > 0
        ? Array.from({ length: cellH * cellW }, () => null)
        : [];
    if (cellW <= 0 || cellH <= 0)
        return cells;
    for (let cy = 0; cy < cellH; cy++) {
        for (let cx = 0; cx < cellW; cx++) {
            const i00 = cy * width + cx, i10 = i00 + 1;
            const i01 = i00 + width, i11 = i01 + 1;
            const t00 = degrees[i00], t10 = degrees[i10], t01 = degrees[i01], t11 = degrees[i11];
            if ([t00, t10, t01, t11].some(Number.isNaN))
                continue;
            const corners = [t00 - threshold, t10 - threshold, t01 - threshold, t11 - threshold];
            const cell = {
                cx, cy,
                nodes: [i00, i10, i01, i11],
                corners,
                coef: coefficients(corners),
                saddle: saddlePoint(coefficients(corners)),
                hotArea: hotArea(coefficients(corners)),
                index: cells.length,
            };
            cells.push(cell);
            cells.grid[cy * cellW + cx] = cell;
        }
    }
    return cells;
}

// 连续热区连通 + 热面积归属。先完成全部并查集合并，再按最终根汇总，避免根漂移。
function labelComponents(width, height, degrees, cells) {
    const n = width * height;
    const dsu = new DSU(n);
    const hotNodes = new Uint8Array(n);

    for (const cell of cells) {
        const { nodes, corners, saddle } = cell;
        const hot = corners.map(c => c > 0);
        for (let k = 0; k < 4; k++)
            if (hot[k])
                hotNodes[nodes[k]] = 1;
        for (const group of hotGroups(hot, saddle)) {
            const ids = group.map(k => nodes[k]);
            for (let k = 1; k < ids.length; k++)
                dsu.union(ids[0], ids[k]);
        }
    }

    // 全部合并完成后，把每个可测单元的热面积记到其热区最终根上。
    const hotAreaOf = new Float64Array(n);
    for (const cell of cells) {
        if (cell.hotArea <= 0)
            continue;
        const firstHotCorner = cell.nodes.find((node, k) => cell.corners[k] > 0);
        hotAreaOf[dsu.find(firstHotCorner)] += cell.hotArea;
    }

    const byRoot = new Map();
    for (let i = 0; i < n; i++) {
        if (!hotNodes[i])
            continue;
        const root = dsu.find(i);
        let comp = byRoot.get(root);
        if (!comp) {
            comp = { id: 0, root, nodeCount: 0, area: hotAreaOf[root], peak: -Infinity, peakNode: -1, box: [width, height, -1, -1] };
            byRoot.set(root, comp);
        }
        comp.nodeCount++;
        const t = degrees[i];
        if (t > comp.peak) {
            comp.peak = t;
            comp.peakNode = i;
        }
        const x = i % width, y = Math.floor(i / width);
        comp.box[0] = Math.min(comp.box[0], x);
        comp.box[1] = Math.min(comp.box[1], y);
        comp.box[2] = Math.max(comp.box[2], x);
        comp.box[3] = Math.max(comp.box[3], y);
    }

    const components = [...byRoot.values()];
    components.sort((a, b) => b.area - a.area || a.peakNode - b.peakNode);
    components.forEach((c, idx) => {
        c.id = idx;
        c.peakNodeXY = [c.peakNode % width, Math.floor(c.peakNode / width)];
    });

    const componentOf = new Int32Array(n).fill(-1);
    for (const comp of components)
        for (let i = 0; i < n; i++)
            if (hotNodes[i] && dsu.find(i) === comp.root)
                componentOf[i] = comp.id;

    return { dsu, components, componentOf, hotNodes, hotAreaOf };
}

// 单元内四个角（顺序 0=左下,1=右下,2=左上,3=右上）按 g>0 连通性分组。
// 关键规则：对角双热且内部鞍点恰在等阈（s≈0）时两片热区只在等阈点相接，保持分开。
function hotGroups(hot, saddle) {
    const idx = [0, 1, 2, 3].filter(k => hot[k]);
    if (idx.length <= 1)
        return idx.length ? [idx] : [];
    const diagonal = idx.length === 2 &&
        ((idx[0] === 0 && idx[1] === 3) || (idx[0] === 1 && idx[1] === 2));
    if (diagonal) {
        if (saddle && saddle.s > EPS)
            return [idx];            // 鞍点仍过热 → 存在过阈通路 → 同一热区
        return [[idx[0]], [idx[1]]]; // 鞍点在阈下或恰在等阈 → 两热岛分开
    }
    return [idx];
}

// 任意测区矩形（允许非整数边界）内的可测面积与热面积。
//   rect: {x,y,width,height}，格点坐标；矩形覆盖的单元按参数区间精确裁剪。
export function measureRegion(analysis, rect) {
    const { width, height, cells, degrees } = analysis;
    const x1 = rect.x + rect.width, y1 = rect.y + rect.height;
    let measurableArea = 0, hot = 0, sum = 0, peak = -Infinity, validNodeCount = 0;

    for (const cell of cells) {
        const cx0 = cell.cx, cy0 = cell.cy;
        const u0 = Math.max(0, rect.x - cx0), u1 = Math.min(1, x1 - cx0);
        const v0 = Math.max(0, rect.y - cy0), v1 = Math.min(1, y1 - cy0);
        if (u0 >= u1 || v0 >= v1)
            continue;
        measurableArea += (u1 - u0) * (v1 - v0);
        hot += hotAreaInRect(cell.coef, u0, u1, v0, v1);
    }

    // 测区内有效格点温度统计（按格点中心是否落在矩形内）。
    const gx0 = Math.max(0, Math.floor(rect.x));
    const gy0 = Math.max(0, Math.floor(rect.y));
    const gx1 = Math.min(width - 1, Math.ceil(x1) - 1);
    const gy1 = Math.min(height - 1, Math.ceil(y1) - 1);
    for (let y = gy0; y <= gy1; y++) {
        for (let x = gx0; x <= gx1; x++) {
            if (x + EPS < rect.x || x > x1 + EPS || y + EPS < rect.y || y > y1 + EPS)
                continue;
            const t = degrees[y * width + x];
            if (Number.isNaN(t))
                continue;
            sum += t;
            peak = Math.max(peak, t);
            validNodeCount++;
        }
    }

    const totalArea = Math.max(0, rect.width) * Math.max(0, rect.height);
    return {
        totalArea,
        measurableArea,
        measurableFraction: totalArea > 0 ? measurableArea / totalArea : 0,
        hotArea: hot,
        hotFraction: measurableArea > 0 ? hot / measurableArea : null,
        mean: validNodeCount ? sum / validNodeCount : null,
        peak: validNodeCount ? peak : null,
        validNodeCount,
    };
}
