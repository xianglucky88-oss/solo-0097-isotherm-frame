// 深槽内壁反光：全片相容温场、反射多程传递、挡片前后区间与重拍量程状态。
// 纯 JavaScript ES Module，无第三方依赖；区间极值由内置两阶段单纯形求解。

export const REFLECTION_REPORT_VERSION = 'deep-groove-reflection/1';
export const MAX_CELLS = 64;
export const LABEL = Object.freeze({
  hot: '热',
  cold: '冷',
  pending: '待补证',
  revoked: '扣签',
});
export const RESHOOT_STATUS = Object.freeze({
  'always-measurable': '始终可量',
  'always-low-saturation': '必然低端饱和',
  'always-high-saturation': '必然高端饱和',
  'conditional-out-of-range': '随温场可能越界',
});

export class ReflectionOrderError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ReflectionOrderError';
  }
}

export class InfeasibleReflectionError extends Error {
  constructor(message, details = {}) {
    super(message);
    this.name = 'InfeasibleReflectionError';
    this.details = details;
  }
}

const NUMBER_EPS = 1e-10;
const PIVOT_EPS = 1e-11;
const OBJECTIVE_EPS = 1e-9;
const FEASIBLE_EPS = 1e-7;

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

function fail(message) {
  throw new ReflectionOrderError(message);
}

function finiteNumber(value, label, { min = -Infinity, max = Infinity, required = true } = {}) {
  if (value === undefined || value === null) {
    if (required) fail(`${label}缺失，须为有限数值。`);
    return null;
  }
  const number = Number(value);
  if (!Number.isFinite(number)) fail(`${label}必须是有限数值。`);
  if (number < min || number > max) fail(`${label}超出允许范围 [${min}, ${max}]。`);
  return number;
}

function pair(value, label, { allowEmpty = false } = {}) {
  if (Array.isArray(value) && value.length === 2) {
    const [low, high] = value.map(Number);
    if (!Number.isFinite(low) || !Number.isFinite(high)) fail(`${label}的两个端点都必须是有限数值。`);
    if (low > high) fail(`${label}区间下限不能大于上限。`);
    return [low, high];
  }
  if (isObject(value) && (value.min !== undefined || value.low !== undefined || value.lower !== undefined)
      && (value.max !== undefined || value.high !== undefined || value.upper !== undefined)) {
    const low = Number(value.min ?? value.low ?? value.lower);
    const high = Number(value.max ?? value.high ?? value.upper);
    if (!Number.isFinite(low) || !Number.isFinite(high)) fail(`${label}的两个端点都必须是有限数值。`);
    if (low > high) fail(`${label}区间下限不能大于上限。`);
    return [low, high];
  }
  if (allowEmpty) return null;
  fail(`${label}必须是 [下限, 上限] 形式。`);
}

function uniqueId(value, used, label) {
  const id = String(value ?? '').trim();
  if (!id) fail(`${label}必须有非空 id。`);
  if (used.has(id)) fail(`${label}标识“${id}”重复。`);
  used.add(id);
  return id;
}

function calibrationOf(raw, fallback, cellId) {
  let source = raw?.calibration ?? raw?.linearCalibration ?? raw?.emissionCalibration ?? raw?.emission ?? null;
  if (source === null || source === undefined) source = fallback ?? { slope: 1, intercept: 0 };
  let slope = 1;
  let intercept = 0;
  if (typeof source === 'number') {
    slope = finiteNumber(source, `格 ${cellId} 的标定斜率`);
  } else if (Array.isArray(source)) {
    if (source.length !== 2) fail(`格 ${cellId} 的线性标定须为 [斜率, 截距]。`);
    slope = finiteNumber(source[0], `格 ${cellId} 的标定斜率`);
    intercept = finiteNumber(source[1], `格 ${cellId} 的标定截距`);
  } else if (isObject(source)) {
    slope = finiteNumber(source.slope ?? source.gain ?? source.a ?? source.k ?? source.scale ?? 1, `格 ${cellId} 的标定斜率`);
    intercept = finiteNumber(source.intercept ?? source.bias ?? source.b ?? source.c ?? source.offset ?? 0, `格 ${cellId} 的标定截距`);
  } else {
    fail(`格 ${cellId} 的标定线性发光量无法识别。`);
  }
  return { slope, intercept };
}

