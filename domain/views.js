import { bitmap } from './bitmap.js';
import { overlay } from './overlay.js';
import { reason } from './validity.js';
import { offset } from './raster.js';
import { contourSummary, boundaryLabel } from './contours.js';
import { componentList } from './components.js';
import { number } from './format.js';
import { files } from './artifacts.js';

const pct = (v, places = 2) => (v === null || v === undefined) ? '—' : number(v * 100, places) + '%';

export const views = [
    ['frame', '采样图幅', r => ({ metrics: [['列', r.spec.width], ['行', r.spec.height], ['样本数', r.pixels.length], ['可测单元', r.analysis.cells.length]], description: '像素中心为格点，四角皆有效的格才可测；色板显示换算后的连续温度场采样。' })],

    ['conversion', '标定换算', r => ({ metrics: [['增益', r.spec.gain], ['截距', r.spec.bias], ['有效样本', r.tally.valid]], description: '有效原码换算为摄氏度，量程端点、坏点和缺测不生成有效温度。' })],

    ['validity', '有效性遮罩', r => ({ art: bitmap(r, 'mask'), metrics: Object.entries(r.tally).map(([k, v]) => [reason[k], v]) })],

    ['palette', '温度色板', r => ({ metrics: [['低于色阶起点', r.spec.palette[0] + ' ℃'], ['高于色阶终点', r.spec.palette[1] + ' ℃']], description: '色板截断只影响颜色，连续判读与面积统计仍用实际温度。' })],

    ['regions', '区域积分', r => ({
        art: overlay(r, { region: true }),
        metrics: [
            ['全图可测面积占比', pct(r.frame.measurableFraction)],
            ['全图热面积/可测面积', r.frame.hotFraction === null ? '不发布' : pct(r.frame.hotFraction)],
        ],
        columns: ['测区', '可测面积占比', '可测面积', '热面积', '均温 ℃', '峰值 ℃', '热面积/可测面积'],
        rows: r.regions.map(a => [
            a.id, pct(a.coverage, 2), number(a.measurableArea, 3), number(a.hotArea, 3),
            number(a.mean), number(a.peak),
            a.usable && a.hotFraction !== null ? pct(a.hotFraction, 2) : '不发布',
        ]),
        description: '支持非整数测区，按单元参数精确裁剪；可测面积为零的测区不发布热占比。',
    })],

    ['clusters', '连通热域', r => ({
        art: overlay(r, { contours: true }),
        metrics: [['热区数量', r.components.length], ['全图热面积', number(r.frame.hotArea, 3)]],
        columns: ['热区', '热面积', '热格点数', '峰温 ℃', '峰值位置'],
        rows: componentList(r).slice(0, 200).map(c => [
            c.id + 1, number(c.area, 3), c.nodeCount, number(c.peak), c.peakNodeXY.join(','),
        ]),
        description: '过阈通路再窄也属于同一热区；仅在等阈点相接的热岛保持分开。',
    })],

    ['pixel', '像素溯源', (r, o) => {
        const i = offset(r.spec.width, o.x ?? 0, o.y ?? 0), pixel = r.pixels[i];
        return {
            art: overlay(r, { pixel: i }),
            metrics: [['原始码', pixel.raw], ['有效性', reason[pixel.status]], ['温度 ℃', Number.isNaN(pixel.degrees) ? '—' : number(pixel.degrees)]],
        };
    }],

    ['contour', '等温边界', r => {
        const s = contourSummary(r);
        return {
            art: overlay(r, { contours: true }),
            metrics: [
                ['温度阈值', r.spec.threshold + ' ℃'],
                ['轮廓链数', s.chainCount],
                ['闭合环', s.closed],
                ['图幅截边端点', s.cut],
                ['缺测边界端点', s.missing],
                ['等温端点', s.isotherm],
            ],
            description: `端点区分：${boundaryLabel.cut}、${boundaryLabel.missing}、${boundaryLabel.isotherm}；等阈平坦处仅在热区边界描线，等温线误差 ≤ 1/4 像素。`,
        };
    }],

    ['compare', '阈值差分', r => ({
        art: bitmap(r, 'compare'),
        metrics: [['主阈值', r.spec.threshold], ['对照阈值', r.spec.comparison]],
        description: '深蓝表示均未达到，金色表示均达到，橙色和亮蓝分别表示仅达到主阈值与对照阈值；无效格点单独着色，不归入低温类。',
    })],

    ['export', '温图交付', r => ({
        files: files(r),
        metrics: [
            ['可发布测区', r.regions.filter(a => a.usable).length],
            ['全图可测面积占比', pct(r.frame.measurableFraction)],
            ['全图热占比', r.frame.hotFraction === null ? '不发布' : pct(r.frame.hotFraction)],
        ],
        description: 'PNG 保留原像素尺寸，测量表含连续热区、等阈轮廓链、可测/热面积与端点分类。',
    })],
].map(([id, label, read]) => ({
    id, label,
    read: (r, o = {}) => ({ art: bitmap(r), metrics: [['样本数', r.pixels.length]], ...read(r, o) }),
}));
