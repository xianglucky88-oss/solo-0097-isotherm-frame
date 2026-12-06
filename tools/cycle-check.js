import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { product } from '../domain/product.js';
import { cyclePack } from '../domain/cycle-sample.js';
import { cycleReport } from '../domain/cycle.js';
import { periodsWithDistinctPhases, angleInWindow, solveCell, locatePeriod } from '../domain/cycle-fit.js';

const approx = (actual, expected, epsilon = 1e-8) => assert.ok(Math.abs(actual - expected) <= epsilon, `期望 ${expected}，实际 ${actual}`);
const percent = value => `${(value * 100).toFixed(1)}%`;

export function runCycleChecks() {
    // ---------- 验收 A：无误差基线 ----------
    const resultA = product.load(cyclePack());
    assert.equal(resultA.kind, 'cycle');
    assert.equal(resultA.spec.starts.join(','), '0,4,12');
    assert.equal(resultA.frameResults.map(f => f.time).join(','), '0,1,2,3,4,6,8,10');
    assert.equal(resultA.spec.lag.start, 350);
    assert.equal(resultA.spec.lag.width, 20);
    assert.equal(resultA.spec.amplitudeThreshold, 1.75);

    const jiaA = resultA.cells.find(cell => cell.id === '甲');
    const yiA = resultA.cells.find(cell => cell.id === '乙');

    assert.equal(jiaA.status, 'confirmed', '甲应确认');
    assert.equal(yiA.status, 'insufficient', '乙应无证（不足）');
    assert.deepEqual(resultA.area.counts, { confirmed: 1, evidenced: 0, contradiction: 0, insufficient: 1 });
    approx(resultA.area.evidenceRatio, 0.5);
    approx(resultA.area.confirmRatio, 0.5);
    assert.equal(resultA.area.sign, true, '两项比例均为一半，测区应可签');

    assert.equal(jiaA.fit.feasible, true);
    assert.equal(jiaA.fit.bounded, true, '甲系数范围应有界');
    assert.equal(jiaA.fit.shape, 'point');
    approx(jiaA.fit.coefficientRange.a[0], 2);
    approx(jiaA.fit.coefficientRange.a[1], 2);
    approx(Math.abs(jiaA.fit.coefficientRange.b[0]), 0);
    approx(Math.abs(jiaA.fit.coefficientRange.b[1]), 0);
    approx(jiaA.fit.amplitude.min, 2);
    approx(jiaA.fit.amplitude.max, 2);
    assert.equal(jiaA.fit.amplitudeAllPass, true, '唯一相容曲线振幅 2 达门槛 1.75');
    assert.equal(jiaA.fit.angleAllInWindow, true, '峰角 0° 应在 350° 正向 20° 的闭窗内');
    assert.equal(jiaA.fit.passingCurveExists, true);
    const peakA = jiaA.fit.representative.peakAngle;
    assert.ok(peakA !== null && (peakA < 1e-6 || Math.abs(peakA - 360) < 1e-6), `甲峰角应≈0/360，实际 ${peakA}`);

    assert.equal(jiaA.fitReadings.length, 8);
    assert.deepEqual(periodsWithDistinctPhases(jiaA), [4, 4], '甲每轮应有四个不同相位');
    assert.deepEqual(periodsWithDistinctPhases(yiA), [1, 1], '乙每轮只有起点一个有效相位');

    jiaA.readings.forEach((reading, index) => {
        assert.equal(reading.status, 'valid', `甲第 ${index + 1} 帧应有效`);
        approx(reading.value, [12, 10, 8, 10, 22, 20, 18, 20][index], 1e-9);
    });
    assert.equal(yiA.readings[0].status, 'valid');
    approx(yiA.readings[0].value, 15, 1e-9);
    assert.equal(yiA.readings[4].status, 'valid');
    approx(yiA.readings[4].value, 25, 1e-9);
    for (const index of [1, 2, 3, 5, 6, 7]) {
        assert.equal(yiA.readings[index].status, 'invalid', `乙 t=${resultA.frameResults[index].time} 应无效`);
        assert.equal(yiA.readings[index].reason, '缺测');
    }
    // 起点算新周期：t=4 归入第二轮；最后起点 12 及以后不收（素材中无 t=12 帧）。
    assert.equal(resultA.frameResults[3].period.index, 0);
    assert.equal(resultA.frameResults[4].period.index, 1);
    approx(resultA.frameResults[4].period.phase, 0);
    approx(resultA.frameResults[5].period.phase, 90); // t=6 → (6-4)/8 = 1/4 圈
    approx(resultA.frameResults[7].period.phase, 270); // t=10 → (10-4)/8 = 3/4 圈
    assert.equal(locatePeriod(12, [0, 4, 12]), null, '最后起点时刻不收');
    assert.equal(locatePeriod(-1, [0, 4, 12]), null, '早于首起点不收');
    assert.equal(locatePeriod(4, [0, 4, 12]).index, 1, '内起点 4 归新周期');

    // 追加一张恰好位于最后起点 t=12 的帧：保留在原片审计中，但不进入任何周期拟合。
    const withLastStart = cyclePack();
    withLastStart.frames.push({ time: 12, error: 0, frame: withLastStart.frames[0].frame });
    const resultTail = product.load(withLastStart);
    assert.equal(resultTail.frameResults.length, 9);
    assert.equal(resultTail.frameResults[8].period, null);
    assert.equal(resultTail.frameResults[8].periodLabel, '不收');
    assert.equal(resultTail.cells.find(c => c.id === '甲').fitReadings.length, 8);
    assert.equal(resultTail.cells.find(c => c.id === '甲').status, 'confirmed');

    JSON.stringify(cycleReport(resultA));

    console.log(`cycle-a | 甲=${jiaA.statusLabel} 乙=${yiA.statusLabel} | 有证比例=${percent(resultA.area.evidenceRatio)} 确认比例=${percent(resultA.area.confirmRatio)} | 签核=${resultA.area.sign ? '可签' : '不可签'}`);

    // ---------- 验收 B：相位 0 与半圈热像误差 0.5 ----------
    const resultB = product.load(cyclePack({ perturbed: true }));
    const jiaB = resultB.cells.find(cell => cell.id === '甲');
    const yiB = resultB.cells.find(cell => cell.id === '乙');

    for (const [index, expected] of [[0, .5], [1, 0], [2, .5], [3, 0], [4, .5], [5, 0], [6, .5], [7, 0]])
        approx(resultB.frameResults[index].error, expected);

    assert.equal(jiaB.status, 'evidenced', '误差变体中甲仍应有证但不能确认');
    assert.equal(jiaB.statusLabel, '有证未确认');
    assert.equal(jiaB.fit.feasible, true);
    assert.equal(jiaB.fit.bounded, true, '误差区间后系数范围仍有界');
    approx(jiaB.fit.coefficientRange.a[0], 1.5);
    approx(jiaB.fit.coefficientRange.a[1], 2.5);
    approx(Math.abs(jiaB.fit.coefficientRange.b[0]), 0);
    approx(Math.abs(jiaB.fit.coefficientRange.b[1]), 0);
    approx(jiaB.fit.amplitude.min, 1.5);
    approx(jiaB.fit.amplitude.max, 2.5);
    assert.equal(jiaB.fit.amplitudeAllPass, false, '存在 a=1.5<1.75 的相容曲线，不能全体达标');
    assert.equal(jiaB.fit.angleAllInWindow, true, '零误差的四分点把 b 钉在 0，峰角仍全在窗');
    assert.equal(jiaB.fit.passingCurveExists, true, '仍存在 a=2 的达标曲线');
    assert.equal(yiB.status, 'insufficient');
    assert.deepEqual(resultB.area.counts, { confirmed: 0, evidenced: 1, contradiction: 0, insufficient: 1 });
    approx(resultB.area.evidenceRatio, 0.5);
    approx(resultB.area.confirmRatio, 0);
    assert.equal(resultB.area.evidencePass, true);
    assert.equal(resultB.area.confirmPass, false);
    assert.equal(resultB.area.sign, false, '确认比例为 0，测区不能签');

    console.log(`cycle-b | 甲=${jiaB.statusLabel}（a∈[1.5,2.5] 振幅min=${jiaB.fit.amplitude.min.toFixed(2)}）乙=${yiB.statusLabel} | 有证比例=${percent(resultB.area.evidenceRatio)} 确认比例=${percent(resultB.area.confirmRatio)} | 签核=${resultB.area.sign ? '可签' : '不可签'}`);

    // ---------- 矛盾路径：精确读数互不兼容 ----------
    const resultC = product.load(cyclePack({ jia: [12, 10, 12, 10, 22, 20, 22, 20], title: '矛盾检查' }));
    const jiaC = resultC.cells.find(cell => cell.id === '甲');
    assert.equal(jiaC.status, 'contradiction', '无相容解应报矛盾');
    assert.equal(jiaC.fit.feasible, false);
    assert.equal(resultC.area.counts.contradiction, 1);
    assert.equal(resultC.area.sign, false);
    console.log(`cycle-c | 甲=${jiaC.statusLabel} 乙=${resultC.cells[1].statusLabel} | 签核=${resultC.area.sign ? '可签' : '不可签'}`);

    // ---------- 角窗几何：跨零、闭区间、宽度上限 ----------
    assert.equal(angleInWindow({ a: 2, b: 0 }, 350, 20), true, '0° 落在 [350,370] 跨零闭窗');
    assert.equal(angleInWindow({ a: -1, b: 0 }, 350, 20), false, '180° 不在该窗');
    assert.equal(angleInWindow({ a: 1, b: 1 }, 350, 20), false, '45° 不在该窗');
    assert.equal(angleInWindow({ a: 0, b: 1 }, 90, 180), true, '90° 为半圈窗端点（闭）');
    assert.equal(angleInWindow({ a: 0, b: -1 }, 90, 180), true, '270° 为半圈窗另一端点（闭）');
    assert.equal(angleInWindow({ a: 1, b: 0 }, 90, 180), false, '0° 不在 [90,270]');
    const windowFit = solveCell([
        { period: 0, phase: 0, y: 12, error: 0 },
        { period: 0, phase: 90, y: 10, error: 0 },
        { period: 0, phase: 180, y: 8, error: 0 },
        { period: 0, phase: 270, y: 10, error: 0 },
        { period: 1, phase: 0, y: 22, error: 0 },
        { period: 1, phase: 90, y: 20, error: 0 },
        { period: 1, phase: 180, y: 18, error: 0 },
        { period: 1, phase: 270, y: 20, error: 0 },
    ], { amplitudeThreshold: 1.75, windowStart: 350, windowWidth: 20 });
    assert.equal(windowFit.angleAllInWindow, true);
    assert.equal(windowFit.amplitudeAllPass, true);
    assert.throws(() => product.load(cyclePack({ lag: { start: 0, width: 200 } })), /迟后窗/);
    assert.throws(() => product.load(cyclePack({ starts: [0, 4, 4] })), /严格递增/);
    assert.throws(() => product.load(cyclePack({ amplitudeThreshold: 0 })), /振幅门槛/);

    console.log('cycle-window | 跨零闭窗/半圈端点/非法窗宽与起点均符合规则');

    // ---------- 视图层与同屏下载 ----------
    assert.equal(product.cycleViews.length, 3);
    for (const view of product.cycleViews) {
        const output = view.read(resultA, {});
        assert.ok(output.art?.svg || output.art?.rgba?.length, `${view.id} 缺少图像输出`);
        assert.ok(Array.isArray(output.metrics) && output.metrics.length > 0, `${view.id} 缺少指标`);
        assert.ok(Array.isArray(output.files) && output.files.length > 0, `${view.id} 缺少下载`);
    }
    const overview = product.cycleViews.find(view => view.id === 'cycle-overview').read(resultA, {});
    assert.equal(overview.tables.length, 4, '清样须分成四类表');
    assert.ok(overview.tables.map(t => t.title).join('|').includes('确认'));
    const gridView = product.cycleViews.find(view => view.id === 'cycle-grid').read(resultA, { gridId: '甲' });
    assert.equal(gridView.tables[0].rows.length, 8, '格点轮次表含全部 8 帧');
    const framesView = product.cycleViews.find(view => view.id === 'cycle-frames');
    const frameArt = framesView.read(resultA, { frameTime: '0', frameMode: 'temperature' });
    assert.ok(frameArt.art.svg.includes('<svg'), '温度原片应输出 SVG 叠加图');
    assert.equal(frameArt.files.length, 2);
    const pngFile = frameArt.files[0];
    assert.equal(pngFile.type, 'image/png');
    const png = Buffer.from(pngFile.body);
    assert.equal(png.toString('ascii', 12, 16), 'IHDR');
    assert.equal(png.toString('ascii', 37, 41), 'IDAT');
    JSON.parse(frameArt.files[1].body);
    const maskArt = framesView.read(resultA, { frameTime: '4', frameMode: 'mask' });
    assert.equal(maskArt.art.width, 6);
    assert.equal(maskArt.art.rgba.length, 6 * 2 * 4);
    const overviewJson = JSON.parse(overview.files[0].body);
    assert.equal(overviewJson.format, 'cycle-clearance');
    assert.ok(overview.files[1].body.includes('甲'));
    console.log('cycle-views | 周期清样/格点轮次/原片点查三视图与 PNG、JSON、CSV 下载齐备');

    // ---------- 原单帧工作台不回归 ----------
    const frameResult = product.load(product.sample());
    assert.equal(frameResult.kind, undefined);
    assert.equal(product.views.length, 10);
    const exportView = product.views.find(view => view.id === 'export');
    const exportOutput = exportView.read(frameResult, {});
    assert.ok(exportOutput.files.some(file => file.name === 'isotherm.png'));
    console.log('cycle-regression | 原 10 个单帧工作流与温图下载保持可用');
}

const invokedDirectly = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (invokedDirectly) {
    try {
        runCycleChecks();
        console.log('cycle | 全部周期验收通过');
    }
    catch (error) {
        console.error(error.stack || error.message);
        process.exitCode = 1;
    }
}
