import { cardinal, xy } from './raster.js';
export function components(width, height, marked, pixels) {
    const found = [];
    const seen = new Uint8Array(marked.length);
    for (let i = 0; i < marked.length; i++) {
        if (!marked[i] || seen[i])
            continue;
        const indices = [i];
        seen[i] = 1;
        let peak = i, x0 = width, y0 = height, x1 = 0, y1 = 0;
        for (const index of indices) {
            const [x, y] = xy(width, index);
            x0 = Math.min(x0, x);
            y0 = Math.min(y0, y);
            x1 = Math.max(x1, x);
            y1 = Math.max(y1, y);
            if (pixels[index].degrees > pixels[peak].degrees)
                peak = index;
            for (const neighbor of cardinal(width, height, index))
                if (marked[neighbor] && !seen[neighbor]) {
                    seen[neighbor] = 1;
                    indices.push(neighbor);
                }
        }
        found.push({ area: indices.length, peak, box: [x0, y0, x1, y1] });
    }
    return found.sort((a, b) => b.area - a.area || a.peak - b.peak);
}
