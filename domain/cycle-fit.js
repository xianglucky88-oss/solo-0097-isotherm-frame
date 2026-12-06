// 周期起伏的相容曲线求解。
//
// 模型（每个格独立求解，系数 a/b 跨周期共用）：
//   T_k(phi) = B_k + a*cos(2*pi*phi) + b*sin(2*pi*phi)
// 其中 k 为周期，B_k 为该周期独立底温，phi 为按该周期实际长度折出的相位 [0,1)。
// 每条有效读数 i 带绝对温误 e_i，相容条件为 |T - y_i| <= e_i。
//
// 底温 B_k 只出现在本周期的约束里，消去 B_k 后，(a,b) 的可行集 P 是若干
// 二维半平面的交（凸多边形 / 带 / 点 / 空集）。同一周期内任意两条读数 i,j
// 必须满足：
//   (cosθ_j-cosθ_i)*a + (sinθ_j-sinθ_i)*b <= y_j-y_i+e_i+e_j
// 这是区间相交条件的充要形式，因此枚举全部有序读数对即可得到完整约束。

export const DEG = Math.PI / 180;
const GEOM_EPS = 1e-10;
const DEDUPE_EPS = 1e-7;

export const CYCLE_STATUS = {
    confirmed: '确认',
    evidenced: '有证未确认',
    contradiction: '矛盾',
    insufficient: '不足',
};

export const STATUS_ORDER = ['confirmed', 'evidenced', 'contradiction', 'insufficient'];

export function normalizeAngle(degrees) {
    const value = Number(degrees);
    if (!Number.isFinite(value))
        return null;
    return ((value % 360) + 360) % 360;
}

// 按实际周期长度把时刻折成 0..360 度相位；起点时刻属于新周期。
export function phaseDegrees(time, start, end) {
    return ((time - start) / (end - start)) * 360;
}

// 相邻起点界定周期；最后起点及以后、早于首起点的时刻不属于任何收样周期。
export function locatePeriod(time, starts) {
    if (!Array.isArray(starts) || starts.length < 2)
        return null;
    if (time < starts[0] || time >= starts[starts.length - 1])
        return null;
    for (let k = 0; k < starts.length - 1; k++) {
        if (time >= starts[k] && time < starts[k + 1]) {
            const length = starts[k + 1] - starts[k];
            return { index: k, start: starts[k], end: starts[k + 1], length, phase: phaseDegrees(time, starts[k], starts[k + 1]) };
        }
    }
    return null;
}

// readings: [{ period: 周期序号, phase: 相位角(度), y: 温度, error: 绝对温误 }]
export function buildPairConstraints(readings) {
    const constraints = [];
    const constants = [];
    const byPeriod = new Map();
    for (const reading of readings) {
        if (!byPeriod.has(reading.period))
            byPeriod.set(reading.period, []);
        byPeriod.get(reading.period).push(reading);
    }
    for (const [period, group] of byPeriod) {
        for (let i = 0; i < group.length; i++) {
            for (let j = 0; j < group.length; j++) {
                if (i === j)
                    continue;
                const ri = group[i], rj = group[j];
                const ti = ri.phase * DEG, tj = rj.phase * DEG;
                const nx = Math.cos(tj) - Math.cos(ti);
                const ny = Math.sin(tj) - Math.sin(ti);
                const c = rj.y - ri.y + (ri.error ?? 0) + (rj.error ?? 0);
                if (Math.hypot(nx, ny) < 1e-12) {
                    // 同相位读数：差值条件是与 (a,b) 无关的常数相容条件。
                    constants.push({ period, c, phase: rj.phase });
                }
                else {
                    constraints.push({ nx, ny, c, period });
                }
            }
        }
    }
    return { constraints, constants };
}

