// 封口试片传播链判读。
//
// 输入由工单标记、分段允许延迟、共用时钟和若干原片组成。原片按其整数格原点
// 映射到封口坐标，再按原标定、遮罩、量程和共同热阈判读；达到阈值（含等阈）
// 记为热。未拍槽位、出画和失效像素都不参与转热刻约束。

export const CLOCK_MAX_TIME = 32;
export const MIN_MARKERS = 2;
export const MAX_MARKERS = 12;

export const EVIDENCE = Object.freeze({
    COLD: 'cold',
    HOT: 'hot',
    INVALID: 'invalid',
    OUT_OF_FRAME: 'out_of_frame',
    MISSING: 'missing'
});

export const REPORT = Object.freeze({
    CONFIRMED: 'confirmed',
    PROOF: 'proof',
    DIAGNOSTIC: 'diagnostic'
});

export class SealChainInputError extends Error {
    constructor(message) {
        super(message);
        this.name = 'SealChainInputError';
    }
}

function fail(message) {
    throw new SealChainInputError(message);
}

function integer(value, min, max, label) {
    if (!Number.isInteger(value) || value < min || value > max)
        fail(`${label}须为 ${min}–${max} 的整数。`);
    return value;
}

function finiteNumber(value, min, max, label) {
    if (!Number.isFinite(value) || value < min || value > max)
        fail(`${label}须为 ${min}–${max} 的数值。`);
    return value;
}

function range(start, end) {
    const out = [];
    for (let i = start; i <= end; i++) out.push(i);
    return out;
}

function uniqueSorted(values) {
    return [...new Set(values)].sort((a, b) => a - b);
}

function coordinatePair(value, label, { integerRange = [-100000, 100000] } = {}) {
    if (Array.isArray(value))
        return {
            x: integer(value[0], integerRange[0], integerRange[1], `${label} x`),
            y: integer(value[1] ?? 0, integerRange[0], integerRange[1], `${label} y`)
        };
    if (value && typeof value === 'object')
        return {
            x: integer(value.x ?? value.col ?? value.column ?? 0, integerRange[0], integerRange[1], `${label} x`),
            y: integer(value.y ?? value.row ?? value.line ?? 0, integerRange[0], integerRange[1], `${label} y`)
        };
    fail(`${label}须为 [x, y] 或 { x, y }。`);
}

function normalizeMarkers(input) {
    const raw = input.markers ?? input.cells ?? input.points;
    if (!Array.isArray(raw) || raw.length < MIN_MARKERS || raw.length > MAX_MARKERS)
        fail(`工单须按传播方向列出 ${MIN_MARKERS} 至 ${MAX_MARKERS} 个不同的一格标记。`);

    const seen = new Set();
    return raw.map((item, index) => {
        let x;
        let y;
        let id;
        if (typeof item === 'number') {
            x = item;
            y = 0;
            id = `M${index + 1}`;
        } else if (Array.isArray(item)) {
            x = item[0];
            y = item[1] ?? 0;
            id = `M${index + 1}`;
        } else if (item && typeof item === 'object') {
            const position = item.position ?? item.coordinate;
            const p = position ? coordinatePair(position, `第 ${index + 1} 个标记坐标`, { integerRange: [0, 10000] }) : null;
            x = item.x ?? item.col ?? item.column ?? p?.x;
            y = item.y ?? item.row ?? item.line ?? p?.y ?? 0;
            id = item.id ?? item.name ?? item.label ?? `M${index + 1}`;
        } else {
            fail(`第 ${index + 1} 个标记格式无效。`);
        }

        x = integer(x, 0, 10000, `第 ${index + 1} 个标记封口 x 坐标`);
        y = integer(y, 0, 10000, `第 ${index + 1} 个标记封口 y 坐标`);
        if (typeof id !== 'string' || !id.trim()) id = `M${index + 1}`;
        id = id.trim();

        const key = `${x},${y}`;
        if (seen.has(key)) fail(`标记坐标重复：(${x}, ${y})。`);
        seen.add(key);
        return { index, id, x, y, coordinate: [x, y] };
    });
}

