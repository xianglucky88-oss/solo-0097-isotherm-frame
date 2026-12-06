import { temperatureColor, STATUS_COLOR, STATUS_LABEL, rgba } from '../../domain/lag/palette.js';
import { png } from '../../domain/png.js';

const PAD = 18;
const CELL = 84;
const ROW_H = 108;
const HEADER_H = 64;
const LEGEND_H = 70;

function tempRange(result) {
    let min = Infinity, max = -Infinity;
    for (const cell of result.cells)
        for (const f of cell.frames)
            if (f.temps) {
                min = Math.min(min, f.temps.lo, f.temps.hi);
                max = Math.max(max, f.temps.lo, f.temps.hi);
            }
    if (!Number.isFinite(min))
        return { min: 0, max: 1 };
    if (min === max)
        return { min: min - 1, max: max + 1 };
    return { min, max };
}

function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
}

// 把整个连拍放行台画到给定 canvas 上下文；proofMode: 'thermal' | 'status'。
// selection 用于高亮当前点查的格。
export function paintDashboard(ctx, result, { proofMode = 'thermal', selected = null, frame = null } = {}) {
    const { spec } = result;
    const range = tempRange(result);
    const width = PAD * 2 + spec.frameCount * CELL;
    const height = HEADER_H + spec.height * ROW_H * spec.width + LEGEND_H + 40;
    ctx.canvas.width = width;
    ctx.canvas.height = height;
    ctx.fillStyle = '#15171d';
    ctx.fillRect(0, 0, width, height);

    ctx.fillStyle = '#e8eaf0';
    ctx.font = 'bold 22px sans-serif';
    ctx.fillText('连拍残留校正 · 签发台', PAD, 34);
    ctx.font = '14px sans-serif';
    ctx.fillStyle = '#9aa2b2';
    const limitText = `温标 T=${spec.gain}×原码+${spec.bias}　上限 ${spec.upper ?? '无'} ℃　工单长度 ${spec.windowLength} 帧　先验 k∈[${spec.prior.lo},${spec.prior.hi}]`;
    ctx.fillText(limitText, PAD, 56);

    // 帧号表头。
    ctx.font = '13px sans-serif';
    for (let f = 0; f < spec.frameCount; f++) {
        const x = PAD + f * CELL;
        ctx.fillStyle = spec.missing.has(f) ? '#7a5a5a' : '#c7ccd6';
        ctx.fillText(`帧${f}${spec.missing.has(f) ? '（缺）' : ''}`, x + 8, HEADER_H - 14);
    }

    let row = 0;
    for (const cell of result.cells) {
        const y0 = HEADER_H + row * ROW_H;
        const isSel = selected && selected.x === cell.x && selected.y === cell.y;
        if (isSel) {
            ctx.fillStyle = 'rgba(255,255,255,0.06)';
            roundRect(ctx, PAD - 8, y0 - 8, spec.frameCount * CELL + 16, ROW_H - 6, 10);
            ctx.fill();
        }
        ctx.fillStyle = '#aab2c0';
        ctx.font = 'bold 13px sans-serif';
        ctx.fillText(`格(${cell.x},${cell.y})`, PAD, y0 + 12);
        ctx.font = '11px sans-serif';
        ctx.fillStyle = cell.evidence?.status === 'ready' ? '#6fd0a0' : '#e08a8a';
        const ev = cell.evidence;
        ctx.fillText(ev
            ? ev.status === 'ready'
                ? `相容 k∈[${ev.feasible.lo.toFixed(3)},${ev.feasible.hi.toFixed(3)}]`
                : STATUS_LABEL[ev.status]
            : '无标定证据', PAD + 70, y0 + 12);

        for (let f = 0; f < spec.frameCount; f++) {
            const x = PAD + f * CELL;
            const info = cell.frames[f];
            const box = 58;
            let color;
            if (proofMode === 'thermal' && info.temps)
                color = temperatureColor(info.temps.hi, range.min, range.max);
            else
                color = STATUS_COLOR[info.status] || STATUS_COLOR.invalid;
            ctx.fillStyle = rgba(color);
            roundRect(ctx, x + 6, y0 + 22, box, box, 8);
            ctx.fill();
            if (frame === f) {
                ctx.strokeStyle = '#ffffff';
                ctx.lineWidth = 2;
                roundRect(ctx, x + 3, y0 + 19, box + 6, box + 6, 10);
                ctx.stroke();
            }
            // 超上限标红角标。
            if (info.temps && spec.upper !== null && info.temps.hi > spec.upper + 1e-9) {
                ctx.fillStyle = '#ff5a5a';
                ctx.beginPath();
                ctx.arc(x + 6 + box - 6, y0 + 22 + 6, 5, 0, Math.PI * 2);
                ctx.fill();
            }
            ctx.fillStyle = '#d6dae2';
            ctx.font = '12px sans-serif';
            const label = info.missing ? '缺' : info.valid ? String(info.raw) : '无效';
            ctx.fillText(label, x + 10, y0 + 22 + box + 16);
            if (info.temps) {
                ctx.fillStyle = '#8f98a8';
                ctx.font = '10px sans-serif';
                ctx.fillText(`${info.temps.lo.toFixed(1)}~${info.temps.hi.toFixed(1)}℃`, x + 6, y0 + 22 + box + 30);
            }
        }
        row++;
    }

    // 图例。
    const legendY = height - LEGEND_H;
    ctx.fillStyle = '#e8eaf0';
    ctx.font = 'bold 13px sans-serif';
    ctx.fillText(proofMode === 'thermal' ? '温图模式（颜色=校正温度区间高端）' : '证据模式（颜色=帧证据状态）', PAD, legendY);
    const items = proofMode === 'thermal'
        ? [['凉', temperatureColor(range.min, range.min, range.max)], ['热', temperatureColor(range.max, range.min, range.max)], ['超限角标', [255, 90, 90]]]
        : Object.entries(STATUS_COLOR).map(([k, v]) => [STATUS_LABEL[k], v]);
    let lx = PAD;
    ctx.font = '12px sans-serif';
    for (const [label, color] of items) {
        ctx.fillStyle = rgba(color);
        roundRect(ctx, lx, legendY + 12, 16, 16, 4);
        ctx.fill();
        ctx.fillStyle = '#c7ccd6';
        ctx.fillText(label, lx + 22, legendY + 25);
        lx += 22 + ctx.measureText(label).width + 18;
    }
    return { width, height };
}

