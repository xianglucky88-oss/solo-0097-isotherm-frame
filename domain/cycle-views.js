import { bitmap } from './bitmap.js';
import { overlay } from './overlay.js';
import { png } from './png.js';
import { jsonFile, csvFile, number } from './format.js';
import { cycleReport } from './cycle.js';
import { phaseChart, angleLabel } from './cycle-chart.js';
import { CYCLE_STATUS, STATUS_ORDER, periodsWithDistinctPhases, normalizeAngle } from './cycle-fit.js';

function selectedGrid(result, options) {
    return result.cells.find(cell => cell.id === options.gridId) ?? result.cells[0];
}

function selectedFrame(result, options) {
    const index = result.frameResults.findIndex(frame => String(frame.time) === String(options.frameTime));
    return result.frameResults[index >= 0 ? index : 0];
}

const percent = value => `${(value * 100).toFixed(1)}%`;

function coefficientText(cell) {
    const range = cell.fit.coefficientRange;
    if (range)
        return `a${number(range.a[0], 2)}~${number(range.a[1], 2)}；b${number(range.b[0], 2)}~${number(range.b[1], 2)}`;
    return cell.fit.feasible ? '可行域无界' : '无相容解';
}

function amplitudeText(cell) {
    return cell.fit.amplitude
        ? `${number(cell.fit.amplitude.min, 2)} ~ ${number(cell.fit.amplitude.max, 2)}`
        : '—';
}

function peakAngleText(cell) {
    return cell.fit.representative?.peakAngle !== null && cell.fit.representative?.peakAngle !== undefined
        ? angleLabel(cell.fit.representative.peakAngle)
        : '无峰角';
}

function verdictDetail(cell) {
    if (cell.status === 'contradiction')
        return '全部有效读数不存在共同相容曲线';
    if (cell.status === 'insufficient') {
        const phases = periodsWithDistinctPhases(cell).join('/');
        const reasons = [];
        if (periodsWithDistinctPhases(cell).filter(count => count >= 2).length < 2)
            reasons.push('不足两个周期各有两个不同有效相位');
        if (!cell.fit.bounded)
            reasons.push('共享系数范围无界');
        return reasons.join('；') || '证据不足';
    }
    const gates = [];
    gates.push(cell.fit.amplitudeAllPass
        ? '所有相容曲线达振幅门槛'
        : `存在低于振幅门槛的相容曲线（可行集最小振幅 ${cell.fit.amplitude ? number(cell.fit.amplitude.min, 2) : '—'}）`);
    gates.push(cell.fit.angleAllInWindow ? '所有相容曲线峰角在闭迟后窗内' : '存在峰角落在迟后窗之外的相容曲线');
    if (cell.status === 'confirmed')
        return gates.join('；');
    return `有证但未确认：${gates.filter((_, index) => (index === 0 ? !cell.fit.amplitudeAllPass : !cell.fit.angleAllInWindow)).join('；') || '门槛条件未全部满足'}`;
}

function clearanceCsv(result) {
    const columns = ['分类', '格', '周期数', '有效读数', '各轮不同相位数', '相容', '系数有界', '系数范围', '振幅范围(℃)', '代表峰角', '振幅全达标', '峰角全在窗', '存在达标曲线', '判定说明'];
    const rows = [];
    for (const status of STATUS_ORDER) {
        for (const cell of result.cells.filter(c => c.status === status)) {
            rows.push([
                CYCLE_STATUS[status],
                cell.id,
                result.spec.starts.length - 1,
                cell.fitReadings.length,
                periodsWithDistinctPhases(cell).join('/'),
                cell.fit.feasible ? '是' : '否',
                cell.fit.bounded ? '是' : '否',
                coefficientText(cell),
                amplitudeText(cell),
                peakAngleText(cell),
                cell.fit.amplitudeAllPass ? '是' : '否',
                cell.fit.angleAllInWindow ? '是' : '否',
                cell.fit.passingCurveExists ? '是' : '否',
                verdictDetail(cell),
            ]);
        }
    }
    return csvFile('cycle-clearance', columns, rows, '下载清样 CSV');
}

function reportFile(result) {
    return jsonFile('cycle-clearance-report', cycleReport(result), '下载清样报告 JSON');
}