function lineIntersection(l1, l2) {
    const det = l1.nx * l2.ny - l2.nx * l1.ny;
    const scale = Math.hypot(l1.nx, l1.ny) * Math.hypot(l2.nx, l2.ny);
    if (Math.abs(det) <= 1e-12 * Math.max(1, scale))
        return null;
    return {
        a: (l1.c * l2.ny - l2.c * l1.ny) / det,
        b: (l1.nx * l2.c - l2.nx * l1.c) / det,
    };
}

function satisfies(point, constraint, tolerance = 1e-9) {
    const lhs = constraint.nx * point.a + constraint.ny * point.b;
    const scale = Math.max(1, Math.abs(constraint.c), Math.abs(lhs), Math.hypot(constraint.nx, constraint.ny) * Math.hypot(point.a, point.b));
    return lhs <= constraint.c + tolerance * scale;
}

function samePoint(p, q) {
    return Math.abs(p.a - q.a) <= DEDUPE_EPS * Math.max(1, Math.abs(p.a), Math.abs(q.a))
        && Math.abs(p.b - q.b) <= DEDUPE_EPS * Math.max(1, Math.abs(p.b), Math.abs(q.b));
}

function convexHull(points) {
    const unique = [];
    for (const point of points)
        if (!unique.some(other => samePoint(point, other)))
            unique.push(point);
    unique.sort((p, q) => p.a - q.a || p.b - q.b);
    if (unique.length <= 2)
        return unique;
    const cross = (o, x, y) => (x.a - o.a) * (y.b - o.b) - (x.b - o.b) * (y.a - o.a);
    const lower = [];
    for (const p of unique) {
        while (lower.length >= 2 && cross(lower.at(-2), lower.at(-1), p) <= GEOM_EPS)
            lower.pop();
        lower.push(p);
    }
    const upper = [];
    for (let i = unique.length - 1; i >= 0; i--) {
        const p = unique[i];
        while (upper.length >= 2 && cross(upper.at(-2), upper.at(-1), p) <= GEOM_EPS)
            upper.pop();
        upper.push(p);
    }
    lower.pop();
    upper.pop();
    return lower.concat(upper);
}

// P 是否有界：可行域的回收锥为 {0}，等价于所有约束法向方向不落在任意闭半圆内，
// 即排序后相邻法向的最大环向间隙严格小于 180 度。
function recessionBounded(constraints) {
    const angles = constraints.map(c => normalizeAngle(Math.atan2(c.ny, c.nx) / DEG)).sort((x, y) => x - y);
    if (angles.length === 0)
        return false;
    let maxGap = 0;
    for (let i = 0; i < angles.length; i++) {
        const next = angles[(i + 1) % angles.length];
        const gap = (next - angles[i] + 360) % 360;
        if (gap > maxGap)
            maxGap = gap;
    }
    return maxGap < 180 - 1e-8;
}

function allNormalsCollinear(constraints) {
    if (constraints.length < 2)
        return true;
    const first = constraints[0];
    return constraints.every(c => Math.abs(first.nx * c.ny - first.ny * c.nx) <= 1e-10 * Math.hypot(first.nx, first.ny) * Math.hypot(c.nx, c.ny));
}

// 所有法向共线、且没有顶点候选时，系统退化为单个坐标上的区间。
function collinearFeasible(constraints) {
    if (constraints.length === 0)
        return true;
    const first = constraints[0];
    const norm = Math.hypot(first.nx, first.ny);
    const ux = first.nx / norm, uy = first.ny / norm;
    let lower = -Infinity, upper = Infinity;
    for (const c of constraints) {
        const lambda = c.nx * ux + c.ny * uy; // n = lambda * u
        if (lambda > 0)
            upper = Math.min(upper, c.c / lambda);
        else if (lambda < 0)
            lower = Math.max(lower, c.c / lambda);
    }
    return lower <= upper + 1e-8 * Math.max(1, Math.abs(lower), Math.abs(upper));
}

