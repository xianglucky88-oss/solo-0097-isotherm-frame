// 闭区间工具。残留系数先验与标定结果都是 [0,1) 内的闭区间。
export const EPS = 1e-9;

export function interval(lo, hi) {
    if (hi < lo - EPS)
        throw new Error(`空区间 [${lo}, ${hi}]。`);
    return { lo: clampUnit(lo), hi: clampUnit(hi) };
}

export function clampUnit(value) {
    if (value <= 0)
        return 0;
    if (value >= 1)
        return 1;
    return value;
}

export function empty(lo, hi) {
    return hi < lo - EPS;
}

export function intersect(a, b) {
    const lo = Math.max(a.lo, b.lo), hi = Math.min(a.hi, b.hi);
    return empty(lo, hi) ? null : interval(lo, hi);
}

// 区间并集，输入按 lo 排序后合并重叠或相接的区间。
export function union(intervals) {
    const list = intervals.filter(Boolean).sort((a, b) => a.lo - b.lo);
    const merged = [];
    for (const part of list) {
        const last = merged[merged.length - 1];
        if (last && part.lo <= last.hi + EPS)
            last.hi = Math.max(last.hi, part.hi);
        else
            merged.push({ lo: part.lo, hi: part.hi });
    }
    return merged;
}

export function covers(pieces, target) {
    const merged = union(pieces);
    let cursor = target.lo;
    for (const part of merged) {
        if (part.lo > cursor + EPS)
            return false;
        cursor = Math.max(cursor, part.hi);
        if (cursor + EPS >= target.hi)
            return true;
    }
    return cursor + EPS >= target.hi;
}

export function contains(range, value) {
    return value >= range.lo - EPS && value <= range.hi + EPS;
}

// 求仿射函数 a*k + b 在闭区间 [lo,hi] 上同时满足 lower <= f(k) <= upper 的可行 k 区间。
// 下界或上界为 null 表示该方向无约束。返回 null 表示无可行系数。
export function feasibleAffine(a, b, lo, hi, lower, upper) {
    const clip = value => Math.min(1, Math.max(0, value));
    let left = lo, right = hi;
    const cut = (bound, keepAbove) => {
        if (bound === null)
            return;
        if (Math.abs(a) < EPS) {
            const ok = keepAbove ? b >= bound - EPS : b <= bound + EPS;
            if (!ok)
                left = 1, right = 0;
            return;
        }
        const root = (bound - b) / a;
        if (keepAbove) {
            // a*k >= bound
            if (a > 0)
                left = Math.max(left, root);
            else
                right = Math.min(right, root);
        }
        else {
            // a*k <= bound
            if (a > 0)
                right = Math.min(right, root);
            else
                left = Math.max(left, root);
        }
    };
    cut(lower, true);
    cut(upper, false);
    left = clip(left);
    right = clip(right);
    return empty(left, right) ? null : interval(left, right);
}
