import { sample } from './sample.js';
import { readFrame } from './pipeline.js';
import { readCycle } from './cycle.js';
import { cycleSample, cyclePack, cycleAcceptanceCases } from './cycle-sample.js';
import { views } from './views.js';
import { cycleViews } from './cycle-views.js';
import { controls } from './controls.js';

export function load(raw) {
    if (raw && (raw.kind === 'cycle-series' || (Array.isArray(raw.starts) && Array.isArray(raw.frames) && Array.isArray(raw.cells ?? raw.grids))))
        return readCycle(raw);
    return readFrame(raw);
}

export const product = {
    sample,
    cycleSample,
    cyclePack,
    cycleAcceptanceCases,
    load,
    views,
    cycleViews,
    controls,
};
