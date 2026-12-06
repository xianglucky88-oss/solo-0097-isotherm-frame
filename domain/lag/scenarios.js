// 验收工单：单格、单位温标、先验 [0,0.8]、挡片无残留原码 1、标定对原码 5/2、容差 1。
function baseWorkOrder(frames, missing = []) {
    return {
        version: 1,
        kind: 'lag-work-order',
        width: 1,
        height: 1,
        frameCount: frames.length,
        windowLength: 2,
        gain: 1,
        bias: 0,
        upper: 10,
        lower: null,
        prior: [0, 0.8],
        saturation: [0, 65535],
        missing,
        calibration: [
            { cell: [0, 0], shutter: 1, pre: 5, post: 2, tolerance: 1 }
        ],
        frames: frames.map(value => [value]),
        regions: [{ id: '单格测区', x: 0, y: 0, width: 1, height: 1 }]
    };
}

export function acceptanceWorkOrder() {
    return baseWorkOrder([2, 4, 8, 20, 12, 10]);
}

export function missingFrameWorkOrder() {
    // 仅将第 3 帧置缺。
    return baseWorkOrder([2, 4, 8, 20, 12, 10], [3]);
}

// 矛盾标定：同一格两个有效对的可行系数区间不相交。
export function contradictionWorkOrder() {
    const order = baseWorkOrder([2, 4, 8, 20, 12, 10]);
    order.calibration = [
        // 第一对可行域 [0,0.5]；第二对要求 1+4k=4 → k=0.75，容差 0.1 给出 [0.725,0.775]。
        // 两个区间各自非空但互不相交，构成矛盾。
        { cell: [0, 0], shutter: 1, pre: 5, post: 2, tolerance: 1 },
        { cell: [0, 0], shutter: 1, pre: 5, post: 4, tolerance: 0.1 }
    ];
    return order;
}

// 无信息标定：前帧原码等于挡片原码，约束不了 k。
export function uninformativeWorkOrder() {
    const order = baseWorkOrder([2, 4, 8, 20, 12, 10]);
    order.calibration = [
        { cell: [0, 0], shutter: 1, pre: 1, post: 1, tolerance: 1 }
    ];
    return order;
}

// 多格演示工单：2×2 格阵、两个矩形测区，展示格与格之间不同的签发时刻。
export function demoWorkOrder() {
    // 每列是一格的逐帧实录原码；四格都在帧 5 前完成全系数覆盖，但节奏不同。
    const frames = [
        [2, 3, 2, 2],
        [4, 5, 4, 4],
        [8, 8, 8, 8],
        [20, 20, 14, 20],
        [12, 12, 10, 12],
        [10, 10, 9, 10]
    ];
    return {
        version: 1,
        kind: 'lag-work-order',
        width: 2,
        height: 2,
        frameCount: frames.length,
        windowLength: 2,
        gain: 1,
        bias: 0,
        upper: 10,
        lower: null,
        prior: [0, 0.8],
        saturation: [0, 65535],
        missing: [],
        calibration: [
            { cell: [0, 0], shutter: 1, pre: 5, post: 2, tolerance: 1 },
            { cell: [1, 0], shutter: 1, pre: 5, post: 2, tolerance: 1 },
            { cell: [0, 1], shutter: 1, pre: 5, post: 2, tolerance: 1 },
            { cell: [1, 1], shutter: 1, pre: 5, post: 2, tolerance: 1 }
        ],
        frames,
        regions: [
            { id: '左列测区', x: 0, y: 0, width: 1, height: 2 },
            { id: '全幅测区', x: 0, y: 0, width: 2, height: 2 }
        ]
    };
}

export const scenarios = [
    ['acceptance', '验收工单（第 5 帧放行）', acceptanceWorkOrder],
    ['missing', '第 3 帧置缺（整段不放行）', missingFrameWorkOrder],
    ['contradiction', '矛盾标定（无证）', contradictionWorkOrder],
    ['uninformative', '无信息标定（无证）', uninformativeWorkOrder],
    ['demo', '四格演示工单', demoWorkOrder]
];
