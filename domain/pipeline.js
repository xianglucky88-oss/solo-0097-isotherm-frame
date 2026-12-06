import { input } from './input.js';
import { temperatures } from './conversion.js';
import { totals } from './validity.js';
import { sampleRegion } from './region.js';
import { mask } from './hot-mask.js';
import { components } from './components.js';
import { solveSigning } from './signing.js';

export function readFrame(raw) {
    const spec = input(raw), pixels = temperatures(spec), hot = mask(pixels, spec.threshold);
    const regions = spec.regions.map(r => sampleRegion(r, spec.width, pixels, spec.threshold, spec.minCoverage));
    const result = { spec, pixels, hot, regions, tally: totals(pixels), components: components(spec.width, spec.height, hot, pixels) };
    result.signing = solveSigning(spec, pixels);
    return result;
}
