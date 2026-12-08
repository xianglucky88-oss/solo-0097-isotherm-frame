import assert from 'node:assert/strict';
import { lineSample } from '../domain/line-sample.js';
import { readLineSignoff, lineSignoffSvg, lineSignoffFiles, toCsv } from '../domain/line-signoff.js';

function minimalInput(overrides = {}) {
    return {
        kind: 'round-trip-line-scan-signoff',
        version: 1,
        workOrder: {
            id: 'WO-TEST',
            minHotCells: 1,
            threshold: 10,
            gainRange: [0.5, 2],
            biasRange: [-2, 2],
            saturation: [0, 4095]
        },
        material: { columns: 2, rows: 2, rowBounds: [0, 100, 200] },
        region: { x: 0, y: 0, width: 2, height: 2 },
        scales: [{ id: 'S1', gain: 1, bias: 0, threshold: 10 }],
        references: [
            { id: 'R-E0', exposureId: 'E0', raw: 5, temperatureRange: [4, 6] },
            { id: 'R-E1', exposureId: 'E1', raw: 5, temperatureRange: [4, 6] }
        ],
        passes: [{ id: 'P1', order: 1, index: 1, direction: 1, gain: 1, bias: 0 }],
        exposures: [
            { id: 'E0', order: 0, passId: 'P1', sequence: 1, encoderStart: 10, encoderEnd: 90, samples: [20, 20] },
            { id: 'E1', order: 1, passId: 'P1', sequence: 2, encoderStart: 110, encoderEnd: 190, samples: [1, 1] }
        ],
        ...overrides
    };
}

