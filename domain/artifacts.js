import { bitmap } from './bitmap.js';
import { png } from './png.js';
import { jsonFile } from './format.js';
import { gearLabel } from './trace.js';

function signingReport(r) {
    const s = r.signing;
    if (!s)
        return null;
    return {
        solvable: s.solvable,
        totalGearSets: s.totalGearSets,
        coverageFailures: s.coverageFailures,
        compatibleGearSets: s.compatible.map(item => ({
            gears: gearLabel(item.choice),
            regions: item.regionStats.map(stat => ({ regionId: stat.regionId, coverage: stat.coverage, mean: stat.mean, inRange: stat.inRange })),
            difference: item.difference,
        })),
        differenceBound: s.bound,
    };
}

export function files(r) {
    const measurement = { version: 1, unit: '°C', threshold: r.spec.threshold, coverage: r.tally, regions: r.regions, components: r.components };
    const report = signingReport(r);
    if (report)
        measurement.signing = report;
    return [{ name: 'isotherm.png', type: 'image/png', body: png(bitmap(r)), label: '下载温图 PNG' }, jsonFile('isotherm-measurements', measurement, '下载测量表')];
}
