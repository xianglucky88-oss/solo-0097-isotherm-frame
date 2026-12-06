import { CYCLE_STATUS } from './cycle-fit.js';

function frameControls(state) {
    const { width, height } = state.result.spec;
    const numeric = (label, axis, size) => ({ label, value: String(state.options[axis] ?? 0), options: Array.from({ length: size }, (_, i) => [String(i), String(i)]), run: value => { state.options[axis] = Number(value); state.view = 'pixel'; } });
    return [numeric('列', 'x', width), numeric('行', 'y', height)];
}

function cycleControls(state, actions = {}) {
    const result = state.result;
    const gridId = result.cells.some(cell => cell.id === state.options.gridId)
        ? state.options.gridId
        : result.cells[0].id;
    const frameTime = state.options.frameTime ?? String(result.frameResults[0].time);
    const frameMode = state.options.frameMode === 'mask' ? 'mask' : 'temperature';
    const selectedFrame = result.frameResults.find(frame => String(frame.time) === String(frameTime)) ?? result.frameResults[0];

    const gridSelect = {
        label: '点查格',
        value: gridId,
        options: result.cells.map(cell => [cell.id, `${cell.id} · ${cell.statusLabel}`]),
        run: value => { state.options.gridId = value; state.view = 'cycle-grid'; },
    };
    const frameSelect = {
        label: '原片时刻',
        value: String(selectedFrame.time),
        options: result.frameResults.map(frame => [String(frame.time), `t=${frame.time}s · ${frame.periodLabel}${frame.period ? ` · 相位${Number(frame.period.phase).toFixed(0)}°` : ''}`]),
        run: value => { state.options.frameTime = value; state.view = 'cycle-frames'; },
    };
    const modeSelect = {
        label: '温图样式',
        value: frameMode,
        options: [['temperature', '温度图'], ['mask', '有效性遮罩']],
        run: value => { state.options.frameMode = value; state.view = 'cycle-frames'; },
    };
    const openFrame = {
        label: `把 t=${selectedFrame.time}s 原片载入单图台`,
        run: () => {
            if (typeof actions.loadSource !== 'function')
                throw new Error('当前环境不支持打开单图素材。');
            actions.loadSource(selectedFrame.raw);
            return `已载入 t=${selectedFrame.time}s 单张温图，可照旧查看与下载。`;
        },
    };
    return [gridSelect, frameSelect, modeSelect, openFrame];
}

export function controls(state, actions) {
    return state.result?.kind === 'cycle' ? cycleControls(state, actions) : frameControls(state);
}

export { CYCLE_STATUS };
