import { offset } from './raster.js';
import { heatLabels } from './palette.js';

export function gearLabel(choice) {
    return choice.map(item => `${item.materialId}:${item.gear.id}`).join(' / ');
}

// 点查可回溯相容档组：逐档列出该像素的原码、工作区间有效性与换算温度。
export function tracePixel(r, x, y) {
    const index = offset(r.spec.width, x, y);
    const pixel = r.pixels[index];
    const materialId = r.spec.grid?.[index] ?? null;
    const rows = r.signing.compatible.map((evaluation, gearIndex) => {
        const picked = evaluation.choice.find(item => item.materialId === materialId);
        const gear = picked?.gear ?? null;
        const value = evaluation.degrees[index];
        const inWorkingRange = value !== null;
        return {
            gearIndex,
            label: gearLabel(evaluation.choice),
            gearId: gear?.id ?? '—',
            working: gear ? `${gear.low}–${gear.high}` : '—',
            inWorkingRange,
            degrees: value,
            hot: value === null ? null : value >= r.spec.signing.heatThreshold,
            regionMeans: evaluation.regionStats.map(stat => [stat.regionId, stat.mean]),
        };
    });
    return { index, x, y, pixel, materialId, heatLevel: r.signing.heatLevel[index], heatLabel: heatLabels[r.signing.heatLevel[index]], rows };
}
