export function edges(width, height, hot) {
    const segments = [];
    for (let y = 0; y < height; y++)
        for (let x = 0; x < width; x++) {
            const i = y * width + x;
            if (!hot[i])
                continue;
            if (y === 0 || !hot[i - width])
                segments.push([x, y, x + 1, y]);
            if (x === width - 1 || !hot[i + 1])
                segments.push([x + 1, y, x + 1, y + 1]);
            if (y === height - 1 || !hot[i + width])
                segments.push([x + 1, y + 1, x, y + 1]);
            if (x === 0 || !hot[i - 1])
                segments.push([x, y + 1, x, y]);
        }
    return segments;
}
