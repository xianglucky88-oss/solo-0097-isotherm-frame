import { sample } from './sample.js';
import { readFrame } from './pipeline.js';
import { views } from './views.js';
import { controls } from './controls.js';
export const product = { sample, load: readFrame, views, controls };
