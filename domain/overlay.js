import { bitmap } from './bitmap.js';
import { svg, polyline, polygon } from './svg.js';
import { xy } from './raster.js';
import { boundaryLabel } from './contours.js';

// 连续等温线叠加：位图按格点渲染，轮廓坐标以格点坐标系给出（像素中心为整数格点）。
const ENDPOINT_COLOR = { cut: '#ff8f6b', missing: '#9fb7c3', isotherm: '#fff5b9' };

export function overlay(r, { mode = 'temperature', contours = false, region = false, pixel = null } = {}) {
    const image = bitmap(r, mode), scale = 8, { width, height } = image;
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
    if (contours)
        draw += drawContours(r, scale);
    if (region)
        for (const a of r.regions)
            draw += `<rect x="${a.x * scale}" y="${a.y * scale}" width="${a.width * scale}" height="${a.height * scale}" fill="none" stroke="#f4ffff" stroke-width="1.2"/>`;
    if (pixel !== null) {
        const [x, y] = xy(width, pixel);
        draw += `<rect x="${x * scale}" y="${y * scale}" width="${scale}" height="${scale}" fill="none" stroke="#fff" stroke-width="2"/>`;
    }
    return { svg: svg(width * scale, height * scale, draw, '热像图与连续等温线叠加') };
}

function drawContours(r, scale) {
    let out = '';
    for (const chain of r.contours) {
        const pts = chain.points.map(p => [p.x * scale, p.y * scale]);
        const color = chain.closed ? '#fff5b9' : (ENDPOINT_COLOR[chain.endBoundary] || '#fff5b9');
        if (chain.closed)
            out += polygon(pts, color, 1.2);
        else
            out += polyline(pts, color, 1.2);
    }
    return out;
}

export { boundaryLabel };
