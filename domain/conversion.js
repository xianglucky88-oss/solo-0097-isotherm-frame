import { status } from './validity.js';
export function temperatures(spec) {
    return spec.values.map((raw, index) => {
        const quality = status(raw, index, spec);
        return { index, raw, status: quality, degrees: quality === 'valid' ? raw * spec.gain + spec.bias : null };
    });
}
