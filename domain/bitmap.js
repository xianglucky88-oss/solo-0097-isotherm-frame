import { color, invalidColors, heatColors } from './palette.js';
import { contrast } from './hot-mask.js';

export function bitmap(r, mode = 'temperature', gearSet = null) {
    const { width, height, palette, threshold, comparison } = r.spec;
    const compare = mode === 'compare' ? contrast(r.pixels, threshold, comparison) : null;
    const rgba = new Uint8Array(width * height * 4), shades = [[26, 46, 60], [224, 135, 80], [105, 147, 234], [245, 207, 126]];
    for (const pixel of r.pixels) {
        let rgb;
        if (pixel.status !== 'valid')
            rgb = invalidColors[pixel.status];
        else if (compare)
            rgb = shades[compare[pixel.index]];
        else if (mode === 'mask')
            rgb = [59, 155, 132];
        else if (mode === 'heat' && r.signing)
            rgb = heatColors[r.signing.heatLevel[pixel.index]];
        else if (mode === 'gear' && gearSet) {
            const value = gearSet.degrees[pixel.index];
            rgb = value === null ? invalidColors.gearOut : color(value, palette);
        }
        else
            rgb = color(pixel.degrees, palette);
        rgba.set([...rgb, 255], pixel.index * 4);
    }
    return { width, height, rgba, label: { temperature: '像素温度图', mask: '有效性遮罩', compare: '双阈值差分图', heat: '相容档组过热叠图', gear: '选定档组温度图' }[mode] };
}
