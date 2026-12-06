import { svg, text } from './svg.js';
import { xml } from './svg.js';
import { DEG, normalizeAngle } from './cycle-fit.js';

const ROUND_COLORS = ['#f4bd69', '#67c7ff', '#8de0a8', '#e88bd0', '#c9a7ff'];

export function angleLabel(angle) {
    if (angle === null || angle === undefined || !Number.isFinite(angle))
        return '无峰角';
    const rounded = Math.round(normalizeAngle(angle) * 10) / 10;
    return `${rounded >= 360 ? 0 : rounded}°`;
}

function niceStep(range) {
    const raw = range / 5;
    const power = 10 ** Math.floor(Math.log10(raw));
    for (const factor of [1, 2, 2.5, 5, 10]) {
        if (raw <= factor * power)
            return factor * power;
    }
    return 10 * power;
}

// 单格的折叠相位曲线：各轮独立底温、共用 (a,b)，读数与相容代表曲线叠绘，
// 并标出迟后角闭窗（可跨零）与代表峰角。
export function phaseChart(cell, spec) {
    const width = 780, height = 400;
    const margin = { left: 64, right: 22, top: 30, bottom: 52 };
    const plotW = width - margin.left - margin.right;
    const plotH = height - margin.top - margin.bottom;
    const x = angle => margin.left + (normalizeAngle(angle) / 360) * plotW;
    // 坐标轴/窗段使用不折回的角度映射，保证 360° 落在右边界、跨零窗 [350,360] 宽度正确。
    const xAxis = angle => margin.left + (angle / 360) * plotW;

    const representative = cell.fit.representative;
    const periodCount = spec.starts.length - 1;
    const sampleValues = [];
    for (const reading of cell.readings)
        if (reading.status === 'valid' && reading.value !== null)
            sampleValues.push(reading.value);
    if (representative) {
        for (let k = 0; k < periodCount; k++) {
            const base = representative.bases[k]?.base;
            if (base === null || base === undefined)
                continue;
            for (let i = 0; i <= 120; i++) {
                const theta = (i / 120) * Math.PI * 2;
                sampleValues.push(base + representative.a * Math.cos(theta) + representative.b * Math.sin(theta));
            }
        }
    }
    let minValue = sampleValues.length ? Math.min(...sampleValues) : 0;
    let maxValue = sampleValues.length ? Math.max(...sampleValues) : 1;
    const padding = Math.max(1, (maxValue - minValue) * 0.12);
    minValue -= padding;
    maxValue += padding;
    if (maxValue - minValue < 4) {
        const middle = (maxValue + minValue) / 2;
        minValue = middle - 2;
        maxValue = middle + 2;
    }
    const y = value => margin.top + ((maxValue - value) / (maxValue - minValue)) * plotH;

    let body = '';

    // 迟后角窗底色（跨零时拆成两段）。
    const window = cell.fit.window ?? { start: spec.lag.start, width: spec.lag.width, end: normalizeAngle(spec.lag.start + spec.lag.width), crossesZero: normalizeAngle(spec.lag.start) + spec.lag.width > 360 };
    const segments = window.crossesZero
        ? [[window.start, 360], [0, window.end]]
        : [[window.start, window.end]];
    for (const [from, to] of segments) {
        body += `<rect x="${xAxis(from)}" y="${margin.top}" width="${Math.max(0, xAxis(to) - xAxis(from))}" height="${plotH}" fill="#f4bd69" opacity="0.13"/>`;
    }

    // 温度网格与纵轴刻度。
    const step = niceStep(maxValue - minValue);
    const firstTick = Math.ceil(minValue / step) * step;
    for (let tick = firstTick; tick <= maxValue + 1e-9; tick += step) {
        const yy = y(tick);
        body += `<line x1="${margin.left}" y1="${yy}" x2="${width - margin.right}" y2="${yy}" stroke="#3a5560" stroke-width="1" opacity="0.7"/>`;
        body += text(margin.left - 8, yy + 4, String(Number(tick.toFixed(2))), '#b8cec5', { anchor: 'end' });
    }
    body += `<text transform="translate(18 ${margin.top + plotH / 2}) rotate(-90)" fill="#b8cec5" font-size="13" text-anchor="middle">温度 ℃</text>`;

    // 相位网格与横轴刻度。
    for (const angle of [0, 90, 180, 270, 360]) {
        const xx = xAxis(angle);
        body += `<line x1="${xx}" y1="${margin.top}" x2="${xx}" y2="${margin.top + plotH}" stroke="#3a5560" stroke-width="1" opacity="0.7"/>`;
        body += text(xx, margin.top + plotH + 20, `${angle}°`, '#b8cec5', { anchor: 'middle' });
    }
    body += text(margin.left + plotW / 2, height - 12, '折叠相位角（按各轮实际周期，0° 为加热起点）', '#b8cec5', { anchor: 'middle', size: 13 });

    // 边框。
    body += `<rect x="${margin.left}" y="${margin.top}" width="${plotW}" height="${plotH}" fill="none" stroke="#53706e" stroke-width="1.2"/>`;

    // 各轮代表曲线与读数。
    for (let k = 0; k < periodCount; k++) {
        const color = ROUND_COLORS[k % ROUND_COLORS.length];
        const baseInfo = representative?.bases[k];
        if (representative && baseInfo?.base !== null && baseInfo?.base !== undefined) {
            const points = [];
            for (let i = 0; i <= 160; i++) {
                const phi = i / 160;
                const theta = phi * Math.PI * 2;
                const temperature = baseInfo.base + representative.a * Math.cos(theta) + representative.b * Math.sin(theta);
                points.push([x(phi * 360), y(temperature)]);
            }
            body += `<polyline points="${points.map(p => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ')}" fill="none" stroke="${color}" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/>`;
            const peakTemperature = baseInfo.base + representative.amplitude;
            body += `<circle cx="${x(representative.peakAngle ?? 0).toFixed(1)}" cy="${y(peakTemperature).toFixed(1)}" r="5" fill="none" stroke="#ffffff" stroke-width="2"/>`;
        }
        const roundReadings = cell.readings.filter(r => r.periodIndex === k && r.status === 'valid' && r.phase !== null);
        for (const reading of roundReadings) {
            const cx = x(reading.phase), cy = y(reading.value);
            body += `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="4.5" fill="${color}" stroke="#0e1a22" stroke-width="1.5"><title>${xml(`第 ${k + 1} 轮 t=${reading.time}s 相位 ${Number(reading.phase).toFixed(1)}° 温度 ${Number(reading.value).toFixed(2)}℃ 温误 ±${reading.error}`)}</title></circle>`;
        }
        const baseText = baseInfo?.base !== null && baseInfo?.base !== undefined ? `底温 ${Number(baseInfo.base).toFixed(2)}℃` : '无相容代表曲线';
        body += `<rect x="${margin.left + 10 + k * 190}" y="${margin.top + 8}" width="14" height="4" fill="${color}"/>`;
        body += text(margin.left + 28 + k * 190, margin.top + 15, `第 ${k + 1} 轮（${spec.starts[k]}–${spec.starts[k + 1]}s）${baseText}`, color, { size: 12 });
    }

    // 代表峰角竖线。
    if (representative && representative.peakAngle !== null) {
        const px = x(representative.peakAngle);
        body += `<line x1="${px}" y1="${margin.top}" x2="${px}" y2="${margin.top + plotH}" stroke="#ffffff" stroke-width="1.4" stroke-dasharray="5 4" opacity="0.75"/>`;
        body += `<rect x="${Math.min(px + 6, width - 118)}" y="${margin.top + plotH - 24}" width="108" height="18" rx="3" fill="#0e1a22" opacity="0.82"/>`;
        body += text(Math.min(px + 12, width - 112), margin.top + plotH - 11, `代表峰角 ${angleLabel(representative.peakAngle)}`, '#ffffff', { size: 12 });
    }

    // 角窗说明（置于图右上角，避免与横轴刻度重叠）。
    const windowText = `迟后窗 ${window.start}° 正向 ${window.width}° → ${window.end}°${window.crossesZero ? '（跨零）' : ''} · 振幅门槛 ${spec.amplitudeThreshold}℃`;
    body += text(width - margin.right, 18, windowText, '#f4bd69', { anchor: 'end', size: 12 });

    return { svg: svg(width, height, body, `${cell.id} 周期温度起伏与峰值相位`) };
}
