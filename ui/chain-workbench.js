import { analyzeSealChain, inspectMarkerTime, queryMarkerCoexistence } from '../domain/seal-chain.js';
import {
    acceptanceAmbiguousCase,
    acceptanceConflictCase,
    acceptanceUniqueModifiedCase
} from '../domain/seal-acceptance.js';

const fixtures = {
    conflict: acceptanceConflictCase(),
    unique: acceptanceUniqueModifiedCase(),
    ambiguous: acceptanceAmbiguousCase()
};

const $ = id => document.getElementById(id);
const sourceText = $('source-json');
const notice = $('notice');
const summaryPanel = $('summary-panel');
const chainsBox = $('chains');
const conflictBox = $('conflict');
const warningsBox = $('warnings');
const timelineBox = $('timeline');
const pointBox = $('point');
const pairMarkerA = $('pair-marker-a');
const pairTimeA = $('pair-time-a');
const pairMarkerB = $('pair-marker-b');
const pairTimeB = $('pair-time-b');
const pairResult = $('pair-result');
const reportJson = $('report-json');

let currentCase = fixtures.ambiguous;
let report = null;
let selectedPoint = { markerIndex: 2, time: 4 };

function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

function setNotice(message, isError = false) {
    notice.textContent = message || '';
    notice.style.color = isError ? 'var(--bad)' : 'var(--warn)';
}

function renderSummary() {
    summaryPanel.replaceChildren();
    const badge = element('span', `badge ${report.status}`, report.statusLabel);
    const title = element('h2');
    title.append(badge, document.createTextNode(`  ${currentCase.title ?? '自定义工单'}`));
    summaryPanel.append(title);

    const line = element('p', 'summary-line', report.message);
    summaryPanel.append(line);

    const meta = element('p', 'summary-line');
    meta.textContent = [
        `共同热阈=${report.threshold}`,
        `时钟第 ${report.clock.start}–${report.clock.end} 刻`,
        `标记 ${report.markers.length} 个`,
        `联合链 ${report.chainCount} 条`,
        report.evidenceComplete ? '冷/热端证据完整' : '存在冷/热端证据缺口'
    ].join('｜');
    summaryPanel.append(meta);

    if (report.reshootRequests.length > 0) {
        const reshoot = element('p', 'summary-line', `补拍要求：${report.reshootRequests.map(r => `${r.markerId}（缺${r.missing.join('/')}端）`).join('；')}；合格稿扣减。`);
        reshoot.style.color = 'var(--warn)';
        summaryPanel.append(reshoot);
    }
}

function renderChains() {
    chainsBox.replaceChildren();
    if (report.chains.length === 0) {
        chainsBox.append(element('p', 'summary-line', '没有可交付的完整联合链；请查看下方诊样冲突段。'));
        return;
    }

    for (const chain of report.chains) {
        const card = element('div', `chain-card${chain.id === report.primaryChain?.id ? ' primary' : ''}`);
        card.append(element('div', 'chain-times', chain.times.join('  →  ')));
        card.append(element('div', 'chain-delays', `各段延迟：${chain.delays.join('、')}${chain.id === report.primaryChain?.id ? '（首选/脚本查询可给此链及证据）' : ''}`));

        const list = element('ul', 'evidence');
        for (const assignment of chain.assignments) {
            const basis = assignment.basis;
            const at = basis.atTransitionTime;
            const item = element('li');
            item.textContent = `${assignment.markerId}：第 ${assignment.transitionTime} 刻转热；末次冷证 t=${basis.latestCold?.time ?? '—'}，首次热证 t=${basis.earliestHot?.time ?? '—'}；转热刻原拍=${at ? `${at.status}/${at.reason}，片内(${at.imageCoordinate?.x},${at.imageCoordinate?.y})` : '无记录'}。`;
            list.append(item);
        }
        card.append(list);
        chainsBox.append(card);
    }

    const possible = element('div', 'summary-line');
    possible.textContent = '全链可实现候选：' + report.possibleTimes.map((times, i) => `${report.markers[i].id}={${times.join(',')}}`).join('；');
    chainsBox.append(possible);
    const delays = element('div', 'summary-line');
    delays.textContent = '各段可实现延迟：' + report.possibleDelays.map((values, i) => `段${i + 1}{${values.join(',')}}`).join('；');
    chainsBox.append(delays);
}