export function dashboardPng(result, options) {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    paintDashboard(ctx, result, options);
    const rgba = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    return png({ width: canvas.width, height: canvas.height, rgba: Uint8Array.from(rgba) });
}

// 单格某一帧的温图：按该格在相容系数区间上的校正温度着色，支持独立查看与下载。
export function singleFramePng(result, cell, frameIndex) {
    const size = 240;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    const range = tempRange(result);
    const info = cell.frames[frameIndex];
    ctx.fillStyle = '#15171d';
    ctx.fillRect(0, 0, size, size);
    const color = info.temps ? temperatureColor(info.temps.hi, range.min, range.max) : STATUS_COLOR[info.status];
    ctx.fillStyle = rgba(color);
    roundRect(ctx, 20, 20, size - 40, size - 70, 14);
    ctx.fill();
    ctx.fillStyle = '#e8eaf0';
    ctx.font = 'bold 18px sans-serif';
    ctx.fillText(`格(${cell.x},${cell.y}) 帧${frameIndex}`, 24, size - 38);
    ctx.font = '14px sans-serif';
    ctx.fillStyle = '#9aa2b2';
    ctx.fillText(info.temps ? `校正 ${info.temps.lo.toFixed(2)}~${info.temps.hi.toFixed(2)} ℃` : STATUS_LABEL[info.status], 24, size - 16);
    const data = ctx.getImageData(0, 0, size, size).data;
    return png({ width: size, height: size, rgba: Uint8Array.from(data) });
}