function pointInPolygon(point, polygon) {
    if (polygon.length === 1)
        return samePoint(point, polygon[0]);
    if (polygon.length === 2)
        return distanceToSegment(point, polygon[0], polygon[1]) <= DEDUPE_EPS;
    let inside = false;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
        const xi = polygon[i].a, yi = polygon[i].b, xj = polygon[j].a, yj = polygon[j].b;
        if (((yi > 0) !== (yj > 0)) && (0 < (xj - xi) * (0 - yi) / (yj - yi) + xi))
            inside = !inside;
    }
    return inside;
}

function distanceToSegment(point, p, q) {
    const vx = q.a - p.a, vy = q.b - p.b;
    const lengthSquared = vx * vx + vy * vy;
    let t = lengthSquared ? ((point.a - p.a) * vx + (point.b - p.b) * vy) / lengthSquared : 0;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(point.a - (p.a + t * vx), point.b - (p.b + t * vy));
}

function minDistanceToPolygon(origin, polygon) {
    if (polygon.length === 0)
        return null;
    if (pointInPolygon(origin, polygon))
        return 0;
    let minimum = Infinity;
    for (let i = 0; i < polygon.length; i++) {
        const p = polygon[i];
        const q = polygon[(i + 1) % polygon.length];
        if (polygon.length === 1)
            minimum = Math.min(minimum, Math.hypot(p.a, p.b));
        else
            minimum = Math.min(minimum, distanceToSegment(origin, p, q));
    }
    return minimum;
}

// Sutherland–Hodgman 半平面裁剪，保留 n·p <= c 一侧。
function clipHalfPlane(polygon, nx, ny, c) {
    if (polygon.length === 0)
        return [];
    const output = [];
    const inside = p => nx * p.a + ny * p.b <= c + 1e-9 * Math.max(1, Math.abs(c), Math.hypot(nx, ny) * Math.hypot(p.a, p.b));
    for (let i = 0; i < polygon.length; i++) {
        const current = polygon[i];
        const previous = polygon[(i + 1) % polygon.length];
        const currentIn = inside(current);
        const previousIn = inside(previous);
        if (currentIn) {
            if (!previousIn) {
                const intersection = lineIntersection(
                    { nx, ny, c },
                    { nx: current.b - previous.b, ny: previous.a - current.a, c: (current.b - previous.b) * current.a + (previous.a - current.a) * current.b },
                );
                if (intersection)
                    output.push(intersection);
            }
            output.push(current);
        }
        else if (previousIn) {
            const intersection = lineIntersection(
                { nx, ny, c },
                { nx: current.b - previous.b, ny: previous.a - current.a, c: (current.b - previous.b) * current.a + (previous.a - current.a) * current.b },
            );
            if (intersection)
                output.push(intersection);
        }
    }
    return convexHull(output);
}

// 迟后窗：从 startAngle 正向（角度增大方向）走 width 度，width <= 180，可跨 360。
// 该闭弧对应的角锥是两个过原点半平面的交。
export function windowConeConstraints(windowStart, windowWidth) {
    const start = normalizeAngle(windowStart);
    const end = start + windowWidth; // 不归一化，保留跨越信息
    const l = start * DEG, r = end * DEG;
    const u0x = Math.cos(l), u0y = Math.sin(l);
    const u1x = Math.cos(r), u1y = Math.sin(r);
    // cross(u0,p) = u0x*b - u0y*a >= 0  =>  u0y*a - u0x*b <= 0
    const first = { nx: u0y, ny: -u0x, c: 0 };
    // cross(u1,p) = u1x*b - u1y*a <= 0  =>  -u1y*a + u1x*b <= 0
    const second = { nx: -u1y, ny: u1x, c: 0 };
    return { first, second, start, end: normalizeAngle(end), crossesZero: end >= 360 };
}

export function angleInWindow(point, windowStart, windowWidth) {
    const cone = windowConeConstraints(windowStart, windowWidth);
    return satisfies(point, cone.first) && satisfies(point, cone.second);
}