function renderConflict() {
    conflictBox.replaceChildren();
    if (!report.conflict) return;
    const conflict = report.conflict;
    const box = element('div', 'conflict');
    box.append(element('h3', null, `圈定最短连续冲突段：第 ${conflict.startIndex + 1}–${conflict.endIndex + 1} 个标记（${conflict.length} 格）`));
    box.append(element('p', null, conflict.message));

    const pairs = element('div', 'summary-line');
    pairs.textContent = report.edgePairChecks.map(edge => {
        const solutions = edge.pairSolutions.length
            ? edge.pairSolutions.map(s => `${s.beforeTime}→${s.afterTime}(d=${s.delay})`).join('，')
            : '无解';
        return `相邻段${edge.segmentIndex + 1} 允许{${edge.allowedDelays.join(',')}}：${solutions}`;
    }).join('\n');
    pairs.style.whiteSpace = 'pre-wrap';
    box.append(pairs);
    conflictBox.append(box);
}

function renderWarnings() {
    warningsBox.replaceChildren();
    for (const warning of report.warnings)
        warningsBox.append(element('div', 'warning', warning.message));
}

function renderTimeline() {
    timelineBox.replaceChildren();
    const table = element('table', 'timeline');
    const head = element('thead');
    const headRow = element('tr');
    headRow.append(element('th', 'marker-head', '标记 / 刻'));
    for (const time of report.clock.times)
        headRow.append(element('th', null, `t${time}`));
    head.append(headRow);
    table.append(head);

    const body = element('tbody');
    report.markers.forEach((marker, markerIndex) => {
        const row = element('tr');
        const markerCell = element('th', 'marker-cell');
        markerCell.append(document.createTextNode(marker.id));
        markerCell.append(element('small', null, `封口坐标 (${marker.coordinate.join(',')})`));
        row.append(markerCell);

        for (const time of report.clock.times) {
            const records = report.timelines[markerIndex].filter(r => r.time === time);
            const record = records[0] ?? null;
            const cell = element('td');
            const button = element('button', `cell-btn ${record?.status ?? 'missing'}`);
            const glyph = { cold: '冷', hot: '热', invalid: '失', out_of_frame: '画', missing: '缺' }[record?.status ?? 'missing'];
            button.textContent = glyph;
            button.type = 'button';
            button.title = record ? record.detail : `t${time} 无记录`;
            button.setAttribute('aria-label', `${marker.id} 第 ${time} 刻 ${record?.status ?? 'missing'}`);
            if (selectedPoint.markerIndex === markerIndex && selectedPoint.time === time)
                button.classList.add('selected');
            button.addEventListener('click', () => {
                selectedPoint = { markerIndex, time };
                renderTimeline();
                renderPoint();
            });
            cell.append(button);
            row.append(cell);
        }
        body.append(row);
    });
    table.append(body);
    timelineBox.append(table);
}

function renderPoint() {
    const inspection = inspectMarkerTime(report, selectedPoint.markerIndex, selectedPoint.time);
    pointBox.replaceChildren();
    pointBox.append(element('h3', null, `点标记回查：${inspection.marker.id} @ 第 ${inspection.time} 刻`));
    pointBox.append(element('p', null, inspection.annotation));

    const dl = element('dl', 'kv');
    const record = inspection.record;
    const rows = [
        ['封口格坐标', `(${inspection.marker.coordinate.join(',')})`],
        ['片内坐标', record?.imageCoordinate ? `(${record.imageCoordinate.x}, ${record.imageCoordinate.y})` : '—'],
        ['原片', record?.frameId ?? '缺拍'],
        ['原点', record?.origin ? `(${record.origin.x}, ${record.origin.y})` : '—'],
        ['判读状态', record ? `${record.status} / ${record.reason}` : '无记录'],
        ['原始码', record?.raw ?? '—'],
        ['换算温度', record?.temperature === null || record?.temperature === undefined ? '—' : `${record.temperature}℃`],
        ['共同热阈', record?.threshold ?? report.threshold],
        ['证据说明', record?.detail ?? '该刻没有原片记录。']
    ];
    for (const [key, value] of rows) {
        dl.append(element('dt', null, key));
        dl.append(element('dd', null, String(value)));
    }
    pointBox.append(dl);
}

