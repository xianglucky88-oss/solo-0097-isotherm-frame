import { bitmap } from './bitmap.js';
import { svg, line } from './svg.js';
import { xy } from './raster.js';
import { edges } from './contours.js';

// 签样叠图：三级过热底图 + 参考区框 + 点查像素高亮；可切到单个相容档组的实际温度。
export function signingOverlay(r, { pixel = null, gearIndex = null, contours = false } = {}) {
    const gearSet = gearIndex === null ? null : r.signing.compatible[gearIndex];
    const image = bitmap(r, gearSet ? 'gear' : 'heat', gearSet);
    const scale = 8, { width, height } = image;
    let draw = '';
    for (let y = 0; y < height; y++) {
        let from = 0;
        const fill = x => { const i = (y * width + x) * 4; return image.rgba.subarray(i, i + 3).join(','); };
        for (let x = 1; x <= width; x++)
            if (x === width || fill(x) !== fill(from)) {
                draw += `<rect x="${from * scale}" y="${y * scale}" width="${(x - from) * scale}" height="${scale}" fill="rgb(${fill(from)})"/>`;
                from = x;
            }
    }
    if (contours && gearSet) {
        const hot = Uint8Array.from(gearSet.degrees, value => Number(value !== null && value >= r.spec.signing.heatThreshold));
        for (const segment of edges(width, height, hot))
            draw += line(...segment.map(v => v * scale), '#fff5b9', 1);
    }
    const referenced = new Set(r.spec.signing.reference.map(part => part.regionId));
    for (const region of r.regions)
        if (referenced.has(region.id))
            draw += `<rect x="${region.x * scale}" y="${region.y * scale}" width="${region.width * scale}" height="${region.height * scale}" fill="none" stroke="#f4ffff" stroke-width="1.2"/>`;
    if (pixel !== null) {
        const [x, y] = xy(width, pixel);
        draw += `<rect x="${x * scale}" y="${y * scale}" width="${scale}" height="${scale}" fill="none" stroke="#fff" stroke-width="2"/>`;
    }
    return { svg: svg(width * scale, height * scale, draw, gearSet ? '选定档组温度图' : '相容档组过热叠图') };
}