function normalizeClock(input) {
    const raw = input.clock ?? {};
    const start = integer(raw.start ?? raw.from ?? raw.first ?? 0, 0, CLOCK_MAX_TIME, '时钟起点');
    const end = integer(raw.end ?? raw.to ?? raw.last ?? raw.maxTime ?? CLOCK_MAX_TIME, start, CLOCK_MAX_TIME, '时钟终点');

    let times;
    if (Array.isArray(raw.times) && raw.times.length > 0) {
        times = uniqueSorted(raw.times.map(t => integer(t, 0, CLOCK_MAX_TIME, '时钟刻')));
        if (times[0] < start || times.at(-1) > end)
            fail('clock.times 超出 clock.start/end 范围。');
    } else {
        times = range(start, end);
    }
    return { start, end, times };
}

function normalizeSegments(input, markerCount) {
    const raw = input.segments ?? input.delays ?? input.segmentAllowed;
    if (!Array.isArray(raw) || raw.length !== markerCount - 1)
        fail(`工单有 ${markerCount} 个标记，须提供 ${markerCount - 1} 段允许延迟。`);

    return raw.map((segment, index) => {
        let values;
        if (Array.isArray(segment)) {
            values = segment;
        } else if (segment && typeof segment === 'object') {
            if (Array.isArray(segment.allowed)) values = segment.allowed;
            else if (Array.isArray(segment.values)) values = segment.values;
            else if (Array.isArray(segment.ticks)) values = segment.ticks;
            else if (Number.isInteger(segment.min) && Number.isInteger(segment.max))
                values = range(segment.min, segment.max);
            else fail(`第 ${index + 1} 段须给出 allowed 刻数数组或 min/max 区间。`);
        } else {
            fail(`第 ${index + 1} 段允许延迟格式无效。`);
        }

        const allowed = uniqueSorted(values.map(d => integer(d, 0, CLOCK_MAX_TIME, `第 ${index + 1} 段允许延迟`)));
        if (allowed.length === 0) fail(`第 ${index + 1} 段允许延迟不能为空。`);
        return { index, allowed, set: new Set(allowed) };
    });
}

function normalizeCalibration(...parts) {
    const merged = {};
    for (const part of parts) {
        if (!part || typeof part !== 'object') continue;
        for (const [key, value] of Object.entries(part))
            if (value !== undefined) merged[key] = value;
    }
    const gain = finiteNumber(merged.gain ?? 1, -10000, 10000, '标定增益');
    const bias = finiteNumber(merged.bias ?? 0, -100000, 100000, '标定截距');
    const saturationRaw = merged.saturation ?? merged.range ?? [0, 65535];
    if (!Array.isArray(saturationRaw) || saturationRaw.length !== 2)
        fail('量程须为 [下限, 上限]。');
    const low = integer(saturationRaw[0], 0, 65535, '量程下限');
    const high = integer(saturationRaw[1], 0, 65535, '量程上限');
    if (low >= high) fail('量程下限须小于上限。');
    return { gain, bias, low, high };
}

function normalizeFrames(input, clock) {
    const rawFrames = input.frames ?? input.photos ?? input.shots;
    if (!Array.isArray(rawFrames) || rawFrames.length === 0)
        fail('至少需要一张原片 frames。');

    return rawFrames.map((frame, frameIndex) => {
        if (!frame || typeof frame !== 'object') fail(`第 ${frameIndex + 1} 张原片格式无效。`);
        const time = integer(frame.time ?? frame.tick ?? frame.t, 0, CLOCK_MAX_TIME, `第 ${frameIndex + 1} 张原片时刻`);
        const origin = coordinatePair(frame.origin ?? frame.originCoordinate ?? [0, 0], `第 ${frameIndex + 1} 张原片原点`);
        const width = integer(frame.width, 1, 4096, `第 ${frameIndex + 1} 张原片宽度`);
        const height = integer(frame.height, 1, 4096, `第 ${frameIndex + 1} 张原片高度`);

        const rawValues = frame.values ?? frame.matrix ?? frame.pixels;
        if (!Array.isArray(rawValues) || rawValues.length !== width * height)
            fail(`第 ${frameIndex + 1} 张原片样本数须为 ${width * height}。`);
        const values = rawValues.map((value, i) => {
            if (value === null) return null;
            return integer(value, 0, 65535, `第 ${frameIndex + 1} 张原片第 ${i + 1} 个原始码`);
        });

        const invalid = new Set();
        for (const point of frame.invalid ?? frame.mask ?? frame.badPixels ?? []) {
            const p = coordinatePair(point, `第 ${frameIndex + 1} 张原片遮罩点`, { integerRange: [0, 4095] });
            if (p.x >= width || p.y >= height)
                fail(`第 ${frameIndex + 1} 张原片遮罩点 (${p.x}, ${p.y}) 超出画幅。`);
            invalid.add(p.y * width + p.x);
        }

        const calibration = normalizeCalibration(
            input.calibration,
            { gain: input.gain, bias: input.bias, saturation: input.saturation },
            frame.calibration,
            { gain: frame.gain, bias: frame.bias, saturation: frame.saturation }
        );

        return {
            index: frameIndex,
            id: String(frame.id ?? frame.name ?? `F${frameIndex + 1}-t${time}`),
            time,
            origin,
            width,
            height,
            values,
            invalid,
            calibration
        };
    }).sort((a, b) => a.time - b.time || a.index - b.index);
}

