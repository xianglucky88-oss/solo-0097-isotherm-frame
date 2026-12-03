import { offset } from './raster.js';
export function sampleRegion(region, width, pixels, threshold, minimum) {
    let count = 0, hot = 0, sum = 0, maximum = -Infinity;
    for (let y = region.y; y < region.y + region.height; y++)
        for (let x = region.x; x < region.x + region.width; x++) {
            const pixel = pixels[offset(width, x, y)];
            if (pixel.status !== 'valid')
                continue;
            const t = pixel.degrees;
            sum += t;
            maximum = Math.max(maximum, t);
            count++;
            hot += Number(t >= threshold);
        }
    const coverage = count / (region.width * region.height), usable = count > 0 && coverage >= minimum;
    return { ...region, count, coverage, hot, usable, mean: usable ? sum / count : null, peak: usable ? maximum : null, hotFraction: usable ? hot / count : null };
}
