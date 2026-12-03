export const status = (raw, index, spec) => raw === null ? 'missing' : spec.invalid.has(index) ? 'masked' : raw <= spec.low || raw >= spec.high ? 'saturated' : 'valid';
export const reason = { missing: '缺测', masked: '已遮罩', saturated: '量程外', valid: '有效' };
export function totals(pixels) {
    const tally = { valid: 0, missing: 0, masked: 0, saturated: 0 };
    for (const pixel of pixels)
        tally[pixel.status]++;
    return tally;
}
