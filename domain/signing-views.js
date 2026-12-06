import { bitmap } from './bitmap.js';
import { signingOverlay } from './signing-overlay.js';
import { tracePixel, gearLabel } from './trace.js';
import { number } from './format.js';

const heatTally = signing => {
    const tally = { 0: 0, 1: 0, 2: 0, 3: 0 };
    for (const level of signing.heatLevel)
        tally[level]++;
    return tally;
};

const referenceRows = r => r.signing.compatible.length
    ? r.signing.compatible[0].regionStats.map(stat => {
        const part = r.spec.signing.reference.find(item => item.regionId === stat.regionId);
        return [stat.regionId, number(stat.coverage * 100, 1) + '%', number(stat.mean), `${number(part.meanLow)}–${number(part.meanHigh)}`, stat.inRange ? '达标' : '越界'];
    })
    : r.spec.signing.reference.map(part => [part.regionId, '—', '—', `${number(part.meanLow)}–${number(part.meanHigh)}`, '无相容档组']);

export const signingViews = [
    ['signing', '签样判读', (r, o) => {
        if (!r.signing)
            return { metrics: [['签样配置', '未提供材质与参考区']], description: '当前素材沿用原单标定读片，未启用多材质档位签样。' };
        const s = r.signing;
        if (!s.solvable) {
            const reason = s.coverageFailures.length ? `参考区覆盖不足：${s.coverageFailures.join('、')}` : '参考区均温范围互相冲突';
            return {
                art: bitmapFallback(r),
                metrics: [['档组总数', s.totalGearSets], ['相容档组', 0], ['签样结论', '不签样（保留原片）'], ['冲突原因', reason]],
                description: '全片无解时保留原温度片并报告参考冲突，不发布温差与过热判读。',
            };
        }
        const tally = heatTally(s), bound = s.bound;
        const metrics = [
            ['档组总数', s.totalGearSets], ['相容档组', s.compatible.length],
            ['必过热像素', tally[0]], ['可能过热像素', tally[1]], ['从不过热像素', tally[2]], ['无效/档外像素', tally[3]],
        ];
        if (bound)
            metrics.push(['甲减乙温差下界 ℃', number(bound.lower)], ['甲减乙温差上界 ℃', number(bound.upper)], ['温差门槛 ℃', number(bound.pair.threshold)], ['签样结论', bound.signed ? '可签样' : '不签样']);
        else
            metrics.push(['签样结论', '缺少甲乙配对，仅判读相容档组']);
        return {
            art: signingOverlay(r, { pixel: pixelIndex(r, o) }),
            metrics,
            description: '深红必过热、琥珀可能过热、青绿从不过热；温差取所有相容档组的可达上下界，下界达门槛才签。',
            columns: ['参考区', '有效覆盖率', '均温 ℃', '均温范围 ℃', '判读'],
            rows: referenceRows(r),
        };
    }],
    ['trace', '档组点查', (r, o) => {
        if (!r.signing)
            return { metrics: [['签样配置', '未提供材质与参考区']] };
        const x = o.x ?? 0, y = o.y ?? 0;
        if (!r.signing.solvable)
            return { art: bitmapFallback(r), metrics: [['相容档组', 0], ['结论', '全片无解，无档组可回溯']] };
        const traced = tracePixel(r, x, y);
        return {
            art: signingOverlay(r, { pixel: traced.index, gearIndex: o.gearIndex == null ? null : Number(o.gearIndex), contours: true }),
            metrics: [['坐标', `${traced.x}, ${traced.y}`], ['材质号', traced.materialId ?? '无材质'], ['原始码', traced.pixel.raw], ['三级过热', traced.heatLabel]],
            columns: ['档组', '档位组合', '工作区间', '区间内', '像素温度 ℃', '是否越热阈'],
            rows: traced.rows.map(row => [row.gearIndex, row.label, row.working, row.inWorkingRange ? '是' : '否', row.degrees === null ? '档外' : number(row.degrees), row.hot === null ? '—' : row.hot ? '过热' : '未过']),
        };
    }],
].map(([id, label, read]) => ({ id, label, read }));

function pixelIndex(r, o) {
    const x = Math.min(Math.max(o.x ?? 0, 0), r.spec.width - 1);
    const y = Math.min(Math.max(o.y ?? 0, 0), r.spec.height - 1);
    return y * r.spec.width + x;
}

function bitmapFallback(r) {
    const art = bitmap(r);
    return { ...art, label: '原温度片（保留）' };
}
