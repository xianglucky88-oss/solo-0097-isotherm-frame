import { requireThat } from './guard.js';
import { cardinal } from './raster.js';
import { svg, xml } from './svg.js';

export const LINE_SIGNOFF_KIND = 'round-trip-line-scan-signoff';

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const asArray = value => Array.isArray(value) ? value : [];

function firstKey(object, keys) {
    for (const key of keys) {
        const value = object?.[key];
        if (value !== undefined && value !== null)
            return value;
    }
    return undefined;
}

function numberValue(value, fallback = NaN) {
    if (typeof value === 'number')
        return Number.isFinite(value) ? value : fallback;
    if (typeof value === 'string' && value.trim() !== '') {
        const normalized = value.replace(/[,，\s]/g, '');
        const parsed = Number(normalized);
        if (Number.isFinite(parsed))
            return parsed;
        const time = Date.parse(value);
        if (Number.isFinite(time))
            return time;
    }
    return fallback;
}

function requireNumber(value, min, max, label) {
    const number = numberValue(value);
    requireThat(Number.isFinite(number) && number >= min && number <= max, `${label}须为 ${min}–${max} 的数值。`);
    return number;
}

function requireInteger(value, min, max, label) {
    const number = numberValue(value);
    requireThat(Number.isInteger(number) && number >= min && number <= max, `${label}须为 ${min}–${max} 的整数。`);
    return number;
}

function optionalRange(value, label, bounds = {}) {
    if (value === undefined || value === null)
        return null;
    let low;
    let high;
    if (Array.isArray(value) && value.length >= 2)
        [low, high] = value.map(item => numberValue(item));
    else if (isObject(value)) {
        low = numberValue(firstKey(value, ['min', 'low', 'start', 'from', 'lower']));
        high = numberValue(firstKey(value, ['max', 'high', 'end', 'to', 'upper']));
    }
    requireThat(Number.isFinite(low) && Number.isFinite(high) && low <= high, `${label}须为递增闭区间。`);
    if (Number.isFinite(bounds.min))
        requireThat(low >= bounds.min, `${label}下限须不小于 ${bounds.min}。`);
    if (Number.isFinite(bounds.max))
        requireThat(high <= bounds.max, `${label}上限须不大于 ${bounds.max}。`);
    return [low, high];
}

function normalizeDirection(value) {
    if (value === undefined || value === null || value === '')
        return 1;
    if (typeof value === 'number')
        return value < 0 ? -1 : 1;
    const text = String(value).trim().toLowerCase();
    if (['-1', 'reverse', 'return', 'backward', 'back', 'return-trip', 'reverse-trip'].includes(text)
        || text.includes('反') || text.includes('回') || text.includes('返'))
        return -1;
    return 1;
}

export function isLineSignoffInput(raw) {
    if (!isObject(raw))
        return false;
    if (raw.kind === LINE_SIGNOFF_KIND || raw.mode === 'round-trip-line-scan')
        return true;
    if (isObject(raw.lineScan) || isObject(raw.signoff) || isObject(raw['往返线扫']))
        return true;
    return Array.isArray(raw.exposures) && (isObject(raw.workOrder) || isObject(raw.work_order));
}

function normalizeScale(raw, index, fallbackThreshold) {
    const id = String(firstKey(raw, ['id', 'name', 'scaleId', 'temperatureScaleId', '温标']) ?? `S${index + 1}`);
    const gain = requireNumber(firstKey(raw, ['gain', 'slope', 'gainValue', '增益']), 1e-9, 100000, `温标 ${id} 增益`);
    const bias = requireNumber(firstKey(raw, ['bias', 'intercept', 'offset', '截距']), -1e6, 1e6, `温标 ${id} 截距`);
    const threshold = requireNumber(firstKey(raw, ['threshold', 'hotThreshold', 'temperatureThreshold', '热阈', '阈值']) ?? fallbackThreshold, -500, 2500, `温标 ${id} 热阈`);
    return {
        id,
        name: String(firstKey(raw, ['name', 'label', '名称']) ?? id),
        gain,
        bias,
        threshold,
        unit: String(firstKey(raw, ['unit', 'temperatureUnit']) ?? '°C'),
        temperatureRange: optionalRange(firstKey(raw, ['temperatureRange', 'range', 'tempRange', 'temperatureInterval', '温度区间']), `温标 ${id} 温度区间`),
        rawRange: optionalRange(firstKey(raw, ['rawRange', 'codeRange', '原始码区间', '原码区间']), `温标 ${id} 原码区间`, { min: 0, max: 65535 }),
        source: 'declared'
    };
}

function parseInvalidEntries(entries, columns, label) {
    const columnsSet = new Set();
    const pairs = [];
    for (const entry of asArray(entries)) {
        if (typeof entry === 'number' || typeof entry === 'bigint') {
            const x = requireInteger(entry, 0, columns - 1, `${label}无效列`);
            columnsSet.add(x);
        } else if (Array.isArray(entry) && entry.length === 2) {
            const x = requireInteger(entry[0], 0, columns - 1, `${label}无效点 x`);
            const y = numberValue(entry[1]);
            if (Number.isInteger(y))
                pairs.push({ x, y });
            else
                columnsSet.add(x);
        } else if (isObject(entry)) {
            const x = requireInteger(firstKey(entry, ['x', 'column', 'col', '列']), 0, columns - 1, `${label}无效点 x`);
            const y = numberValue(firstKey(entry, ['y', 'row', 'rowIndex', '行']));
            if (Number.isInteger(y))
                pairs.push({ x, y });
            else
                columnsSet.add(x);
        }
    }
    return { columns: columnsSet, pairs };
}

function compareNumbers(a, b) {
    return a < b ? -1 : a > b ? 1 : 0;
}

function compareArray(a, b) {
    const length = Math.min(a.length, b.length);
    for (let i = 0; i < length; i++) {
        const left = a[i];
        const right = b[i];
        const result = typeof left === 'number' && typeof right === 'number'
            ? compareNumbers(left, right)
            : String(left).localeCompare(String(right), 'zh-CN');
        if (result !== 0)
            return result;
    }
    return a.length - b.length;
}

