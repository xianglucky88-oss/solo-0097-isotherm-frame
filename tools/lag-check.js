import assert from 'node:assert/strict';
import { analyzeLag } from '../domain/lag/lag.js';
import { acceptanceWorkOrder, missingFrameWorkOrder, contradictionWorkOrder, uninformativeWorkOrder, demoWorkOrder } from '../domain/lag/scenarios.js';

const approx = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;

function acceptanceCase() {
    const r = analyzeLag(acceptanceWorkOrder());
    const cell = r.cells[0];
    // 标定相容系数应为 [0, 0.5]。
    assert.ok(approx(cell.evidence.feasible.lo, 0), `先验下界应保留为 0，实际 ${cell.evidence.feasible.lo}`);
    assert.ok(approx(cell.evidence.feasible.hi, 0.5), `相容上界应为 0.5，实际 ${cell.evidence.feasible.hi}`);
    assert.equal(cell.evidence.status, 'ready');

    // 首帧、第 1 帧证据状态。
    assert.equal(cell.frames[0].status, 'segment-first');
    assert.equal(cell.frames[1].status, 'certified');

    // 校正温度逐格核对（k 取端点）。
    const expected = [
        null,
        { k0: 4, k05: 6 },      // 帧1: raw4 prev2
        { k0: 8, k05: 12 },     // 帧2: raw8 prev4
        { k0: 20, k05: 32 },    // 帧3: raw20 prev8
        { k0: 12, k05: 4 },     // 帧4: raw12 prev20
        { k0: 10, k05: 8 }      // 帧5: raw10 prev12
    ];
    for (let f = 1; f <= 5; f++) {
        assert.ok(approx(cell.frames[f].temps.at(0), expected[f].k0), `帧${f} k=0 温度应为 ${expected[f].k0}`);
        assert.ok(approx(cell.frames[f].temps.at(0.5), expected[f].k05), `帧${f} k=0.5 温度应为 ${expected[f].k05}`);
    }

    // 没有任何一个两帧窗对全部系数同时合格。
    const fullRangeWindow = cell.windows.find(w => approx(w.feasible?.lo ?? -1, 0) && approx(w.feasible?.hi ?? -1, 0.5));
    assert.equal(fullRangeWindow, undefined, '不应存在覆盖整个 [0,0.5] 的单一两帧窗。');

    // 各窗可行系数区间核对。
    const byStart = Object.fromEntries(cell.windows.map(w => [w.start, w]));
    assert.ok(approx(byStart[1].feasible.lo, 0) && approx(byStart[1].feasible.hi, 1 / 3), '窗(1,2) 应为 [0,1/3]。');
    assert.equal(byStart[2].feasible, null, '窗(2,3) 应无解。');
    assert.equal(byStart[2].passes, false);
    assert.equal(byStart[3].feasible, null, '窗(3,4) 应无解（帧3 在任何 k>0 下都超上限）。');
    assert.ok(approx(byStart[4].feasible.lo, 0.2) && approx(byStart[4].feasible.hi, 0.5), '窗(4,5) 应为 [0.2,0.5]。');

    // 首次签发帧 = 5。
    assert.equal(cell.coverage.releaseFrame, 5, '单格首次签发帧应为 5。');
    assert.equal(r.regions[0].releaseFrame, 5, '测区首次签发帧应为 5。');
    assert.equal(r.regions[0].released, true);
    // 帧 4 尚未覆盖。
    assert.equal(cell.coverage.byFrame[4].covered, false);
    assert.equal(cell.coverage.byFrame[5].covered, true);
    console.log('ok | acceptance | 第 5 帧首次放行，无单一两帧窗覆盖全部系数');
}

function missingCase() {
    const r = analyzeLag(missingFrameWorkOrder());
    const cell = r.cells[0];
    assert.equal(cell.frames[3].status, 'missing');
    // 第 4 帧是缺帧后首帧，无证。
    assert.equal(cell.frames[4].status, 'segment-first');
    // 缺帧切断连续窗：只有帧 4-5 同段，但到最后也覆盖不全。
    assert.equal(cell.coverage.releaseFrame, null);
    assert.equal(r.regions[0].released, false);
    assert.equal(cell.coverage.byFrame[5].covered, false);
    // 前段窗 (1,2) 仍在，但并集缺 (0.375,0.5)。
    const finalPieces = cell.coverage.byFrame[5].pieces;
    assert.ok(finalPieces.length >= 1, '应保留前段窗覆盖的系数。');
    console.log('ok | missing | 第 4 帧无证，整段不能放行');
}

function contradictionCase() {
    const r = analyzeLag(contradictionWorkOrder());
    const cell = r.cells[0];
    assert.equal(cell.evidence.status, 'contradiction');
    assert.equal(cell.evidence.feasible, null);
    assert.ok(cell.frames.every(f => f.status !== 'certified'), '矛盾格不应出现有证帧。');
    assert.equal(r.regions[0].released, false);
    assert.ok(r.regions[0].blockers.some(b => b.reason === '标定矛盾'));
    console.log('ok | contradiction | 矛盾标定判无证');
}

function uninformativeCase() {
    const r = analyzeLag(uninformativeWorkOrder());
    const cell = r.cells[0];
    assert.equal(cell.evidence.status, 'uninformative');
    assert.equal(r.regions[0].released, false);
    assert.ok(r.regions[0].blockers.some(b => b.reason === '标定无信息'));
    console.log('ok | uninformative | 无信息标定判无证');
}

function demoCase() {
    const r = analyzeLag(demoWorkOrder());
    assert.equal(r.cells.length, 4);
    assert.equal(r.regions.length, 2);
    // 全幅测区需要 4 格全部覆盖，签发不早于任一格。
    const full = r.regions.find(region => region.region.id === '全幅测区');
    const left = r.regions.find(region => region.region.id === '左列测区');
    assert.ok(full.releaseFrame !== null, '演示工单最终应可放行。');
    assert.ok(left.releaseFrame <= full.releaseFrame, '子测区不应晚于全幅测区放行。');
    console.log(`ok | demo | 左列测区第 ${left.releaseFrame} 帧、全幅第 ${full.releaseFrame} 帧放行`);
}

acceptanceCase();
missingCase();
contradictionCase();
uninformativeCase();
demoCase();
console.log('全部热残留验收通过。');
