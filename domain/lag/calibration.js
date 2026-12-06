import { feasibleAffine, interval, intersect } from './interval.js';

// 单对标定：后帧实录 post = (1-k)*shutter + k*pre，容差 tolerance。
// 即 |post - shutter - k*(pre - shutter)| <= tolerance。
function pairFeasible(pair, prior) {
    const a = pair.pre - pair.shutter;
    const b = pair.shutter;
    const lower = pair.post - pair.tolerance;
    const upper = pair.post + pair.tolerance;
    return feasibleAffine(a, b, prior.lo, prior.hi, lower, upper);
}

export function analyzeCalibration(spec) {
    const cells = new Map();
    for (const pair of spec.calibration) {
        const key = `${pair.cell.x},${pair.cell.y}`;
        if (!cells.has(key))
            cells.set(key, []);
        cells.get(key).push(pair);
    }

    const byCell = new Map();
    for (const [key, pairs] of cells) {
        let feasible = interval(spec.prior.lo, spec.prior.hi);
        const checked = [];
        for (const pair of pairs) {
            const keep = pairFeasible(pair, spec.prior);
            checked.push({ pair, keep });
            if (keep)
                feasible = intersect(feasible, keep);
            if (!feasible)
                break;
        }
        const informative = pairs.some(p => p.informative);
        let status = 'ready';
        if (!feasible)
            status = 'contradiction';
        else if (!informative)
            status = 'uninformative';
        byCell.set(key, {
            key,
            cell: pairs[0].cell,
            pairs: checked,
            feasible,
            status,
            reasons: status === 'contradiction'
                ? ['有效标定对互相矛盾，先验区间内无相容系数。']
                : status === 'uninformative'
                    ? ['所有标定对的合挡前末帧都等于挡片原码，无法约束残留系数。']
                    : []
        });
    }
    return byCell;
}

// 校正温度关于 k 是单调函数：T(k) = gain*(prevRaw + (raw-prevRaw)/(1-k)) + bias。
// 写成 a*k + b：通分后 (raw - prevRaw*k)/(1-k)，再整理为仿射形式，
// 这里同时保留解析系数与端点求值，区间判定用端点即可。
export function correctedAffine(raw, prevRaw, gain, bias) {
    const delta = raw - prevRaw;
    // T = gain*(prevRaw + delta/(1-k)) + bias
    //   = (gain*raw - (gain*prevRaw - bias)*k)/(1-k) + bias ... 直接给求值与单调性。
    return {
        gain,
        bias,
        raw,
        prevRaw,
        delta,
        monotone: delta === 0 ? 'flat' : delta > 0 ? 'rising' : 'falling',
        evalAt: k => gain * (prevRaw + delta / (1 - k)) + bias
    };
}

// 给定校正温度曲线与系数闭区间，求满足温度上下限的可行 k 区间；无解返回 null。
export function temperatureFeasible(affine, kRange, lower, upper) {
    const atLo = affine.evalAt(kRange.lo), atHi = affine.evalAt(kRange.hi);
    const min = Math.min(atLo, atHi), max = Math.max(atLo, atHi);
    if ((lower !== null && max < lower) || (upper !== null && min > upper))
        return null;
    const fits = value => (lower === null || value >= lower) && (upper === null || value <= upper);
    if (fits(atLo) && fits(atHi))
        return interval(kRange.lo, kRange.hi);
    // 单调曲线，二分求 f(k)=bound 的根：按 f(lo) 与 bound 的关系确定收敛方向。
    const root = bound => {
        let lo = kRange.lo, hi = kRange.hi;
        const lowSide = affine.evalAt(lo) <= bound;
        for (let i = 0; i < 70; i++) {
            const mid = (lo + hi) / 2;
            const below = affine.evalAt(mid) <= bound;
            if (below === lowSide)
                lo = mid;
            else
                hi = mid;
        }
        return (lo + hi) / 2;
    };
    let left = kRange.lo, right = kRange.hi;
    if (upper !== null && Math.max(atLo, atHi) > upper) {
        const r = root(upper);
        if (atLo <= upper)
            right = Math.min(right, r); // 上升：左侧合格
        else
            left = Math.max(left, r);   // 下降：右侧合格
    }
    if (lower !== null && Math.min(atLo, atHi) < lower) {
        const r = root(lower);
        if (atLo >= lower)
            right = Math.min(right, r); // 下降：左侧合格
        else
            left = Math.max(left, r);   // 上升：右侧合格
    }
    return right < left ? null : interval(left, right);
}