function recordBase(marker, frame, time) {
    return {
        time,
        markerIndex: marker.index,
        markerId: marker.id,
        markerCoordinate: [...marker.coordinate],
        frameId: frame?.id ?? null,
        frameIndex: frame?.index ?? null,
        origin: frame ? { ...frame.origin } : null,
        imageCoordinate: null,
        raw: null,
        temperature: null,
        threshold: null,
        calibration: frame ? { ...frame.calibration } : null,
        status: EVIDENCE.MISSING,
        reason: 'missing_frame',
        isEvidence: false,
        detail: frame ? '' : '该刻缺拍留槽，没有原片作证。'
    };
}

export function readMarkerInFrame(frame, marker, threshold) {
    const record = recordBase(marker, frame, frame.time);
    record.threshold = threshold;
    const localX = marker.x - frame.origin.x;
    const localY = marker.y - frame.origin.y;
    record.imageCoordinate = { x: localX, y: localY };

    if (localX < 0 || localY < 0 || localX >= frame.width || localY >= frame.height) {
        record.status = EVIDENCE.OUT_OF_FRAME;
        record.reason = 'outside_image';
        record.detail = `封口格 (${marker.x}, ${marker.y}) 映射到片内 (${localX}, ${localY})，超出 ${frame.width}×${frame.height} 画幅。`;
        return record;
    }

    const index = localY * frame.width + localX;
    const raw = frame.values[index];
    record.raw = raw;

    if (frame.invalid.has(index)) {
        record.status = EVIDENCE.INVALID;
        record.reason = 'masked';
        record.detail = `片内坐标 (${localX}, ${localY}) 位于遮罩中，该原片失效。`;
        return record;
    }
    if (raw === null) {
        record.status = EVIDENCE.INVALID;
        record.reason = 'missing_raw';
        record.detail = `片内坐标 (${localX}, ${localY}) 原始码缺测，该原片失效。`;
        return record;
    }
    if (raw <= frame.calibration.low || raw >= frame.calibration.high) {
        record.status = EVIDENCE.INVALID;
        record.reason = 'saturated';
        record.detail = `原始码 ${raw} 触及/超出量程 [${frame.calibration.low}, ${frame.calibration.high}] 端点，失效。`;
        return record;
    }

    const temperature = raw * frame.calibration.gain + frame.calibration.bias;
    record.temperature = temperature;
    const hot = temperature >= threshold; // 等阈算热。
    record.status = hot ? EVIDENCE.HOT : EVIDENCE.COLD;
    record.reason = hot ? 'at_or_above_threshold' : 'below_threshold';
    record.isEvidence = true;
    record.detail = hot
        ? `片内坐标 (${localX}, ${localY})：原始码 ${raw}，换算 ${temperature}℃ ≥ 共同热阈 ${threshold}℃，判热。`
        : `片内坐标 (${localX}, ${localY})：原始码 ${raw}，换算 ${temperature}℃ < 共同热阈 ${threshold}℃，判冷。`;
    return record;
}

