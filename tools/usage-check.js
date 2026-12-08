import assert from 'node:assert/strict';
import { inflateSync } from 'node:zlib';
import { componentList } from '../domain/components.js';

export function verify(product, view) {
    const src = product.sample(), r = product.load(src);

    // 格点有效性分类保持不变。
    assert.deepEqual(r.tally, { valid: 1659, missing: 1, masked: 3, saturated: 1 });

    // 连续热区：示例含两个独立热岛。
    assert.ok(r.components.length >= 2);
    // 所有可测单元热面积之和等于各热区面积之和。
    const sumCells = r.analysis.cells.reduce((s, c) => s + c.hotArea, 0);
    const sumComponents = r.components.reduce((s, c) => s + c.area, 0);
    assert.ok(Math.abs(sumCells - sumComponents) < 1e-9);
    // 热面积不超过可测面积。
    assert.ok(r.frame.hotArea <= r.frame.measurableArea + 1e-9);
    assert.ok(r.frame.measurableFraction > 0 && r.frame.measurableFraction <= 1);

    // 测区均可发布且带比例指标。
    assert.ok(r.regions.every(a => a.usable));
    assert.ok(r.regions.every(a => a.hotFraction !== null && a.hotFraction >= 0 && a.hotFraction <= 1));

    // 全部缺测：无有效格点、无可测单元、无热区，且热占比为 null（可测为零不报热占比）。
    const blank = product.load({ ...src, values: src.values.map(() => null) });
    assert.ok(blank.regions.every(a => !a.usable && a.mean === null && a.hotFraction === null));
    assert.equal(blank.components.length, 0);
    assert.equal(blank.analysis.cells.length, 0);
    assert.equal(blank.frame.hotFraction, null);

    // 尺寸不符仍拒绝。
    assert.throws(() => product.load({ ...src, values: src.values.slice(1) }));

    // 非整数测区被接受并给出几何一致的面积。
    const fractional = product.load({
        ...src,
        regions: [{ id: '分数区', x: 1.5, y: 2.25, width: 10.5, height: 8.25 }, ...src.regions],
    });
    const fr = fractional.regions[0];
    assert.ok(Math.abs(fr.totalArea - 10.5 * 8.25) < 1e-9);
    assert.ok(fr.measurableArea > 0 && fr.measurableArea <= fr.totalArea + 1e-9);

    const result = view.read(r, { x: 39, y: 21 });
    if (view.id === 'pixel')
        assert.equal(result.metrics[1][1], '已遮罩');
    if (view.id === 'export') {
        const png = Buffer.from(result.files[0].body);
        assert.equal(png.toString('ascii', 12, 16), 'IHDR');
        assert.equal(png.toString('ascii', 37, 41), 'IDAT');
        assert.ok(inflateSync(png.subarray(41, 41 + png.readUInt32BE(33))).length, (src.width * 4 + 1) * src.height);
        // 测量表携带连续轮廓与面积比例。
        const table = JSON.parse(result.files[1].body);
        assert.ok(Array.isArray(table.contours));
        assert.ok('measurableFraction' in table.frame);
        assert.ok(componentList(r).length === table.components.length);
    }
    return result;
}
