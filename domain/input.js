import { finite, integer, revision, sequence, requireThat } from './guard.js';
import { offset } from './raster.js';
export function input(raw) {
    revision(raw);
    const width = integer(raw.width, 1, 256, '宽度'), height = integer(raw.height, 1, 256, '高度'), size = width * height;
    const values = sequence(raw.values, size, size, '样本阵列').map(v => v === null ? null : integer(v, 0, 65535, '原始样本'));
    const invalid = new Set(sequence(raw.invalid ?? [], 0, size, '无效点').map(p => {
        const [x, y] = sequence(p, 2, 2, '像素');
        return offset(width, integer(x, 0, width - 1, 'x'), integer(y, 0, height - 1, 'y'));
    }));
    const [low, high] = sequence(raw.saturation, 2, 2, '量程');
    integer(low, 0, 65534, '量程下限');
    integer(high, low + 1, 65535, '量程上限');
    const palette = sequence(raw.palette, 2, 2, '色域').map(v => finite(v, -500, 2500, '色域温度'));
    requireThat(palette[0] < palette[1], '色域区间须递增。');
    const names = new Set();
    const regions = sequence(raw.regions, 1, 12, '测区').map(r => {
        requireThat(typeof r?.id === 'string' && r.id.trim() && r.id.length <= 40 && !names.has(r.id), '测区名称须唯一且在 1–40 字。');
        names.add(r.id);
        // 支持非整数测区：边界可落在格点之间，按单元参数精确裁剪。
        const x = finite(r.x, 0, width - 1, '区域 x'), y = finite(r.y, 0, height - 1, '区域 y');
        const w = finite(r.width, 1e-6, width - x, '区域宽'), h = finite(r.height, 1e-6, height - y, '区域高');
        return { id: r.id, x, y, width: w, height: h };
    });
    return { width, height, values, invalid, low, high, palette, regions, gain: finite(raw.gain, .00001, 10, '标定增益'), bias: finite(raw.bias, -2000, 2000, '标定截距'), threshold: finite(raw.threshold, -500, 2500, '热阈'), comparison: finite(raw.comparison, -500, 2500, '对照阈'), minCoverage: finite(raw.minCoverage, 0, 1, '最小覆盖率') };
}
