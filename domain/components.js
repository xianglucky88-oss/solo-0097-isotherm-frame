// 连续热区组件由 continuous.labelComponents 计算（双线性场下的过阈连通）。
// 此适配层把分析结果整理为视图层使用的热区读数。
export function componentList(result) {
    return result.components.map(c => ({
        id: c.id,
        area: c.area,                 // 热面积（单元单位，1 单元 = 1 像素面积）
        nodeCount: c.nodeCount,
        peak: c.peak,
        peakNode: c.peakNode,
        peakNodeXY: c.peakNodeXY,
        box: c.box,
    }));
}
