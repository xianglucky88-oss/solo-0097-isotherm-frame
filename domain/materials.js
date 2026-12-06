import { finite, integer, positive, requireThat, sequence, text } from './guard.js';

// 解析每块材质的正倍率线性档：温度 = 原码 × 增益 + 截距，且原码须落在工作区间内。
export function parseMaterials(raw, width, height, low, high) {
    const pack = raw.materials ?? {};
    const entries = sequence(pack.materials, 1, 6, '材质表');
    const ids = new Set();
    const materials = entries.map(entry => {
        const id = text(entry?.id, 24, '材质号');
        requireThat(!ids.has(id), `材质号 ${id} 重复。`);
        ids.add(id);
        const gears = sequence(entry.gears, 1, 6, `材质 ${id} 的档位`).map((gear, gearIndex) => {
            const [gearLow, gearHigh] = sequence(gear.range, 2, 2, `材质 ${id} 第 ${gearIndex + 1} 档工作区间`);
            integer(gearLow, low, high - 1, '档位工作下限');
            integer(gearHigh, gearLow + 1, high, '档位工作上限');
            return {
                id: text(gear.id, 24, '档位号'),
                gain: positive(gear.gain, 100, '档位增益'),
                bias: finite(gear.bias, -4000, 4000, '档位截距'),
                low: gearLow,
                high: gearHigh,
            };
        });
        const gearNames = new Set();
        for (const gear of gears) {
            requireThat(!gearNames.has(gear.id), `材质 ${id} 的档位号 ${gear.id} 重复。`);
            gearNames.add(gear.id);
        }
        return { id, gears };
    });
    const byId = new Map(materials.map(material => [material.id, material]));
    const grid = sequence(rawGrid(raw), width * height, width * height, '材质栅格').map((value, index) => {
        if (value === null || value === undefined)
            return null;
        const id = text(value, 24, '像素材质号');
        requireThat(byId.has(id), `像素 ${index} 的材质号 ${id} 未在材质表中登记。`);
        return id;
    });
    return { materials, byId, grid };
}

function rawGrid(raw) {
    if (raw.materialGrid)
        return raw.materialGrid;
    if (raw.materials?.grid)
        return raw.materials.grid;
    throw new Error('材质栅格 materialGrid 缺失。');
}

// 接触测温参考区在原矩形测区上叠加均温范围；配对区用于甲乙温差签样。
export function parseSigning(raw, regions) {
    const reference = sequence(raw.reference, 1, 12, '接触测温参考区').map(part => {
        const hit = regions.find(region => region.id === part.regionId);
        requireThat(hit, `参考区 ${part.regionId} 必须对应已登记的测区。`);
        const [meanLow, meanHigh] = sequence(part.meanRange, 2, 2, `参考区 ${part.regionId} 的均温范围`);
        finite(meanLow, -500, 2500, '均温下限');
        finite(meanHigh, meanLow, 2500, '均温上限');
        return { regionId: hit.id, meanLow, meanHigh };
    });
    const referenced = new Set(reference.map(part => part.regionId));
    let pair = null;
    if (raw.pair) {
        const a = text(raw.pair.a, 40, '甲参考区');
        const b = text(raw.pair.b, 40, '参考区');
        requireThat(referenced.has(a) && referenced.has(b) && a !== b, '甲乙参考区必须是两个不同的已登记参考区。');
        pair = { a, b, threshold: finite(raw.pair.threshold, -500, 2500, '温差签样门槛') };
    }
    return { reference, pair, heatThreshold: finite(raw.heatThreshold ?? raw.heat_threshold ?? 35, -500, 2500, '像素热阈') };
}