function buildMarkerTimeline(marker, frames, clock) {
    const records = [];
    const framesByTime = new Map();
    for (const frame of frames) {
        if (!framesByTime.has(frame.time)) framesByTime.set(frame.time, []);
        framesByTime.get(frame.time).push(frame);
    }

    for (const time of clock.times) {
        const atTime = framesByTime.get(time) ?? [];
        if (atTime.length === 0) {
            records.push(recordBase(marker, null, time));
        } else {
            for (const frame of atTime)
                records.push(readMarkerInFrame(frame, marker, marker._threshold));
        }
    }

    // 若输入给出时钟表之外的原片，也保留其证据，避免静默丢片。
    const scheduled = new Set(clock.times);
    for (const frame of frames) {
        if (!scheduled.has(frame.time)) records.push(readMarkerInFrame(frame, marker, marker._threshold));
    }

    return records.sort((a, b) => a.time - b.time || String(a.frameId).localeCompare(String(b.frameId)));
}

function latestRecord(records, status) {
    return records.filter(r => r.status === status).sort((a, b) => b.time - a.time)[0] ?? null;
}

function earliestRecord(records, status) {
    return records.filter(r => r.status === status).sort((a, b) => a.time - b.time)[0] ?? null;
}

function deriveDomain(records, clock) {
    const coldRecords = records.filter(r => r.status === EVIDENCE.COLD);
    const hotRecords = records.filter(r => r.status === EVIDENCE.HOT);
    const latestCold = latestRecord(records, EVIDENCE.COLD);
    const earliestHot = earliestRecord(records, EVIDENCE.HOT);
    const hasCold = coldRecords.length > 0;
    const hasHot = hotRecords.length > 0;
    const contradiction = hasCold && hasHot && latestCold.time >= earliestHot.time;

    const lower = hasCold ? latestCold.time + 1 : clock.start;
    const upper = hasHot ? earliestHot.time : clock.end;
    const times = !contradiction && lower <= upper ? range(lower, upper) : [];

    return {
        times,
        lower,
        upper,
        hasCold,
        hasHot,
        contradiction,
        latestCold: latestCold ? publicRecord(latestCold) : null,
        earliestHot: earliestHot ? publicRecord(earliestHot) : null,
        coldCount: coldRecords.length,
        hotCount: hotRecords.length
    };
}

function publicRecord(record) {
    if (!record) return null;
    return {
        time: record.time,
        status: record.status,
        reason: record.reason,
        isEvidence: record.isEvidence,
        frameId: record.frameId,
        frameIndex: record.frameIndex,
        origin: record.origin ? { ...record.origin } : null,
        markerCoordinate: [...record.markerCoordinate],
        imageCoordinate: record.imageCoordinate ? { ...record.imageCoordinate } : null,
        raw: record.raw,
        temperature: record.temperature,
        threshold: record.threshold,
        detail: record.detail
    };
}

export function prepareSealChain(input) {
    if (!input || typeof input !== 'object') fail('工单素材须为 JSON 对象。');
    const threshold = finiteNumber(input.threshold ?? input.hotThreshold ?? input.commonThreshold, -100000, 100000, '共同热阈');
    const markers = normalizeMarkers(input);
    const clock = normalizeClock(input);
    const segments = normalizeSegments(input, markers.length);
    const frames = normalizeFrames(input, clock);

    // 内部传阈值给时间线构造，避免把阈值挂到公开 marker 对象上。
    const thresholdMarker = markers.map(m => ({ ...m, _threshold: threshold }));
    const timelines = thresholdMarker.map(m => buildMarkerTimeline(m, frames, clock));
    const domains = timelines.map(records => deriveDomain(records, clock));

    return {
        schema: 'seal-chain-case/v1',
        threshold,
        markers: markers.map(({ _threshold: _ignored, ...m }) => m),
        clock,
        segments,
        frames,
        timelines,
        domains
    };
}

function normalizeSelection(selection) {
    const map = new Map();
    if (!selection) return map;
    if (selection instanceof Map) {
        for (const [key, value] of selection) map.set(Number(key), integer(value, 0, CLOCK_MAX_TIME, '候选刻'));
        return map;
    }
    if (Array.isArray(selection)) {
        for (const item of selection) {
            if (Array.isArray(item)) {
                const [markerIndex, time] = item;
                map.set(integer(markerIndex, 0, 11, '标记序号'), integer(time, 0, CLOCK_MAX_TIME, '候选刻'));
            } else if (item && typeof item === 'object') {
                const markerIndex = item.markerIndex ?? item.index ?? item.marker;
                const time = item.time ?? item.tick ?? item.transitionTime ?? item.tau;
                map.set(integer(markerIndex, 0, 11, '标记序号'), integer(time, 0, CLOCK_MAX_TIME, '候选刻'));
            }
        }
    } else if (typeof selection === 'object') {
        for (const [key, value] of Object.entries(selection))
            map.set(integer(Number(key), 0, 11, '标记序号'), integer(value, 0, CLOCK_MAX_TIME, '候选刻'));
    } else {
        fail('候选选择须为 [{ markerIndex, time }] 或 { 标记序号: 刻 }。');
    }
    return map;
}

