const table = Uint32Array.from({ length: 256 }, (_, i) => {
    let c = i;
    for (let n = 0; n < 8; n++)
        c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : c >>> 1;
    return c;
});
export function crc32(values) { let crc = 0xffffffff; for (const v of values)
    crc = table[(crc ^ v) & 255] ^ (crc >>> 8); return (crc ^ 0xffffffff) >>> 0; }
export function adler32(values) { let a = 1, b = 0; for (const v of values) {
    a = (a + v) % 65521;
    b = (b + a) % 65521;
} return ((b << 16) | a) >>> 0; }
export function big(n) { return Uint8Array.of(n >>> 24, n >>> 16, n >>> 8, n); }
export function concatenate(chunks) { const data = new Uint8Array(chunks.reduce((sum, c) => sum + c.length, 0)); let offset = 0; for (const chunk of chunks) {
    data.set(chunk, offset);
    offset += chunk.length;
} return data; }
