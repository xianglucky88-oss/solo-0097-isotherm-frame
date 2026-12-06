#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { analyzeSealChain, inspectMarkerTime, queryMarkerCoexistence } from '../domain/seal-chain.js';
import { acceptanceCases } from '../domain/seal-acceptance.js';

function chainLine(chain) {
    return `${chain.times.join(' → ')}（延迟 ${chain.delays.join('、')}）`;
}

function printText(report) {
    const lines = [];
    lines.push(`状态：${report.statusLabel}｜${report.message}`);
    lines.push(`热阈：${report.threshold}｜时钟：第 ${report.clock.start}–${report.clock.end} 刻`);
    lines.push('标记：' + report.markers.map((m, i) => `${i + 1}.${m.id}@(${m.coordinate.join(',')})`).join('；'));
    lines.push('允许延迟：' + report.segments.map(s => `段${s.index + 1} {${s.allowed.join(',')}}`).join('；'));

    if (report.chains.length > 0) {
        lines.push(`全链方案（${report.chainCount}）：`);
        for (const chain of report.chains) lines.push(`  ${chain.id} ${chainLine(chain)}`);
        lines.push('各标记可实现转热刻：' + report.possibleTimes.map((v, i) => `${report.markers[i].id}=[${v.join(',')}]`).join('；'));
        lines.push('各段可实现延迟：' + report.possibleDelays.map((v, i) => `段${i + 1}=[${v.join(',')}]`).join('；'));
        lines.push('首条完整链证据：');
        for (const assignment of report.primaryChain.assignments) {
            const at = assignment.basis.atTransitionTime;
            lines.push(`  - ${assignment.markerId} 转热刻 ${assignment.transitionTime}；末次冷证 t=${assignment.basis.latestCold?.time ?? '—'}，首次热证 t=${assignment.basis.earliestHot?.time ?? '—'}；该刻回查=${at ? `${at.status}/${at.reason}@片内(${at.imageCoordinate?.x},${at.imageCoordinate?.y})` : '无记录'}`);
        }
    }

    if (report.conflict) {
        const c = report.conflict;
        lines.push(`最短连续冲突段：第 ${c.startIndex + 1}–${c.endIndex + 1} 个标记，共 ${c.length} 格（${c.kind}）`);
        lines.push(c.message);
        lines.push('相邻边单独解：');
        for (const edge of report.edgePairChecks)
            lines.push(`  段${edge.segmentIndex + 1} {${edge.allowedDelays.join(',')}}: ${edge.pairSolutions.map(s => `${s.beforeTime}→${s.afterTime}(d=${s.delay})`).join('，') || '无解'}`);
    }

    for (const warning of report.warnings) lines.push(`提示：${warning.message}`);
    return lines.join('\n');
}

async function main() {
    const [command, file, ...rest] = process.argv.slice(2);
    if (!command || command === 'acceptance' || command === 'demo') {
        for (const fixture of acceptanceCases()) {
            console.log(`\n=== ${fixture.title} ===`);
            console.log(printText(analyzeSealChain(fixture)));
        }
        return;
    }

    if (command === 'analyze') {
        if (!file) throw new Error('用法：node tools/chain-cli.js analyze <case.json> [--json]');
        const input = JSON.parse(await readFile(file, 'utf8'));
        const report = analyzeSealChain(input);
        if (rest.includes('--json')) console.log(JSON.stringify(report, null, 2));
        else console.log(printText(report));
        return;
    }

    if (command === 'pair') {
        const selectionJson = rest.find(arg => !arg.startsWith('--'));
        if (!file || !selectionJson) throw new Error('用法：node tools/chain-cli.js pair <case.json> <selection-json>');
        const input = JSON.parse(await readFile(file, 'utf8'));
        const selection = JSON.parse(selectionJson);
        const result = queryMarkerCoexistence(input, selection);
        console.log(JSON.stringify(result, null, 2));
        return;
    }

    if (command === 'point') {
        const markerIndex = Number(file);
        const time = Number(rest[0]);
        const caseFile = rest[1];
        if (!Number.isInteger(markerIndex) || !Number.isInteger(time) || !caseFile)
            throw new Error('用法：node tools/chain-cli.js point <markerIndex 零起> <time> <case.json>');
        const input = JSON.parse(await readFile(caseFile, 'utf8'));
        const report = analyzeSealChain(input);
        console.log(JSON.stringify(inspectMarkerTime(report, markerIndex, time), null, 2));
        return;
    }

    throw new Error(`未知命令：${command}。可用 acceptance、analyze、pair、point。`);
}

main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
});
