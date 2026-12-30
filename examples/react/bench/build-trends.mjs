import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { readHistory } from './history.mjs';

const dir = fileURLToPath(new URL('../dist/trends/', import.meta.url));
const report = fileURLToPath(new URL('./report.mjs', import.meta.url));
const history = readHistory();
mkdirSync(dir, { recursive: true });
writeFileSync(dir + 'history.json', JSON.stringify(history) + '\n');
execFileSync(process.execPath, [report, dir + 'history.json', dir + 'index.html'], { stdio: 'inherit' });
