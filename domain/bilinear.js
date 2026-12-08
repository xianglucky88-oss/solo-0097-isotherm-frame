// 连续等温判读的双线性单元几何。
//
// 像素中心即格点，相邻四个格点张成一个单元（cell），单元内温度按四角双线性变化：
//   g(u, v) = c00*(1-u)(1-v) + c10*u(1-v) + c01*(1-u)v + c11*u*v
//          = c00 + bx*u + by*v + bxy*u*v
// 坐标系取每单元 u,v ∈ [0,1]，整体坐标按列 i、行 j 平移。
// 本模块全部以「相对阈值的差」为工作变量，即热 ⇔ g(u,v) > 0（严格高于阈值）。

export function coefficients(corners) {
    const [c00, c10, c01, c11] = corners;
    return {
        c00, c10, c01, c11,
        bx: c10 - c00,
        by: c01 - c00,
        bxy: c00 - c10 - c01 + c11,
    };
}

export function valueAt(coef, u, v) {
    return coef.c00 + coef.bx * u + coef.by * v + coef.bxy * u * v;
}

// 内部鞍点（双线性等值线发生交叉的位置），仅在 bx*by 与 bxy 异号时落在单元内。
export function saddlePoint(coef) {
    const { bx, by, bxy } = coef;
    if (bxy === 0)
        return null;
    const u = -by / bxy, v = -bx / bxy;
    if (u > 0 && u < 1 && v > 0 && v < 1)
        return { u, v, s: valueAt(coef, u, v) };
    return null;
}

// 角点符号：+1 热（严格 > 0），0 恰在等阈，-1 冷。
export function signOf(c) {
    return c > 0 ? 1 : c === 0 ? 0 : -1;
}

// 单元内热区（g>0）的精确面积（在 u,v 单位坐标下，即占单元面积比）。
// 对每个 u，g 关于 v 是仿射函数，热的 v 集合至多一个区间；再对 u 做自适应辛普森积分。
export function hotArea(coef) {
    const lengthAt = makeHotLength(coef, 0, 1);
    return adaptiveSimpson(lengthAt, 0, 1);
}

// 在子矩形 [u0,u1]×[v0,v1] 内的热面积（用于非整数测区裁剪），仍以单元单位面积计量。
export function hotAreaInRect(coef, u0, u1, v0, v1) {
    const lengthAt = makeHotLength(coef, v0, v1);
    return adaptiveSimpson(lengthAt, u0, u1);
}

// 返回函数 L(u)：在固定 u 处、v∈[vLo,vHi] 内满足 g(u,v)>0 的区间长度。
function makeHotLength(coef, vLo, vHi) {
    const { c00, bx, by, bxy } = coef;
    return (u) => {
        const a = by + bxy * u;            // g(u,v) = base + a*v
        const base = c00 + bx * u;
        if (a === 0)
            return base > 0 ? (vHi - vLo) : 0;
        const root = -base / a;
        // a>0：热在 v>root；a<0：热在 v<root。统一表示为开区间 (lo,hi)。
        const lo = a > 0 ? Math.max(vLo, root) : vLo;
        const hi = a > 0 ? vHi : Math.min(vHi, root);
        if (hi <= lo)
            return 0;
        return hi - lo;
    };
}

function adaptiveSimpson(fn, a, b, depth = 24, tolerance = 1e-12) {
    const span = b - a;
    const recurse = (lo, hi, wholeValue, d) => {
        const mid = (lo + hi) / 2;
        const left = simpson(fn, lo, mid), right = simpson(fn, mid, hi);
        const localTol = tolerance * (hi - lo) / span;
        if (d <= 0 || Math.abs(left + right - wholeValue) <= 15 * localTol)
            return left + right + (left + right - wholeValue) / 15;
        return recurse(lo, mid, left, d - 1) + recurse(mid, hi, right, d - 1);
    };
    const result = recurse(a, b, simpson(fn, a, b), depth);
    // 积分值几何上落在 [0, 区间长度] 内，钳制以消除数值噪声。
    return Math.min(span, Math.max(0, result));
}

function simpson(fn, a, b) {
    return (b - a) / 6 * (fn(a) + 4 * fn((a + b) / 2) + fn(b));
}
