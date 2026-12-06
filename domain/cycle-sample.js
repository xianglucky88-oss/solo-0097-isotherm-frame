// 任务验收素材：起点 0、4、12 秒（界定 4s 与 8s 两个变长周期），
// 带时刻热像时刻 0、1、2、3、4、6、8、10 秒。测区含甲、乙两格。
// 甲两轮温度依次为 12、10、8、10 与 22、20、18、20（无误差时精确落在
// B1=10/B2=20、共用 (a,b)=(2,0) 的周期曲线上，峰角 0°）。
// 乙只在每轮起点（t=0、t=4）有有效读数，其余帧格内像素为缺测。
// 迟后角窗自 350° 正向走 20°（跨零，含 0°），振幅门槛 1.75，
// 有证与确认比例门槛均为一半；测区两格。

export const CYCLE_ACCEPTANCE = Object.freeze({
    starts: [0, 4, 12],
    times: [0, 1, 2, 3, 4, 6, 8, 10],
    jia: [12, 10, 8, 10, 22, 20, 18, 20],
    yiStartTemperatures: [15, 25],
    lag: { start: 350, width: 20 },
    amplitudeThreshold: 1.75,
    evidenceThreshold: 0.5,
    confirmThreshold: 0.5,
    gain: 0.05,
    bias: -7,
    width: 6,
    height: 2,
    jiaPixel: { x: 0, y: 0 },
    yiPixel: { x: 5, y: 1 },
    // 变体 B：两轮相位 0（t=0、t=4）与半圈（t=2、t=8）的热像温误放到 0.5。
    perturbedErrorTimes: [0, 2, 4, 8],
});

export function rawTemperatureCode(temperature, gain = CYCLE_ACCEPTANCE.gain, bias = CYCLE_ACCEPTANCE.bias) {
    return Math.round((temperature - bias) / gain);
}

function makeFrame({ time, jiaTemperature, yiValid, yiTemperature }) {
    const { width, height, gain, bias } = CYCLE_ACCEPTANCE;
    const values = Array.from({ length: width * height }, () => 500); // 中性底码 → 18℃
    const jiaIndex = CYCLE_ACCEPTANCE.jiaPixel.y * width + CYCLE_ACCEPTANCE.jiaPixel.x;
    const yiIndex = CYCLE_ACCEPTANCE.yiPixel.y * width + CYCLE_ACCEPTANCE.yiPixel.x;
    values[jiaIndex] = rawTemperatureCode(jiaTemperature, gain, bias);
    if (yiValid)
        values[yiIndex] = rawTemperatureCode(yiTemperature, gain, bias);
    else
        values[yiIndex] = null; // 乙在非起点帧缺测 → 无效读数
    return {
        version: 1,
        width,
        height,
        values,
        invalid: [],
        gain,
        bias,
        saturation: [0, 4095],
        palette: [5, 30],
        threshold: 32,
        comparison: 35,
        minCoverage: 0.8,
        regions: [
            { id: '甲', x: CYCLE_ACCEPTANCE.jiaPixel.x, y: CYCLE_ACCEPTANCE.jiaPixel.y, width: 1, height: 1 },
            { id: '乙', x: CYCLE_ACCEPTANCE.yiPixel.x, y: CYCLE_ACCEPTANCE.yiPixel.y, width: 1, height: 1 },
        ],
    };
}

// options.perturbed=true 对应误差变体；options.jia 可替换甲的序列用于矛盾等边界检查。
export function cyclePack(options = {}) {
    const {
        perturbed = false,
        jia = CYCLE_ACCEPTANCE.jia,
        yiStart = CYCLE_ACCEPTANCE.yiStartTemperatures,
        title,
        errorsByTime = null,
        starts = CYCLE_ACCEPTANCE.starts,
        lag = CYCLE_ACCEPTANCE.lag,
        amplitudeThreshold = CYCLE_ACCEPTANCE.amplitudeThreshold,
        evidenceThreshold = CYCLE_ACCEPTANCE.evidenceThreshold,
        confirmThreshold = CYCLE_ACCEPTANCE.confirmThreshold,
    } = options;
    const errorTimes = new Set(errorsByTime ?? (perturbed ? CYCLE_ACCEPTANCE.perturbedErrorTimes : []));
    const frames = CYCLE_ACCEPTANCE.times.map((time, index) => {
        const yiStartIndex = time === 0 ? 0 : time === 4 ? 1 : -1;
        return {
            time,
            error: errorTimes.has(time) ? 0.5 : 0,
            frame: makeFrame({
                time,
                jiaTemperature: jia[index],
                yiValid: yiStartIndex >= 0,
                yiTemperature: yiStart[yiStartIndex],
            }),
        };
    });
    return {
        kind: 'cycle-series',
        version: 1,
        title: title ?? (perturbed ? '周期验收 B · 相位0/半圈温误0.5' : '周期验收 A · 无误差'),
        starts: [...starts],
        frames,
        cells: [
            { id: '甲', x: CYCLE_ACCEPTANCE.jiaPixel.x, y: CYCLE_ACCEPTANCE.jiaPixel.y, width: 1, height: 1 },
            { id: '乙', x: CYCLE_ACCEPTANCE.yiPixel.x, y: CYCLE_ACCEPTANCE.yiPixel.y, width: 1, height: 1 },
        ],
        lag: { ...lag },
        amplitudeThreshold,
        evidenceThreshold,
        confirmThreshold,
    };
}

export function cycleSample(variant = 'A') {
    return cyclePack({ perturbed: variant === 'B' });
}

export const cycleAcceptanceCases = [
    { id: 'A', name: '无误差基线：甲确认、乙无证、测区可签', source: cyclePack() },
    { id: 'B', name: '相位0/半圈温误0.5：甲有证未确认、测区不可签', source: cyclePack({ perturbed: true }) },
];
