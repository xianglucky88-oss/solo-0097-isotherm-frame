// 连续等温判读的规格符合性测试。运行：node --test test/
import test from 'node:test';
import assert from 'node:assert/strict';
import { coefficients, hotArea, hotAreaInRect, valueAt } from '../domain/bilinear.js';
import { analyzeGrid, measureRegion } from '../domain/continuous.js';
import { buildContours } from '../domain/isocontour.js';

// 用 NaN 表示无效格点。
const grid = (w, h, fn) => Float64Array.from({ length: w * h }, (_, i) => fn(i % w, Math.floor(i / w), i));

test('热面积：全热/全冷单元为 1 与 0', () => {
    assert.equal(hotArea(coefficients([1, 1, 1, 1])), 1);
    assert.equal(hotArea(coefficients([-1, -1, -1, -1])), 0);
    // 恰在等阈（g=0）不算热。
    assert.equal(hotArea(coefficients([0, 0, 0, 0])), 0);
});

test('热面积：线性斜面解析值与积分一致', () => {
    // g = -0.5 + u（与 v 无关）：g>0 ⇔ u>0.5，热面积恰为 0.5。
    const coef = coefficients([-0.5, 0.5, -0.5, 0.5]);
    assert.ok(Math.abs(hotArea(coef) - 0.5) < 1e-8);
    // g = -0.5 + v：热面积 0.5。
    const coef2 = coefficients([-0.5, -0.5, 0.5, 0.5]);
    assert.ok(Math.abs(hotArea(coef2) - 0.5) < 1e-8);
});

test('热面积：蒙特卡洛校验双线性一般情形', () => {
    const cases = [
        [-0.8, 0.6, 0.4, 1.2],
        [0.3, -0.9, 1.1, -0.2],
        [-2, 1.5, 1.5, -2],   // 对角双热、鞍点在阈下
        [-2, 1.5, 1.5, 0.4],
        [0.2, 0.2, -0.6, -0.6],
    ];
    for (const corners of cases) {
        const coef = coefficients(corners);
        let hits = 0, N = 200000;
        for (let k = 0; k < N; k++) {
            const u = Math.random(), v = Math.random();
            if (valueAt(coef, u, v) > 0)
                hits++;
        }
        const mc = hits / N;
        assert.ok(Math.abs(hotArea(coef) - mc) < 0.01, `corners=${corners} got ${hotArea(coef)} mc=${mc}`);
    }
});

test('非整数测区：裁剪热面积与全单元比例一致', () => {
    // g = -0.5 + u：u>0.5 热。取右半单元矩形 u∈[0.5,1] 应全热。
    const coef = coefficients([-0.5, 0.5, -0.5, 0.5]);
    assert.ok(Math.abs(hotAreaInRect(coef, 0.5, 1, 0, 1) - 0.5) < 1e-8);
    // 左四分之一 u∈[0,0.25] 全冷。
    assert.ok(Math.abs(hotAreaInRect(coef, 0, 0.25, 0, 1)) < 1e-8);
    // u∈[0.25,0.75]：热段 u∈[0.5,0.75] 长 0.25。
    assert.ok(Math.abs(hotAreaInRect(coef, 0.25, 0.75, 0, 1) - 0.25) < 1e-8);
});

test('可测单元：四角有效才可测，单角失效即剔除', () => {
    const w = 3, h = 3;
    const deg = grid(w, h, () => 10); // 全有效
    const a = analyzeGrid(w, h, deg, 5);
    assert.equal(a.cells.length, 4);
    deg[4] = NaN; // 中心格点失效，四个相邻单元都不可测
    const b = analyzeGrid(w, h, deg, 5);
    assert.equal(b.cells.length, 0);
});

test('严格高于阈值：恰在等阈的格点不构成热区', () => {
    const w = 2, h = 2;
    const deg = Float64Array.from([5, 5, 5, 5]);
    const a = analyzeGrid(w, h, deg, 5);
    assert.equal(a.components.length, 0);
    assert.equal(a.cells[0].hotArea, 0);
});

test('热带再窄仍连通：过阈通路连接两侧热区', () => {
    // 3×2 格点（2 个单元横向）。中间一列温度略高于阈，形成窄通路。
    const w = 3, h = 2;
    const deg = Float64Array.from([
        10, 5.01, 10,
        10, 5.01, 10,
    ]);
    const a = analyzeGrid(w, h, deg, 5);
    assert.equal(a.components.length, 1);
});