function normalizeObservation(rawObservation, camera, cellId) {
  const observation = rawObservation ?? null;
  const base = { kind: 'missing', status: 'missing', constraints: [] };

  if (observation === null || observation === undefined) return base;
  if (typeof observation === 'number') {
    const value = finiteNumber(observation, `格 ${cellId} 的实测亮度`);
    return { kind: 'exact', status: 'valid', value, constraints: [{ type: 'exact', value }] };
  }
  if (typeof observation === 'string') {
    const text = observation.toLowerCase();
    if (text.includes('miss') || text.includes('缺测')) return { ...base, kind: 'missing', status: 'missing' };
    if (text.includes('mask') || text.includes('遮罩')) return { ...base, kind: 'masked', status: 'masked' };
    if (text.includes('low')) return lowSaturation(camera?.[0], null, cellId);
    if (text.includes('high')) return highSaturation(camera?.[1], null, cellId);
    fail(`格 ${cellId} 的观测字符串“${observation}”无法识别。`);
  }
  if (!isObject(observation)) fail(`格 ${cellId} 的观测格式无法识别。`);

  const statusText = String(observation.kind ?? observation.type ?? observation.status ?? observation.state ?? '').toLowerCase();
  if (statusText.includes('missing') || statusText.includes('缺测')) return { ...base, kind: 'missing', status: 'missing' };
  if (statusText.includes('mask') || statusText.includes('遮罩')) return { ...base, kind: 'masked', status: 'masked' };

  if (statusText.includes('low') || statusText.includes('低端饱和') || observation.lowSaturation === true) {
    return lowSaturation(
      observation.bound ?? observation.limit ?? observation.upper ?? observation.endpoint ?? camera?.[0],
      observation, cellId,
    );
  }
  if (statusText.includes('high') || statusText.includes('高端饱和') || observation.highSaturation === true) {
    return highSaturation(
      observation.bound ?? observation.limit ?? observation.lower ?? observation.endpoint ?? camera?.[1],
      observation, cellId,
    );
  }

  if (observation.value !== undefined && observation.value !== null) {
    const value = finiteNumber(observation.value, `格 ${cellId} 的实测亮度`);
    return { kind: 'exact', status: 'valid', value, constraints: [{ type: 'exact', value }] };
  }
  if (typeof observation.brightness === 'number') {
    const value = finiteNumber(observation.brightness, `格 ${cellId} 的实测亮度`);
    return { kind: 'exact', status: 'valid', value, constraints: [{ type: 'exact', value }] };
  }

  const rangeSource = observation.range ?? observation.interval ?? observation.brightnessRange
    ?? observation.brightness ?? observation.values ?? [observation.min ?? observation.low, observation.max ?? observation.high];
  const range = pair(rangeSource, `格 ${cellId} 的有效亮度范围`);
  return {
    kind: 'range',
    status: 'valid',
    min: range[0],
    max: range[1],
    constraints: [{ type: 'range', min: range[0], max: range[1] }],
  };
}

function lowSaturation(boundValue, raw, cellId) {
  const bound = finiteNumber(boundValue, `格 ${cellId} 低端饱和上界`);
  return {
    kind: 'low-bound', status: 'low-saturated', bound,
    raw: raw ?? undefined,
    constraints: [{ type: 'low-bound', bound }],
  };
}

function highSaturation(boundValue, raw, cellId) {
  const bound = finiteNumber(boundValue, `格 ${cellId} 高端饱和下界`);
  return {
    kind: 'high-bound', status: 'high-saturated', bound,
    raw: raw ?? undefined,
    constraints: [{ type: 'high-bound', bound }],
  };
}

