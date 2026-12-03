import { bitmap } from './bitmap.js';
import { png } from './png.js';
import { jsonFile } from './format.js';
export function files(r) {
    return [{ name: 'isotherm.png', type: 'image/png', body: png(bitmap(r)), label: '下载温图 PNG' }, jsonFile('isotherm-measurements', { version: 1, unit: '°C', threshold: r.spec.threshold, coverage: r.tally, regions: r.regions, components: r.components }, '下载测量表')];
}
