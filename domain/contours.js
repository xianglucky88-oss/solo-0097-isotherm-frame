// 等阈轮廓适配层：真实几何来自 isocontour.buildContours，这里提供给视图层的汇总与几何访问。
// 链端点语义：closed=闭合环；cut=图幅截边；missing=缺测/无效边界；isotherm=有效域内等温端点；junction=鞍点交汇。
export function contourChains(result) {
    return result.contours;
}

export function contourSummary(result) {
    const chains = contourChains(result);
    const tally = { closed: 0, cut: 0, missing: 0, isotherm: 0 };
    for (const chain of chains) {
        if (chain.closed && chain.startBoundary === 'closed')
            tally.closed++;
        for (const b of [chain.startBoundary, chain.endBoundary])
            if (b && b !== 'closed')
                tally[b]++;
    }
    return { chainCount: chains.length, ...tally };
}

// 端点分类的中文标签（区分等温端点与缺测或图幅截边）。
export const boundaryLabel = {
    closed: '闭合环',
    cut: '图幅截边',
    missing: '缺测边界',
    isotherm: '等温端点',
};
