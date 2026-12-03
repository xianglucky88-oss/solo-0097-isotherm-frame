export function sample() {
    const width = 52, height = 32;
    const values = Array.from({ length: width * height }, (_, i) => {
        const x = i % width, y = Math.floor(i / width);
        return Math.round(635 + 195 * Math.exp(-((x - 14) ** 2 / 64 + (y - 12) ** 2 / 27)) + 260 * Math.exp(-((x - 39) ** 2 / 51 + (y - 21) ** 2 / 31)) + 7 * Math.sin(x * 1.5 + y * .7));
    });
    values[9 * width + 13] = 4095;
    values[16 * width + 7] = null;
    return { version: 1, width, height, values, invalid: [[39, 21], [13, 12], [14, 12]], gain: .05, bias: -7, saturation: [0, 4095], palette: [22, 42], threshold: 32, comparison: 35, regions: [{ id: '左区', x: 5, y: 5, width: 24, height: 21 }, { id: '右区', x: 28, y: 10, width: 21, height: 18 }], minCoverage: .8 };
}
