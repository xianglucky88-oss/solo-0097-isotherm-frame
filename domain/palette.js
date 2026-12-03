const stops = [[22, 27, 50], [49, 52, 111], [154, 59, 116], [226, 99, 61], [245, 177, 76], [255, 245, 171]];
export function color(value, [min, max]) {
    const position = Math.max(0, Math.min(1, (value - min) / (max - min))) * (stops.length - 1), index = Math.min(stops.length - 2, Math.floor(position)), fraction = position - index;
    return stops[index].map((v, i) => Math.round(v + (stops[index + 1][i] - v) * fraction));
}
export const invalidColors = { missing: [56, 72, 78], masked: [93, 118, 130], saturated: [226, 231, 231] };
