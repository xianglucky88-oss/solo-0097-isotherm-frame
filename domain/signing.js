import { offset } from './raster.js';

// 一个档组为每个材质选定恰好一个档位；全片同材质永远同档。
export function enumerateGearSets(materials) {
    let sets = [[]];
    for (const material of materials) {
        const next = [];
        for (const chosen of sets)
            for (const gear of material.gears)
                next.push([...chosen, { materialId: material.id, gear }]);
        sets = next;
    }
    return sets;
}

// 档组下的像素温度：沿用原量程、遮罩和缺测；有材质的像素还须落在该档工作区间内。
function degreeAt(pixel, materialId, gear, spec) {
    if (pixel.status !== 'valid')
        return null;
    if (!materialId)
        return pixel.degrees;
    if (!gear || pixel.raw < gear.low || pixel.raw > gear.high)
        return null;
    return pixel.raw * gear.gain + gear.bias;
}

function evaluateRegions(choice, spec, pixels, materialOf) {
    const gearByMaterial = new Map(choice.map(item => [item.materialId, item.gear]));
    const degrees = new Array(pixels.length);
    for (const pixel of pixels) {
        const materialId = materialOf[pixel.index];
        degrees[pixel.index] = degreeAt(pixel, materialId, materialId ? gearByMaterial.get(materialId) : null, spec);
    }
    const areaOf = new Map(spec.regions.map(region => [region.id, region.width * region.height]));
    const stats = new Map();
    for (const part of spec.signing.reference) {
        const region = spec.regions.find(item => item.id === part.regionId);
        let count = 0, sum = 0, maximum = -Infinity;
        for (let y = region.y; y < region.y + region.height; y++)
            for (let x = region.x; x < region.x + region.width; x++) {
                const value = degrees[offset(spec.width, x, y)];
                if (value === null)
                    continue;
                count++;
                sum += value;
                maximum = Math.max(maximum, value);
            }
        const coverage = count / areaOf.get(region.id);
        // 任一参考区覆盖不足即扣样：该档组整体不相容。
        if (count === 0 || coverage < spec.minCoverage) {
            stats.set(part.regionId, { regionId: part.regionId, count, coverage, usable: false, mean: null, peak: null, inRange: false });
            continue;
        }
        const mean = sum / count;
        stats.set(part.regionId, { regionId: part.regionId, count, coverage, usable: true, mean, peak: maximum, inRange: mean >= part.meanLow && mean <= part.meanHigh });
    }
    return { degrees, stats };
}

function summarizeDifference(regionStats, signing) {
    if (!signing.pair)
        return null;
    const a = regionStats.get(signing.pair.a), b = regionStats.get(signing.pair.b);
    if (!a?.usable || !b?.usable)
        return null;
    const difference = a.mean - b.mean;
    return { a: a.mean, b: b.mean, difference, passes: difference >= signing.pair.threshold };
}

// 像素过热三级：必过热（每个相容档组都越阈）、可能过热（部分越阈）、从不过热。
function classifyHeat(pixels, degreesBySet, heatThreshold) {
    const level = new Uint8Array(pixels.length);
    for (const pixel of pixels) {
        if (pixel.status !== 'valid') {
            level[pixel.index] = 3; // 无效像素不参与三级判读
            continue;
        }
        let everHot = false, everCool = false, observed = false;
        for (const degrees of degreesBySet) {
            const value = degrees[pixel.index];
            if (value === null)
                continue;
            observed = true;
            if (value >= heatThreshold)
                everHot = true;
            else
                everCool = true;
        }
        if (!observed)
            level[pixel.index] = 3; // 在所有相容档组都落在工作区间外
        else
            level[pixel.index] = everHot && everCool ? 1 : everHot ? 0 : 2;
    }
    return level;
}

export function solveSigning(spec, pixels) {
    if (!spec.materials || !spec.signing)
        return null;
    const materialOf = spec.grid;
    const gearSets = enumerateGearSets(spec.materials);
    const evaluations = gearSets.map(choice => {
        const { degrees, stats } = evaluateRegions(choice, spec, pixels, materialOf);
        const compatible = [...stats.values()].every(stat => stat.usable && stat.inRange);
        const difference = compatible ? summarizeDifference(stats, spec.signing) : null;
        return { choice, degrees, regionStats: [...stats.values()], compatible, difference };
    });
    const compatible = evaluations.filter(item => item.compatible);
    const failed = new Set(evaluations.flatMap(item => item.regionStats.filter(stat => !stat.usable).map(stat => stat.regionId)));
    const coverageFailures = spec.signing.reference.map(part => part.regionId).filter(regionId => failed.has(regionId));
    let bound = null;
    if (compatible.length && spec.signing.pair && compatible.every(item => item.difference)) {
        const values = compatible.map(item => item.difference.difference);
        bound = {
            pair: spec.signing.pair,
            lower: Math.min(...values),
            upper: Math.max(...values),
            signed: Math.min(...values) >= spec.signing.pair.threshold,
        };
    }
    const heatLevel = compatible.length
        ? classifyHeat(pixels, compatible.map(item => item.degrees), spec.signing.heatThreshold)
        : new Uint8Array(pixels.length).fill(3);
    return {
        totalGearSets: gearSets.length,
        evaluations,
        compatible,
        coverageFailures,
        bound,
        heatLevel,
        solvable: compatible.length > 0,
    };
}
