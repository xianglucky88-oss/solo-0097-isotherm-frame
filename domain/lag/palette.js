// 校正温度到显示色：蓝（凉）→ 青 → 黄 → 红（热），固定显示量程可按数据自适应。
function mix(a, b, t) {
    return Math.round(a + (b - a) * t);
}

const STOPS = [
    [0, [30, 64, 175]],    // 深蓝
    [0.35, [32, 168, 186]], // 青
    [0.65, [232, 196, 72]], // 黄
    [1, [200, 48, 48]]      // 红
];

export function temperatureColor(value, min, max) {
    if (!Number.isFinite(value))
        return [24, 26, 32];
    const t = max <= min ? 0.5 : Math.min(1, Math.max(0, (value - min) / (max - min)));
    for (let i = 1; i < STOPS.length; i++) {
        if (t <= STOPS[i][0]) {
            const [p0, c0] = STOPS[i - 1], [p1, c1] = STOPS[i];
            const local = (t - p0) / (p1 - p0);
            return [mix(c0[0], c1[0], local), mix(c0[1], c1[1], local), mix(c0[2], c1[2], local)];
        }
    }
    return STOPS.at(-1)[1];
}

export const STATUS_COLOR = {
    certified: [56, 176, 110],      // 绿：有证
    'segment-first': [130, 110, 60], // 褐：段首无证
    first: [130, 110, 60],
    'prev-invalid': [160, 120, 60],
    'no-evidence': [140, 90, 160],  // 紫：无标定证据
    contradiction: [200, 60, 60],   // 红：矛盾
    uninformative: [180, 140, 50],  // 金：无信息
    invalid: [90, 96, 108],         // 灰：无效
    missing: [20, 22, 28]           // 黑：缺帧
};

export const STATUS_LABEL = {
    certified: '有证帧',
    'segment-first': '段首无证',
    first: '首帧无证',
    'prev-invalid': '前帧无效',
    'no-evidence': '无标定证据',
    contradiction: '标定矛盾',
    uninformative: '标定无信息',
    invalid: '原码无效',
    missing: '缺帧'
};

export function rgba(color, alpha = 255) {
    return `rgba(${color[0]},${color[1]},${color[2]},${alpha / 255})`;
}