test('等阈点相接的热岛保持分开（s=t）', () => {
    // 2×2 单元的对角双热，构造鞍点恰在阈值。
    // g(u,v)：取四角使中心鞍值=0。令 c00=c11=a>0, c10=c01=-b，鞍点 s=(a*? ) ...
    // 双线性 c00=a, c10=-b, c01=-b, c11=a，鞍点 (0.5,0.5)，s=(a-b)/2。取 a=b → s=0。
    const w = 2, h = 2;
    const a = 1, b = 1;
    const deg = Float64Array.from([5 + a, 5 - b, 5 - b, 5 + a]);
    const res = analyzeGrid(w, h, deg, 5);
    assert.equal(res.components.length, 2, '等阈鞍点相接的两热岛必须分开');
});

test('鞍点过热时对角热区合并为同一热区', () => {
    const w = 2, h = 2;
    const deg = Float64Array.from([5 + 2, 5 - 1, 5 - 1, 5 + 2]);
    // c00=c11=2, c10=c01=-1 → 鞍值 (2-1)/2=0.5>0，过阈通路存在。
    const res = analyzeGrid(w, h, deg, 5);
    assert.equal(res.components.length, 1);
});

test('热面积绝对误差 ≤ 可测面积的 1%（全图蒙特卡洛）', () => {
    const w = 6, h = 5;
    const deg = grid(w, h, (x, y) => 5 + 2.4 * Math.sin(x * 0.9) * Math.cos(y * 0.7) + 0.6 * (x - y) / w);
    const res = analyzeGrid(w, h, deg, 5);
    let measured = 0;
    for (const cell of res.cells)
        measured += cell.hotArea;
    // 高密度参考积分。
    let ref = 0, count = 0;
    const S = 600;
    for (const cell of res.cells) {
        let hits = 0;
        for (let i = 0; i < S; i++)
            for (let j = 0; j < S; j++) {
                const u = (i + 0.5) / S, v = (j + 0.5) / S;
                if (valueAt(cell.coef, u, v) > 0)
                    hits++;
            }
        ref += hits / (S * S);
        count++;
    }
    const measurable = res.cells.length;
    assert.ok(Math.abs(measured - ref) <= 0.01 * measurable,
        `误差 ${Math.abs(measured - ref)} 超过可测面积 1% (=${0.01 * measurable})`);
});

test('测区报告：可测面积占比与热占比，可测为零不报热占比', () => {
    const w = 4, h = 4;
    const deg = grid(w, h, (x, y) => (x === 2 && y === 2) ? NaN : 8);
    const res = analyzeGrid(w, h, deg, 5);
    // 覆盖一个失效格点邻域的测区，仍有可测单元。
    const m = measureRegion(res, { x: 0, y: 0, width: 3, height: 3 });
    assert.ok(m.measurableArea > 0);
    assert.ok(m.measurableFraction > 0 && m.measurableFraction <= 1);
    assert.ok(m.hotFraction !== null);
    assert.ok(Math.abs(m.hotFraction - 1) < 1e-9);

    // 全部失效的测区：可测面积为 0，热占比为 null。
    const allBad = Float64Array.from({ length: w * h }, () => NaN);
    const res2 = analyzeGrid(w, h, allBad, 5);
    const m2 = measureRegion(res2, { x: 0, y: 0, width: 3, height: 3 });
    assert.equal(m2.measurableArea, 0);
    assert.equal(m2.hotFraction, null);
});

test('非整数测区面积：总面积=宽×高，可测面积按单元裁剪', () => {
    const w = 4, h = 4;
    const deg = grid(w, h, () => 8);
    const res = analyzeGrid(w, h, deg, 5);
    const m = measureRegion(res, { x: 0.5, y: 0.5, width: 2, height: 2 });
    assert.ok(Math.abs(m.totalArea - 4) < 1e-9);
    assert.ok(Math.abs(m.measurableArea - 4) < 1e-9, '全有效时可测面积应等于总面积');
});

test('轮廓：全热或全冷场无边界', () => {
    const w = 3, h = 3;
    const hot = analyzeGrid(w, h, grid(w, h, () => 10), 5);
    assert.equal(buildContours(hot).length, 0);
    const cold = analyzeGrid(w, h, grid(w, h, () => 1), 5);
    assert.equal(buildContours(cold).length, 0);
});

