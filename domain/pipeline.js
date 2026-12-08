// 连续等温判读管线：标定 → 格点有效性 → 双线性场分析（连通热区/热面积/等阈轮廓）→ 测区积分。
import { input } from './input.js';
import { temperatures } from './conversion.js';
import { totals } from './validity.js';
import { analyzeGrid, measureRegion } from './continuous.js';
import { buildContours } from './isocontour.js';

export function readFrame(raw) {
    const spec = input(raw);
    const pixels = temperatures(spec);
    const degrees = Float64Array.from(pixels, p => Number.isNaN(p.degrees) ? NaN : p.degrees);
    const analysis = analyzeGrid(spec.width, spec.height, degrees, spec.threshold);
    const contours = buildContours(analysis);

    const regions = spec.regions.map(r => {
        const m = measureRegion(analysis, r);
        const coverage = m.measurableFraction;
        const usable = m.measurableArea > 0 && coverage >= spec.minCoverage;
        return {
            ...r,
            totalArea: m.totalArea,
            measurableArea: m.measurableArea,
            coverage,
            hotArea: m.hotArea,
            usable,
            mean: usable ? m.mean : null,
            peak: usable ? m.peak : null,
            hotFraction: usable && m.measurableArea > 0 ? m.hotFraction : null,
        };
    });

    // 全图层面的可测面积与热面积比例。
    const whole = measureRegion(analysis, { x: 0, y: 0, width: spec.width - 1, height: spec.height - 1 });
    const frame = {
        totalArea: (spec.width - 1) * (spec.height - 1),
        measurableArea: whole.measurableArea,
        measurableFraction: frameMeasurableFraction(spec, whole),
        hotArea: whole.hotArea,
        hotFraction: whole.measurableArea > 0 ? whole.hotArea / whole.measurableArea : null,
    };

    return {
        spec, pixels, analysis, contours, regions, frame,
        tally: totals(pixels),
        components: analysis.components,
    };
}

function frameMeasurableFraction(spec, whole) {
    const total = (spec.width - 1) * (spec.height - 1);
    return total > 0 ? whole.measurableArea / total : 0;
}
