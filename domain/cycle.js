import { readFrame } from './pipeline.js';
import { reason as validityReason } from './validity.js';
import { parseCycle } from './cycle-input.js';
import { locatePeriod, solveCell, classifyCell, evaluateArea, periodsWithDistinctPhases, CYCLE_STATUS, STATUS_ORDER } from './cycle-fit.js';

// 对一张已标定热像按格矩形取读数：沿用原温标（增益/截距）与无效规则
// （缺测、已遮罩、量程外均不计有效）。格内有效像素取均温；单像素格即该点温度。
export function sampleCell(cell, frameResult) {
    const width = frameResult.spec.width;
    const { pixels } = frameResult;
    let count = 0, invalid = 0, sum = 0;
    const samples = [];
    for (let y = cell.y; y < cell.y + cell.height; y++) {
        for (let x = cell.x; x < cell.x + cell.width; x++) {
            const pixel = pixels[y * width + x];
            samples.push({ index: pixel.index, raw: pixel.raw, status: pixel.status, reason: validityReason[pixel.status], degrees: pixel.degrees });
            if (pixel.status === 'valid') {
                count++;
                sum += pixel.degrees;
            }
            else {
                invalid++;
            }
        }
    }
    const total = cell.width * cell.height;
    return {
        status: count > 0 ? 'valid' : 'invalid',
        value: count > 0 ? sum / count : null,
        reason: count > 0 ? null : (samples[0]?.reason ?? '无效'),
        count,
        invalid,
        total,
        coverage: count / total,
        samples,
    };
}

function periodLabel(period) {
    if (!period)
        return '不收';
    return `第 ${period.index + 1} 轮`;
}

export function readCycle(raw) {
    const spec = parseCycle(raw);
    const frameResults = spec.frames.map((frame, index) => {
        const result = readFrame(frame.image);
        const period = locatePeriod(frame.time, spec.starts);
        return {
            index,
            time: frame.time,
            error: frame.error,
            raw: frame.image,
            spec: frame.spec,
            result,
            period,
            periodLabel: periodLabel(period),
        };
    });

    const cells = spec.cells.map(cell => {
        const readings = frameResults.map(fr => {
            const sampled = sampleCell(cell, fr.result);
            return {
                frameIndex: fr.index,
                time: fr.time,
                error: fr.error,
                periodIndex: fr.period?.index ?? null,
                periodLabel: fr.periodLabel,
                phase: fr.period?.phase ?? null,
                periodLength: fr.period?.length ?? null,
                start: fr.period?.start ?? null,
                end: fr.period?.end ?? null,
                collected: !!fr.period,
                ...sampled,
            };
        });
        const fitReadings = readings
            .filter(r => r.status === 'valid' && r.collected && r.phase !== null)
            .map(r => ({ period: r.periodIndex, phase: r.phase, y: r.value, error: r.error, time: r.time }));
        const fit = solveCell(fitReadings, {
            amplitudeThreshold: spec.amplitudeThreshold,
            windowStart: spec.lag.start,
            windowWidth: spec.lag.width,
        });
        const cellResult = {
            ...cell,
            readings,
            fitReadings,
            fit,
            status: 'insufficient',
            statusLabel: CYCLE_STATUS.insufficient,
        };
        cellResult.status = classifyCell(cellResult);
        cellResult.statusLabel = CYCLE_STATUS[cellResult.status];
        return cellResult;
    });

    const area = evaluateArea(cells, spec);
    return { kind: 'cycle', spec, frameResults, cells, area, statusOrder: STATUS_ORDER };
}

// 供下载/报告使用的精简可序列化结果（不含 Uint8Array 等）。
export function cycleReport(result) {
    return {
        format: 'cycle-clearance',
        version: 1,
        title: result.spec.title,
        unit: '°C',
        starts: result.spec.starts,
        periods: result.spec.starts.slice(0, -1).map((start, k) => ({
            index: k + 1,
            start,
            end: result.spec.starts[k + 1],
            length: result.spec.starts[k + 1] - start,
        })),
        frames: result.frameResults.map(fr => ({ time: fr.time, absoluteError: fr.error, period: fr.periodLabel })),
        lagWindow: result.spec.lag,
        amplitudeThreshold: result.spec.amplitudeThreshold,
        ratioThresholds: { evidence: result.spec.evidenceThreshold, confirmation: result.spec.confirmThreshold },
        area: result.area,
        cells: result.cells.map(cell => ({
            id: cell.id,
            status: cell.status,
            statusLabel: cell.statusLabel,
            evidence: {
                feasible: cell.fit.feasible,
                bounded: cell.fit.bounded,
                shape: cell.fit.shape,
                periodsWithDistinctPhases: Object.fromEntries(
                    periodsWithDistinctPhases(cell).map((count, index) => [index + 1, count]),
                ),
                coefficientRange: cell.fit.coefficientRange,
                amplitudeRange: cell.fit.amplitude,
                representative: cell.fit.representative ? {
                    a: cell.fit.representative.a,
                    b: cell.fit.representative.b,
                    amplitude: cell.fit.representative.amplitude,
                    peakAngle: cell.fit.representative.peakAngle,
                    bases: Object.fromEntries(Object.entries(cell.fit.representative.bases).map(([k, v]) => [k, v.base])),
                } : null,
                amplitudeAllPass: cell.fit.amplitudeAllPass,
                angleAllInWindow: cell.fit.angleAllInWindow,
                passingCurveExists: cell.fit.passingCurveExists,
            },
            readings: cell.readings.map(r => ({
                time: r.time,
                period: r.periodLabel,
                phaseDegrees: r.phase,
                temperature: r.value,
                absoluteError: r.error,
                valid: r.status === 'valid',
                reason: r.reason ?? null,
                coverage: r.coverage,
            })),
        })),
    };
}
