export const offset = (width, x, y) => y * width + x;
export const xy = (width, index) => [index % width, Math.floor(index / width)];
export function cardinal(width, height, index) {
    const [x, y] = xy(width, index), result = [];
    if (x > 0)
        result.push(index - 1);
    if (x + 1 < width)
        result.push(index + 1);
    if (y > 0)
        result.push(index - width);
    if (y + 1 < height)
        result.push(index + width);
    return result;
}
