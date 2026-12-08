// 测区积分在连续模型下由 continuous.measureRegion 完成（支持非整数边界与单元裁剪）。
// 此模块保留为薄封装，便于工作流层沿用既有入口。
import { measureRegion } from './continuous.js';
export function sampleRegion(region, analysis, minimum) {
    const m = measureRegion(analysis, region);
    const usable = m.measurableArea > 0 && m.measurableFraction >= minimum;
    return {
        ...region,
        totalArea: m.totalArea,
        measurableArea: m.measurableArea,
        coverage: m.measurableFraction,
        hotArea: m.hotArea,
        usable,
        mean: usable ? m.mean : null,
        peak: usable ? m.peak : null,
        hotFraction: usable ? m.hotFraction : null,
    };
}