function representativeCurve(vertices, readingsByPeriod) {
    const representative = vertices.length
        ? { a: vertices.reduce((sum, p) => sum + p.a, 0) / vertices.length, b: vertices.reduce((sum, p) => sum + p.b, 0) / vertices.length }
        : { a: 0, b: 0 };
    const bases = {};
    for (const [period, group] of readingsByPeriod) {
        let low = -Infinity, high = Infinity;
        for (const r of group) {
            const theta = r.phase * DEG;
            const q = representative.a * Math.cos(theta) + representative.b * Math.sin(theta);
            low = Math.max(low, r.y - (r.error ?? 0) - q);
            high = Math.min(high, r.y + (r.error ?? 0) - q);
        }
        bases[period] = { base: Number.isFinite(low) && Number.isFinite(high) ? (low + high) / 2 : null, low, high };
    }
    const amplitude = Math.hypot(representative.a, representative.b);
    let peakAngle = amplitude > 1e-9 ? normalizeAngle(Math.atan2(representative.b, representative.a) / DEG) : null;
    // 折回边界上的浮点噪声（如 359.9999999999）统一贴到 0°，保证标注与绘图一致。
    if (peakAngle !== null && (peakAngle < 1e-7 || peakAngle > 360 - 1e-7))
        peakAngle = 0;
    return { ...representative, bases, amplitude, peakAngle };
}

// 求解一个格的全部相容曲线集合，并给出证据/确认所需的全部判定量。
export function solveCell(readings, options = {}) {
    const amplitudeThreshold = Number(options.amplitudeThreshold ?? 0);
    const windowStart = Number(options.windowStart ?? 0);
    const windowWidth = Number(options.windowWidth ?? 180);
    const { constraints, constants } = buildPairConstraints(readings);
    const constantConflict = constants.some(item => item.c < -1e-8 * Math.max(1, Math.abs(item.c)));

    const candidates = [];
    for (let i = 0; i < constraints.length; i++) {
        for (let j = i + 1; j < constraints.length; j++) {
            const point = lineIntersection(constraints[i], constraints[j]);
            if (point && constraints.every(c => satisfies(point, c)))
                candidates.push(point);
        }
    }
    const vertices = convexHull(candidates);
    const bounded = !constantConflict && recessionBounded(constraints);

    let feasible;
    let shape;
    if (constantConflict) {
        feasible = false;
        shape = 'empty';
    }
    else if (candidates.length > 0) {
        feasible = true;
        shape = vertices.length === 1 ? 'point' : vertices.length === 2 ? 'segment' : 'polygon';
    }
    else if (constraints.length === 0) {
        feasible = true;
        shape = 'plane';
    }
    else if (allNormalsCollinear(constraints)) {
        feasible = collinearFeasible(constraints);
        shape = feasible ? 'strip' : 'empty';
    }
    else {
        // 法向不止一个方向、又没有任何可行顶点：可行域必为空。
        feasible = false;
        shape = 'empty';
    }

    const readingsByPeriod = new Map();
    for (const reading of readings) {
        if (!readingsByPeriod.has(reading.period))
            readingsByPeriod.set(reading.period, []);
        readingsByPeriod.get(reading.period).push(reading);
    }

    const result = {
        feasible,
        shape,
        bounded: feasible && bounded,
        vertices: vertices.map(p => ({ a: p.a, b: p.b })),
        constraints,
        constantConflicts: constants.filter(item => item.c < -1e-8 * Math.max(1, Math.abs(item.c))),
        coefficientRange: null,
        amplitude: null,
        representative: null,
        amplitudeAllPass: false,
        angleAllInWindow: false,
        passingCurveExists: false,
        window: { start: normalizeAngle(windowStart), width: windowWidth, end: normalizeAngle(windowStart + windowWidth), crossesZero: normalizeAngle(windowStart) + windowWidth > 360 },
    };

    if (!feasible || vertices.length === 0)
        return result;

    const aValues = vertices.map(p => p.a), bValues = vertices.map(p => p.b);
    result.coefficientRange = {
        a: [Math.min(...aValues), Math.max(...aValues)],
        b: [Math.min(...bValues), Math.max(...bValues)],
    };
    const origin = { a: 0, b: 0 };
    const rMin = minDistanceToPolygon(origin, vertices);
    const rMax = Math.max(...vertices.map(p => Math.hypot(p.a, p.b)));
    result.amplitude = { min: rMin, max: rMax };
    result.representative = representativeCurve(vertices, readingsByPeriod);
    result.amplitudeAllPass = rMin >= amplitudeThreshold - 1e-9 * Math.max(1, amplitudeThreshold);

    const cone = windowConeConstraints(windowStart, windowWidth);
    result.angleAllInWindow = vertices.every(p => satisfies(p, cone.first) && satisfies(p, cone.second));

    // 存在同时跨过振幅门槛与角窗的相容曲线：把 P 裁到角锥后看最大模长。
    const clipped = clipHalfPlane(vertices, cone.first.nx, cone.first.ny, cone.first.c);
    const clippedAgain = clipHalfPlane(clipped, cone.second.nx, cone.second.ny, cone.second.c);
    const passingVertices = clippedAgain.length ? clippedAgain : vertices.filter(p => angleInWindow(p, windowStart, windowWidth));
    const passingMax = passingVertices.length ? Math.max(...passingVertices.map(p => Math.hypot(p.a, p.b))) : -Infinity;
    result.passingCurveExists = passingMax >= amplitudeThreshold - 1e-9 * Math.max(1, amplitudeThreshold);

    result.window = {
        start: cone.start,
        width: windowWidth,
        end: cone.end,
        crossesZero: cone.crossesZero,
    };
    return result;
}

