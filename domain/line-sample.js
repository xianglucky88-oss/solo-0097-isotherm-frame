function rowSamples(columns, hot = {}) {
    return Array.from({ length: columns }, (_, x) => {
        if (Object.prototype.hasOwnProperty.call(hot, x))
            return hot[x];
        return Math.round(600 + 3 * Math.sin(x * 1.3));
    });
}

function reference(id, exposureId) {
    return {
        id,
        exposureId,
        raw: 720,
        temperatureRange: [27, 30]
    };
}

export function lineSample() {
    const columns = 10;
    return {
        kind: 'round-trip-line-scan-signoff',
        version: 1,
        workOrder: {
            id: 'WO-LINE-20261208-097',
            minHotCells: 5,
            threshold: 30,
            gainRange: [0.04, 0.06],
            biasRange: [-10, 0],
            saturation: [0, 4095]
        },
        material: {
            columns,
            rows: 6,
            rowBounds: [0, 100, 200, 300, 400, 500, 600]
        },
        region: { id: '材料矩形测区', x: 2, y: 1, width: 6, height: 4 },
        scales: [
            { id: 'SCALE-A', name: '摄氏标定 A', gain: 0.05, bias: -7, threshold: 30, temperatureRange: [-50, 200] },
            { id: 'SCALE-B', name: '宽温标定 B', gain: 0.045, bias: -5, threshold: 30, temperatureRange: [-50, 200] }
        ],
        referenceRows: [
            { row: 1, temperatureRange: [24, 27] }
        ],
        references: [
            reference('REF-P1-Y2', 'E-P1-Y2'),
            reference('REF-P1-Y3', 'E-P1-Y3'),
            reference('REF-P1-Y4', 'E-P1-Y4'),
            reference('REF-P1-Y2-DUP', 'E-P1-Y2-DUP'),
            reference('REF-P2-Y4', 'E-P2-Y4'),
            reference('REF-P2-Y3', 'E-P2-Y3'),
            reference('REF-P2-Y2', 'E-P2-Y2')
        ],
        passes: [
            { id: 'P1', order: 1, index: 1, direction: 1, gain: 0.05, bias: -7 },
            { id: 'P2', order: 2, index: 2, direction: -1, gain: 0.05, bias: -7 }
        ],
        exposures: [
            {
                id: 'E-P1-Y1', order: 10, passId: 'P1', sequence: 1,
                encoderStart: 110, encoderEnd: 190,
                samples: rowSamples(columns)
            },
            {
                id: 'E-P1-Y2', order: 11, passId: 'P1', sequence: 2,
                encoderStart: 210, encoderEnd: 290,
                samples: rowSamples(columns, { 3: 900, 4: 900 })
            },
            {
                id: 'E-P1-Y3', order: 12, passId: 'P1', sequence: 3,
                encoderStart: 310, encoderEnd: 390,
                samples: rowSamples(columns, { 3: 900, 4: 920, 5: 900, 7: 4095 })
            },
            {
                id: 'E-P1-Y4', order: 13, passId: 'P1', sequence: 4,
                encoderStart: 410, encoderEnd: 490,
                samples: rowSamples(columns, { 2: null, 4: 900, 5: 900 })
            },
            {
                id: 'E-P1-CROSS', order: 14, passId: 'P1', sequence: 5,
                encoderStart: 190, encoderEnd: 310,
                samples: rowSamples(columns, { 3: 900, 4: 900 })
            },
            {
                id: 'E-P1-Y2-DUP', order: 15, passId: 'P1', sequence: 6,
                encoderStart: 205, encoderEnd: 295,
                samples: rowSamples(columns, { 3: 900, 4: 900 })
            },
            {
                id: 'E-P2-Y4', order: 20, passId: 'P2', sequence: 1,
                encoderStart: 410, encoderEnd: 490,
                samples: rowSamples(columns, { 4: 900, 5: 900 })
            },
            {
                id: 'E-P2-Y3', order: 21, passId: 'P2', sequence: 2,
                encoderStart: 310, encoderEnd: 390,
                samples: rowSamples(columns, { 3: 900, 4: 920, 5: 900 })
            },
            {
                id: 'E-P2-Y2', order: 22, passId: 'P2', sequence: 3,
                encoderStart: 210, encoderEnd: 290,
                samples: rowSamples(columns, { 3: 900, 4: 900 })
            },
            {
                id: 'E-P2-Y1', order: 23, passId: 'P2', sequence: 4,
                encoderStart: 110, encoderEnd: 190,
                samples: rowSamples(columns)
            }
        ]
    };
}
