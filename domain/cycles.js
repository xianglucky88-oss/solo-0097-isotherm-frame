// 周期相位质检的复数别名入口，实现见 ./cycle.js 与 ./cycle-fit.js。
export { readCycle, sampleCell, cycleReport } from './cycle.js';
export {
    DEG,
    normalizeAngle,
    phaseDegrees,
    locatePeriod,
    buildPairConstraints,
    solveCell,
    windowConeConstraints,
    angleInWindow,
    phaseKey,
    periodsWithDistinctPhases,
    hasEvidence,
    classifyCell,
    evaluateArea,
    CYCLE_STATUS,
    STATUS_ORDER,
} from './cycle-fit.js';
export { cyclePack, cycleSample, cycleAcceptanceCases, CYCLE_ACCEPTANCE } from './cycle-sample.js';
export { cycleViews } from './cycle-views.js';
export { phaseChart, angleLabel } from './cycle-chart.js';