function bucketTables(result) {
    return STATUS_ORDER.map(status => {
        const cells = result.cells.filter(cell => cell.status === status);
        const columns = ['格', '周期数', '有效读数', '各轮不同相位', '系数范围 a/b', '振幅范围 ℃', '代表峰角', '判定依据'];
        const rows = cells.map(cell => [
            cell.id,
            result.spec.starts.length - 1,
            cell.fitReadings.length,
            periodsWithDistinctPhases(cell).join('/'),
            coefficientText(cell),
            amplitudeText(cell),
            peakAngleText(cell),
            verdictDetail(cell),
        ]);
        return {
            title: `${CYCLE_STATUS[status]} · ${cells.length} 格`,
            columns,
            rows: rows.length ? rows : [['—', '', '', '', '', '', '', '本类无格']],
            drill: { keyColumn: 0, option: 'gridId', view: 'cycle-grid' },
        };
    });
}

export const cycleViews = [
    {
        id: 'cycle-overview',
        label: '周期清样',
        read(result, options = {}) {
            const grid = selectedGrid(result, options);
            const area = result.area;
            const windowText = `${result.spec.lag.start}° 正向 ${result.spec.lag.width}° → ${normalizeAngle(result.spec.lag.start + result.spec.lag.width)}°${normalizeAngle(result.spec.lag.start) + result.spec.lag.width > 360 ? '（跨零）' : ''}`;
            return {
                art: phaseChart(grid, result.spec),
                metrics: [
                    ['批次', result.spec.title],
                    ['签核结论', area.sign ? '测区可签' : '测区不可签'],
                    ['测区全格数', area.total],
                    ['确认', area.counts.confirmed],
                    ['有证未确认', area.counts.evidenced],
                    ['矛盾', area.counts.contradiction],
                    ['不足', area.counts.insufficient],
                    ['有证比例', `${percent(area.evidenceRatio)}（门槛 ${percent(area.evidenceThreshold)}）`],
                    ['确认比例', `${percent(area.confirmRatio)}（门槛 ${percent(area.confirmThreshold)}）`],
                    ['迟后角窗', windowText],
                    ['振幅门槛', `${result.spec.amplitudeThreshold} ℃`],
                ],
                tables: bucketTables(result),
                description: '相邻加热起点界定可变长周期，起点归新周期，最后起点及以后不收。每格用各周期独立底温与共用正余弦系数解释全部有效读数；比例分母均为测区全格数，两项比例同时达标才签。点击上方“格”选择器可切换曲线图，用“格点与轮次”查看逐帧相位与读数，用“原片点查”回看热像并下载单张温图。',
                files: [reportFile(result), clearanceCsv(result)],
            };
        },
    },
    {
        id: 'cycle-grid',
        label: '格点与轮次',
        read(result, options = {}) {
            const cell = selectedGrid(result, options);
            const phases = periodsWithDistinctPhases(cell);
            const metrics = [
                ['格', cell.id],
                ['分类', cell.statusLabel],
                ['相容解', cell.fit.feasible ? `存在（${cell.fit.shape}）` : '无相容解'],
                ['系数范围有界', cell.fit.bounded ? '是' : '否'],
                ['各轮不同有效相位', phases.join(' / ') || '—'],
                ['共用系数 a 范围', cell.fit.coefficientRange ? number(cell.fit.coefficientRange.a[0], 4) + ' ~ ' + number(cell.fit.coefficientRange.a[1], 4) : '—'],
                ['共用系数 b 范围', cell.fit.coefficientRange ? number(cell.fit.coefficientRange.b[0], 4) + ' ~ ' + number(cell.fit.coefficientRange.b[1], 4) : '—'],
                ['振幅范围 ℃', amplitudeText(cell)],
                ['代表峰角', peakAngleText(cell)],
                ['全部曲线达振幅门槛', cell.fit.amplitudeAllPass ? '是' : '否'],
                ['全部峰角在迟后窗', cell.fit.angleAllInWindow ? '是' : '否'],
                ['存在达标曲线', cell.fit.passingCurveExists ? '是' : '否'],
                ['判定说明', verdictDetail(cell)],
            ];
            const columns = ['帧时刻 s', '轮次', '相位 °', '温度 ℃', '绝对温误 ℃', '格内有效/总像素', '覆盖率', '有效性'];
            const rows = cell.readings.map(r => [
                r.time,
                r.periodLabel,
                r.phase === null ? '—' : number(r.phase, 2),
                r.value === null ? '—' : number(r.value, 2),
                number(r.error, 2),
                `${r.count}/${r.total}`,
                percent(r.coverage),
                r.status === 'valid' ? '有效' : `无效·${r.reason ?? '无有效像素'}`,
            ]);
            return {
                art: phaseChart(cell, result.spec),
                metrics,
                tables: [{ title: `${cell.id} · 逐帧轮次读数（含不收/失效帧）`, columns, rows, drill: { keyColumn: 0, option: 'frameTime', view: 'cycle-frames' } }],
                description: '相位按每轮实际周期长度折叠；同一对正余弦系数跨轮共用，各轮底温独立。零振幅曲线没有峰角；确认要求可行集中每一条相容曲线都越过正振幅门槛且峰角都落在闭迟后窗内。',
                files: [
                    reportFile(result),
                    jsonFile(`cycle-grid-${cell.id}`, cycleReport(result).cells.find(c => c.id === cell.id), `下载 ${cell.id} 格明细 JSON`),
                ],
            };
        },
    },
    {
        id: 'cycle-frames',
        label: '原片点查',
        read(result, options = {}) {
            const frame = selectedFrame(result, options);
            const mode = options.frameMode === 'mask' ? 'mask' : 'temperature';
            const art = mode === 'mask'
                ? bitmap(frame.result, 'mask')
                : overlay(frame.result, { region: true, regionRects: result.spec.cells });
            const tally = frame.result.tally;
            const metrics = [
                ['帧时刻', `${frame.time} s`],
                ['该帧绝对温误', `${frame.error} ℃`],
                ['轮次归属', frame.period ? `${frame.periodLabel}（${number(frame.period.start, 0)}–${number(frame.period.end, 0)} s，周期 ${number(frame.period.length, 2)} s）` : frame.periodLabel],
                ['折叠相位', frame.period ? `${number(frame.period.phase, 2)}°` : '—'],
                ['有效像素', tally.valid],
                ['缺测', tally.missing],
                ['已遮罩', tally.masked],
                ['量程外', tally.saturated],
                ['幅面', `${frame.result.spec.width}×${frame.result.spec.height}`],
            ];
            const columns = ['格', '格读数 ℃', '状态', '有效像素', '覆盖率', '源像素'];
            const rows = result.cells.map(cell => {
                const reading = cell.readings[frame.index];
                const source = reading.total === 1
                    ? `${reading.samples[0].raw}（${reading.reason}）`
                    : `${reading.count} 有效 / ${reading.total} 像素`;
                return [
                    cell.id,
                    reading.value === null ? '—' : number(reading.value, 2),
                    reading.status === 'valid' ? '有效' : `无效·${reading.reason ?? '无有效像素'}`,
                    reading.count,
                    percent(reading.coverage),
                    source,
                ];
            });
            const stamp = String(frame.time).replace(/[^0-9.\-]/g, '_');
            const measurement = {
                version: 1,
                time: frame.time,
                absoluteError: frame.error,
                unit: '°C',
                calibration: { gain: frame.result.spec.gain, bias: frame.result.spec.bias, saturation: frame.result.spec.saturation },
                validity: frame.result.tally,
                regions: frame.result.regions,
                components: frame.result.components,
                cells: result.cells.map(cell => {
                    const reading = cell.readings[frame.index];
                    return { id: cell.id, x: cell.x, y: cell.y, width: cell.width, height: cell.height, temperature: reading.value, status: reading.status };
                }),
            };
            return {
                art,
                metrics,
                tables: [{ title: `t=${frame.time}s 原片各格读数`, columns, rows, drill: { keyColumn: 0, option: 'gridId', view: 'cycle-grid' } }],
                description: '原片沿用原温标（增益/截距）与缺测、遮罩、量程外无效规则。可切换温度图与有效性遮罩；本帧 PNG 与测量表与原读片台同一套编码器生成，可直接下载。',
                files: [
                    { name: `thermal-t${stamp}s.png`, type: 'image/png', body: png(bitmap(frame.result)), label: '下载本帧温图 PNG' },
                    jsonFile(`thermal-t${stamp}s-measurements`, measurement, '下载本帧测量表 JSON'),
                ],
            };
        },
    },
];
