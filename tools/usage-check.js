import assert from 'node:assert/strict';
import { inflateSync } from 'node:zlib';
export function verify(product, view) {
    const src = product.sample(), r = product.load(src);
    assert.deepEqual(r.tally, { valid: 125, missing: 1, masked: 1, saturated: 1 });
    assert.ok(r.components.length >= 1 && r.regions.every(a => a.usable));
    const blank = product.load({ ...src, values: src.values.map(() => null) });
    assert.ok(blank.regions.every(a => !a.usable && a.mean === null));
    assert.equal(blank.components.length, 0);
    assert.throws(() => product.load({ ...src, values: src.values.slice(1) }));
    // 多材质档位签样：两块参考区都含两种材质，只允许成对匹配的档组，且温差相等、下界达门槛。
    assert.ok(r.signing, '示例应启用多材质签样。');
    assert.equal(r.signing.solvable, true);
    assert.equal(r.signing.compatible.length, 2);
    assert.ok(r.signing.compatible.every(item => item.difference?.passes));
    assert.equal(r.signing.bound.lower, r.signing.bound.upper);
    assert.ok(r.signing.bound.lower >= r.spec.signing.pair.threshold);
    assert.equal(r.signing.bound.signed, true);
    // 甲区须存在跨热阈的可能过热像素（部分相容档组越阈）。
    assert.ok(r.signing.heatLevel.includes(1), '相容档组间应出现可能过热像素。');
    // 全片无解：只改一处参考范围，各区单独可过而组合无解，并保留原片数据。
    const conflictSource = structuredClone(src);
    conflictSource.signing.reference[0].meanRange = [66, 72];
    const conflict = product.load(conflictSource);
    assert.equal(conflict.signing.solvable, false);
    assert.equal(conflict.signing.coverageFailures.length, 0);
    assert.equal(conflict.pixels.length, src.width * src.height, '无解时保留原片。');
    const onlyA = product.load({ ...structuredClone(src), signing: { ...src.signing, reference: [{ ...src.signing.reference[0], meanRange: [66, 72] }, { ...src.signing.reference[1], meanRange: [0, 400] }] } });
    const onlyB = product.load({ ...structuredClone(src), signing: { ...src.signing, reference: [{ ...src.signing.reference[0], meanRange: [0, 400] }, { ...src.signing.reference[1] }] } });
    assert.ok(onlyA.signing.compatible.length > 0 && onlyB.signing.compatible.length > 0, '每个参考区单独应可过。');
    // 覆盖不足：任一参考区覆盖不足即扣样，且记录冲突区。
    assert.deepEqual([...blank.signing.coverageFailures].sort(), ['甲区', '乙区'].sort());
    const result = view.read(r, { x: 5, y: 2 });
    if (view.id === 'pixel')
        assert.equal(result.metrics[1][1], '有效');
    if (view.id === 'trace')
        assert.equal(result.rows.length, 2);
    if (view.id === 'export') {
        const png = Buffer.from(result.files[0].body);
        assert.equal(png.toString('ascii', 12, 16), 'IHDR');
        assert.equal(png.toString('ascii', 37, 41), 'IDAT');
        assert.equal(inflateSync(png.subarray(41, 41 + png.readUInt32BE(33))).length, (src.width * 4 + 1) * src.height);
        assert.equal(result.files[1].body.includes('"signing"'), true);
    }
    return result;
}