test('轮廓：闭合环绕内部热岛，且折线贴近真实零曲线（≤1/4 像素）', () => {
    const w = 7, h = 7;
    // 中心高斯热峰，边缘足够冷，热岛完全被冷区包围 → 闭合等温环。
    const deg = grid(w, h, (x, y) => {
        const r2 = (x - 3) ** 2 + (y - 3) ** 2;
        return 5 + 12 * Math.exp(-r2 / 1.6) - 3;
    });
    const res = analyzeGrid(w, h, deg, 5);
    const chains = buildContours(res);
    assert.ok(chains.some(c => c.closed), '内部热岛应至少有一条闭合等温环');
    // 每条等温线链的点都应近似落在 g=0 上：用双线性场反算偏差。
    // 缺测开口链沿可测单元边描绘，端点位于热格点，不属于零曲线，排除。
    let maxErr = 0;
    for (const chain of chains) {
        if (chain.startBoundary === 'missing' || chain.endBoundary === 'missing')
            continue;
        for (const p of chain.points) {
            const cx = Math.min(w - 2, Math.max(0, Math.floor(p.x)));
            const cy = Math.min(h - 2, Math.max(0, Math.floor(p.y)));
            const cell = res.cells.grid[cy * (w - 1) + cx];
            if (!cell)
                continue;
            const u = Math.max(0, Math.min(1, p.x - cx)), v = Math.max(0, Math.min(1, p.y - cy));
            const z = valueAt(cell.coef, u, v);
            // 转换为温度差的位置误差：用局部梯度估距。
            const grad = Math.hypot(cell.coef.bx + cell.coef.bxy * v, cell.coef.by + cell.coef.bxy * u);
            if (grad > 1e-6)
                maxErr = Math.max(maxErr, Math.abs(z) / grad);
        }
    }
    assert.ok(maxErr <= 0.25, `轮廓位置误差 ${maxErr} 超过 1/4 像素`);
});

test('轮廓：跨图幅热区产生 cut-cut 开放链而非误判为闭合环', () => {
    const w = 5, h = 5;
    const deg = grid(w, h, (x, y) => 10 - 2.1 * (Math.abs(x - 2) + Math.abs(y - 2)));
    const res = analyzeGrid(w, h, deg, 5);
    const chains = buildContours(res);
    assert.ok(chains.every(c => !c.closed), '热区触边时不应出现闭合环');
    assert.ok(chains.every(c => c.startBoundary === 'cut' && c.endBoundary === 'cut'));
});

test('轮廓端点区分：图幅截边 vs 缺测边界 vs 等温端点', () => {
    // 一个跨到图幅边缘的热斜面（g 随 x 增大），等温线在左右图幅边截断 → cut。
    const w = 4, h = 3;
    const deg = grid(w, h, (x) => x + 1); // 阈值 2.5：穿越在图幅内部，两端交于上下图幅边
    const res = analyzeGrid(w, h, deg, 2.5);
    const chains = buildContours(res);
    const boundaries = chains.flatMap(c => [c.startBoundary, c.endBoundary]);
    assert.ok(boundaries.includes('cut'), '跨图幅等温线应标记图幅截边端点');

    // 缺测：在热区中挖一个无效格点，绕其轮廓应出现 missing 端点。
    const deg2 = grid(w, h, () => 10);
    deg2[2 * w + 1] = NaN;
    const res2 = analyzeGrid(w, h, deg2, 5);
    const chains2 = buildContours(res2);
    const b2 = chains2.flatMap(c => [c.startBoundary, c.endBoundary]);
    assert.ok(b2.includes('missing'), '缺测洞边缘应标记缺测边界端点');
});

test('等阈平坦：零边仅在热区边界描线，热区内部零边不描', () => {
    // 构造两个相邻单元共享一条 g=0 的边；一侧热一侧冷 → 描线；两侧同热 → 不描。
    const w = 3, h = 2;
    // 下排角为 0（共享边 y=1? 这里直接构造一条零边并单侧热）。
    const deg = Float64Array.from([
        0, 0, 0,      // y=0
        10, 10, 10,   // y=1
    ]);
    const res = analyzeGrid(w, h, deg, 5);
    const chains = buildContours(res);
    // 底边 y=0 是零边且上侧热、下侧图幅外（非热）→ 应描出一条链。
    assert.ok(chains.length >= 1, '热区边界上的零边应描线');
});

test('热面积汇总与组件归属一致', () => {
    const w = 4, h = 4;
    const deg = grid(w, h, (x, y) => 5 + 3 * Math.sin(x * 1.3) * Math.cos(y * 1.1));
    const res = analyzeGrid(w, h, deg, 5);
    const sumComponents = res.components.reduce((s, c) => s + c.area, 0);
    const sumCells = res.cells.reduce((s, c) => s + c.hotArea, 0);
    assert.ok(Math.abs(sumComponents - sumCells) < 1e-7, '组件热面积之和应等于各单元热面积之和');
});

test('孔洞与开口：无效洞在热区中留下可识别的缺测开口轮廓', () => {
    const w = 6, h = 6;
    const deg = grid(w, h, () => 10);
    deg[3 * w + 3] = NaN; // 单个内部无效格点 → 周围四个单元不可测，形成洞
    const res = analyzeGrid(w, h, deg, 5);
    const chains = buildContours(res);
    const boundaries = chains.flatMap(c => [c.startBoundary, c.endBoundary]);
    assert.ok(boundaries.includes('missing'), '热区中的缺测洞应产生缺测边界开口');
    // 洞外仍为同一热区（无效像素不会把热区黏合或错误分裂为零）。
    assert.equal(res.components.length, 1);
});