function findAssignment(domains, segments, selection = new Map(), start = 0) {
    const n = domains.length;
    const times = new Array(n);
    const visit = (i) => {
        if (i === n) return true;
        let candidates = domains[i].times;
        if (selection.has(i)) {
            const wanted = selection.get(i);
            candidates = candidates.filter(t => t === wanted);
        }
        for (const time of candidates) {
            if (i > 0) {
                const delay = time - times[i - 1];
                if (!segments[i - 1].set.has(delay)) continue;
            }
            times[i] = time;
            if (visit(i + 1)) return true;
        }
        return false;
    };
    return visit(start) ? [...times] : null;
}

function enumerateAssignments(domains, segments, selection = new Map()) {
    const n = domains.length;
    const solutions = [];
    const times = new Array(n);
    const visit = (i) => {
        if (i === n) {
            solutions.push([...times]);
            return;
        }
        let candidates = domains[i].times;
        if (selection.has(i)) {
            const wanted = selection.get(i);
            candidates = candidates.filter(t => t === wanted);
        }
        for (const time of candidates) {
            if (i > 0) {
                const delay = time - times[i - 1];
                if (!segments[i - 1].set.has(delay)) continue;
            }
            times[i] = time;
            visit(i + 1);
        }
    };
    visit(0);
    return solutions;
}

function buildChain(prepared, times, chainIndex) {
    const delays = times.slice(1).map((time, i) => time - times[i]);
    const assignments = prepared.markers.map((marker, i) => {
        const domain = prepared.domains[i];
        const atTimeRecords = prepared.timelines[i].filter(r => r.time === times[i]);
        const atChosenTime = atTimeRecords[0] ?? null;
        return {
            markerIndex: i,
            markerId: marker.id,
            markerCoordinate: [...marker.coordinate],
            transitionTime: times[i],
            candidateTimes: [...domain.times],
            delayBefore: i === 0 ? null : delays[i - 1],
            basis: {
                latestCold: domain.latestCold,
                earliestHot: domain.earliestHot,
                atTransitionTime: atChosenTime ? publicRecord(atChosenTime) : null,
                recordsAtTime: atTimeRecords.map(publicRecord)
            }
        };
    });

    return {
        id: `chain-${String(chainIndex + 1).padStart(3, '0')}`,
        times: [...times],
        delays,
        assignments
    };
}

function buildWarnings(prepared) {
    const warnings = [];
    const reshootRequests = [];
    prepared.markers.forEach((marker, i) => {
        const domain = prepared.domains[i];
        const missing = [];
        if (!domain.hasCold) missing.push('cold');
        if (!domain.hasHot) missing.push('hot');
        if (domain.contradiction)
            warnings.push({
                code: 'RAW_TEMPORAL_CONTRADICTION',
                markerIndex: i,
                markerId: marker.id,
                message: `标记 ${marker.id} 的原拍出现先热后冷，违反每格只转热一次。`
            });
        if (missing.length > 0) {
            const message = `标记 ${marker.id} 缺少${missing.includes('cold') ? '冷端' : ''}${missing.length === 2 ? '和' : ''}${missing.includes('hot') ? '热端' : ''}有效证据，须补拍后复检并扣合格稿。`;
            warnings.push({ code: 'MISSING_ENDPOINT_EVIDENCE', markerIndex: i, markerId: marker.id, missing, message });
            reshootRequests.push({ markerIndex: i, markerId: marker.id, missing, message });
        }

        const unavailable = prepared.timelines[i].filter(r => !r.isEvidence && r.status !== EVIDENCE.MISSING);
        const missingSlots = prepared.timelines[i].filter(r => r.status === EVIDENCE.MISSING);
        if (unavailable.length > 0 || missingSlots.length > 0) {
            warnings.push({
                code: 'NON_TESTIMONY_SLOTS',
                markerIndex: i,
                markerId: marker.id,
                invalidCount: unavailable.filter(r => r.status === EVIDENCE.INVALID).length,
                outOfFrameCount: unavailable.filter(r => r.status === EVIDENCE.OUT_OF_FRAME).length,
                missingSlotCount: missingSlots.length,
                message: `标记 ${marker.id} 有 ${unavailable.filter(r => r.status === EVIDENCE.INVALID).length} 个失效刻、${unavailable.filter(r => r.status === EVIDENCE.OUT_OF_FRAME).length} 个出画刻、${missingSlots.length} 个缺拍槽，均不作证。`
            });
        }
    });
    return { warnings, reshootRequests };
}

