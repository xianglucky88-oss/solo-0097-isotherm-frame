import { finite, integer, requireThat, sequence } from '../guard.js';
import { interval } from './interval.js';

function priorRange(raw) {
    const value = raw.prior ?? [0, 0.999999999];
    const [lo, hi] = sequence(value, 2, 2, '残留系数先验');
    finite(lo, 0, 1 - 1e-9, '先验下限');
    finite(hi, 0, 1 - 1e-9, '先验上限');
    requireThat(lo <= hi, '残留系数先验须为闭区间且下限不大于上限。');
    return interval(lo, hi);
}

function parseCalibration(raw, width, height) {
    sequence(raw.calibration ?? [], 1, 1000, '标定对');
    return raw.calibration.map((pair, index) => {
        const label = `标定对 ${index + 1}`;
        requireThat(pair && typeof pair === 'object', `${label}格式无效。`);
        const cell = parseCell(pair.cell, width, height, label);
        const shutter = finite(pair.shutter, -1e9, 1e9, `${label}挡片无残留原码`);
        const pre = finite(pair.pre, -1e9, 1e9, `${label}合挡前末帧原码`);
        const post = finite(pair.post, -1e9, 1e9, `${label}首帧实录原码`);
        const tolerance = finite(pair.tolerance, 0, 1e9, `${label}绝对误差`);
        return { cell, shutter, pre, post, tolerance, informative: pre !== shutter };
    });
}

function parseCell(value, width, height, label) {
    const [x, y] = sequence(value, 2, 2, `${label}探测格`);
    return { x: integer(x, 0, width - 1, `${label} x`), y: integer(y, 0, width - 1, `${label} y`) };
}

export function lagInput(raw) {
    requireThat(raw && (raw.version === 1 || raw.kind === 'lag-work-order'), '仅接受 version=1 的连拍工单。');
    const width = integer(raw.width, 1, 64, '格阵列宽');
    const height = integer(raw.height, 1, 64, '格阵列高');
    const frameCount = integer(raw.frameCount, 2, 10000, '帧数');
    const windowLength = integer(raw.windowLength, 1, frameCount, '工单长度');
    const gain = finite(raw.gain, 1e-9, 1e6, '温标增益');
    const bias = finite(raw.bias, -1e6, 1e6, '温标截距');
    const upper = raw.upper === null ? null : finite(raw.upper, -1e6, 1e6, '温度上限');
    const lower = raw.lower === null || raw.lower === undefined ? null : finite(raw.lower, -1e6, 1e6, '温度下界');
    requireThat(upper === null || lower === null || lower <= upper, '温度下界不得高于上限。');
    const prior = priorRange(raw);
    const calibration = parseCalibration(raw, width, height);

    const missing = new Set(sequence(raw.missing ?? [], 0, frameCount, '缺帧').map(frame =>
        integer(frame, 0, frameCount - 1, '缺帧号')));

    // 生产原码：按帧组织，每帧为行优先的格阵列；null 或落在量程外即该格该帧无效。
    const satLow = integer(raw.saturation?.[0] ?? 0, -1e9, 1e9, '量程下限');
    const satHigh = integer(raw.saturation?.[1] ?? 65535, satLow + 1, 1e9, '量程上限');
    const frames = sequence(raw.frames, frameCount, frameCount, '生产帧').map((frame, f) => {
        const cells = sequence(frame, width * height, width * height, `第 ${f} 帧原码`).map(v =>
            v === null ? null : finite(v, -1e9, 1e9, `第 ${f} 帧原码`));
        return cells;
    });

    const regions = sequence(raw.regions ?? [], 1, 32, '矩形测区').map((region, index) => {
        const label = `测区 ${index + 1}`;
        requireThat(region.id === undefined || (typeof region.id === 'string' && region.id.trim()), `${label}名称无效。`);
        const x = integer(region.x, 0, width - 1, `${label} x`);
        const y = integer(region.y, 0, height - 1, `${label} y`);
        const rw = integer(region.width, 1, width - x, `${label}宽`);
        const rh = integer(region.height, 1, height - y, `${label}高`);
        return { id: region.id ?? `R${index + 1}`, x, y, width: rw, height: rh };
    });

    return { width, height, frameCount, windowLength, gain, bias, upper, lower, prior, calibration, missing, frames, satLow, satHigh, regions };
}

export function isValidCode(spec, cellIndex, frame) {
    if (spec.missing.has(frame))
        return false;
    const value = spec.frames[frame][cellIndex];
    return value !== null && value >= spec.satLow && value <= spec.satHigh;
}
