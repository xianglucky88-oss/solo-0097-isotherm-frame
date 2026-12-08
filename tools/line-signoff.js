#!/usr/bin/env node
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { lineSample } from '../domain/line-sample.js';
import { isLineSignoffInput, readLineSignoff, lineSignoffFiles } from '../domain/line-signoff.js';

const inputPath = process.argv[2];
const outputDir = process.argv[3];

function readStdinText() {
    return new Promise((resolve, reject) => {
        let text = '';
        process.stdin.setEncoding('utf8');
        process.stdin.on('data', chunk => { text += chunk; });
        process.stdin.on('end', () => resolve(text));
        process.stdin.on('error', reject);
    });
}

let raw;
if (inputPath === '--sample')
    raw = lineSample();
else if (inputPath === '-')
    raw = JSON.parse(await readStdinText());
else if (inputPath)
    raw = JSON.parse(await readFile(resolve(inputPath), 'utf8'));
else {
    console.error('用法: node tools/line-signoff.js <line-signoff.json|-> [output-dir]');
    console.error('      node tools/line-signoff.js --sample [output-dir]');
    process.exit(2);
}

if (!isLineSignoffInput(raw))
    throw new Error('输入不是往返线扫签样素材（需要 exposures、workOrder 等字段）。');

const result = readLineSignoff(raw);
const summary = {
    status: result.status,
    message: result.message,
    workOrder: result.workOrder.id,
    signedHotSheet: result.signedHotSheet && {
        id: result.signedHotSheet.id,
        cellCount: result.signedHotSheet.cellCount,
        passId: result.signedHotSheet.passId,
        occupiedRows: result.signedHotSheet.occupiedRows,
        tieKeys: result.signedHotSheet.tieKeys
    },
    selectedExposureIds: result.selectedExposureIds,
    compatibleScaleIds: result.compatibleScaleIds,
    diagnostics: result.diagnostics
};
console.log(JSON.stringify(summary, null, 2));

if (outputDir) {
    const directory = resolve(outputDir);
    await mkdir(directory, { recursive: true });
    for (const file of lineSignoffFiles(result))
        await writeFile(join(directory, file.name), file.body, 'utf8');
    console.log(`已写入 ${lineSignoffFiles(result).length} 个下载文件到 ${directory}`);
}

if (result.status !== 'signed')
    process.exitCode = 1;