export function findShortestConflict(prepared) {
    const n = prepared.markers.length;
    for (let length = 1; length <= n; length++) {
        for (let start = 0; start + length <= n; start++) {
            const end = start + length - 1;
            const subDomains = prepared.domains.slice(start, end + 1);
            const subSegments = prepared.segments.slice(start, end);
            const solution = findAssignment(subDomains, subSegments);
            if (!solution) {
                const rawContradiction = subDomains.some(d => d.contradiction || d.times.length === 0);
                const segmentIndexes = Array.from({ length: length - 1 }, (_, k) => start + k);
                return {
                    kind: rawContradiction ? 'raw_contradiction' : 'joint_chain_conflict',
                    startIndex: start,
                    endIndex: end,
                    length,
                    markerIndexes: Array.from({ length }, (_, k) => start + k),
                    segmentIndexes,
                    markers: prepared.markers.slice(start, end + 1).map(m => ({
                        ...m,
                        coordinate: Array.isArray(m.coordinate) ? [...m.coordinate] : null
                    })),
                    message: rawContradiction
                        ? `最短连续冲突段为第 ${start + 1}–${end + 1} 个标记（${length} 格）：段内原片冷热序列矛盾或无候选转热刻。`
                        : `最短连续冲突段为第 ${start + 1}–${end + 1} 个标记（${length} 格）：该连续子链在分段延迟约束下无联合解。`,
                    tieRule: '长度最短；同长取起始序号靠前。'
                };
            }
        }
    }
    return null;
}

function buildEdgePairChecks(prepared) {
    return prepared.segments.map((segment, j) => {
        const pairDomains = [prepared.domains[j], prepared.domains[j + 1]];
        const pairSegments = [segment];
        const assignments = enumerateAssignments(pairDomains, pairSegments);
        return {
            segmentIndex: j,
            beforeMarkerIndex: j,
            afterMarkerIndex: j + 1,
            beforeMarkerId: prepared.markers[j].id,
            afterMarkerId: prepared.markers[j + 1].id,
            allowedDelays: [...segment.allowed],
            pairSolutions: assignments.map(times => ({
                beforeTime: times[0],
                afterTime: times[1],
                delay: times[1] - times[0]
            }))
        };
    });
}

function publicDomain(domain) {
    return {
        candidateTimes: [...domain.times],
        lowerBound: domain.lower,
        upperBound: domain.upper,
        hasColdEvidence: domain.hasCold,
        hasHotEvidence: domain.hasHot,
        contradiction: domain.contradiction,
        coldRecordCount: domain.coldCount,
        hotRecordCount: domain.hotCount,
        latestCold: domain.latestCold,
        earliestHot: domain.earliestHot
    };
}

