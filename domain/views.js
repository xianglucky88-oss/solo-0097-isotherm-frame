import { bitmap } from './bitmap.js';
import { overlay } from './overlay.js';
import { reason } from './validity.js';
import { offset, xy } from './raster.js';
import { edges } from './contours.js';
import { number } from './format.js';
import { files } from './artifacts.js';
import { signingViews } from './signing-views.js';
export const views = [
    ['frame', '采样图幅', r => ({ metrics: [['列', r.spec.width], ['行', r.spec.height], ['样本数', r.pixels.length]], description: '原始样本单独保留，色板显示换算后的温度。' })],
    ['conversion', '标定换算', r => ({ metrics: [['增益', r.spec.gain], ['截距', r.spec.bias], ['有效样本', r.tally.valid]], description: '换算温度使用摄氏度。量程端点归无效。' })],
    ['validity', '有效性遮罩', r => ({ art: bitmap(r, 'mask'), metrics: Object.entries(r.tally).map(([k, v]) => [reason[k], v]) })],
    ['palette', '温度色板', r => ({ metrics: [['低于色阶起点', r.spec.palette[0] + ' ℃'], ['高于色阶终点', r.spec.palette[1] + ' ℃']], description: '色板截断只影响颜色，区域统计仍用实际温度。' })],
    ['regions', '区域积分', r => ({ art: overlay(r, { region: true }), columns: ['区域', '有效覆盖率', '均温 ℃', '峰值 ℃', '有效区热占比'], rows: r.regions.map(a => [a.id, number(a.coverage * 100, 1) + '%', number(a.mean), number(a.peak), a.usable ? number(a.hotFraction * 100, 1) + '%' : '不发布']) })],
    ['clusters', '连通热域', r => ({ art: overlay(r, { contours: true }), metrics: [['热域数量', r.components.length]], columns: ['像素面积', '峰温 ℃', '峰值位置'], rows: r.components.slice(0, 200).map(c => [c.area, number(r.pixels[c.peak].degrees), xy(r.spec.width, c.peak).join(',')]) })],
    ['pixel', '像素溯源', (r, o) => { const i = offset(r.spec.width, o.x ?? 0, o.y ?? 0), pixel = r.pixels[i]; return { art: overlay(r, { pixel: i }), metrics: [['原始码', pixel.raw], ['有效性', reason[pixel.status]], ['温度 ℃', number(pixel.degrees)]] }; }],
    ['contour', '等温边界', r => ({ art: overlay(r, { contours: true }), metrics: [['温度阈值', r.spec.threshold + ' ℃'], ['边界单元边数', edges(r.spec.width, r.spec.height, r.hot).length]] })],
    ['compare', '阈值差分', r => ({ art: bitmap(r, 'compare'), metrics: [['主阈值', r.spec.threshold], ['对照阈值', r.spec.comparison]], description: '深蓝表示均未达到，金色表示均达到，橙色和亮蓝分别表示仅达到主阈值与对照阈值。' })],
    ['export', '温图交付', r => ({ files: files(r), metrics: [['可发布测区', r.regions.filter(a => a.usable).length]], description: 'PNG 保留原像素尺寸，测量表含有效覆盖率、统计和热域。' })],
].map(([id, label, read]) => ({ id, label, read: (r, o = {}) => ({ art: bitmap(r), metrics: [['样本数', r.pixels.length]], ...read(r, o) }) }))
    .concat(signingViews);