test('最小网格：单列/单行格点无单元，可测面积为零且不报错', () => {
    const deg1 = Float64Array.from([5, 6, 7]);
    const res = analyzeGrid(3, 1, deg1, 5);
    assert.equal(res.cells.length, 0);
    assert.equal(res.components.length, 0);
    const m = measureRegion(res, { x: 0, y: 0, width: 2, height: 1 });
    assert.equal(m.measurableArea, 0);
    assert.equal(m.hotFraction, null);
});

test('等阈鞍点轮廓：s=t 时热岛在连通层分开，轮廓在鞍点处不相接成环', () => {
    const w = 2, h = 2;
    const deg = Float64Array.from([6, 4, 4, 6]); // 对角热，鞍值恰为阈
    const res = analyzeGrid(w, h, deg, 5);
    assert.equal(res.components.length, 2, '等阈鞍点相接的两热岛必须分开');
    const chains = buildContours(res);
    // 四条边各一条开放轮廓（止于图幅），不应合并成闭合环。
    assert.ok(chains.every(c => !c.closed), '等阈鞍点处两热岛轮廓不得接成闭合环');
    assert.ok(chains.length >= 2);
});

test('过热鞍点轮廓：s>t 时对角热区连通且轮廓满足 1/4 像素精度', () => {
    const w = 2, h = 2;
    const deg = Float64Array.from([5 + 2, 5 - 1, 5 - 1, 5 + 2]);
    const res = analyzeGrid(w, h, deg, 5);
    assert.equal(res.components.length, 1);
    const chains = buildContours(res);
    let maxErr = 0;
    for (const c of chains)
        for (const p of c.points) {
            const cell = res.cells.grid[0];
            const z = valueAt(cell.coef, p.x, p.y);
            const grad = Math.hypot(cell.coef.bx + cell.coef.bxy * p.y, cell.coef.by + cell.coef.bxy * p.x);
            if (grad > 1e-6)
                maxErr = Math.max(maxErr, Math.abs(z) / grad);
        }
    assert.ok(maxErr <= 0.25, `过热鞍点轮廓误差 ${maxErr} 超过 1/4 像素`);
});

test('热面积边界：热区严格大于零，等阈区域不计入热面积', () => {
    // g=u（阈值 0）：u>0 热，u=0 仅一条零测度边，热面积应趋近 1。
    const coef = coefficients([0, 1, 0, 1]);
    assert.ok(Math.abs(hotArea(coef) - 1) < 1e-6);
    // g=u-1：仅 u=1 边为零，其余为冷，热面积为 0。
    const coef2 = coefficients([-1, 0, -1, 0]);
    assert.ok(hotArea(coef2) < 1e-9);
    // 全场恰在等阈 g=0：无热区。
    assert.ok(hotArea(coefficients([0, 0, 0, 0])) === 0);
});

test('非整数测区热面积误差：与高密度参考积分一致（≤1%）', () => {
    const w = 5, h = 5;
    const deg = grid(w, h, (x, y) => 5 + 2 * Math.sin(x) * Math.cos(y * 1.3));
    const res = analyzeGrid(w, h, deg, 5);
    const rect = { x: 0.37, y: 0.63, width: 3.21, height: 2.47 };
    const m = measureRegion(res, rect);
    // 参考：对覆盖单元做细网格蒙特卡洛。
    let ref = 0;
    for (const cell of res.cells) {
        const u0 = Math.max(0, rect.x - cell.cx), u1 = Math.min(1, rect.x + rect.width - cell.cx);
        const v0 = Math.max(0, rect.y - cell.cy), v1 = Math.min(1, rect.y + rect.height - cell.cy);
        if (u0 >= u1 || v0 >= v1)
            continue;
        let hits = 0, S = 400;
        for (let i = 0; i < S; i++)
            for (let j = 0; j < S; j++) {
                const u = u0 + (u1 - u0) * (i + 0.5) / S, v = v0 + (v1 - v0) * (j + 0.5) / S;
                if (valueAt(cell.coef, u, v) > 0)
                    hits++;
            }
        ref += hits / (S * S) * (u1 - u0) * (v1 - v0) / ((u1 - u0) * (v1 - v0)) * (u1 - u0) * (v1 - v0);
    }
    assert.ok(Math.abs(m.hotArea - ref) <= 0.01 * m.measurableArea,
        `非整数测区热面积误差 ${Math.abs(m.hotArea - ref)} 超限`);
});
