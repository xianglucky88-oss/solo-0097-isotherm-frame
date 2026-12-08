import { sample } from './sample.js';
import { readFrame } from './pipeline.js';
import { views } from './views.js';
import { controls } from './controls.js';
import { lineSample } from './line-sample.js';
import { isLineSignoffInput, readLineSignoff } from './line-signoff.js';

export function loadSource(source) {
    return isLineSignoffInput(source) ? readLineSignoff(source) : readFrame(source);
}

export const product = {
    sample,
    lineSample,
    load: loadSource,
    loadSource,
    readLineSignoff,
    isLineSignoffInput,
    views,
    controls
};
