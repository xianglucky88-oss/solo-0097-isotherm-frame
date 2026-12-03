export function mask(pixels, t) { return Uint8Array.from(pixels, p => Number(p.status === 'valid' && p.degrees >= t)); }
export function contrast(pixels, first, second) {
    return Uint8Array.from(pixels, p => p.status !== 'valid' ? 3 : Number(p.degrees >= first) + 2 * Number(p.degrees >= second));
}
