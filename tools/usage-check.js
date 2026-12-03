import assert from 'node:assert/strict';
import { inflateSync } from 'node:zlib';
export function verify(product, view) {
    const src = product.sample(), r = product.load(src);
    assert.deepEqual(r.tally, { valid: 1659, missing: 1, masked: 3, saturated: 1 });
    assert.ok(r.components.length >= 2 && r.regions.every(a => a.usable));
    const blank = product.load({ ...src, values: src.values.map(() => null) });
    assert.ok(blank.regions.every(a => !a.usable && a.mean === null));
    assert.equal(blank.components.length, 0);
    assert.throws(() => product.load({ ...src, values: src.values.slice(1) }));
    const result = view.read(r, { x: 39, y: 21 });
    if (view.id === 'pixel')
        assert.equal(result.metrics[1][1], '已遮罩');
    if (view.id === 'export') {
        const png = Buffer.from(result.files[0].body);
        assert.equal(png.toString('ascii', 12, 16), 'IHDR');
        assert.equal(png.toString('ascii', 37, 41), 'IDAT');
        assert.equal(inflateSync(png.subarray(41, 41 + png.readUInt32BE(33))).length, (src.width * 4 + 1) * src.height);
    }
    return result;
}