export function normalizeOrder(input) {
  if (!isObject(input)) fail('工单必须是 JSON 对象。');
  if (input.version !== undefined && input.version !== 1 && input.version !== '1'
      && input.schema !== REFLECTION_REPORT_VERSION && input.type !== 'deep-groove-reflection') {
    // 新工单使用明确 schema；旧 version:1 热像工程不会进入本模块。
    if (input.schema !== 'deep-groove-reflection/v1') fail('无法识别的工单版本或 schema。');
  }

  const threshold = finiteNumber(input.threshold ?? input.hotThreshold ?? input.labelThreshold, '判热阈值');
  const cameraSource = input.camera ?? input.cameraRange ?? input.measurableRange ?? input.brightnessRange ?? input.range;
  const camera = pair(cameraSource, '相机可量量程');
  if (!(camera[0] < camera[1])) fail('相机可量量程下限必须小于上限。');

  const rawCells = input.cells ?? input.pixels ?? input.pixelCells ?? input.tiles;
  if (!Array.isArray(rawCells) || rawCells.length < 1) fail('工单至少包含一个接收格。');
  if (rawCells.length > MAX_CELLS) fail(`接收格最多 ${MAX_CELLS} 格，当前 ${rawCells.length} 格。`);

  const usedIds = new Set();
  const globalCalibration = input.calibration ?? input.linearCalibration ?? input.emissionCalibration ?? null;
  const gridRaw = isObject(input.grid) ? input.grid : {};
  const explicitCols = finiteNumber(input.columns ?? input.cols ?? gridRaw.columns ?? gridRaw.cols ?? gridRaw.width, '网格列数', { required: false, min: 1, max: MAX_CELLS });
  const explicitRows = finiteNumber(input.rows ?? input.height ?? gridRaw.rows ?? gridRaw.height, '网格行数', { required: false, min: 1, max: MAX_CELLS });
  const layoutCols = explicitCols ?? Math.ceil(Math.sqrt(rawCells?.length ?? 1));

  const cells = rawCells.map((raw, index) => {
    if (!isObject(raw)) fail(`第 ${index + 1} 格必须是对象。`);
    const id = uniqueId(raw.id ?? raw.name ?? raw.code ?? `C${index + 1}`, usedIds, `第 ${index + 1} 格`);
    const temperatureRange = pair(
      raw.temperatureRange ?? raw.tempRange ?? raw.wallTemperatureRange ?? raw.wallRange ?? raw.temperature
        ?? (raw.tMin !== undefined ? [raw.tMin, raw.tMax] : undefined),
      `格 ${id} 的壁温范围`,
    );
    const calibration = calibrationOf(raw, globalCalibration, id);
    const row = finiteNumber(raw.row ?? raw.y ?? raw.gridRow ?? Math.floor(index / layoutCols), `格 ${id} 的行号`, { required: false, min: 0, max: MAX_CELLS - 1 });
    const col = finiteNumber(raw.col ?? raw.x ?? raw.gridCol ?? index % layoutCols, `格 ${id} 的列号`, { required: false, min: 0, max: MAX_CELLS - 1 });
    const observation = normalizeObservation(raw.observation ?? raw.reading ?? raw.brightnessObservation
      ?? (raw.brightness !== undefined ? { value: raw.brightness } : null)
      ?? (raw.observationStatus !== undefined ? { kind: raw.observationStatus, bound: raw.saturationBound } : null),
    camera, id);
    return {
      id,
      index,
      row: Number(row),
      col: Number(col),
      temperatureRange,
      calibration,
      observation,
      masked: raw.masked === true || observation.status === 'masked',
    };
  });

  const idToIndex = new Map(cells.map(cell => [cell.id, cell.index]));
  const rawLinks = input.reflections ?? input.paths ?? input.reflectionPaths ?? input.links ?? [];
  if (!Array.isArray(rawLinks)) fail('反射通路必须是数组。');
  const linkIds = new Set();
  const incomingSum = new Array(cells.length).fill(0);
  const links = rawLinks.map((raw, index) => {
    if (!isObject(raw)) fail(`第 ${index + 1} 条反射通路必须是对象。`);
    const fromId = String(raw.from ?? raw.source ?? raw.origin ?? raw.fromId ?? '').trim();
    const toId = String(raw.to ?? raw.target ?? raw.receiver ?? raw.toId ?? '').trim();
    if (!idToIndex.has(fromId)) fail(`反射通路 ${index + 1} 的来源格“${fromId}”不存在。`);
    if (!idToIndex.has(toId)) fail(`反射通路 ${index + 1} 的接收格“${toId}”不存在。`);
    const ratio = finiteNumber(raw.ratio ?? raw.weight ?? raw.coefficient ?? raw.strength ?? raw.r ?? raw.proportion, `通路 ${fromId}→${toId} 的反射比例`, { min: 0, max: 1 });
    if (ratio >= 1) fail(`通路 ${fromId}→${toId} 的比例必须小于 1。`);
    let id = String(raw.id ?? raw.pathId ?? `L${index + 1}`);
    if (linkIds.has(id)) id = `${id}-${index + 1}`;
    linkIds.add(id);
    const from = idToIndex.get(fromId);
    const to = idToIndex.get(toId);
    incomingSum[to] += ratio;
    return {
      id,
      index,
      fromId,
      toId,
      from,
      to,
      ratio,
      label: `${fromId} → ${toId}`,
      registeredEnabled: raw.enabled !== false,
    };
  });
  incomingSum.forEach((sum, index) => {
    if (sum >= 1) fail(`接收格 ${cells[index].id} 的入反射比例和为 ${sum}，必须小于 1。`);
  });

  let regionSources = input.regions;
  if (input.region !== undefined && input.region !== null) {
    regionSources = Array.isArray(input.region) ? input.region : [input.region];
  }
  if (regionSources === undefined || regionSources === null) regionSources = [];
  if (!Array.isArray(regionSources)) fail('测区必须是数组或对象。');
  if (regionSources.length === 0) {
    regionSources = [{ id: 'all-cells', name: '全片测区', cells: cells.map(cell => cell.id) }];
  }
  const regionIds = new Set();
  const regions = regionSources.map((raw, index) => {
    if (!isObject(raw)) fail(`第 ${index + 1} 个测区必须是对象。`);
    const id = uniqueId(raw.id ?? `R${index + 1}`, regionIds, `第 ${index + 1} 个测区`);
    const name = String(raw.name ?? raw.label ?? id);
    let memberIds;
    if (Array.isArray(raw.cells ?? raw.cellIds ?? raw.members)) {
      memberIds = (raw.cells ?? raw.cellIds ?? raw.members).map(value => {
        if (typeof value === 'number' && Number.isInteger(value)) return cells[value]?.id;
        return String(value);
      });
    } else if (Array.isArray(raw.indices)) {
      memberIds = raw.indices.map(value => cells[Number(value)]?.id);
    } else if (isObject(raw.rect ?? raw.bounds ?? raw.area)) {
      const rect = raw.rect ?? raw.bounds ?? raw.area;
      const r0 = Number(rect.row ?? rect.y ?? rect.top ?? 0);
      const c0 = Number(rect.col ?? rect.x ?? rect.left ?? 0);
      const rh = Number(rect.rows ?? rect.height ?? rect.h ?? 1);
      const cw = Number(rect.cols ?? rect.width ?? rect.w ?? 1);
      memberIds = cells.filter(cell => cell.row >= r0 && cell.row < r0 + rh && cell.col >= c0 && cell.col < c0 + cw).map(cell => cell.id);
    } else {
      memberIds = cells.map(cell => cell.id);
    }
    memberIds = [...new Set(memberIds)];
    if (memberIds.length === 0) fail(`测区 ${id} 没有有效格。`);
    for (const memberId of memberIds) if (!idToIndex.has(memberId)) fail(`测区 ${id} 包含不存在的格“${memberId}”。`);
    return { id, name, cellIds: memberIds, indices: memberIds.map(memberId => idToIndex.get(memberId)) };
  });

  const maxRow = Math.max(...cells.map(cell => cell.row));
  const maxCol = Math.max(...cells.map(cell => cell.col));
  const rows = explicitRows ?? maxRow + 1;
  const cols = explicitCols ?? maxCol + 1;
  if (rows * cols > MAX_CELLS) fail('网格声明规模超过 64 格。');

  return {
    schema: REFLECTION_REPORT_VERSION,
    id: String(input.id ?? input.orderId ?? 'work-order'),
    title: String(input.title ?? input.name ?? '深槽反射工单'),
    threshold,
    camera,
    cells,
    links,
    regions,
    grid: { rows, cols },
    raw: input,
  };
}

