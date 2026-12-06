// 题目给出的三组验收原片构造器。数据刻意使用小尺寸合成原片，以便把
// 封口坐标、片内原点、遮罩/量程失效和冷热判读全部走到。

export const ACCEPTANCE_THRESHOLD = 100;
export const COOL_RAW = 20;
export const HOT_RAW = 200;
export const FRAME_WIDTH = 12;
export const FRAME_HEIGHT = 1;

export const ACCEPTANCE_MARKERS = [
    { id: '标记1-封口x3', x: 3, y: 0 },
    { id: '标记2-封口x7', x: 7, y: 0 },
    { id: '标记3-封口x11', x: 11, y: 0 }
];

const ORIGINS_T0_T5 = [0, 1, 2, 0, 1, 2];
const ORIGINS_T0_T6 = [0, 1, 2, 0, 1, 2, 0];

function makeFrame(time, originX, markerStates) {
    const values = Array.from({ length: FRAME_WIDTH * FRAME_HEIGHT }, () => COOL_RAW);
    const invalid = [];

    for (const [markerIndexText, state] of Object.entries(markerStates)) {
        const markerIndex = Number(markerIndexText);
        const marker = ACCEPTANCE_MARKERS[markerIndex];
        const localX = marker.x - originX;
        const localY = marker.y - 0;
        const index = localY * FRAME_WIDTH + localX;

        if (state === 'hot') {
            values[index] = HOT_RAW;
        } else if (state === 'cool') {
            values[index] = COOL_RAW;
        } else if (state === 'masked') {
            values[index] = COOL_RAW;
            invalid.push([localX, localY]);
        } else if (state === 'saturated') {
            // 量程为 [0, 4095]，按既有判读端点即量程外失效。
            values[index] = 4095;
        } else if (state === 'missing_raw') {
            values[index] = null;
        } else {
            throw new Error(`未知验收像素状态：${state}`);
        }
    }

    return {
        id: `acceptance-frame-t${time}`,
        time,
        origin: { x: originX, y: 0 },
        width: FRAME_WIDTH,
        height: FRAME_HEIGHT,
        values,
        invalid,
        calibration: { gain: 1, bias: 0, saturation: [0, 4095] }
    };
}

function firstTwoMarkerState(time) {
    return {
        0: time >= 1 ? 'hot' : 'cool',
        1: time === 2 ? 'masked' : time >= 3 ? 'hot' : 'cool'
    };
}

// 验收一：t=0..5；第三格第 4 刻起热；两段允许延迟均为 {1,3}。
// 相邻对各自有解，但同一标记 2 不能同时满足两条边，最短冲突为三格整链。
export function acceptanceConflictCase() {
    const thirdHotTime = 4;
    const frames = ORIGINS_T0_T5.map((originX, time) => {
        const states = {
            ...firstTwoMarkerState(time),
            2: time >= thirdHotTime ? 'hot' : 'cool'
        };
        return makeFrame(time, originX, states);
    });

    return {
        id: 'acceptance-a-three-marker-conflict',
        title: '第0至5刻：相邻对可过，整链三格最短冲突',
        threshold: ACCEPTANCE_THRESHOLD,
        clock: { start: 0, end: 5 },
        markers: ACCEPTANCE_MARKERS.map(m => ({ ...m })),
        segments: [[1, 3], [1, 3]],
        frames
    };
}

// 验收二的修改版：只把第三格改成第 5 刻才热。
// 分段约束把第二格唯一压到第 2 刻；其 t=2 原片仍为遮罩失效。
export function acceptanceUniqueModifiedCase() {
    const thirdHotTime = 5;
    const frames = ORIGINS_T0_T5.map((originX, time) => {
        const states = {
            ...firstTwoMarkerState(time),
            2: time >= thirdHotTime ? 'hot' : 'cool'
        };
        return makeFrame(time, originX, states);
    });

    return {
        id: 'acceptance-b-unique-1-2-5',
        title: '第三格第5刻才热：唯一链 1、2、5，延迟 1、3',
        threshold: ACCEPTANCE_THRESHOLD,
        clock: { start: 0, end: 5 },
        markers: ACCEPTANCE_MARKERS.map(m => ({ ...m })),
        segments: [[1, 3], [1, 3]],
        frames
    };
}

// 验收三：t=0..6；第三格 t<=3 冷，t=4 遮罩失效，t=5 量程失效，t=6 热。
// 首段允许 {1,2}，末段允许 {1,4}。全局有两条链：
// [1,2,6]/[1,4] 与 [1,3,4]/[2,1]。脚本选择 (M2=2,M3=6) 应得 [1,2,6]；
// 保持 M2=2 而把 M3 改选 4 不能共存；(M2=3,M3=4) 可成链且 t=4 仍失效。
export function acceptanceAmbiguousCase() {
    const frames = ORIGINS_T0_T6.map((originX, time) => {
        let thirdState;
        if (time <= 3) thirdState = 'cool';
        else if (time === 4) thirdState = 'masked';
        else if (time === 5) thirdState = 'saturated';
        else thirdState = 'hot';

        return makeFrame(time, originX, {
            ...firstTwoMarkerState(time),
            2: thirdState
        });
    });

    return {
        id: 'acceptance-c-two-joint-chains',
        title: '第0至6刻：候选域 2/3 与 4/6，选择 2、6 得 1、2、6',
        threshold: ACCEPTANCE_THRESHOLD,
        clock: { start: 0, end: 6 },
        markers: ACCEPTANCE_MARKERS.map(m => ({ ...m })),
        segments: [[1, 2], [1, 4]],
        frames
    };
}

export function acceptanceCases() {
    return [
        acceptanceConflictCase(),
        acceptanceUniqueModifiedCase(),
        acceptanceAmbiguousCase()
    ];
}
