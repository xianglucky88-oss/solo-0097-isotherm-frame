#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { analyzeOrder } from '../domain/reflection.js';

const inputPath = process.argv[2];
if (!inputPath || inputPath === '--help' || inputPath === '-h') {
  console.log('用法：node tools/reflection-cli.js <工单.json> [--closed 通路ID,通路ID] [--close-all]');
  process.exit(inputPath ? 0 : 1);
}

const raw = JSON.parse(await readFile(inputPath, 'utf8'));
const closedPaths = [];
for (let i = 3; i < process.argv.length; i += 1) {
  if (process.argv[i] === '--closed') closedPaths.push(...process.argv[i + 1]?.split(',').filter(Boolean) ?? []);
  if (process.argv[i]?.startsWith('--closed=')) closedPaths.push(...process.argv[i].slice('--closed='.length).split(',').filter(Boolean));
  if (process.argv[i] === '--close-all') raw.reflections?.forEach?.(link => closedPaths.push(link.id ?? `${link.from}→${link.to}`));
}

const result = analyzeOrder(raw, { closedPaths });
console.log(JSON.stringify(result, null, 2));
process.exit(result.feasible ? 0 : 2);