function populatePairMarkers() {
    const options = report.markers.map((marker, index) => {
        const option = element('option', null, `${index + 1}. ${marker.id}`);
        option.value = String(index);
        return option;
    });
    pairMarkerA.replaceChildren(...options.map(o => o.cloneNode(true)));
    pairMarkerB.replaceChildren(...options);
    pairMarkerA.value = '1';
    pairMarkerB.value = '2';
    populatePairTimes(pairMarkerA, pairTimeA);
    populatePairTimes(pairMarkerB, pairTimeB);

    // 验收三脚本默认值；其他案例若不含这些刻则退到各自候选域首尾。
    setPairTimeValue(pairTimeA, 2);
    setPairTimeValue(pairTimeB, 6);
}

function populatePairTimes(markerSelect, timeSelect) {
    const markerIndex = Number(markerSelect.value);
    const times = report.domains[markerIndex].candidateTimes;
    timeSelect.replaceChildren(...times.map(time => {
        const option = element('option', null, `第 ${time} 刻`);
        option.value = String(time);
        return option;
    }));
    if (times.length > 0) timeSelect.value = String(times[times.length - 1]);
}

function setPairTimeValue(timeSelect, wanted) {
    if ([...timeSelect.options].some(option => Number(option.value) === wanted))
        timeSelect.value = String(wanted);
}

function renderPairResult(result) {
    pairResult.classList.toggle('yes', result.coexist);
    pairResult.classList.toggle('no', !result.coexist);
    if (result.coexist) {
        pairResult.textContent = `可以共存。\n${result.chains.map(chain => `完整链：${chain.times.join(' → ')}；延迟：${chain.delays.join('、')}`).join('\n')}`;
    } else {
        pairResult.textContent = `不能共存。\n${result.reason}`;
    }
}

function runPairQuery() {
    const selection = [
        { markerIndex: Number(pairMarkerA.value), time: Number(pairTimeA.value) },
        { markerIndex: Number(pairMarkerB.value), time: Number(pairTimeB.value) }
    ];
    try {
        renderPairResult(queryMarkerCoexistence(currentCase, selection));
    } catch (error) {
        pairResult.classList.remove('yes');
        pairResult.classList.add('no');
        pairResult.textContent = error.message;
    }
}

function renderAll() {
    renderSummary();
    renderChains();
    renderConflict();
    renderWarnings();
    renderTimeline();
    renderPoint();
    populatePairMarkers();
    reportJson.textContent = JSON.stringify(report, null, 2);
}

function loadCase(caseObject) {
    currentCase = caseObject;
    sourceText.value = JSON.stringify(caseObject, null, 2);
    try {
        report = analyzeSealChain(currentCase);
        selectedPoint = report.status === 'diagnostic'
            ? { markerIndex: report.conflict.startIndex, time: report.clock.end }
            : { markerIndex: Math.min(2, report.markers.length - 1), time: report.chains[0]?.times[Math.min(2, report.markers.length - 1)] ?? report.clock.end };
        setNotice(`已载入：${caseObject.title ?? '自定义工单'}。`);
        renderAll();
        pairResult.className = 'query-result';
        pairResult.textContent = '选择两个标记的候选刻后查询。';
    } catch (error) {
        setNotice(error.message, true);
    }
}

function applyJson() {
    try {
        const parsed = JSON.parse(sourceText.value);
        currentCase = parsed;
        report = analyzeSealChain(parsed);
        selectedPoint = { markerIndex: 0, time: report.clock.start };
        setNotice('JSON 已应用并完成判读。');
        renderAll();
    } catch (error) {
        setNotice(error.message, true);
    }
}

document.querySelectorAll('[data-fixture]').forEach(button => {
    button.addEventListener('click', () => loadCase(fixtures[button.dataset.fixture]));
});
$('apply-json').addEventListener('click', applyJson);
pairMarkerA.addEventListener('change', () => populatePairTimes(pairMarkerA, pairTimeA));
pairMarkerB.addEventListener('change', () => populatePairTimes(pairMarkerB, pairTimeB));
$('pair-run').addEventListener('click', runPairQuery);

document.querySelectorAll('[data-pair]').forEach(button => {
    button.addEventListener('click', () => {
        const pairs = button.dataset.pair.split(',').map(item => {
            const [markerIndex, time] = item.split(':').map(Number);
            return { markerIndex, time };
        });
        pairMarkerA.value = String(pairs[0].markerIndex);
        pairMarkerB.value = String(pairs[1].markerIndex);
        populatePairTimes(pairMarkerA, pairTimeA);
        populatePairTimes(pairMarkerB, pairTimeB);
        setPairTimeValue(pairTimeA, pairs[0].time);
        setPairTimeValue(pairTimeB, pairs[1].time);
        runPairQuery();
    });
});

loadCase(fixtures.ambiguous);