export function reflectionMatrix(order, closedIds = new Set()) {
  const n = order.cells.length;
  const R = Array.from({ length: n }, () => new Array(n).fill(0));
  for (const link of order.links) {
    if (closedIds.has(link.id) || closedIds.has(link.label) || closedIds.has(String(link.index))) continue;
    R[link.to][link.from] = link.ratio;
  }
  return R;
}

export function inverseMatrix(matrix) {
  const n = matrix.length;
  const augmented = matrix.map((row, i) => [
    ...row.map(Number),
    ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)),
  ]);
  for (let col = 0; col < n; col += 1) {
    let pivot = col;
    for (let row = col + 1; row < n; row += 1) {
      if (Math.abs(augmented[row][col]) > Math.abs(augmented[pivot][col])) pivot = row;
    }
    if (Math.abs(augmented[pivot][col]) < 1e-14) throw new ReflectionOrderError('反射传递矩阵不可逆，不能计算多程反射。');
    [augmented[col], augmented[pivot]] = [augmented[pivot], augmented[col]];
    const divisor = augmented[col][col];
    for (let j = 0; j < 2 * n; j += 1) augmented[col][j] /= divisor;
    for (let row = 0; row < n; row += 1) {
      if (row === col) continue;
      const factor = augmented[row][col];
      if (Math.abs(factor) < 1e-15) continue;
      for (let j = 0; j < 2 * n; j += 1) augmented[row][j] -= factor * augmented[col][j];
    }
  }
  return augmented.map(row => row.slice(n));
}

export function buildCameraModel(order, closedIds = new Set()) {
  const R = reflectionMatrix(order, closedIds);
  const A = inverseMatrix(R.map((row, i) => row.map((value, j) => (i === j ? 1 - value : -value))));
  const n = order.cells.length;
  const coefficient = Array.from({ length: n }, () => new Array(n).fill(0));
  const constant = new Array(n).fill(0);
  for (let receiver = 0; receiver < n; receiver += 1) {
    for (let source = 0; source < n; source += 1) {
      coefficient[receiver][source] = A[receiver][source] * order.cells[source].calibration.slope;
      constant[receiver] += A[receiver][source] * order.cells[source].calibration.intercept;
    }
  }
  return { R, A, coefficient, constant };
}

function observationConstraints(order, model) {
  const constraints = [];
  order.cells.forEach((cell, i) => {
    const observation = cell.observation;
    const coeff = model.coefficient[i];
    const q = model.constant[i];
    for (const item of observation.constraints) {
      if (item.type === 'exact') {
        constraints.push({ coeff: coeff.slice(), op: '=', rhs: item.value - q });
      } else if (item.type === 'range') {
        constraints.push({ coeff: coeff.slice(), op: '<=', rhs: item.max - q });
        constraints.push({ coeff: coeff.map(value => -value), op: '<=', rhs: q - item.min });
      } else if (item.type === 'low-bound') {
        constraints.push({ coeff: coeff.slice(), op: '<=', rhs: item.bound - q });
      } else if (item.type === 'high-bound') {
        constraints.push({ coeff: coeff.map(value => -value), op: '<=', rhs: q - item.bound });
      }
    }
  });
  return constraints;
}

function pivotTableau(tableau, objective, row, column) {
  const pivotRow = tableau[row];
  const pivotValue = pivotRow[column];
  for (let j = 0; j < pivotRow.length; j += 1) pivotRow[j] /= pivotValue;
  for (let i = 0; i < tableau.length; i += 1) {
    if (i === row) continue;
    const factor = tableau[i][column];
    if (Math.abs(factor) < 1e-15) continue;
    for (let j = 0; j < pivotRow.length; j += 1) tableau[i][j] -= factor * pivotRow[j];
  }
  if (objective) {
    const factor = objective[column];
    if (Math.abs(factor) > 1e-15) {
      for (let j = 0; j < objective.length; j += 1) objective[j] -= factor * pivotRow[j];
    }
  }
}

function chooseLeaving(tableau, basis, column, rhsColumn) {
  let chosenRow = -1;
  let bestRatio = Infinity;
  let bestBasisColumn = Infinity;
  for (let row = 0; row < tableau.length; row += 1) {
    const coefficient = tableau[row][column];
    if (coefficient <= PIVOT_EPS) continue;
    const ratio = tableau[row][rhsColumn] / coefficient;
    if (ratio < -FEASIBLE_EPS) continue;
    const basisColumn = basis[row];
    if (ratio < bestRatio - 1e-11
      || (Math.abs(ratio - bestRatio) <= 1e-11 && basisColumn < bestBasisColumn)) {
      bestRatio = ratio;
      bestBasisColumn = basisColumn;
      chosenRow = row;
    }
  }
  return chosenRow;
}

