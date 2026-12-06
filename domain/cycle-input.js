import { finite, integer, requireThat, sequence } from './guard.js';
import { input as parseFrame } from './input.js';

// 周期质检素材（kind = 'cycle-series'，version = 1）：
// {
//   kind: 'cycle-series', version: 1,
//   starts: [0, 4, 12],                 // 递增加热起点（秒），相邻起点界定周期
//   frames: [{ time: 0, error: 0, frame: <version:1 热像素材> }, ...],
//   cells: [{ id: '甲', x, y, width, height }, ...], // 同格阵上的各格（试片）
//   lag: { start: 350, width: 20 },     // 迟后角闭窗：自 start 正向走 width 度
//   amplitudeThreshold: 1.75,           // 正振幅门槛（℃，峰与周期底温差）
//   evidenceThreshold: 0.5,              // 有证比例门槛（占测区全格数）
//   confirmThreshold: 0.5,              // 确认比例门槛
// }
export function parseCycle(raw) {
    requireThat(raw && typeof raw === 'object' && !Array.isArray(raw), '周期素材须为对象。');
    requireThat(raw.kind === 'cycle-series', '周期素材须声明 kind="cycle-series"。');
    requireThat(raw.version === 1, '仅接受 version=1 的周期素材。');

    const starts = sequence(raw.starts, 2, 64, '加热起点').map((value, index) => finite(value, -1e6, 1e6, `第 ${index + 1} 个加热起点`));
    for (let index = 1; index < starts.length; index++)
        requireThat(starts[index] > starts[index - 1], '加热起点须严格递增。');

    const lagSource = raw.lag ?? raw.window ?? {};
    const lagStart = finite(raw.lagStart ?? lagSource.start ?? 0, -3600, 3600, '迟后窗起点角');
    const lagWidth = finite(raw.lagWidth ?? lagSource.width ?? 180, 0.0001, 180, '迟后窗正向宽度');
    requireThat(lagWidth <= 180 + 1e-9, '迟后窗正向宽度最多半圈（180°）。');

    const amplitudeThreshold = finite(raw.amplitudeThreshold, 0.000001, 1e5, '振幅门槛');
    const evidenceThreshold = finite(raw.evidenceThreshold ?? .5, 0, 1, '有证比例门槛');
    const confirmThreshold = finite(raw.confirmThreshold ?? .5, 0, 1, '确认比例门槛');

    const rawCells = raw.cells ?? raw.grids;
    const cells = sequence(rawCells, 1, 64, '测区格').map((cell, index) => {
        requireThat(cell && typeof cell === 'object', `第 ${index + 1} 个格须为对象。`);
        const id = String(cell.id ?? cell.name ?? '').trim();
        requireThat(id && id.length <= 40, `第 ${index + 1} 个格名称须为 1–40 字。`);
        return {
            id,
            x: integer(cell.x ?? 0, 0, 255, `${id} 的 x`),
            y: integer(cell.y ?? 0, 0, 255, `${id} 的 y`),
            width: integer(cell.width ?? cell.w ?? 1, 1, 256, `${id} 的宽`),
            height: integer(cell.height ?? cell.h ?? 1, 1, 256, `${id} 的高`),
        };
    });
    const names = new Set();
    for (const cell of cells) {
        requireThat(!names.has(cell.id), `格名称须唯一：${cell.id}`);
        names.add(cell.id);
    }

    const frames = sequence(raw.frames, 1, 256, '带时刻热像').map((entry, index) => normalizeFrame(entry, index));
    const firstSpec = parseFrame(frames[0].image);
    for (const cell of cells) {
        requireThat(cell.x + cell.width <= firstSpec.width, `格 ${cell.id} 超出热像宽度。`);
        requireThat(cell.y + cell.height <= firstSpec.height, `格 ${cell.id} 超出热像高度。`);
    }
    const frameSpecs = frames.map((frame, index) => {
        const spec = parseFrame(frame.image);
        requireThat(spec.width === firstSpec.width && spec.height === firstSpec.height, `第 ${index + 1} 帧热像幅面须与首帧一致（同格阵）。`);
        if (index > 0)
            requireThat(frames[index - 1].time < frame.time, '热像时刻须按递增顺序排列。');
        return spec;
    });

    return {
        kind: 'cycle-series',
        version: 1,
        title: typeof raw.title === 'string' ? raw.title.slice(0, 80) : '周期相位质检',
        starts,
        lag: { start: lagStart, width: lagWidth },
        amplitudeThreshold,
        evidenceThreshold,
        confirmThreshold,
        cells,
        frames: frames.map((frame, index) => ({ ...frame, index, spec: frameSpecs[index] })),
    };
}

function normalizeFrame(entry, index) {
    const label = `第 ${index + 1} 帧热像`;
    let image;
    let time;
    let error = 0;
    if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
        if (entry.frame || entry.image || entry.data) {
            image = entry.frame ?? entry.image ?? entry.data;
            time = entry.time;
            error = entry.error ?? 0;
        }
        else if (Array.isArray(entry.values)) {
            // 允许把 time/error 直接平铺在 version=1 热像素材上。
            image = entry;
            time = entry.time;
            error = entry.error ?? 0;
        }
        else {
            throw new Error(`${label} 须包含 time 与 frame/image 热像素材。`);
        }
    }
    else {
        throw new Error(`${label} 须为对象。`);
    }
    time = finite(time, -1e6, 1e6, `${label}时刻`);
    error = finite(error, 0, 1e5, `${label}绝对温误`);
    requireThat(image && typeof image === 'object', `${label}的热像素材无效。`);
    return { time, error, image };
}