export function checkLineSignoff() {
    const sampleResult = readLineSignoff(lineSample());
    assert.equal(sampleResult.status, 'signed');
    assert.equal(sampleResult.signedHotSheet.cellCount, 7);
    assert.deepEqual(sampleResult.selectedExposureIds, ['E-P1-Y2', 'E-P1-Y3', 'E-P1-Y4']);
    assert.deepEqual(sampleResult.compatibleScaleIds, ['SCALE-A', 'SCALE-B']);
    assert.equal(sampleResult.hotSheets.find(sheet => sheet.isSigned).id, 'HS-001');
    assert.ok(sampleResult.rejectionRecords.some(item => item.id === 'E-P1-CROSS'));
    assert.ok(sampleResult.selectedExposures.every(exposure => exposure.passId === 'P1'));
    assert.equal(new Set(sampleResult.selectedExposures.map(exposure => exposure.row)).size, sampleResult.selectedExposures.length);
    const svg = lineSignoffSvg(sampleResult);
    assert.ok(svg.svg.includes('往返线扫材料格签样图'));
    const files = lineSignoffFiles(sampleResult);
    assert.ok(files.some(file => file.name.endsWith('.json')));
    assert.ok(files.some(file => file.name.includes('exposures-') && file.name.endsWith('.csv')));
    assert.ok(files.some(file => file.name.includes('scales-') && file.name.endsWith('.csv')));
    assert.ok(files.some(file => file.name.includes('hot-sheets-') && file.name.endsWith('.csv')));
    assert.ok(toCsv([{ a: 'x,y', b: 'q"p' }], ['a', 'b']).includes('"x,y"'));
    console.log('line-signoff/sample | 中签格数=7 | 所选曝光=3 | 相容温标=2 | 热片记录=' + sampleResult.hotSheets.length);

    const boundary = readLineSignoff(minimalInput({
        material: { columns: 2, rows: 2, rowBounds: [0, 10, 20] },
        exposures: [
            { id: 'E0', order: 0, passId: 'P1', sequence: 1, encoderStart: 0, encoderEnd: 10, samples: [20, 20] },
            { id: 'E1', order: 1, passId: 'P1', sequence: 2, encoderStart: 10, encoderEnd: 20, samples: [20, 20] },
            { id: 'EBAD', order: 2, passId: 'P1', sequence: 3, encoderStart: 9, encoderEnd: 11, samples: [20, 20] }
        ]
    }));
    const e0 = boundary.exposures.find(exposure => exposure.id === 'E0');
    const e1 = boundary.exposures.find(exposure => exposure.id === 'E1');
    const ebad = boundary.exposures.find(exposure => exposure.id === 'EBAD');
    assert.equal(e0.row, 0);
    assert.equal(e1.row, 1);
    assert.equal(ebad.eligible, false);
    assert.ok(ebad.reasons.join('；').includes('半开区间'));
    assert.equal(boundary.status, 'signed');
    console.log('line-signoff/boundary | 半开端点 accepted | 跨行使曝光 excluded');

    const gapInput = minimalInput({
        region: { x: 0, y: 0, width: 2, height: 3 },
        material: { columns: 2, rows: 3, rowBounds: [0, 100, 200, 300] },
        references: [
            { id: 'R-E0', exposureId: 'E0', raw: 5, temperatureRange: [4, 6] },
            { id: 'R-E2', exposureId: 'E2', raw: 5, temperatureRange: [4, 6] }
        ],
        exposures: [
            { id: 'E0', order: 0, passId: 'P1', sequence: 1, encoderStart: 10, encoderEnd: 90, samples: [20, 20] },
            { id: 'E2', order: 2, passId: 'P1', sequence: 2, encoderStart: 210, encoderEnd: 290, samples: [20, 20] }
        ]
    });
    const gap = readLineSignoff(gapInput);
    assert.equal(gap.status, 'signed');
    for (const sheet of gap.hotSheets) {
        const rows = sheet.occupiedRows;
        for (let i = 1; i < rows.length; i++)
            assert.equal(rows[i], rows[i - 1] + 1, '四邻热片不得跨越缺行');
        assert.ok(!rows.includes(1));
    }
    assert.ok(gap.hotSheets.some(sheet => sheet.cellCount === 2 && sheet.occupiedRows.join(',') === '0'));
    assert.ok(gap.hotSheets.some(sheet => sheet.cellCount === 2 && sheet.occupiedRows.join(',') === '2'));
    console.log('line-signoff/gap | 缺行不跨接 | 分离热片=2');

    const invalidInput = minimalInput({
        material: { columns: 3, rows: 1, rowBounds: [0, 100] },
        region: { x: 0, y: 0, width: 3, height: 1 },
        references: [{ id: 'R-E0', exposureId: 'E0', raw: 5, temperatureRange: [4, 6] }],
        exposures: [
            { id: 'E0', order: 0, passId: 'P1', sequence: 1, encoderStart: 10, encoderEnd: 90, samples: [20, null, 20] }
        ]
    });
    const invalid = readLineSignoff(invalidInput);
    assert.equal(invalid.status, 'signed');
    assert.equal(invalid.hotSheets.filter(sheet => sheet.meetsMinimum).length, 2);
    assert.deepEqual(invalid.signedHotSheet.cellList, [0, 0]);
    console.log('line-signoff/invalid | 缺测像素不黏连 | 热片数=2');

    const scalesInput = minimalInput({
        workOrder: { id: 'WO-SCALE', minHotCells: 1, threshold: 10, gainRange: [0.5, 3], biasRange: [-2, 2], saturation: [0, 4095] },
        material: { columns: 1, rows: 1, rowBounds: [0, 100] },
        region: { x: 0, y: 0, width: 1, height: 1 },
        scales: [
            { id: 'A', gain: 1, bias: 0, threshold: 10 },
            { id: 'B', gain: 1, bias: 0, threshold: 15 },
            { id: 'C', gain: 2, bias: 0, threshold: 10 }
        ],
        references: [{ id: 'R1', exposureId: 'E0', raw: 10, temperatureRange: [9, 11] }],
        exposures: [
            { id: 'E0', order: 0, passId: 'P1', sequence: 1, encoderStart: 10, encoderEnd: 90, samples: [20] }
        ]
    });
    const scalesResult = readLineSignoff(scalesInput);
    assert.equal(scalesResult.status, 'signed');
    assert.deepEqual(scalesResult.compatibleScaleIds, ['A', 'B']);
    assert.equal(scalesResult.signedHotSheet.cellCount, 1);
    console.log('line-signoff/scales | 参考筛温标 | 全部相容温标过阈');

    const borrowedInput = minimalInput({
        material: { columns: 2, rows: 2, rowBounds: [0, 100, 200] },
        region: { x: 0, y: 0, width: 2, height: 2 },
        scales: [{ id: 'S1', gain: 1, bias: 0, threshold: 10 }],
        references: [
            { id: 'R-HOT', targetExposureId: 'EH', sourceExposureId: 'ER', raw: 5, temperatureRange: [4, 6] }
        ],
        passes: [{ id: 'P1', order: 1, index: 1, direction: 1, gain: 1, bias: 0 }],
        exposures: [
            { id: 'EH', order: 0, passId: 'P1', sequence: 1, encoderStart: 10, encoderEnd: 90, samples: [20, 20] },
            { id: 'ER', order: 1, passId: 'P1', sequence: 2, encoderStart: 110, encoderEnd: 190, samples: [5, 5], referenceTemperatureRange: [4, 6] }
        ]
    });
    const borrowed = readLineSignoff(borrowedInput);
    assert.equal(borrowed.status, 'signed');
    assert.deepEqual(borrowed.selectedExposureIds, ['EH', 'ER']);
    assert.equal(borrowed.signedHotSheet.cellCount, 2);
    console.log('line-signoff/reference | 非热参考行必须在所选曝光内');

    const tieOrderInput = {
        kind: 'round-trip-line-scan-signoff',
        version: 1,
        workOrder: { id: 'WO-TIE', minHotCells: 1, threshold: 10, gainRange: [0.5, 2], biasRange: [-2, 2], saturation: [0, 4095] },
        material: { columns: 1, rows: 1, rowBounds: [0, 100] },
        region: { x: 0, y: 0, width: 1, height: 1 },
        scales: [{ id: 'S1', gain: 1, bias: 0, threshold: 10 }],
        references: [
            { id: 'R-A', exposureId: 'EA', raw: 5, temperatureRange: [4, 6] },
            { id: 'R-B', exposureId: 'EB', raw: 5, temperatureRange: [4, 6] }
        ],
        passes: [{ id: 'P1', order: 1, index: 1, direction: 1, gain: 1, bias: 0 }],
        exposures: [
            { id: 'EA', order: 5, passId: 'P1', sequence: 1, encoderStart: 10, encoderEnd: 90, samples: [20] },
            { id: 'EB', order: 2, passId: 'P1', sequence: 2, encoderStart: 10, encoderEnd: 90, samples: [20] }
        ]
    };
    const tieOrder = readLineSignoff(tieOrderInput);
    assert.equal(tieOrder.status, 'signed');
    assert.deepEqual(tieOrder.selectedExposureIds, ['EB']);
    assert.deepEqual(tieOrder.signedHotSheet.tieKeys.rowExposureOrders, [2]);
    console.log('line-signoff/tie-order | 同行同格时曝光原序在先');

    const noReferenceInput = minimalInput({
        references: [],
        exposures: [
            { id: 'E0', order: 0, passId: 'P1', sequence: 1, encoderStart: 10, encoderEnd: 90, samples: [20, 20] },
            { id: 'E1', order: 1, passId: 'P1', sequence: 2, encoderStart: 110, encoderEnd: 190, samples: [20, 20] }
        ]
    });
    const noReference = readLineSignoff(noReferenceInput);
    assert.equal(noReference.status, 'no-signoff');
    assert.equal(noReference.signedHotSheet, null);
    console.log('line-signoff/reference | 无有效参考时不签样');

    console.log('line-signoff checks passed');
}

if (import.meta.url === `file://${process.argv[1]}`)
    checkLineSignoff();