// 带可变上下界的线性约束模型；温度变量先平移到非负区间，上界作为普通行进入单纯形。
function createLpModel(constraints, bounds) {
  const n = bounds.length;
  const lower = bounds.map(range => range[0]);
  const upper = bounds.map(range => range[1]);
  if (upper.some((value, i) => !Number.isFinite(lower[i]) || lower[i] > upper[i])) {
    throw new ReflectionOrderError('壁温范围必须是有限且下限不大于上限。');
  }

  const rows = [];
  for (const constraint of constraints) {
    rows.push({
      coeff: constraint.coeff.slice(),
      op: constraint.op,
      rhs: constraint.rhs - dot(constraint.coeff, lower),
    });
  }
  for (let i = 0; i < n; i += 1) {
    const coeff = new Array(n).fill(0);
    coeff[i] = 1;
    rows.push({ coeff, op: '<=', rhs: upper[i] - lower[i] });
  }

  const m = rows.length;
  const auxiliaryColumn = new Array(m).fill(-1);
  let auxiliaryCount = 0;
  rows.forEach((row, index) => {
    if (row.op !== '=') auxiliaryColumn[index] = n + auxiliaryCount++;
  });
  const artificialStart = n + auxiliaryCount;
  const rhsColumn = artificialStart + m;
  const width = rhsColumn + 1;
  const tableau = Array.from({ length: m }, () => new Array(width).fill(0));
  const basis = [];

  rows.forEach((row, index) => {
    let coefficients = row.coeff.slice();
    let rhs = row.rhs;
    let auxiliarySign = 0;
    if (row.op === '<=') {
      if (rhs >= 0) auxiliarySign = 1;
      else {
        coefficients = coefficients.map(value => -value);
        rhs = -rhs;
        auxiliarySign = -1;
      }
    } else if (row.op === '>=') {
      if (rhs >= 0) auxiliarySign = -1;
      else {
        coefficients = coefficients.map(value => -value);
        rhs = -rhs;
        auxiliarySign = 1;
      }
    } else if (rhs < 0) {
      coefficients = coefficients.map(value => -value);
      rhs = -rhs;
    }

    for (let j = 0; j < n; j += 1) tableau[index][j] = coefficients[j];
    if (auxiliaryColumn[index] >= 0) tableau[index][auxiliaryColumn[index]] = auxiliarySign;
    tableau[index][artificialStart + index] = 1;
    tableau[index][rhsColumn] = rhs;
    basis.push(artificialStart + index);
  });

  // Phase I：最小化人工变量之和，求初始相容基。
  const phaseOneObjective = new Array(width).fill(0);
  for (let row = 0; row < m; row += 1) phaseOneObjective[artificialStart + row] = -1;
  for (let row = 0; row < m; row += 1) {
    const basicColumn = basis[row];
    const factor = phaseOneObjective[basicColumn];
    if (Math.abs(factor) > 1e-15) {
      for (let j = 0; j < width; j += 1) phaseOneObjective[j] -= factor * tableau[row][j];
    }
  }

  for (let iteration = 0; iteration < 20000; iteration += 1) {
    let entering = -1;
    for (let column = 0; column < artificialStart; column += 1) {
      if (phaseOneObjective[column] > OBJECTIVE_EPS) {
        entering = column;
        break;
      }
    }
    if (entering === -1) break;
    const leaving = chooseLeaving(tableau, basis, entering, rhsColumn);
    if (leaving === -1) throw new InfeasibleReflectionError('相容温场求解在第一阶段无界。');
    pivotTableau(tableau, phaseOneObjective, leaving, entering);
    basis[leaving] = entering;
  }

  const artificialResidual = Math.max(0, phaseOneObjective[rhsColumn]);
  const scale = Math.max(1, ...tableau.map(row => Math.abs(row[rhsColumn])));
  if (artificialResidual > FEASIBLE_EPS * scale) {
    throw new InfeasibleReflectionError('全部工单观测与壁温/反射约束不存在共同相容温场。', {
      artificialResidual,
    });
  }

  function phaseTwoMinimum(objectiveCoefficients) {
    const work = tableau.map(row => row.slice());
    const workBasis = basis.slice();
    const objective = new Array(width).fill(0);
    for (let j = 0; j < n; j += 1) objective[j] = -objectiveCoefficients[j];

    for (let row = 0; row < m; row += 1) {
      const basicColumn = workBasis[row];
      const factor = objective[basicColumn];
      if (Math.abs(factor) > 1e-15) {
        for (let j = 0; j < width; j += 1) objective[j] -= factor * work[row][j];
      }
    }

    for (let iteration = 0; iteration < 20000; iteration += 1) {
      let entering = -1;
      for (let column = 0; column < artificialStart; column += 1) {
        if (objective[column] > OBJECTIVE_EPS) {
          entering = column;
          break;
        }
      }
      if (entering === -1) break;
      const leaving = chooseLeaving(work, workBasis, entering, rhsColumn);
      if (leaving === -1) throw new ReflectionOrderError('线性极值求解遇到无界目标，通常是温场范围未闭合。');
      pivotTableau(work, objective, leaving, entering);
      workBasis[leaving] = entering;
    }
    return objective[rhsColumn];
  }

  return {
    extreme(objectiveCoefficients, sense = 'min', constant = 0) {
      const shiftedConstant = dot(objectiveCoefficients, lower) + constant;
      if (sense === 'min') {
        return phaseTwoMinimum(objectiveCoefficients) + shiftedConstant;
      }
      const minimizedNegative = phaseTwoMinimum(objectiveCoefficients.map(value => -value));
      return -minimizedNegative + shiftedConstant;
    },
    range(objectiveCoefficients, constant = 0) {
      return [
        snapNumber(this.extreme(objectiveCoefficients, 'min', constant)),
        snapNumber(this.extreme(objectiveCoefficients, 'max', constant)),
      ];
    },
  };
}

function dot(a, b) {
  let sum = 0;
  for (let i = 0; i < a.length; i += 1) sum += a[i] * b[i];
  return sum;
}