export function analyzePrepared(prepared) {
    const assignments = enumerateAssignments(prepared.domains, prepared.segments);
    const chains = assignments.map((times, i) => buildChain(prepared, times, i));
    const possibleTimes = prepared.markers.map((_, i) => uniqueSorted(chains.map(chain => chain.times[i])));
    const possibleDelays = prepared.segments.map((_, j) => uniqueSorted(chains.map(chain => chain.delays[j])));
    const { warnings, reshootRequests } = buildWarnings(prepared);
    const evidenceComplete = prepared.domains.every(d => d.hasCold && d.hasHot && !d.contradiction);
    const unique = chains.length === 1;

    let status;
    let statusLabel;
    let message;
    let conflict = null;
    if (chains.length === 0) {
        status = REPORT.DIAGNOSTIC;
        statusLabel = '诊样';
        message = '原片矛盾或整链无联合解，仅交付诊样并圈定最短连续冲突段。';
        conflict = findShortestConflict(prepared);
    } else if (unique && evidenceComplete) {
        status = REPORT.CONFIRMED;
        statusLabel = '确定链';
        message = '全链仅有一条可实现链，冷/热端证据完整，可报确定传播链。';
    } else {
        status = REPORT.PROOF;
        statusLabel = '校样';
        message = !evidenceComplete
            ? '存在联合链，但冷端或热端证据不足；提示补拍并扣合格稿。'
            : `存在 ${chains.length} 条全链可实现方案，转热刻/延迟未唯一，保留校样。`;
    }

    return {
        schema: 'seal-chain-report/v1',
        status,
        statusLabel,
        message,
        qualifiedDraft: status === REPORT.CONFIRMED,
        evidenceComplete,
        chainCount: chains.length,
        unique,
        clock: { ...prepared.clock, times: [...prepared.clock.times] },
        threshold: prepared.threshold,
        markers: prepared.markers.map(m => ({ ...m, coordinate: [...m.coordinate] })),
        segments: prepared.segments.map(s => ({ index: s.index, allowed: [...s.allowed] })),
        timelines: prepared.timelines.map(records => records.map(publicRecord)),
        domains: prepared.domains.map(publicDomain),
        chains,
        primaryChain: chains[0] ?? null,
        possibleTimes,
        possibleDelays,
        edgePairChecks: buildEdgePairChecks(prepared),
        warnings,
        reshootRequests,
        conflict
    };
}

export function analyzeSealChain(input) {
    return analyzePrepared(prepareSealChain(input));
}

export function queryMarkerCoexistence(input, selection) {
    const prepared = prepareSealChain(input);
    const selected = normalizeSelection(selection);
    for (const [markerIndex, time] of selected) {
        if (markerIndex < 0 || markerIndex >= prepared.markers.length)
            fail(`候选标记序号 ${markerIndex} 超出工单范围。`);
        if (!prepared.domains[markerIndex].times.includes(time)) {
            return {
                schema: 'seal-candidate-query/v1',
                coexist: false,
                selection: [...selected.entries()].map(([markerIndex, time]) => ({ markerIndex, time })),
                chainCount: 0,
                chains: [],
                chain: null,
                reason: `第 ${markerIndex + 1} 个标记的证据候选域不含第 ${time} 刻。`
            };
        }
    }

    const assignments = enumerateAssignments(prepared.domains, prepared.segments, selected);
    const chains = assignments.map((times, i) => buildChain(prepared, times, i));
    return {
        schema: 'seal-candidate-query/v1',
        coexist: chains.length > 0,
        selection: [...selected.entries()].map(([markerIndex, time]) => ({ markerIndex, time })),
        chainCount: chains.length,
        chains,
        chain: chains[0] ?? null,
        possibleCompletions: chains.map(chain => chain.times),
        reason: chains.length > 0
            ? '所选候选刻可以在同一完整链中共存。'
            : '所选候选刻不能在同一完整链中共存；请查看分段延迟或最短冲突段。'
    };
}

export function inspectMarkerTime(report, markerIndex, time) {
    const marker = report.markers[markerIndex];
    if (!marker) fail(`标记序号 ${markerIndex} 不存在。`);
    const records = report.timelines[markerIndex].filter(r => r.time === time);
    const record = records[0] ?? null;
    let annotation;
    if (!record) annotation = '该刻不在共用时钟槽位中，且无对应原片记录。';
    else if (record.status === EVIDENCE.COLD) annotation = `回查：片内坐标 ${record.imageCoordinate?.x},${record.imageCoordinate?.y}，原拍有效且偏冷。`;
    else if (record.status === EVIDENCE.HOT) annotation = `回查：片内坐标 ${record.imageCoordinate?.x},${record.imageCoordinate?.y}，原拍达到共同热阈。`;
    else if (record.status === EVIDENCE.INVALID) annotation = `回查：片内坐标 ${record.imageCoordinate?.x},${record.imageCoordinate?.y}，原片失效（${record.reason}），不作证。`;
    else if (record.status === EVIDENCE.OUT_OF_FRAME) annotation = `回查：封口格映射片内坐标 ${record.imageCoordinate?.x},${record.imageCoordinate?.y}，出画。`;
    else annotation = '回查：该刻缺拍留槽。';

    return { marker, time, records, record, annotation };
}
