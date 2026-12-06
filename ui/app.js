import { product } from '../domain/product.js';
import { createSession, replaceSource } from './session.js';
import { draw } from './screen.js';
import { bind } from './inputs.js';
import { commands } from './commands.js';

const state = createSession(product);

const render = () => {
    draw(product, state, value => { state.view = value; render(); });
    commands(product, state, render, { loadSource: openSource });
};

function openSource(source) {
    replaceSource(product, state, source);
    document.querySelector('#source-text').value = JSON.stringify(state.source, null, 2);
    state.view = state.result?.kind === 'cycle' ? 'cycle-overview' : 'frame';
    render();
}

bind(openSource, () => product.sample(), message => { document.querySelector('#notice').textContent = message; });

const cycleA = document.querySelector('#cycle-sample-a');
const cycleB = document.querySelector('#cycle-sample-b');
if (cycleA)
    cycleA.onclick = () => openSource(product.cycleSample('A'));
if (cycleB)
    cycleB.onclick = () => openSource(product.cycleSample('B'));

// 首页直接载入本任务的周期验收样例（甲确认 / 乙不足 / 测区可签）；
// “载入示例”仍回到原单帧温图工作台，原有十个工作流与单图下载保持不变。
openSource(product.cycleSample('A'));
