// 像素级辅助掩码：连续判读的热区/轮廓由 continuous + isocontour 负责，
// 这里仅为「阈值差分」位图提供格点分类（无效格点不归入任何温度类）。
// 类别：0 均未达，1 仅达主阈，2 仅达对照阈，3 双阈均达，4 无效。
export function contrast(pixels, first, second) {
    return Uint8Array.from(pixels, p => {
        if (p.status !== 'valid')
            return 4;
        const a = p.degrees > first, b = p.degrees > second;
        return Number(a) + 2 * Number(b);
    });
}

// 格点是否严格过热（供位图高亮等使用）。
export function hotAt(pixels, threshold) {
    return Uint8Array.from(pixels, p => Number(p.status === 'valid' && p.degrees > threshold));
}
