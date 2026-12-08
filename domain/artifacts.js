import { bitmap } from './bitmap.js';
import { png } from './png.js';
import { jsonFile } from './format.js';
import { componentList } from './components.js';

export function files(r) {
    const measurements = {
        version: 1,
        unit: '°C',
        threshold: r.spec.threshold,
        comparison: r.spec.comparison,
        frame: {
            totalArea: r.frame.totalArea,
            measurableArea: r.frame.measurableArea,
            measurableFraction: r.frame.measurableFraction,
            hotArea: r.frame.hotArea,
            hotFraction: r.frame.hotFraction, // 可测为零时为 null，不报热占比
        },
        coverage: r.tally,
        regions: r.regions,
        components: componentList(r),
        contours: r.contours.map(chain => ({
            closed: chain.closed,
            startBoundary: chain.startBoundary,
            endBoundary: chain.endBoundary,
            points: chain.points,
        })),
    };
    return [
        { name: 'isotherm.png', type: 'image/png', body: png(bitmap(r)), label: '下载温图 PNG' },
        jsonFile('isotherm-measurements', measurements, '下载测量表'),
    ];
}
