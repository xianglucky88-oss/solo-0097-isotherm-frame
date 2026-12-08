import { status } from './validity.js';
// 连续判读以格点为工作对象：无效格点温度记为 NaN，可测单元要求四角均为有效温度。
export function temperatures(spec) {
    return spec.values.map((raw, index) => {
        const quality = status(raw, index, spec);
        return { index, raw, status: quality, degrees: quality === 'valid' ? raw * spec.gain + spec.bias : NaN };
    });
}