export function snapNumber(value) {
  if (!Number.isFinite(value)) return value;
  const rounded = Number(value.toFixed(10));
  return Math.abs(rounded) < 1e-12 ? 0 : rounded;
}

export function classifyRange(range, threshold) {
  const [low, high] = range;
  if (low >= threshold - NUMBER_EPS) return 'hot';
  if (high < threshold - NUMBER_EPS) return 'cold';
  return 'pending';
}

export function classifyReshootRange(range, camera) {
  const [low, high] = range;
  const [cameraLow, cameraHigh] = camera;
  const tolerance = 1e-9 * Math.max(1, Math.abs(low), Math.abs(high), Math.abs(cameraLow), Math.abs(cameraHigh));
  if (low >= cameraLow - tolerance && high <= cameraHigh + tolerance) {
    return {
      status: 'always-measurable',
      label: RESHOOT_STATUS['always-measurable'],
      canMeasure: true,
      possibleLowSaturation: false,
      possibleHighSaturation: false,
    };
  }
  if (high < cameraLow - tolerance) {
    return {
      status: 'always-low-saturation',
      label: RESHOOT_STATUS['always-low-saturation'],
      canMeasure: false,
      possibleLowSaturation: true,
      possibleHighSaturation: false,
    };
  }
  if (low > cameraHigh + tolerance) {
    return {
      status: 'always-high-saturation',
      label: RESHOOT_STATUS['always-high-saturation'],
      canMeasure: false,
      possibleLowSaturation: false,
      possibleHighSaturation: true,
    };
  }
  return {
    status: 'conditional-out-of-range',
    label: RESHOOT_STATUS['conditional-out-of-range'],
    canMeasure: low <= cameraHigh + tolerance && high >= cameraLow - tolerance,
    possibleLowSaturation: low < cameraLow - tolerance,
    possibleHighSaturation: high > cameraHigh + tolerance,
  };
}

function resolveClosedLinks(order, options) {
  const closed = new Set();
  const requested = options.closedPaths ?? options.closedLinks ?? options.closedPathIds ?? [];
  for (const value of requested) {
    const text = String(value);
    const link = order.links.find(item => item.id === text || item.label === text || item.index === Number(text)
      || item.fromId === text || `${item.fromId}→${item.toId}` === text);
    if (!link) throw new ReflectionOrderError(`要关闭的反射通路“${text}”未在工单登记。`);
    closed.add(link.id);
  }
  if (options.closeAllReflections === true) order.links.forEach(link => closed.add(link.id));
  return closed;
}

export function analyzeOrder(input, options = {}) {
  const order = normalizeOrder(input);
  const closedIds = resolveClosedLinks(order, options);
  const beforeModel = buildCameraModel(order, new Set());
  const afterModel = buildCameraModel(order, closedIds);
  const constraints = observationConstraints(order, beforeModel);

  let lp;
  try {
    lp = createLpModel(constraints, order.cells.map(cell => cell.temperatureRange));
  } catch (error) {
    if (error instanceof InfeasibleReflectionError) {
      return buildInfeasibleReport(order, options, closedIds, error);
    }
    throw error;
  }

  const cells = order.cells.map((cell, i) => {
    const unit = new Array(order.cells.length).fill(0);
    unit[i] = 1;
    const temperatureRange = lp.range(unit);
    const verdict = classifyRange(temperatureRange, order.threshold);

    const beforeBrightnessRange = lp.range(beforeModel.coefficient[i], beforeModel.constant[i]);
    const afterBrightnessRange = lp.range(afterModel.coefficient[i], afterModel.constant[i]);
    const changeCoefficient = afterModel.coefficient[i].map((value, k) => value - beforeModel.coefficient[i][k]);
    const changeConstant = afterModel.constant[i] - beforeModel.constant[i];
    const changeRange = lp.range(changeCoefficient, changeConstant);
    const reshoot = classifyReshootRange(afterBrightnessRange, order.camera);

    return {
      id: cell.id,
      index: i,
      row: cell.row,
      col: cell.col,
      allowedTemperatureRange: { min: cell.temperatureRange[0], max: cell.temperatureRange[1] },
      temperatureRange: { min: temperatureRange[0], max: temperatureRange[1] },
      verdict,
      verdictLabel: LABEL[verdict],
      calibration: cell.calibration,
      observation: summarizeObservation(cell.observation),
      participatingInReflection: true,
      beforeBrightnessRange: { min: beforeBrightnessRange[0], max: beforeBrightnessRange[1] },
      afterBrightnessRange: { min: afterBrightnessRange[0], max: afterBrightnessRange[1] },
      changeRange: { min: changeRange[0], max: changeRange[1] },
      reshoot,
      activeBeforePaths: order.links.filter(link => link.to === i || link.from === i).map(link => link.id),
    };
  });

  const regions = order.regions.map(region => {
    const coefficient = new Array(order.cells.length).fill(0);
    region.indices.forEach(index => { coefficient[index] = 1 / region.indices.length; });
    const averageRange = lp.range(coefficient);
    const verdict = classifyRange(averageRange, order.threshold);
    return {
      id: region.id,
      name: region.name,
      cellIds: region.cellIds,
      cellCount: region.cellIds.length,
      averageTemperatureRange: { min: averageRange[0], max: averageRange[1] },
      verdict,
      verdictLabel: LABEL[verdict],
    };
  });

  const primaryRegion = regions[0];
  return {
    schema: REFLECTION_REPORT_VERSION,
    feasible: true,
    orderId: order.id,
    title: order.title,
    threshold: order.threshold,
    camera: { min: order.camera[0], max: order.camera[1] },
    grid: order.grid,
    closedPathIds: [...closedIds],
    closedPathLabels: order.links.filter(link => closedIds.has(link.id)).map(link => link.label),
    links: order.links.map(link => ({
      id: link.id,
      from: link.fromId,
      to: link.toId,
      ratio: link.ratio,
      label: link.label,
      closedForShutter: closedIds.has(link.id),
    })),
    cells,
    regions,
    conclusion: primaryRegion.verdict,
    conclusionLabel: primaryRegion.verdictLabel,
    sheetVerdict: 'compatible',
    sheetVerdictLabel: '全片相容',
    acceptanceNote: '区间端点由同一相容温场集合上的线性极值得到；装后与变化使用同一组温场。',
  };
}

