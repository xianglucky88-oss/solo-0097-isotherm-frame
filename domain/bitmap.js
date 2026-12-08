import { color, invalidColors } from './palette.js';
import { contrast } from './hot-mask.js';
// 位图仍以格点（像素中心）为单位渲染；连续场的等阈轮廓由 SVG 叠加层描绘。
export function bitmap(r, mode = 'temperature') {
    const { width, height, palette, threshold, comparison } = r.spec;
    const compare = mode === 'compare' ? contrast(r.pixels, threshold, comparison) : null;
    const rgba = new Uint8Array(width * height * 4);
    const shades = [[26, 46, 60], [224, 135, 80], [105, 147, 234], [245, 207, 126]];
    for (const pixel of r.pixels) {
        let rgb;
        if (pixel.status !== 'valid')
            rgb = invalidColors[pixel.status];
        else if (compare)
            rgb = shades[compare[pixel.index]];
        else if (mode === 'mask')
            rgb = [59, 155, 132];
        else
            rgb = color(pixel.degrees, palette);
        rgba.set([...rgb, 255], pixel.index * 4);
    }
    return { width, height, rgba, label: { temperature: '像素温度图', mask: '有效性遮罩', compare: '双阈值差分图' }[mode] };
}
