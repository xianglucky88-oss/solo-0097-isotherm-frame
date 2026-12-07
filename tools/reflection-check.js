import assert from 'node:assert/strict';
import {
  analyzeOrder,
  createTwoCellOrder,
  runAcceptance,
  buildDownloadReport,
  buildCsvReport,
} from '../domain/reflection.js';

const acceptance = runAcceptance();
console.log('reflection acceptance');
for (const check of acceptance.checks) console.log(`  ✓ ${check}`);

const result = analyzeOrder(createTwoCellOrder(8), { closedPaths: ['B-to-A'] });
const report = buildDownloadReport(result);
assert.equal(report.regionConclusions[0].conclusion, '待补证');
assert.match(buildCsvReport(result), /甲/);
assert.match(buildCsvReport(result), /随温场可能越界/);

// 额外检查多程循环反射与区间极值不会把独立区间误当同场组合。
const cyclic = {
  schema: 'deep-groove-reflection/v1',
  threshold: 10,
  camera: [0, 100],
  grid: { rows: 2, cols: 1 },
  calibration: { slope: 1, intercept: 0 },
  cells: [
    { id: 'A', row: 0, col: 0, temperatureRange: [0, 10], observation: { kind: 'exact', value: 10 } },
    { id: 'B', row: 1, col: 0, temperatureRange: [0, 10], observation: { kind: 'missing' } },
  ],
  reflections: [
    { id: 'A-B', from: 'A', to: 'B', ratio: 0.25 },
    { id: 'B-A', from: 'B', to: 'A', ratio: 0.25 },
  ],
  region: { id: 'R', cells: ['A', 'B'] },
};
const cyclicResult = analyzeOrder(cyclic);
assert.equal(cyclicResult.feasible, true);
// y_A = T_A + .25 y_B; y_B = T_B + .25 y_A => y_A = (T_A + .25 T_B)/.9375.
// y_A=10 => T_A + .25 T_B = 9.375; T_B∈[0,10], so T_A∈[6.875,9.375].
const a = cyclicResult.cells.find(cell => cell.id === 'A');
assert.ok(Math.abs(a.temperatureRange.min - 6.875) < 1e-8, `cyclic A min ${a.temperatureRange.min}`);
assert.ok(Math.abs(a.temperatureRange.max - 9.375) < 1e-8, `cyclic A max ${a.temperatureRange.max}`);
// 关闭 B→A 后仅剩 A→B：y_A'=T_A；变化直接由同场约束求出。
const cyclicShutter = analyzeOrder(cyclic, { closedPaths: ['B-A'] });
const aAfter = cyclicShutter.cells.find(cell => cell.id === 'A');
assert.ok(Math.abs(aAfter.afterBrightnessRange.min - 6.875) < 1e-8);
assert.ok(Math.abs(aAfter.afterBrightnessRange.max - 9.375) < 1e-8);
assert.ok(Math.abs(aAfter.changeRange.min - (-3.125)) < 1e-8, `change min ${aAfter.changeRange.min}`);
assert.ok(Math.abs(aAfter.changeRange.max - (-0.625)) < 1e-8, `change max ${aAfter.changeRange.max}`);

// 缺测格仍参与反射：删除乙观测不影响模型，且遮罩与缺测等价为无观测。
const masked = analyzeOrder({
  ...createTwoCellOrder(8),
  cells: createTwoCellOrder(8).cells.map(cell => cell.id === '乙'
    ? { ...cell, observation: { kind: 'masked' } }
    : cell),
}, { closedPaths: ['B-to-A'] });
assert.deepEqual(
  masked.cells.map(cell => [cell.id, cell.temperatureRange.min, cell.temperatureRange.max]),
  result.cells.map(cell => [cell.id, cell.temperatureRange.min, cell.temperatureRange.max]),
);

console.log('reflection checks passed');
