import { crc32, adler32, big, concatenate } from './checksum.js';
function chunk(type, bytes) { const value = concatenate([new TextEncoder().encode(type), bytes]); return concatenate([big(bytes.length), value, big(crc32(value))]); }
function deflate(raw) {
    const blocks = [Uint8Array.of(0x78, 0x01)];
    for (let i = 0; i < raw.length; i += 65535) {
        const n = Math.min(65535, raw.length - i), end = i + n === raw.length;
        blocks.push(Uint8Array.of(Number(end), n & 255, n >>> 8, (~n) & 255, ((~n) >>> 8) & 255), raw.subarray(i, i + n));
    }
    blocks.push(big(adler32(raw)));
    return concatenate(blocks);
}
export function png({ width, height, rgba }) {
    const header = concatenate([big(width), big(height), Uint8Array.of(8, 6, 0, 0, 0)]);
    const stride = width * 4, raw = new Uint8Array(height * (stride + 1));
    for (let y = 0; y < height; y++)
        raw.set(rgba.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1);
    return concatenate([Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10), chunk('IHDR', header), chunk('IDAT', deflate(raw)), chunk('IEND', new Uint8Array())]);
}