function summarizeObservation(observation) {
  return {
    kind: observation.kind,
    status: observation.status,
    value: observation.value ?? null,
    min: observation.min ?? null,
    max: observation.max ?? null,
    bound: observation.bound ?? null,
  };
}

function buildInfeasibleReport(order, options, closedIds, error) {
  return {
    schema: REFLECTION_REPORT_VERSION,
    feasible: false,
    orderId: order.id,
    title: order.title,
    threshold: order.threshold,
    camera: { min: order.camera[0], max: order.camera[1] },
    grid: order.grid,
    closedPathIds: [...closedIds],
    closedPathLabels: order.links.filter(link => closedIds.has(link.id)).map(link => link.label),
    links: order.links.map(link => ({
      id: link.id,
      from: link.fromId,
      to: link.toId,
      ratio: link.ratio,
      label: link.label,
      closedForShutter: closedIds.has(link.id),
    })),
    cells: order.cells.map(cell => ({
      id: cell.id,
      index: cell.index,
      row: cell.row,
      col: cell.col,
      allowedTemperatureRange: { min: cell.temperatureRange[0], max: cell.temperatureRange[1] },
      temperatureRange: null,
      verdict: 'revoked',
      verdictLabel: LABEL.revoked,
      calibration: cell.calibration,
      observation: summarizeObservation(cell.observation),
      participatingInReflection: true,
      beforeBrightnessRange: null,
      afterBrightnessRange: null,
      changeRange: null,
      reshoot: null,
    })),
    regions: order.regions.map(region => ({
      id: region.id,
      name: region.name,
      cellIds: region.cellIds,
      cellCount: region.cellIds.length,
      averageTemperatureRange: null,
      verdict: 'revoked',
      verdictLabel: LABEL.revoked,
    })),
    conclusion: 'revoked',
    conclusionLabel: LABEL.revoked,
    sheetVerdict: 'no-feasible-field',
    sheetVerdictLabel: '全片无解，扣签',
    diagnosis: error.message,
    details: error.details ?? {},
  };
}

export function createTwoCellOrder(aBrightness = 8) {
  return {
    schema: 'deep-groove-reflection/v1',
    version: 1,
    id: 'acceptance-two-cell',
    title: '双格深槽验收工单',
    threshold: 5,
    camera: [4, 14],
    grid: { rows: 1, cols: 2 },
    calibration: { slope: 1, intercept: 0 },
    cells: [
      {
        id: '甲',
        name: '甲',
        row: 0,
        col: 0,
        temperatureRange: [0, 10],
        observation: { kind: 'exact', value: aBrightness },
      },
      {
        id: '乙',
        name: '乙',
        row: 0,
        col: 1,
        temperatureRange: [2, 6],
        observation: { kind: 'missing' },
      },
    ],
    reflections: [
      { id: 'B-to-A', from: '乙', to: '甲', ratio: 0.5 },
    ],
    region: { id: 'zone-AB', name: '甲乙合一测区', cells: ['甲', '乙'] },
    shutter: { closedPaths: ['B-to-A'] },
  };
}

export function runAcceptance() {
  const base = analyzeOrder(createTwoCellOrder(8), { closedPaths: ['B-to-A'] });
  const assertClose = (actual, expected, label) => {
    if (!Array.isArray(actual) || actual.length !== 2 || actual.some((value, i) => Math.abs(value - expected[i]) > 1e-8)) {
      throw new Error(`验收失败：${label}，实际 ${JSON.stringify(actual)}，期望 ${JSON.stringify(expected)}。`);
    }
  };
  if (!base.feasible) throw new Error(`双格样例应相容：${base.diagnosis}`);
  const a = base.cells.find(cell => cell.id === '甲');
  const b = base.cells.find(cell => cell.id === '乙');
  const region = base.regions[0];
  assertClose([a.temperatureRange.min, a.temperatureRange.max], [5, 7], '甲壁温范围');
  assertClose([region.averageTemperatureRange.min, region.averageTemperatureRange.max], [4.5, 5.5], '测区均温范围');
  if (a.verdict !== 'hot') throw new Error(`甲下界达阈应签热，实际 ${a.verdict}`);
  if (region.verdict !== 'pending') throw new Error(`测区均值跨阈应待补证，实际 ${region.verdict}`);
  assertClose([a.afterBrightnessRange.min, a.afterBrightnessRange.max], [5, 7], '甲装后亮度');
  assertClose([a.changeRange.min, a.changeRange.max], [-3, -1], '甲亮度变化');
  assertClose([b.afterBrightnessRange.min, b.afterBrightnessRange.max], [2, 6], '乙装后亮度');
  assertClose([b.changeRange.min, b.changeRange.max], [0, 0], '乙亮度变化');
  if (a.reshoot.status !== 'always-measurable') throw new Error('甲装后应始终可量。');
  if (b.reshoot.status !== 'conditional-out-of-range' || !b.reshoot.possibleLowSaturation || !b.reshoot.canMeasure) {
    throw new Error('乙装后应随温场可能低端饱和或可量。');
  }

  const impossible = analyzeOrder(createTwoCellOrder(14), { closedPaths: ['B-to-A'] });
  if (impossible.feasible || impossible.conclusion !== 'revoked') {
    throw new Error('甲实测亮度提高到 14 后应全片无解并扣签。');
  }

  // 不关闭通路时，甲装前/装后模拟均为原反射场；变化必须恒为 0。
  const noShutter = analyzeOrder(createTwoCellOrder(8));
  const aNoShutter = noShutter.cells.find(cell => cell.id === '甲');
  if (aNoShutter.changeRange.min !== 0 || aNoShutter.changeRange.max !== 0) {
    throw new Error('未关闭任何通路时，逐格变化区间应为 [0,0]。');
  }

  return {
    ok: true,
    checks: [
      '甲壁温 [5,7]，下界等于阈值 5，签热',
      '甲乙测区均温 [4.5,5.5]，跨阈待补证',
      '关闭乙→甲后，甲装后亮度 [5,7]、变化 [-3,-1]，重拍始终可量',
      '乙装后亮度 [2,6]、变化 [0,0]，重拍可能低端饱和或可量',
      '甲实测亮度 14 超出最大相容亮度 13，全片无解扣签',
      '不关闭通路时变化恒为 0',
    ],
  };
}

