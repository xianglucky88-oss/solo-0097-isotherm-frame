import { analyzeLag } from '../../domain/lag/lag.js';
import { scenarios } from '../../domain/lag/scenarios.js';
import { contains } from '../../domain/lag/interval.js';
import { paintDashboard, dashboardPng, singleFramePng } from './render.js';
import { STATUS_LABEL } from '../../domain/lag/palette.js';
import { download } from '../download.js';
import { element } from '../dom.js';

const state = {
    scenario: scenarios[0][0],
    result: null,
    source: null,
    proofMode: 'thermal',
    selected: { x: 0, y: 0 },
    frame: 0,
    message: ''
};

function currentScenario() {
    return scenarios.find(([id]) => id === state.scenario);
}

function loadScenario(id) {
    state.scenario = id;
    const [, , build] = currentScenario();
    state.source = build();
    state.result = analyzeLag(state.source);
    state.selected = { x: 0, y: 0 };
    state.frame = 0;
}

function selectedCell() {
    const { x, y } = state.selected;
    return state.result.cells[y * state.result.spec.width + x];
}

function scenarioPicker() {
    const select = element('select');
    for (const [id, label] of scenarios) {
        const option = element('option', label);
        option.value = id;
        select.append(option);
    }
    select.value = state.scenario;
    select.onchange = () => {
        loadScenario(select.value);
        render();
    };
    const label = element('label', '工单场景');
    label.append(select);
    return label;
}

function modeToggle() {
    const select = element('select');
    for (const [value, label] of [['thermal', '原温（温图）'], ['status', '证据状态']]) {
        const option = element('option', label);
        option.value = value;
        select.append(option);
    }
    select.value = state.proofMode;
    select.onchange = () => { state.proofMode = select.value; render(); };
    const label = element('label', '校样');
    label.append(select);
    return label;
}

function frameScrubber(spec) {
    const input = document.createElement('input');
    input.type = 'range';
    input.min = '0';
    input.max = String(spec.frameCount - 1);
    input.value = String(state.frame);
    input.oninput = () => { state.frame = Number(input.value); render(); };
    const label = element('label', `查帧 ${state.frame}`);
    label.append(input);
    return label;
}

function regionTable() {
    const wrap = element('div');
    const h = element('h3', '矩形测区签发');
    wrap.append(h);
    const table = document.createElement('table');
    table.innerHTML = '<thead><tr><th>测区</th><th>格数</th><th>最早签发帧</th><th>未签原因</th></tr></thead>';
    const body = document.createElement('tbody');
    for (const region of state.result.regions) {
        const tr = document.createElement('tr');
        tr.innerHTML = `<td>${region.region.id}</td><td>${region.members.length}</td>`;
        const td = document.createElement('td');
        td.textContent = region.released ? `第 ${region.releaseFrame} 帧` : '未签发';
        td.className = region.released ? 'ok' : 'bad';
        tr.append(td);
        const reason = document.createElement('td');
        reason.textContent = region.released ? '—' : region.blockers.map(b => `格(${b.cell.x},${b.cell.y})：${b.reason}`).join('；');
        tr.append(reason);
        body.append(tr);
    }
    table.append(body);
    wrap.append(table);
    return wrap;
}