export function phaseKey(phaseDegrees) {
    return Number(Number(phaseDegrees).toFixed(9));
}

// 证据门槛：至少两个周期各自拥有两个不同的有效相位，且共享系数可行范围有界。
export function periodsWithDistinctPhases(cell) {
    const phasesByPeriod = new Map();
    for (const reading of cell.fitReadings ?? []) {
        if (!phasesByPeriod.has(reading.period))
            phasesByPeriod.set(reading.period, new Set());
        phasesByPeriod.get(reading.period).add(phaseKey(reading.phase));
    }
    return [...phasesByPeriod.values()].map(phases => phases.size);
}

export function hasEvidence(cell) {
    const periodsWithTwoPhases = periodsWithDistinctPhases(cell).filter(count => count >= 2).length;
    return periodsWithTwoPhases >= 2 && cell.fit.bounded;
}

export function classifyCell(cell) {
    const fit = cell.fit;
    if (!fit.feasible)
        return 'contradiction';
    if (!hasEvidence(cell))
        return 'insufficient';
    return fit.amplitudeAllPass && fit.angleAllInWindow ? 'confirmed' : 'evidenced';
}

export function evaluateArea(cells, thresholds) {
    const total = cells.length;
    const counts = { confirmed: 0, evidenced: 0, contradiction: 0, insufficient: 0 };
    for (const cell of cells)
        counts[cell.status]++;
    const evidenceCount = counts.confirmed + counts.evidenced;
    const confirmationCount = counts.confirmed;
    const evidenceRatio = total ? evidenceCount / total : 0;
    const confirmRatio = total ? confirmationCount / total : 0;
    const evidenceThreshold = thresholds.evidenceThreshold;
    const confirmThreshold = thresholds.confirmThreshold;
    const evidencePass = evidenceRatio + 1e-12 >= evidenceThreshold;
    const confirmPass = confirmRatio + 1e-12 >= confirmThreshold;
    return {
        total,
        counts,
        evidenceCount,
        confirmationCount,
        evidenceRatio,
        confirmRatio,
        evidenceThreshold,
        confirmThreshold,
        evidencePass,
        confirmPass,
        sign: evidencePass && confirmPass,
    };
}