export function buildDownloadReport(result, { view = 'wall' } = {}) {
  return {
    report: '深槽反光温场判读报告',
    schema: REFLECTION_REPORT_VERSION,
    generatedAt: new Date().toISOString(),
    activeView: view,
    order: {
      id: result.orderId,
      title: result.title,
      threshold: result.threshold,
      camera: result.camera,
      grid: result.grid,
      closedPathLabels: result.closedPathLabels,
    },
    feasibility: {
      feasible: result.feasible,
      verdict: result.sheetVerdict,
      label: result.sheetVerdictLabel,
      diagnosis: result.diagnosis ?? null,
    },
    regionConclusions: result.regions.map(region => ({
      id: region.id,
      name: region.name,
      cellIds: region.cellIds,
      averageWallTemperatureRange: region.averageTemperatureRange,
      verdict: region.verdict,
      conclusion: region.verdictLabel,
    })),
    cells: result.cells.map(cell => ({
      id: cell.id,
      row: cell.row,
      col: cell.col,
      wallTemperatureRange: cell.temperatureRange,
      wallVerdict: cell.verdict ? { code: cell.verdict, label: cell.verdictLabel } : null,
      originalObservation: cell.observation,
      beforeCameraBrightnessRange: cell.beforeBrightnessRange,
      afterShutterCameraBrightnessRange: cell.afterBrightnessRange,
      brightnessChangeRange: cell.changeRange,
      reshootRangeStatus: cell.reshoot ? {
        code: cell.reshoot.status,
        label: cell.reshoot.label,
        canMeasure: cell.reshoot.canMeasure,
        possibleLowSaturation: cell.reshoot.possibleLowSaturation,
        possibleHighSaturation: cell.reshoot.possibleHighSaturation,
      } : null,
    })),
  };
}

export function buildCsvReport(result) {
  const headers = [
    '格号', '行', '列', '壁温下限', '壁温上限', '壁温结论',
    '原观测', '装前亮度下限', '装前亮度上限', '装后亮度下限', '装后亮度上限',
    '变化下限', '变化上限', '重拍量程状态', '重拍可量', '可能低端饱和', '可能高端饱和',
    '测区结论',
  ];
  const primaryRegion = result.regions[0];
  const rows = result.cells.map(cell => [
    cell.id, cell.row, cell.col,
    cell.temperatureRange?.min ?? '', cell.temperatureRange?.max ?? '', cell.verdictLabel ?? result.sheetVerdictLabel,
    observationText(cell.observation),
    cell.beforeBrightnessRange?.min ?? '', cell.beforeBrightnessRange?.max ?? '',
    cell.afterBrightnessRange?.min ?? '', cell.afterBrightnessRange?.max ?? '',
    cell.changeRange?.min ?? '', cell.changeRange?.max ?? '',
    cell.reshoot?.label ?? result.sheetVerdictLabel,
    cell.reshoot ? yesNo(cell.reshoot.canMeasure) : '',
    cell.reshoot ? yesNo(cell.reshoot.possibleLowSaturation) : '',
    cell.reshoot ? yesNo(cell.reshoot.possibleHighSaturation) : '',
    primaryRegion?.verdictLabel ?? result.sheetVerdictLabel,
  ]);
  return [headers, ...rows].map(row => row.map(csvCell).join(',')).join('\r\n');
}

function observationText(observation) {
  if (!observation) return '';
  if (observation.kind === 'exact') return `实测 ${observation.value}`;
  if (observation.kind === 'range') return `亮度范围 ${observation.min}~${observation.max}`;
  if (observation.kind === 'low-bound') return `低端饱和≤${observation.bound}`;
  if (observation.kind === 'high-bound') return `高端饱和≥${observation.bound}`;
  return observation.status === 'masked' ? '遮罩' : '缺测';
}

function yesNo(value) {
  return value ? '是' : '否';
}

function csvCell(value) {
  const text = String(value ?? '');
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}