function csvCell(value) {
    if (value === null || value === undefined)
        return '';
    const text = typeof value === 'object' ? JSON.stringify(value) : String(value);
    return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function toCsv(rows, headers) {
    const columns = headers ?? (rows[0] ? Object.keys(rows[0]) : []);
    const lines = [columns.join(',')];
    for (const row of rows)
        lines.push(columns.map(column => csvCell(row[column])).join(','));
    return `${lines.join('\r\n')}\r\n`;
}

function roundTemperature(value) {
    return Number.isFinite(value) ? Number(value.toFixed(4)) : null;
}

function cellStatus(raw, column, exposure, saturation) {
    if (raw === null || raw === undefined)
        return 'missing';
    if (exposure.invalidColumns.has(column))
        return 'masked';
    const [low, high] = saturation;
    if (raw <= low || raw >= high)
        return 'saturated';
    return 'valid';
}

export function readLineSignoff(raw) {
    requireThat(isObject(raw), '往返线扫签样素材须为 JSON 对象。');
    const source = isObject(raw.lineScan) ? raw.lineScan : isObject(raw.signoff) ? raw.signoff : isObject(raw['往返线扫']) ? raw['往返线扫'] : raw;

    const workSource = isObject(source.workOrder) ? source.workOrder
        : isObject(source.work_order) ? source.work_order
            : isObject(source.工单) ? source.工单 : source;

    const workOrderId = String(firstKey(workSource, ['id', 'workOrderId', 'woId', 'workOrderNo', '工单编号', '工单']) ?? source.workOrderId ?? 'WO');
    const minHotCells = requireInteger(
        firstKey(workSource, ['minHotCells', 'minimumHotCells', 'minCells', 'minGridCells', 'minGridCount', 'minimumHotCellCount', 'lowerLimit', 'hotCellMinimum', '工单下限', '下限格数'])
            ?? firstKey(source, ['minHotCells', 'minimumHotCells', 'minCells', '工单下限']),
        1, 100000, '工单热片下限格数'
    );
    const threshold = requireNumber(
        firstKey(workSource, ['threshold', 'hotThreshold', 'mainThreshold', 'temperatureThreshold', '热阈', '阈值'])
            ?? firstKey(source, ['threshold', 'hotThreshold', 'mainThreshold']),
        -500, 2500, '热阈'
    );
    const gainRange = optionalRange(firstKey(workSource, ['gainRange', 'gainBounds', 'gainInterval', 'allowedGainRange', 'gainClosedRange', 'gainWindow', '增益范围']), '工单增益闭范围', { min: 0 });
    const biasRange = optionalRange(firstKey(workSource, ['biasRange', 'biasBounds', 'biasInterval', 'interceptRange', 'offsetRange', '截距范围']), '工单截距闭范围');
    const saturationRaw = firstKey(workSource, ['saturation', 'rawRange', 'validRawRange', '量程']) ?? firstKey(source, ['saturation', 'rawRange', '量程']) ?? [0, 65535];
    let saturation;
    if (Array.isArray(saturationRaw) && saturationRaw.length === 2) {
        const low = requireInteger(saturationRaw[0], 0, 65534, '原码量程下限');
        const high = requireInteger(saturationRaw[1], low + 1, 65535, '原码量程上限');
        saturation = [low, high];
    } else {
        throw new Error('原码量程须为 [下限, 上限]。');
    }

    const material = isObject(source.material) ? source.material
        : isObject(source.materialGrid) ? source.materialGrid
            : isObject(source.materialRows) ? source.materialRows : {};
    const columns = requireInteger(
        firstKey(material, ['columns', 'columnCount', 'width', 'materialColumns', '横向列数']) ?? firstKey(source, ['columns', 'width', 'materialColumns']),
        1, 65536, '材料列数'
    );
    const rowCount = requireInteger(
        firstKey(material, ['rows', 'rowCount', 'height', 'materialRows', '材料行数']) ?? firstKey(source, ['rows', 'height', 'materialRows']),
        1, 65536, '材料行数'
    );

    let rowBounds = null;
    const boundsRaw = firstKey(material, ['rowBounds', 'rowEdges', 'encoderRowBounds', 'rowBoundaries', '行边界', '行编码器边界']);
    if (Array.isArray(boundsRaw)) {
        rowBounds = boundsRaw.map((value, index) => requireNumber(value, -1e12, 1e12, `材料行边界 ${index}`));
        requireThat(rowBounds.length === rowCount + 1, `材料行边界须有 ${rowCount + 1} 项（${rowCount} 个半开行区间）。`);
        for (let y = 0; y < rowCount; y++)
            requireThat(rowBounds[y] < rowBounds[y + 1], `材料行 ${y} 的半开区间边界须递增。`);
    }

    const rowIntervals = [];
    const intervalsRaw = firstKey(material, ['rowIntervals', 'encoderIntervals', 'rowEncoderIntervals', '行区间', '材料行区间']);
    for (const [index, item] of asArray(intervalsRaw).entries()) {
        let y;
        let start;
        let end;
        if (Array.isArray(item) && item.length >= 2) {
            y = requireInteger(index < rowCount ? index : 0, 0, rowCount - 1, '材料行序号');
            [start, end] = item.map(value => numberValue(value));
        } else if (isObject(item)) {
            y = requireInteger(firstKey(item, ['row', 'y', 'rowIndex', 'index', '材料行']) ?? index, 0, rowCount - 1, '材料行序号');
            start = numberValue(firstKey(item, ['start', 'encoderStart', 'begin', 'lower']));
            end = numberValue(firstKey(item, ['end', 'encoderEnd', 'finish', 'upper']));
        } else {
            throw new Error(`材料行区间 ${index} 格式无效。`);
        }
        requireThat(Number.isFinite(start) && Number.isFinite(end) && start <= end, `材料行 ${y} 编码器区间无效。`);
        rowIntervals.push({ y, start, end });
    }

    if (!rowBounds && rowIntervals.length === 0) {
        const pitch = numberValue(firstKey(material, ['rowPitch', 'encoderPitch', 'pitch', 'rowHeight', 'encoderRowHeight', '行节距', '行编码器节距']), NaN);
        const origin = numberValue(firstKey(material, ['rowOrigin', 'encoderOrigin', 'origin', 'start', '起点']), 0);
        requireThat(Number.isFinite(pitch) && pitch > 0, '须提供材料行半开区间、行边界或匀速编码器行节距。');
        rowBounds = Array.from({ length: rowCount + 1 }, (_, y) => origin + y * pitch);
    }

    const regionSource = source.region ?? source.measureRegion ?? source.measurementRegion ?? source.roi
        ?? (Array.isArray(source.regions) ? source.regions[0] : undefined) ?? workSource.region;
    requireThat(isObject(regionSource), '须提供矩形测区 region。');
    const region = {
        id: String(firstKey(regionSource, ['id', 'name']) ?? '矩形测区'),
        x: requireInteger(firstKey(regionSource, ['x', 'left', 'column', 'startColumn']), 0, columns - 1, '测区 x'),
        y: requireInteger(firstKey(regionSource, ['y', 'top', 'row', 'startRow']), 0, rowCount - 1, '测区 y'),
        width: requireInteger(firstKey(regionSource, ['width', 'columns', 'columnCount']), 1, columns, '测区宽'),
        height: requireInteger(firstKey(regionSource, ['height', 'rows', 'rowCount']), 1, rowCount, '测区高')
    };
    requireThat(region.x + region.width <= columns, '测区横向范围超出材料列。');
    requireThat(region.y + region.height <= rowCount, '测区纵向范围超出材料行。');

    const explicitScales = asArray(firstKey(source, ['scales', 'temperatureScales', 'temperatureScaleList', 'temperatureScalesList', '温标']))
        .map((scale, index) => normalizeScale(scale, index, threshold));
    const scaleById = new Map(explicitScales.map(scale => [scale.id, scale]));

    const passRawList = asArray(firstKey(source, ['passes', 'trips', 'roundTrips', 'passList', 'tripList', '趟次']));
    const passes = passRawList.map((passRaw, index) => {
        const id = String(firstKey(passRaw, ['id', 'passId', 'tripId', 'passNo', '趟次']) ?? `P${index + 1}`);
        const indexValue = requireInteger(firstKey(passRaw, ['index', 'passIndex', 'tripIndex']) ?? index, 0, 100000, `趟次 ${id} 序号`);
        const order = numberValue(firstKey(passRaw, ['order', 'sequence', 'number', 'passOrder', '趟次序', '原序']), indexValue);
        const direction = normalizeDirection(firstKey(passRaw, ['direction', 'feedDirection', 'directionSign', '进带方向', '方向']));
        let gain = numberValue(firstKey(passRaw, ['gain', 'gainValue', 'calibrationGain', '增益']), NaN);
        let bias = numberValue(firstKey(passRaw, ['bias', 'intercept', 'offset', '截距']), NaN);
        const scaleRef = firstKey(passRaw, ['scaleId', 'temperatureScaleId', 'scale', '温标']);
        const scaleId = scaleRef === undefined || scaleRef === null ? null : String(scaleRef);
        if (!Number.isFinite(gain) && scaleId && scaleById.has(scaleId)) {
            gain = scaleById.get(scaleId).gain;
            bias = scaleById.get(scaleId).bias;
        }
        if (!Number.isFinite(gain))
            gain = numberValue(firstKey(source, ['gain', 'calibrationGain', '增益']), NaN);
        if (!Number.isFinite(bias))
            bias = numberValue(firstKey(source, ['bias', 'intercept', 'offset', '截距']), 0);

        const reasons = [];
        if (!Number.isFinite(gain) || gain <= 0)
            reasons.push('趟次增益须为正数');
        else if (gainRange && (gain < gainRange[0] || gain > gainRange[1]))
            reasons.push(`增益 ${gain} 不在工单闭范围 [${gainRange[0]}, ${gainRange[1]}]`);
        if (!Number.isFinite(bias))
            reasons.push('趟次截距须为数值');
        else if (biasRange && (bias < biasRange[0] || bias > biasRange[1]))
            reasons.push(`截距 ${bias} 不在工单闭范围 [${biasRange[0]}, ${biasRange[1]}]`);

        return { id, index: indexValue, order, direction, gain, bias, scaleId, reasons, eligible: reasons.length === 0, raw: passRaw };
    });
    const passById = new Map(passes.map(pass => [pass.id, pass]));

    const referenceRows = [];
    for (const row of asArray(firstKey(source, ['referenceRows', 'nonHotReferenceRows', 'referenceMaterialRows', '参考行']))) {
        const range = optionalRange(firstKey(row, ['temperatureRange', 'range', 'tempRange', '温度区间']), '参考行温度区间');
        const y = requireInteger(firstKey(row, ['row', 'y', 'rowIndex', '材料行']) ?? 0, 0, rowCount - 1, '参考行序号');
        const exposureId = firstKey(row, ['exposureId', 'exposure', '曝光']);
        referenceRows.push({ y, range, exposureId: exposureId === undefined || exposureId === null ? null : String(exposureId) });
    }
    if (Array.isArray(material.rows)) {
        material.rows.forEach((row, index) => {
            if (!isObject(row))
                return;
            const range = optionalRange(firstKey(row, ['referenceTemperatureRange', 'referenceRange', 'temperatureRange', 'range']), `材料行 ${index} 参考温度区间`);
            if (range) {
                const y = requireInteger(firstKey(row, ['y', 'row', 'index']) ?? index, 0, rowCount - 1, '材料行序号');
                referenceRows.push({ y, range, exposureId: null });
            }
        });
    }

    const references = asArray(firstKey(source, ['references', 'referenceRecords', 'refs', '参考', '参考记录']))
        .map((referenceRaw, index) => {
            const id = String(firstKey(referenceRaw, ['id', 'referenceId', 'refId', '编号']) ?? `R${index + 1}`);
            const declaredRange = optionalRange(firstKey(referenceRaw, ['temperatureRange', 'range', 'tempRange', 'temperatureInterval', '温度区间']), `参考 ${id} 温度区间`);
            const exactTemperature = numberValue(firstKey(referenceRaw, ['temperature', 'temp', 'knownTemperature', '温度']), NaN);
            const range = declaredRange ?? (Number.isFinite(exactTemperature) ? [exactTemperature, exactTemperature] : null);
            const scaleRef = firstKey(referenceRaw, ['scaleId', 'temperatureScaleId', 'scale', '温标']);
            const sourceRef = firstKey(referenceRaw, ['sourceExposureId', 'sourceExposure', 'source', 'fromExposureId']);
            const targetRef = firstKey(referenceRaw, ['targetExposureId', 'forExposureId', 'validatesExposureId', 'targetExposure', 'target']);
            const exposureRef = firstKey(referenceRaw, ['exposureId', 'exposure', '曝光']);
            return {
                id,
                scaleId: scaleRef === undefined || scaleRef === null ? null : String(scaleRef),
                raw: firstKey(referenceRaw, ['raw', 'code', 'originalCode', 'rawCode', '原始码', '原码']),
                range,
                sourceExposureId: String(sourceRef ?? exposureRef ?? ''),
                targetExposureId: String(targetRef ?? exposureRef ?? ''),
                row: numberValue(firstKey(referenceRaw, ['row', 'y', 'rowIndex']), NaN),
                column: numberValue(firstKey(referenceRaw, ['column', 'x', 'col']), NaN),
                rawRange: optionalRange(firstKey(referenceRaw, ['rawRange', 'codeRange', '原码区间']), `参考 ${id} 原码区间`, { min: 0, max: 65535 })
            };
        });
    const referencesByTarget = new Map();
    const globalReferences = [];
    for (const reference of references) {
        if (reference.targetExposureId) {
            if (!referencesByTarget.has(reference.targetExposureId))
                referencesByTarget.set(reference.targetExposureId, []);
            referencesByTarget.get(reference.targetExposureId).push(reference);
        } else {
            globalReferences.push(reference);
        }
    }

    const exposureRawList = asArray(firstKey(source, ['exposures', 'shots', 'scans', 'exposureList', '曝光', '曝光记录']));
    requireThat(exposureRawList.length > 0, '须登记至少一条曝光。');
    const exposures = exposureRawList.map((exposureRaw, index) => {
        const id = String(firstKey(exposureRaw, ['id', 'exposureId', 'shotId', '曝光号', '编号']) ?? `E${index + 1}`);
        const sampleRaw = firstKey(exposureRaw, ['samples', 'values', 'raw', 'pixels', 'data', 'sample', '横向样本', '样本阵列']);
        requireThat(Array.isArray(sampleRaw) && sampleRaw.length === columns, `曝光 ${id} 横向样本数须为材料列数 ${columns}。`);
        const samples = sampleRaw.map((value, x) => {
            if (value === null || value === undefined)
                return null;
            return requireInteger(value, 0, 65535, `曝光 ${id} 第 ${x} 个原始样本`);
        });

        const encoderRaw = firstKey(exposureRaw, ['encoder', 'encoderRange', 'encoderPositions', '编码器']);
        let encoderStart;
        let encoderEnd;
        if (Array.isArray(encoderRaw) && encoderRaw.length >= 2)
            [encoderStart, encoderEnd] = encoderRaw.map(value => numberValue(value));
        else {
            encoderStart = numberValue(firstKey(exposureRaw, ['encoderStart', 'encoderStartPosition', 'startEncoder', 'encoderBegin', 'start', '编码器起点', '起始编码器']), NaN);
            encoderEnd = numberValue(firstKey(exposureRaw, ['encoderEnd', 'encoderEndPosition', 'endEncoder', 'encoderFinish', 'end', '编码器终点', '终止编码器']), NaN);
        }
        requireThat(Number.isFinite(encoderStart) && Number.isFinite(encoderEnd), `曝光 ${id} 须登记匀速编码器起止。`);

        const invalid = parseInvalidEntries(firstKey(exposureRaw, ['invalid', 'invalidPixels', 'badPixels', 'masked', '无效点', '坏点']), columns, `曝光 ${id} `);
        const passRef = firstKey(exposureRaw, ['passId', 'pass', 'tripId', 'trip', 'passNo', '趟次', '趟次号']);
        let pass = passById.get(String(passRef));
        if (!pass && Number.isFinite(numberValue(passRef))) {
            const passNumber = numberValue(passRef);
            pass = passes.find(item => item.index === passNumber || item.order === passNumber || item.id === String(passNumber));
        }
        if (!pass) {
            pass = {
                id: String(passRef ?? `P${index + 1}`),
                index: Number.isInteger(numberValue(passRef)) ? numberValue(passRef) : index,
                order: Number.isFinite(numberValue(passRef)) ? numberValue(passRef) : index,
                direction: normalizeDirection(firstKey(exposureRaw, ['direction', 'feedDirection', '进带方向'])),
                gain: numberValue(firstKey(source, ['gain', '增益']), NaN),
                bias: numberValue(firstKey(source, ['bias', '截距']), 0),
                scaleId: null,
                reasons: ['缺少对应趟次登记'],
                eligible: false,
                raw: null
            };
            passes.push(pass);
            passById.set(pass.id, pass);
        }

        const spanStart = Math.min(encoderStart, encoderEnd);
        const spanEnd = Math.max(encoderStart, encoderEnd);
        let row = null;
        if (rowBounds) {
            for (let y = 0; y < rowCount; y++) {
                if (spanStart >= rowBounds[y] && spanEnd <= rowBounds[y + 1]) {
                    row = y;
                    break;
                }
            }
        }
        if (row === null) {
            for (const interval of rowIntervals) {
                if (spanStart >= interval.start && spanEnd <= interval.end) {
                    row = interval.y;
                    break;
                }
            }
        }

        const invalidColumns = new Set(invalid.columns);
        for (const pair of invalid.pairs)
            if (row === null || pair.y === row)
                invalidColumns.add(pair.x);
        const globalInvalid = parseInvalidEntries(firstKey(source, ['invalid', 'invalidPixels', 'badPixels', '无效点']), columns, '素材全局 ');
        for (const pair of globalInvalid.pairs)
            if (row !== null && pair.y === row)
                invalidColumns.add(pair.x);
        for (const x of globalInvalid.columns)
            invalidColumns.add(x);

        const sequence = numberValue(firstKey(exposureRaw, ['sequence', 'timeOrder', 'timing', 'time', 'timestamp', 'seq', '时序']), index);
        const order = numberValue(firstKey(exposureRaw, ['order', 'originalOrder', 'originalIndex', 'globalOrder', '原序']), index);
        const complete = exposureRaw.complete !== false && exposureRaw.isComplete !== false && exposureRaw.full !== false;
        const exposureReferenceRange = optionalRange(firstKey(exposureRaw, ['referenceTemperatureRange', 'referenceRange', 'temperatureRange', '参考温度区间']), `曝光 ${id} 参考温度区间`);

        const reasons = [];
        if (!pass.eligible)
            reasons.push(...pass.reasons.map(reason => `趟次不可用：${reason}`));
        if (row === null)
            reasons.push('编码器起止跨度未完整位于同一材料行半开区间');
        if (!complete)
            reasons.push('曝光不是完整横向样本');

        return {
            id,
            originalIndex: index,
            order,
            sequence,
            passId: pass.id,
            pass,
            encoderStart,
            encoderEnd,
            spanStart,
            spanEnd,
            displacement: Math.abs(encoderEnd - encoderStart),
            row,
            samples,
            invalidColumns,
            complete,
            referenceRange: exposureReferenceRange,
            reasons,
            eligible: reasons.length === 0,
            raw: exposureRaw
        };
    });
    const exposureById = new Map(exposures.map(exposure => [exposure.id, exposure]));

    const candidateScales = [...explicitScales];
    for (const pass of passes) {
        if (!pass.eligible)
            continue;
        candidateScales.push({
            id: `pass:${pass.id}`,
            name: `趟次 ${pass.id} 共用标定`,
            gain: pass.gain,
            bias: pass.bias,
            threshold,
            unit: '°C',
            temperatureRange: null,
            rawRange: null,
            source: 'pass',
            passId: pass.id
        });
    }

    function scalesForPass(pass) {
        const duplicate = explicitScales.find(scale =>
            scale.gain === pass.gain && scale.bias === pass.bias && scale.threshold === threshold);
        if (duplicate)
            return explicitScales;
        return [...explicitScales, {
            id: `pass:${pass.id}`,
            name: `趟次 ${pass.id} 共用标定`,
            gain: pass.gain,
            bias: pass.bias,
            threshold,
            unit: '°C',
            temperatureRange: null,
            rawRange: null,
            source: 'pass',
            passId: pass.id
        }];
    }

    const rejectionRecords = [
        ...passes.filter(pass => !pass.eligible).map(pass => ({ kind: 'pass', id: pass.id, reasons: pass.reasons })),
        ...exposures.filter(exposure => !exposure.eligible).map(exposure => ({ kind: 'exposure', id: exposure.id, passId: exposure.passId, reasons: exposure.reasons }))
    ];

    function referenceIsValid(reference, scale) {
        if (reference.scaleId && reference.scaleId !== scale.id)
            return false;
        const raw = numberValue(reference.raw, NaN);
        if (!Number.isInteger(raw) || raw < 0 || raw > 65535)
            return false;
        const source = reference.sourceExposureId ? exposureById.get(reference.sourceExposureId) : null;
        if (source && Number.isFinite(reference.column) && source.invalidColumns.has(reference.column))
            return false;
        if (raw <= saturation[0] || raw >= saturation[1])
            return false;
        if (scale.rawRange && (raw < scale.rawRange[0] || raw > scale.rawRange[1]))
            return false;
        const temperature = raw * scale.gain + scale.bias;
        if (!Number.isFinite(temperature) || !reference.range)
            return false;
        if (temperature < reference.range[0] || temperature > reference.range[1])
            return false;
        if (scale.temperatureRange && (temperature < scale.temperatureRange[0] || temperature > scale.temperatureRange[1]))
            return false;
        return true;
    }

    function exposureHasValidReference(exposure, scale, selectedIds) {
        for (const reference of referencesByTarget.get(exposure.id) ?? []) {
            if (reference.sourceExposureId && reference.sourceExposureId !== exposure.id
                && !selectedIds.has(reference.sourceExposureId))
                continue;
            if (referenceIsValid(reference, scale))
                return true;
        }
        for (const reference of globalReferences) {
            if (reference.sourceExposureId && !selectedIds.has(reference.sourceExposureId))
                continue;
            if (referenceIsValid(reference, scale))
                return true;
        }

        const ranges = [];
        if (exposure.referenceRange)
            ranges.push(exposure.referenceRange);
        for (const rowReference of referenceRows) {
            if (rowReference.y !== exposure.row)
                continue;
            if (rowReference.exposureId && rowReference.exposureId !== exposure.id)
                continue;
            ranges.push(rowReference.range);
        }
        for (const range of ranges) {
            for (let x = region.x; x < region.x + region.width; x++) {
                const raw = exposure.samples[x];
                if (cellStatus(raw, x, exposure, saturation) !== 'valid')
                    continue;
                const temperature = raw * scale.gain + scale.bias;
                if (temperature >= range[0] && temperature <= range[1])
                    return true;
            }
        }
        return false;
    }

    function traversalIsConsistent(pass, selected) {
        const ordered = [...selected].sort((a, b) => compareNumbers(a.sequence, b.sequence) || compareNumbers(a.originalIndex, b.originalIndex));
        for (let i = 1; i < ordered.length; i++) {
            const previousRow = ordered[i - 1].row;
            const currentRow = ordered[i].row;
            if (pass.direction === 1 && currentRow <= previousRow)
                return false;
            if (pass.direction === -1 && currentRow >= previousRow)
                return false;
        }
        return true;
    }

    const rowsByPass = new Map();
    for (const exposure of exposures) {
        if (!exposure.eligible)
            continue;
        if (!rowsByPass.has(exposure.passId))
            rowsByPass.set(exposure.passId, new Map());
        const rows = rowsByPass.get(exposure.passId);
        if (!rows.has(exposure.row))
            rows.set(exposure.row, []);
        rows.get(exposure.row).push(exposure);
    }
    for (const rows of rowsByPass.values())
        for (const candidates of rows.values())
            candidates.sort((a, b) => compareNumbers(a.order, b.order) || compareNumbers(a.originalIndex, b.originalIndex));

    const qualifiedCandidates = [];
    const allSheets = [];
    let candidateSerial = 0;
    let mappingCount = 0;
    let traversalRejected = 0;

    function evaluateMapping(pass, mapping) {
        const selected = mapping.filter(Boolean);
        if (selected.length === 0)
            return;
        mappingCount++;
        const selectedIds = new Set(selected.map(exposure => exposure.id));
        if (!traversalIsConsistent(pass, selected)) {
            traversalRejected++;
            return;
        }

        const compatibleScales = scalesForPass(pass).filter(scale =>
            selected.every(exposure => exposureHasValidReference(exposure, scale, selectedIds))
        );
        if (compatibleScales.length === 0)
            return;

        const height = region.height;
        const width = region.width;
        const hotMask = new Uint8Array(height * width);
        const grid = [];
        for (let ry = 0; ry < height; ry++) {
            const exposure = mapping[ry];
            const y = region.y + ry;
            const gridRow = [];
            for (let rx = 0; rx < width; rx++) {
                const x = region.x + rx;
                if (!exposure) {
                    gridRow.push({ x, y, raw: null, status: 'no-exposure', hot: false, temperatures: {} });
                    continue;
                }
                const raw = exposure.samples[x];
                const status = cellStatus(raw, x, exposure, saturation);
                const temperatures = {};
                let hot = status === 'valid';
                if (status === 'valid') {
                    for (const scale of compatibleScales) {
                        const temperature = roundTemperature(raw * scale.gain + scale.bias);
                        temperatures[scale.id] = temperature;
                        if (!(temperature >= scale.threshold))
                            hot = false;
                    }
                } else {
                    hot = false;
                }
                const localIndex = ry * width + rx;
                hotMask[localIndex] = hot ? 1 : 0;
                gridRow.push({ x, y, raw, status, hot, temperatures });
            }
            grid.push(gridRow);
        }

        const seen = new Uint8Array(height * width);
        const planSheets = [];
        for (let start = 0; start < hotMask.length; start++) {
            if (!hotMask[start] || seen[start])
                continue;
            const stack = [start];
            const indices = [];
            seen[start] = 1;
            while (stack.length) {
                const index = stack.pop();
                indices.push(index);
                for (const neighbor of cardinal(width, height, index)) {
                    if (hotMask[neighbor] && !seen[neighbor]) {
                        seen[neighbor] = 1;
                        stack.push(neighbor);
                    }
                }
            }
            const cells = indices
                .map(index => grid[Math.floor(index / width)][index % width])
                .sort((a, b) => compareNumbers(a.y, b.y) || compareNumbers(a.x, b.x));
            const cellCount = cells.length;
            const occupiedRows = [...new Set(cells.map(cell => cell.y))].sort(compareNumbers);
            const totalAbsoluteDisplacement = occupiedRows.reduce((sum, y) => {
                const exposure = mapping[y - region.y];
                return sum + (exposure ? exposure.displacement : 0);
            }, 0);
            const rowExposureOrders = occupiedRows.map(y => mapping[y - region.y].order);
            const cellList = cells.flatMap(cell => [cell.y, cell.x]);
            const allOrders = selected.map(exposure => exposure.order).sort(compareNumbers);
            const bounds = cells.reduce((box, cell) => ({
                x0: Math.min(box.x0, cell.x),
                y0: Math.min(box.y0, cell.y),
                x1: Math.max(box.x1, cell.x),
                y1: Math.max(box.y1, cell.y)
            }), { x0: columns, y0: rowCount, x1: -1, y1: -1 });

            const sheet = {
                serial: candidateSerial++,
                cellCount,
                meetsMinimum: cellCount >= minHotCells,
                cells,
                cellList,
                occupiedRows,
                bounds,
                totalAbsoluteDisplacement,
                rowExposureOrders,
                selectedCount: selected.length,
                allOrders
            };
            planSheets.push(sheet);
            allSheets.push({
                serial: sheet.serial,
                cellCount,
                meetsMinimum: sheet.meetsMinimum,
                passId: pass.id,
                passOrder: pass.order,
                occupiedRows,
                bounds,
                totalAbsoluteDisplacement,
                selectedExposureIds: occupiedRows.map(y => mapping[y - region.y].id),
                planSelectedExposureIds: selected.map(exposure => exposure.id),
                compatibleScaleIds: compatibleScales.map(scale => scale.id),
                cellList
            });
            if (sheet.meetsMinimum) {
                qualifiedCandidates.push({
                    sheet,
                    pass,
                    mapping: mapping.slice(),
                    selected,
                    compatibleScales,
                    grid,
                    planSheets,
                    comparator: {
                        cellCount: -cellCount,
                        passOrder: pass.order,
                        totalAbsoluteDisplacement,
                        cellList,
                        rowExposureOrders,
                        selectedCount: selected.length,
                        allOrders
                    }
                });
            }
        }
    }

    for (const pass of passes) {
        if (!pass.eligible)
            continue;
        const rows = rowsByPass.get(pass.id) ?? new Map();
        const choices = Array.from({ length: region.height }, (_, ry) => rows.get(region.y + ry) ?? []);
        const mapping = new Array(region.height).fill(null);
        const dfs = ry => {
            if (ry === region.height) {
                evaluateMapping(pass, mapping);
                return;
            }
            dfs(ry + 1);
            for (const exposure of choices[ry]) {
                mapping[ry] = exposure;
                dfs(ry + 1);
            }
            mapping[ry] = null;
        };
        dfs(0);
    }

    qualifiedCandidates.sort((a, b) => {
        const left = a.comparator;
        const right = b.comparator;
        return compareNumbers(left.cellCount, right.cellCount)
            || compareNumbers(left.passOrder, right.passOrder)
            || compareNumbers(left.totalAbsoluteDisplacement, right.totalAbsoluteDisplacement)
            || compareArray(left.cellList, right.cellList)
            || compareArray(left.rowExposureOrders, right.rowExposureOrders)
            || compareNumbers(left.selectedCount, right.selectedCount)
            || compareArray(left.allOrders, right.allOrders)
            || compareNumbers(a.sheet.serial, b.sheet.serial);
    });

    const publicPasses = passes.map(pass => ({
        id: pass.id,
        index: pass.index,
        order: pass.order,
        direction: pass.direction,
        feedDirection: pass.direction === 1 ? '正向过行' : '反向过行',
        gain: pass.gain,
        bias: pass.bias,
        scaleId: pass.scaleId,
        eligible: pass.eligible,
        reasons: pass.reasons
    }));
    const publicExposures = exposures.map(exposure => ({
        id: exposure.id,
        originalOrder: exposure.originalIndex,
        order: exposure.order,
        sequence: exposure.sequence,
        passId: exposure.passId,
        row: exposure.row,
        encoderStart: exposure.encoderStart,
        encoderEnd: exposure.encoderEnd,
        absoluteDisplacement: exposure.displacement,
        complete: exposure.complete,
        sampleCount: exposure.samples.length,
        invalidColumns: [...exposure.invalidColumns].sort(compareNumbers),
        referenceRange: exposure.referenceRange,
        eligible: exposure.eligible,
        reasons: exposure.reasons
    }));
    const publicScales = candidateScales.map(scale => ({
        id: scale.id,
        name: scale.name,
        gain: scale.gain,
        bias: scale.bias,
        threshold: scale.threshold,
        unit: scale.unit,
        source: scale.source,
        passId: scale.passId ?? null,
        temperatureRange: scale.temperatureRange,
        rawRange: scale.rawRange
    }));

    const rankedHotSheets = allSheets
        .sort((a, b) => compareNumbers(b.cellCount, a.cellCount)
            || compareNumbers(a.passOrder, b.passOrder)
            || compareNumbers(a.totalAbsoluteDisplacement, b.totalAbsoluteDisplacement)
            || compareArray(a.cellList, b.cellList))
        .map((sheet, index) => ({
            id: `HS-${String(index + 1).padStart(3, '0')}`,
            rank: index + 1,
            isSigned: false,
            ...sheet
        }));

    const baseResult = {
        kind: LINE_SIGNOFF_KIND,
        status: qualifiedCandidates.length ? 'signed' : 'no-signoff',
        workOrder: { id: workOrderId, minHotCells, threshold, gainRange, biasRange, saturation },
        material: { columns, rows: rowCount, rowBounds, rowIntervals },
        region,
        passes: publicPasses,
        exposures: publicExposures,
        scales: publicScales,
        references: references.map(reference => ({
            id: reference.id,
            scaleId: reference.scaleId,
            raw: numberValue(reference.raw, null),
            temperatureRange: reference.range,
            sourceExposureId: reference.sourceExposureId || null,
            targetExposureId: reference.targetExposureId || null
        })),
        rejectionRecords,
        diagnostics: { mappings: mappingCount, traversalRejected, qualifiedSheetCount: qualifiedCandidates.length, allSheetCount: allSheets.length },
        tieBreakOrder: ['热片格数最大', '趟次原序早', '热片行曝光总绝对位移小', '材料格清单与热片各行曝光原序在先', '所选整行曝光少', '全部曝光原序在先'],
        hotSheets: rankedHotSheets
    };

    if (!qualifiedCandidates.length)
        return {
            ...baseResult,
            signedHotSheet: null,
            selectedExposures: [],
            compatibleScales: [],
            selectedExposureIds: [],
            compatibleScaleIds: [],
            message: allSheets.length
                ? `发现 ${allSheets.length} 个热片，但均未达到工单下限 ${minHotCells} 格或参考/温标条件不满足。`
                : '没有找到同时满足趟次、行区间、参考温标和四邻连通条件的热片。'
        };

    const winner = qualifiedCandidates[0];
    const signedRecord = rankedHotSheets.find(sheet => sheet.serial === winner.sheet.serial);
    if (signedRecord)
        signedRecord.isSigned = true;
    const signedSheet = {
        id: 'SIGNED-HOT-SHEET',
        cellCount: winner.sheet.cellCount,
        requiredCellCount: minHotCells,
        meetsWorkOrderMinimum: true,
        passId: winner.pass.id,
        passOrder: winner.pass.order,
        direction: winner.pass.direction,
        occupiedRows: winner.sheet.occupiedRows,
        bounds: winner.sheet.bounds,
        cells: winner.sheet.cells.map(cell => ({
            x: cell.x,
            y: cell.y,
            raw: cell.raw,
            status: cell.status,
            temperatures: cell.temperatures
        })),
        cellList: winner.sheet.cellList,
        totalAbsoluteDisplacement: winner.sheet.totalAbsoluteDisplacement,
        rowExposureOrders: winner.sheet.rowExposureOrders,
        tieKeys: {
            passOrder: winner.comparator.passOrder,
            totalAbsoluteDisplacement: winner.comparator.totalAbsoluteDisplacement,
            cellList: winner.comparator.cellList,
            rowExposureOrders: winner.comparator.rowExposureOrders,
            selectedWholeRowExposureCount: winner.comparator.selectedCount,
            allExposureOrders: winner.comparator.allOrders
        }
    };
    const selectedExposures = winner.selected.map(exposure => ({
        id: exposure.id,
        originalOrder: exposure.originalIndex,
        order: exposure.order,
        sequence: exposure.sequence,
        passId: exposure.passId,
        row: exposure.row,
        encoderStart: exposure.encoderStart,
        encoderEnd: exposure.encoderEnd,
        absoluteDisplacement: exposure.displacement,
        samples: exposure.samples,
        invalidColumns: [...exposure.invalidColumns].sort(compareNumbers),
        gain: exposure.pass.gain,
        bias: exposure.pass.bias,
        role: winner.sheet.occupiedRows.includes(exposure.row) ? 'hot-row' : 'reference-or-selected-row'
    }));
    const compatibleScales = winner.compatibleScales.map(scale => ({
        id: scale.id,
        name: scale.name,
        gain: scale.gain,
        bias: scale.bias,
        threshold: scale.threshold,
        unit: scale.unit,
        source: scale.source,
        passId: scale.passId ?? null
    }));

    return {
        ...baseResult,
        signedHotSheet: signedSheet,
        selectedExposures,
        compatibleScales,
        selectedExposureIds: winner.selected.map(exposure => exposure.id),
        compatibleScaleIds: winner.compatibleScales.map(scale => scale.id),
        winnerGrid: winner.grid,
        winnerPlanSheets: winner.planSheets.map(sheet => ({
            cellCount: sheet.cellCount,
            meetsMinimum: sheet.meetsMinimum,
            occupiedRows: sheet.occupiedRows,
            bounds: sheet.bounds,
            cells: sheet.cells.map(cell => ({ x: cell.x, y: cell.y, raw: cell.raw, status: cell.status, temperatures: cell.temperatures }))
        })),
        message: `已签样：趟次 ${winner.pass.id} 的热片 ${signedSheet.cellCount} 格，相容温标 ${compatibleScales.length} 个。`
    };
}

export function lineSignoffSvg(result) {
    if (result?.kind !== LINE_SIGNOFF_KIND || !result.signedHotSheet)
        return null;
    const { region } = result;
    const cell = Math.max(22, Math.min(54, Math.floor(760 / Math.max(region.width, region.height))));
    const marginLeft = 58;
    const marginTop = 42;
    const width = marginLeft + region.width * cell + 24;
    const height = marginTop + region.height * cell + 34;
    const signedCells = new Set(result.signedHotSheet.cells.map(cell => `${cell.y},${cell.x}`));
    const hotCells = new Set();
    for (const row of result.winnerGrid ?? [])
        for (const cellData of row)
            if (cellData.hot)
                hotCells.add(`${cellData.y},${cellData.x}`);
    const selectedRows = new Map(result.selectedExposures.map(exposure => [exposure.row, exposure]));

    let body = `<rect x="0" y="0" width="${width}" height="${height}" fill="#121f27"/>`;
    body += `<text x="16" y="26" fill="#eff8ed" font-size="18" font-weight="700">往返线扫材料格签样图 · ${xml(result.workOrder.id)}</text>`;
    for (let ry = 0; ry < region.height; ry++) {
        const y = region.y + ry;
        const py = marginTop + ry * cell;
        body += `<text x="18" y="${py + cell * .68}" fill="#b8cec5" font-size="13">行 ${y}</text>`;
        const exposure = selectedRows.get(y);
        if (exposure)
            body += `<rect x="${marginLeft - 3}" y="${py - 3}" width="${region.width * cell + 6}" height="${cell + 6}" fill="none" stroke="#7fb3c7" stroke-width="1.4" stroke-dasharray="5 4"/>`;
        for (let rx = 0; rx < region.width; rx++) {
            const x = region.x + rx;
            const px = marginLeft + rx * cell;
            const key = `${y},${x}`;
            const cellData = result.winnerGrid?.[ry]?.[rx];
            let fill = '#20343f';
            if (!cellData || cellData.status === 'no-exposure')
                fill = '#101a21';
            else if (cellData.status === 'missing')
                fill = '#38484f';
            else if (cellData.status === 'masked')
                fill = '#3d5560';
            else if (cellData.status === 'saturated')
                fill = '#dce7e7';
            else if (hotCells.has(key))
                fill = signedCells.has(key) ? '#e2633d' : '#f4bd69';
            body += `<rect x="${px}" y="${py}" width="${cell}" height="${cell}" fill="${fill}" stroke="#0b141b" stroke-width="1"/>`;
            if (signedCells.has(key))
                body += `<rect x="${px + 2}" y="${py + 2}" width="${cell - 4}" height="${cell - 4}" fill="none" stroke="#fff5b9" stroke-width="2.4"/>`;
            if (cell >= 34 && cellData?.status === 'valid') {
                const temperature = Object.values(cellData.temperatures)[0];
                if (Number.isFinite(temperature))
                    body += `<text x="${px + cell / 2}" y="${py + cell * .62}" text-anchor="middle" fill="${hotCells.has(key) ? '#1b1208' : '#d7e7df'}" font-size="10">${Number(temperature).toFixed(1)}</text>`;
            }
        }
    }
    for (let rx = 0; rx < region.width; rx++) {
        const x = region.x + rx;
        const px = marginLeft + rx * cell + cell / 2;
        body += `<text x="${px}" y="${marginTop + region.height * cell + 22}" text-anchor="middle" fill="#b8cec5" font-size="12">列 ${x}</text>`;
    }
    body += `<rect x="${marginLeft}" y="${marginTop}" width="${region.width * cell}" height="${region.height * cell}" fill="none" stroke="#f4ffff" stroke-width="1.6"/>`;
    body += `<text x="${marginLeft}" y="${height - 8}" fill="#b8cec5" font-size="12">金框=中签热片；橙/金=全部相容温标均过阈；蓝虚线=已选曝光材料行；缺行不跨接。</text>`;
    return { svg: svg(width, height, body, '往返线扫签样材料格图'), width, height };
}

export function lineSignoffFiles(result) {
    if (result?.kind !== LINE_SIGNOFF_KIND)
        return [];
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const exposureRows = result.selectedExposures.map(exposure => ({
        曝光ID: exposure.id,
        全部曝光原序: exposure.originalOrder,
        登记原序: exposure.order,
        趟次: exposure.passId,
        趟次方向: exposure.direction === 1 ? '正向' : '反向',
        时序: exposure.sequence,
        材料行: exposure.row,
        编码器起点: exposure.encoderStart,
        编码器终点: exposure.encoderEnd,
        绝对位移: exposure.absoluteDisplacement,
        样本数: exposure.sampleCount ?? exposure.samples.length,
        无效列: exposure.invalidColumns.join('|'),
        增益: exposure.gain,
        截距: exposure.bias,
        用途: exposure.role
    }));
    const scaleRows = result.compatibleScales.map(scale => ({
        温标ID: scale.id,
        温标名称: scale.name,
        增益: scale.gain,
        截距: scale.bias,
        热阈: scale.threshold,
        单位: scale.unit,
        来源: scale.source,
        关联趟次: scale.passId ?? ''
    }));
    const sheetRows = result.hotSheets.map(sheet => ({
        排名: sheet.rank,
        热片ID: sheet.id,
        是否中签: sheet.isSigned ? '是' : '否',
        格数: sheet.cellCount,
        工单下限: result.workOrder.minHotCells,
        是否达标: sheet.meetsMinimum ? '是' : '否',
        趟次: sheet.passId,
        趟次原序: sheet.passOrder,
        材料行清单: sheet.occupiedRows.join('|'),
        材料格清单: sheet.cellList.flatMap((value, index) => index % 2 === 0 ? [`${value}:${sheet.cellList[index + 1]}`] : []).join(';'),
        总绝对位移: sheet.totalAbsoluteDisplacement,
        热片行曝光数: sheet.selectedExposureIds.length,
        热片行曝光: sheet.selectedExposureIds.join('|'),
        计划所选曝光数: sheet.planSelectedExposureIds.length,
        计划所选曝光: sheet.planSelectedExposureIds.join('|'),
        相容温标: sheet.compatibleScaleIds.join('|')
    }));
    const bom = '\uFEFF';
    const art = lineSignoffSvg(result);
    return [
        { name: `line-signoff-${stamp}.json`, body: JSON.stringify(result, null, 2), type: 'application/json', label: '下载签样结果 JSON' },
        { name: `line-signoff-exposures-${stamp}.csv`, body: `${bom}${toCsv(exposureRows)}`, type: 'text/csv;charset=utf-8', label: '下载所选曝光 CSV' },
        { name: `line-signoff-scales-${stamp}.csv`, body: `${bom}${toCsv(scaleRows)}`, type: 'text/csv;charset=utf-8', label: '下载相容温标 CSV' },
        { name: `line-signoff-hot-sheets-${stamp}.csv`, body: `${bom}${toCsv(sheetRows)}`, type: 'text/csv;charset=utf-8', label: '下载热片清单 CSV' },
        ...(art ? [{ name: `line-signoff-grid-${stamp}.svg`, body: art.svg, type: 'image/svg+xml', label: '下载材料格签样 SVG' }] : [])
    ];
}
