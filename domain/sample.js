export function sample() {
    const width = 16, height = 8;
    const grid = new Array(width * height);
    const values = new Array(width * height).fill(900);
    for (let y = 0; y < height; y++)
        for (let x = 0; x < width; x++)
            grid[y * width + x] = x < 8 ? 'M1' : 'M2';
    // 两块参考区都跨越材质边界（x=8），各含 M1、M2 两种材质且原码占比各半。
    for (let y = 1; y <= 3; y++)
        for (let x = 2; x <= 13; x++)
            values[y * width + x] = x < 8 ? 1000 : 1300;
    for (let y = 4; y <= 6; y++)
        for (let x = 2; x <= 13; x++)
            values[y * width + x] = x < 8 ? 1000 : 1100;
    // 坏点、缺测、量程外各一，均落在参考区外，不影响覆盖率。
    values[0] = 4095;
    values[15] = null;
    const invalid = [[0, 7]];
    return {
        version: 1, width, height, values, invalid,
        gain: 0.05, bias: -7, saturation: [0, 4095], palette: [20, 80],
        threshold: 50, comparison: 55, minCoverage: 0.8,
        materials: {
            grid,
            materials: [
                { id: 'M1', gears: [
                    { id: 'M1-A', gain: 0.05, bias: -10, range: [200, 2400] },
                    { id: 'M1-B', gain: 0.06, bias: -12, range: [200, 2400] },
                ] },
                { id: 'M2', gears: [
                    { id: 'M2-A', gain: 0.05, bias: -10, range: [200, 2400] },
                    { id: 'M2-B', gain: 0.08, bias: -10, range: [200, 2400] },
                ] },
            ],
        },
        regions: [
            { id: '甲区', x: 2, y: 1, width: 12, height: 3 },
            { id: '乙区', x: 2, y: 4, width: 12, height: 3 },
        ],
        signing: {
            reference: [
                { regionId: '甲区', meanRange: [46, 54] },
                { regionId: '乙区', meanRange: [41, 48] },
            ],
            pair: { a: '甲区', b: '乙区', threshold: 5 },
            heatThreshold: 45,
        },
    };
}
