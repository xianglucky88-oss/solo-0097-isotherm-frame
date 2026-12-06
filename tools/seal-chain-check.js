import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import {
    analyzeSealChain,
    findShortestConflict,
    inspectMarkerTime,
    queryMarkerCoexistence,
    readMarkerInFrame
} from '../domain/seal-chain.js';
import {
    acceptanceAmbiguousCase,
    acceptanceConflictCase,
    acceptanceUniqueModifiedCase
} from '../domain/seal-acceptance.js';

function assertChainTimes(report, expected) {
    assert.deepEqual(report.chains.map(chain => chain.times), expected);
}

export function checkSealChainAcceptance() {
    // 验收一：第 0–5 刻，原点循环 0/1/2，三格证据域分别为 [1]、[2,3]、[4]。
    const conflictCase = acceptanceConflictCase();
    const conflictReport = analyzeSealChain(conflictCase);

    assert.equal(conflictReport.status, 'diagnostic');
    assert.equal(conflictReport.chainCount, 0);
    assert.deepEqual(conflictReport.domains.map(d => d.candidateTimes), [[1], [2, 3], [4]]);

    assert.equal(conflictReport.conflict.length, 3);
    assert.equal(conflictReport.conflict.startIndex, 0);
    assert.equal(conflictReport.conflict.endIndex, 2);
    assert.deepEqual(conflictReport.conflict.markerIndexes, [0, 1, 2]);
    assert.deepEqual(conflictReport.conflict.segmentIndexes, [0, 1]);
    assert.equal(conflictReport.conflict.kind, 'joint_chain_conflict');

    // 两条相邻边单独都有解，但共享的第二格无法同时取 2 和 3。
    assert.deepEqual(conflictReport.edgePairChecks[0].pairSolutions, [
        { beforeTime: 1, afterTime: 2, delay: 1 }
    ]);
    assert.deepEqual(conflictReport.edgePairChecks[1].pairSolutions, [
        { beforeTime: 3, afterTime: 4, delay: 1 }
    ]);

    const secondAtT2 = inspectMarkerTime(conflictReport, 1, 2);
    assert.equal(secondAtT2.record.status, 'invalid');
    assert.equal(secondAtT2.record.reason, 'masked');
    assert.deepEqual(secondAtT2.record.imageCoordinate, { x: 5, y: 0 });
    assert.match(secondAtT2.annotation, /失效/);

    const thirdAtT4 = inspectMarkerTime(conflictReport, 2, 4);
    assert.equal(thirdAtT4.record.status, 'hot');
    assert.deepEqual(thirdAtT4.record.imageCoordinate, { x: 10, y: 0 });
    assert.ok(conflictReport.timelines.flat().every(r =>
        r.status !== 'out_of_frame' && r.status !== 'missing'
    ));

    console.log('seal-chain | 验收一 | 诊断最短冲突=标记1-3（3格） | 相邻边解=[1→2], [3→4]');

    // 验收二修改版：第三格第 5 刻才热，第二格被约束唯一压到第 2 刻。
    const uniqueCase = acceptanceUniqueModifiedCase();
    const uniqueReport = analyzeSealChain(uniqueCase);

    assert.equal(uniqueReport.status, 'confirmed');
    assert.equal(uniqueReport.unique, true);
    assert.equal(uniqueReport.qualifiedDraft, true);
    assert.deepEqual(uniqueReport.chains[0].times, [1, 2, 5]);
    assert.deepEqual(uniqueReport.chains[0].delays, [1, 3]);
    assert.deepEqual(uniqueReport.possibleTimes, [[1], [2], [5]]);
    assert.deepEqual(uniqueReport.possibleDelays, [[1], [3]]);

    const chosenSecond = uniqueReport.chains[0].assignments[1];
    assert.equal(chosenSecond.transitionTime, 2);
    assert.equal(chosenSecond.basis.atTransitionTime.status, 'invalid');
    assert.equal(chosenSecond.basis.atTransitionTime.reason, 'masked');
    assert.deepEqual(chosenSecond.basis.atTransitionTime.imageCoordinate, { x: 5, y: 0 });
    assert.equal(chosenSecond.basis.latestCold.time, 1);
    assert.equal(chosenSecond.basis.latestCold.status, 'cold');
    assert.equal(chosenSecond.basis.earliestHot.time, 3);
    assert.equal(chosenSecond.basis.earliestHot.status, 'hot');
    assert.equal(uniqueReport.warnings.some(w => w.code === 'MISSING_ENDPOINT_EVIDENCE'), false);

    const uniquePoint = inspectMarkerTime(uniqueReport, 1, 2);
    assert.equal(uniquePoint.record.status, 'invalid');
    assert.match(uniquePoint.annotation, /原片失效/);

    console.log('seal-chain | 验收二 | 确定链=1,2,5 | 延迟=1,3 | M2@2 原片仍遮罩失效');

    // 验收三：第 0–6 刻，候选域经分段约束后为 M2={2,3}、M3={4,6}。
    const ambiguousCase = acceptanceAmbiguousCase();
    const ambiguousReport = analyzeSealChain(ambiguousCase);

    assert.equal(ambiguousReport.status, 'proof');
    assert.equal(ambiguousReport.chainCount, 2);
    assertChainTimes(ambiguousReport, [[1, 2, 6], [1, 3, 4]]);
    assert.deepEqual(ambiguousReport.possibleTimes, [[1], [2, 3], [4, 6]]);
    assert.deepEqual(ambiguousReport.possibleDelays, [[1, 2], [1, 4]]);

    const selectedFirst = queryMarkerCoexistence(ambiguousCase, [
        { markerIndex: 1, time: 2 },
        { markerIndex: 2, time: 6 }
    ]);
    assert.equal(selectedFirst.coexist, true);
    assert.equal(selectedFirst.chainCount, 1);
    assert.deepEqual(selectedFirst.chain.times, [1, 2, 6]);
    assert.deepEqual(selectedFirst.chain.delays, [1, 4]);

    const changedThirdToFourWithSecondTwo = queryMarkerCoexistence(ambiguousCase, [
        { markerIndex: 1, time: 2 },
        { markerIndex: 2, time: 4 }
    ]);
    assert.equal(changedThirdToFourWithSecondTwo.coexist, false);
    assert.equal(changedThirdToFourWithSecondTwo.chainCount, 0);
    assert.match(changedThirdToFourWithSecondTwo.reason, /不能在同一完整链/);

    const alternativeFour = queryMarkerCoexistence(ambiguousCase, [
        { markerIndex: 1, time: 3 },
        { markerIndex: 2, time: 4 }
    ]);
    assert.equal(alternativeFour.coexist, true);
    assert.deepEqual(alternativeFour.chain.times, [1, 3, 4]);
    assert.deepEqual(alternativeFour.chain.delays, [2, 1]);

    const thirdFourOnly = queryMarkerCoexistence(ambiguousCase, [
        { markerIndex: 2, time: 4 }
    ]);
    assert.equal(thirdFourOnly.coexist, true);
    assert.deepEqual(thirdFourOnly.chain.times, [1, 3, 4]);

    const thirdAtFour = inspectMarkerTime(ambiguousReport, 2, 4);
    assert.equal(thirdAtFour.record.status, 'invalid');
    assert.equal(thirdAtFour.record.reason, 'masked');
    assert.deepEqual(thirdAtFour.record.imageCoordinate, { x: 10, y: 0 });
    assert.match(thirdAtFour.annotation, /原片失效/);

    const thirdAtFive = inspectMarkerTime(ambiguousReport, 2, 5);
    assert.equal(thirdAtFive.record.status, 'invalid');
    assert.equal(thirdAtFive.record.reason, 'saturated');
    assert.deepEqual(thirdAtFive.record.imageCoordinate, { x: 9, y: 0 });

    const thirdAtSix = inspectMarkerTime(ambiguousReport, 2, 6);
    assert.equal(thirdAtSix.record.status, 'hot');
    assert.deepEqual(thirdAtSix.record.imageCoordinate, { x: 11, y: 0 });

    const rawCandidateFiveOnly = queryMarkerCoexistence(ambiguousCase, [
        { markerIndex: 2, time: 5 }
    ]);
    assert.equal(rawCandidateFiveOnly.coexist, false);

    console.log('seal-chain | 验收三 | 全链=[1,2,6]/[1,3,4] | 选择(2,6)→1,2,6 | 锁定(2,4)不共存 | M3@4失效');

    // 等阈算热：温度恰好等于共同热阈也判热。
    const equalThresholdFrame = {
        time: 0,
        id: 'equal-threshold',
        origin: { x: 0, y: 0 },
        width: 1,
        height: 1,
        values: [5],
        invalid: new Set(),
        calibration: { gain: 2, bias: 0, low: 0, high: 4095 }
    };
    const equalRecord = readMarkerInFrame(
        equalThresholdFrame,
        { index: 0, id: 'equal', x: 0, y: 0, coordinate: [0, 0] },
        10
    );
    assert.equal(equalRecord.status, 'hot');
    assert.equal(equalRecord.temperature, 10);

    // 出画、缺拍和冷/热端缺失提示。
    const edgeCase = {
        threshold: 50,
        clock: { start: 0, end: 2 },
        markers: [
            { id: 'A', x: 3, y: 0 },
            { id: 'B', x: 7, y: 0 }
        ],
        segments: [[1]],
        frames: [
            {
                time: 0,
                origin: { x: 0, y: 0 },
                width: 8,
                height: 1,
                values: Array(8).fill(10),
                invalid: [],
                calibration: { gain: 1, bias: 0, saturation: [0, 4095] }
            },
            {
                time: 1,
                origin: { x: 5, y: 0 },
                width: 4,
                height: 1,
                values: [10, 10, 10, 200],
                invalid: [],
                calibration: { gain: 1, bias: 0, saturation: [0, 4095] }
            }
            // t=2 没有原片，clock 仍保留槽位。
        ]
    };
    const edgeReport = analyzeSealChain(edgeCase);
    const aAtT1 = inspectMarkerTime(edgeReport, 0, 1);
    assert.equal(aAtT1.record.status, 'out_of_frame');
    assert.deepEqual(aAtT1.record.imageCoordinate, { x: -2, y: 0 });
    assert.match(aAtT1.annotation, /出画/);
    const aAtT2 = inspectMarkerTime(edgeReport, 0, 2);
    assert.equal(aAtT2.record.status, 'missing');
    assert.match(aAtT2.annotation, /缺拍/);
    assert.ok(edgeReport.reshootRequests.some(r => r.markerIndex === 0 && r.missing.includes('hot')));
    assert.ok(edgeReport.reshootRequests.some(r => r.markerIndex === 1 && r.missing.includes('hot')));

    // 原片先热后冷：单格证据矛盾本身就是最短冲突段。
    const rawContradictionCase = {
        threshold: 100,
        clock: { start: 0, end: 1 },
        markers: [
            { id: '矛盾格', x: 0, y: 0 },
            { id: '正常格', x: 1, y: 0 }
        ],
        segments: [[1]],
        frames: [
            {
                time: 0,
                origin: { x: 0, y: 0 },
                width: 2,
                height: 1,
                values: [200, 20],
                invalid: [],
                calibration: { gain: 1, bias: 0, saturation: [0, 4095] }
            },
            {
                time: 1,
                origin: { x: 0, y: 0 },
                width: 2,
                height: 1,
                values: [20, 200],
                invalid: [],
                calibration: { gain: 1, bias: 0, saturation: [0, 4095] }
            }
        ]
    };
    const rawContradictionReport = analyzeSealChain(rawContradictionCase);
    assert.equal(rawContradictionReport.status, 'diagnostic');
    assert.equal(rawContradictionReport.conflict.kind, 'raw_contradiction');
    assert.deepEqual([
        rawContradictionReport.conflict.startIndex,
        rawContradictionReport.conflict.endIndex,
        rawContradictionReport.conflict.length
    ], [0, 0, 1]);

    // 多个等长冲突段时取起始序号最靠前的一段。
    const tiePrepared = {
        markers: [{ id: 'A' }, { id: 'B' }, { id: 'C' }, { id: 'D' }],
        domains: [
            { times: [0], contradiction: false },
            { times: [1], contradiction: false },
            { times: [1], contradiction: false },
            { times: [1], contradiction: false }
        ],
        segments: [
            { set: new Set([1]) },
            { set: new Set([1]) },
            { set: new Set([1]) }
        ]
    };
    const tieConflict = findShortestConflict(tiePrepared);
    assert.deepEqual([tieConflict.startIndex, tieConflict.endIndex, tieConflict.length], [1, 2, 2]);

    const invalidCandidateQuery = queryMarkerCoexistence(ambiguousCase, [
        { markerIndex: 2, time: 0 }
    ]);
    assert.equal(invalidCandidateQuery.coexist, false);
    assert.match(invalidCandidateQuery.reason, /证据候选域不含/);

    // 输入边界校验。
    assert.throws(() => analyzeSealChain({
        threshold: 1,
        markers: Array.from({ length: 13 }, (_, i) => ({ x: i, y: 0 })),
        segments: Array.from({ length: 12 }, () => [1]),
        frames: [{ time: 0, origin: [0, 0], width: 1, height: 1, values: [0] }]
    }), /2 至 12/);
    assert.throws(() => analyzeSealChain({
        threshold: 1,
        markers: [{ x: 0, y: 0 }, { x: 0, y: 0 }],
        segments: [[1]],
        frames: []
    }), /重复/);

    console.log('seal-chain | 边界 | 等阈、出画、缺拍、补拍提示与输入校验全部通过');
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
    checkSealChainAcceptance();
}
