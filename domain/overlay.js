import { bitmap } from './bitmap.js';
import { svg, line } from './svg.js';
import { xy } from './raster.js';
import { edges } from './contours.js';
export function overlay(r, { mode = 'temperature', contours = false, region = false, pixel = null, regionRects = null } = {}) {
    const image = bitmap(r, mode), scale = 8, { width, height } = image;
    let draw = '';
    // A standalone SVG keeps the contours and region guides in image coordinates.
    for (let y = 0; y < height; y++) {
        let from = 0;
        const fill = x => { const i = (y * width + x) * 4; return image.rgba.subarray(i, i + 3).join(','); };
        for (let x = 1; x <= width; x++)
            if (x === width || fill(x) !== fill(from)) {
                draw += `<rect x="${from * scale}" y="${y * scale}" width="${(x - from) * scale}" height="${scale}" fill="rgb(${fill(from)})"/>`;
                from = x;
            }
    }
    if (contours)
        for (const segment of edges(width, height, r.hot))
            draw += line(...segment.map(v => v * scale), '#fff5b9', 1);
    if (region)
        for (const a of (regionRects ?? r.regions))
            draw += `<rect x="${a.x * scale}" y="${a.y * scale}" width="${a.width * scale}" height="${a.height * scale}" fill="none" stroke="#f4ffff" stroke-width="1.2"/>`;
    if (pixel !== null) {
        const [x, y] = xy(width, pixel);
        draw += `<rect x="${x * scale}" y="${y * scale}" width="${scale}" height="${scale}" fill="none" stroke="#fff" stroke-width="2"/>`;
    }
    return { svg: svg(width * scale, height * scale, draw, '热像图叠加标记') };
}