// 点格查连续窗覆盖的系数；未签时给反例系数或无证原片。
function cellInspector() {
    const cell = selectedCell();
    const { spec } = state.result;
    const wrap = element('div');
    wrap.append(element('h3', `格(${cell.x},${cell.y}) 点查`));

    const ev = cell.evidence;
    if (!ev || ev.status !== 'ready') {
        const p = element('p', ev ? `标定状态：${STATUS_LABEL[ev.status]}，该格没有可用于放行的系数证据。` : '该格没有任何标定对，无标定证据。');
        p.className = 'bad';
        wrap.append(p);
        // 无证原片：列出该格所有帧的实录原码与状态。
        const list = document.createElement('ul');
        for (const f of cell.frames) {
            const li = document.createElement('li');
            li.textContent = `帧${f.frame}：原码=${f.raw ?? '空缺'}，状态=${STATUS_LABEL[f.status]}`;
            list.append(li);
        }
        wrap.append(element('p', '无证原片：'), list);
        return wrap;
    }

    const evidence = element('p', `相容系数区间 k∈[${ev.feasible.lo.toFixed(4)}, ${ev.feasible.hi.toFixed(4)}]；首次签发帧：${cell.coverage.releaseFrame === null ? '未签发' : '第 ' + cell.coverage.releaseFrame + ' 帧'}。`);
    wrap.append(evidence);

    const table = document.createElement('table');
    table.innerHTML = '<thead><tr><th>连续窗（帧）</th><th>窗内合格系数</th><th>说明</th></tr></thead>';
    const body = document.createElement('tbody');
    for (const w of cell.windows) {
        const tr = document.createElement('tr');
        tr.innerHTML = `<td>${w.frames.join('、')}</td>`;
        const td = document.createElement('td');
        td.textContent = w.passes ? `[${w.feasible.lo.toFixed(4)}, ${w.feasible.hi.toFixed(4)}]` : '无';
        td.className = w.passes ? 'ok' : 'bad';
        tr.append(td);
        tr.append(document.createElement('td')).textContent = w.passes ? '该窗在此系数段内校正温度全部达标' : '窗内至少一帧在任何相容系数下超限';
        body.append(tr);
    }
    table.append(body);
    wrap.append(table);

    // 到当前查看到的帧为止的覆盖情况与反例系数。
    const now = cell.coverage.byFrame[state.frame];
    const cover = element('p', `到帧 ${state.frame} 为止已覆盖系数：${now.pieces.length ? now.pieces.map(p => `[${p.lo.toFixed(3)},${p.hi.toFixed(3)}]`).join(' ∪ ') : '∅'}。`);
    wrap.append(cover);
    if (!now.covered) {
        const counter = counterexample(cell, now);
        const p = element('p', counter === null
            ? '当前相容区间尚未被任何合格窗覆盖。'
            : `反例系数 k=${counter.toFixed(4)}：到该帧为止没有任何连续 ${spec.windowLength} 帧窗证明它达标，因此不能放行。`);
        p.className = 'bad';
        wrap.append(p);
    }
    return wrap;
}

// 在相容区间里找一个尚未被覆盖的系数；全部覆盖则返回 null。
function counterexample(cell, coverageNow) {
    const target = cell.evidence.feasible;
    const samples = [target.lo, target.hi, (target.lo + target.hi) / 2];
    for (let i = 1; i <= 8; i++)
        samples.push(target.lo + (target.hi - target.lo) * i / 8);
    for (const k of samples)
        if (!coverageNow.pieces.some(p => contains(p, k)))
            return k;
    return null;
}

function frameDetail() {
    const cell = selectedCell();
    const info = cell.frames[state.frame];
    const wrap = element('div');
    wrap.append(element('h3', `帧 ${state.frame} 单张温图`));
    const lines = [
        `实录原码：${info.raw ?? '—'}`,
        `状态：${STATUS_LABEL[info.status]}`,
        info.temps
            ? `校正温度区间：${info.temps.lo.toFixed(3)} ~ ${info.temps.hi.toFixed(3)} ℃（上限 ${state.result.spec.upper ?? '无'} ℃）`
            : '该帧无校正温度（首帧、缺帧后首帧、无效或无标定证据）。'
    ];
    for (const line of lines)
        wrap.append(element('p', line));
    const button = element('button', '下载该帧温图 PNG');
    button.type = 'button';
    button.onclick = () => {
        const bytes = singleFramePng(state.result, cell, state.frame);
        download({ name: `lag-cell${cell.x}-${cell.y}-frame${state.frame}.png`, type: 'image/png', body: bytes, label: '' });
    };
    wrap.append(button);
    return wrap;
}

function render() {
    const canvas = document.querySelector('#lag-canvas');
    const ctx = canvas.getContext('2d');
    paintDashboard(ctx, state.result, { proofMode: state.proofMode, selected: state.selected, frame: state.frame });

    document.querySelector('#lag-controls').replaceChildren(scenarioPicker(), modeToggle(), frameScrubber(state.result.spec));
    document.querySelector('#lag-notice').textContent = state.message;

    // 点击画布中的格进行点查：按行高换算。
    canvas.onclick = event => {
        const rect = canvas.getBoundingClientRect();
        const px = (event.clientX - rect.left) * (canvas.width / rect.width);
        const py = (event.clientY - rect.top) * (canvas.height / rect.height);
        const index = Math.floor((py - 64) / 108);
        if (index >= 0 && index < state.result.cells.length) {
            const cell = state.result.cells[index];
            state.selected = { x: cell.x, y: cell.y };
            render();
        }
    };

    document.querySelector('#lag-regions').replaceChildren(regionTable());
    document.querySelector('#lag-inspector').replaceChildren(cellInspector());
    document.querySelector('#lag-frame').replaceChildren(frameDetail());

    const screenButton = document.querySelector('#download-screen');
    screenButton.onclick = () => {
        const bytes = dashboardPng(state.result, { proofMode: state.proofMode, selected: state.selected, frame: state.frame });
        download({ name: `lag-dashboard-${state.scenario}.png`, type: 'image/png', body: bytes, label: '' });
    };
}

loadScenario(state.scenario);
render();
