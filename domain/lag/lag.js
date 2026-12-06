import { lagInput, isValidCode } from './input.js';
import { analyzeCalibration, correctedAffine, temperatureFeasible } from './calibration.js';
import { interval, intersect, covers, union } from './interval.js';

function buildCells(spec, calibration) {
    const cells = [];
    for (let y = 0; y < spec.height; y++) {
        for (let x = 0; x < spec.width; x++) {
            const index = y * spec.width + x;
            const key = `${x},${y}`;
            const evidence = calibration.get(key) || null;
            cells.push({ index, x, y, key, evidence, frames: buildFrames(spec, index, evidence) });
        }
    }
    return cells;
}

function buildFrames(spec, cellIndex, evidence) {
    const frames = [];
    for (let f = 0; f < spec.frameCount; f++) {
        const missing = spec.missing.has(f);
        const valid = !missing && isValidCode(spec, cellIndex, f);
        const prevValid = f > 0 && !spec.missing.has(f - 1) && isValidCode(spec, cellIndex, f - 1);
        const certified = !!evidence && evidence.status === 'ready';
        let status = 'first';
        if (missing)
            status = 'missing';
        else if (!valid)
            status = 'invalid';
        else if (f === 0 || spec.missing.has(f - 1))
            status = 'segment-first';
        else if (!prevValid)
            status = 'prev-invalid';
        else if (!certified)
            status = 'no-evidence';
        else
            status = 'certified';

        const raw = valid ? spec.frames[f][cellIndex] : null;
        const prevRaw = prevValid ? spec.frames[f - 1][cellIndex] : null;
        const affine = status === 'certified' ? correctedAffine(raw, prevRaw, spec.gain, spec.bias) : null;
        const temps = affine ? {
            lo: affine.evalAt(evidence.feasible.lo),
            hi: affine.evalAt(evidence.feasible.hi),
            at: k => affine.evalAt(k)
        } : null;
        frames.push({ frame: f, missing, valid, status, raw, prevRaw, affine, temps });
    }
    return frames;
}

// 在有证连续段上枚举长度为 windowLength 的相邻窗，并记录每个窗覆盖的可行系数。
function buildWindows(spec, cell) {
    const windows = [];
    let run = [];
    const flush = endFrame => {
        if (run.length >= spec.windowLength) {
            const full = interval(cell.evidence.feasible.lo, cell.evidence.feasible.hi);
            for (let start = 0; start + spec.windowLength <= run.length; start++) {
                const members = run.slice(start, start + spec.windowLength);
                // 每帧在完整相容区间上独立求可行域，再逐帧取交；不能沿用上一帧的截短区间。
                let feasible = interval(full.lo, full.hi);
                for (const member of members) {
                    const keep = temperatureFeasible(member.affine, full, spec.lower, spec.upper);
                    if (!keep) {
                        feasible = null;
                        break;
                    }
                    feasible = intersect(feasible, keep);
                    if (!feasible)
                        break;
                }
                windows.push({
                    start: members[0].frame,
                    end: members[members.length - 1].frame,
                    frames: members.map(m => m.frame),
                    feasible,
                    passes: !!feasible
                });
            }
        }
        run = [];
    };
    for (const frame of cell.frames) {
        if (frame.status === 'certified')
            run.push(frame);
        else
            flush(frame.frame);
    }
    flush(spec.frameCount - 1);
    return windows;
}

// 逐帧累计：到某一帧为止，所有已结束的合格窗覆盖的系数并集是否覆盖先验/相容区间。
function buildCoverage(spec, cell) {
    const ready = cell.evidence?.status === 'ready' && cell.evidence.feasible;
    const target = ready ? interval(cell.evidence.feasible.lo, cell.evidence.feasible.hi) : null;
    const byFrame = [];
    let pieces = [];
    let releaseFrame = null;
    for (let f = 0; f < spec.frameCount; f++) {
        const ending = cell.windows.filter(w => w.end === f && w.passes);
        pieces = union([...pieces, ...ending.map(w => w.feasible)]);
        const covered = target ? covers(pieces, target) : false;
        if (covered && releaseFrame === null)
            releaseFrame = f;
        byFrame.push({ frame: f, pieces: pieces.map(p => interval(p.lo, p.hi)), covered });
    }
    return { target, byFrame, releaseFrame };
}

function regionCells(spec, cells, region) {
    const list = [];
    for (let y = region.y; y < region.y + region.height; y++)
        for (let x = region.x; x < region.x + region.width; x++)
            list.push(cells[y * spec.width + x]);
    return list;
}

function analyzeRegion(spec, region, cells) {
    const members = regionCells(spec, cells, region);
    let releaseFrame = null;
    const blockers = [];
    for (let f = 0; f < spec.frameCount; f++) {
        const failing = members.filter(cell => !cell.coverage.byFrame[f].covered);
        if (failing.length === 0) {
            releaseFrame = f;
            break;
        }
        if (f === spec.frameCount - 1) {
            for (const cell of failing) {
                if (!cell.evidence)
                    blockers.push({ cell, reason: cell.frames.some(fr => fr.status === 'contradiction') ? '标定矛盾' : '无标定证据' });
                else if (cell.evidence.status === 'contradiction')
                    blockers.push({ cell, reason: '标定矛盾' });
                else if (cell.evidence.status === 'uninformative')
                    blockers.push({ cell, reason: '标定无信息' });
                else
                    blockers.push({ cell, reason: '连续窗未覆盖全部相容系数' });
            }
        }
    }
    return { region, members, releaseFrame, blockers, released: releaseFrame !== null };
}

export function analyzeLag(raw) {
    const spec = lagInput(raw);
    const calibration = analyzeCalibration(spec);
    const cells = buildCells(spec, calibration).map(cell => {
        const withWindows = { ...cell, windows: cell.evidence?.status === 'ready' ? buildWindows(spec, cell) : [] };
        return { ...withWindows, coverage: buildCoverage(spec, withWindows) };
    });
    const regions = spec.regions.map(region => analyzeRegion(spec, region, cells));
    return { spec, calibration, cells, regions };
}

export { interval };
