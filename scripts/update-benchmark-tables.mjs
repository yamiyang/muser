import { readFile, writeFile } from 'node:fs/promises';
import { compareGrid } from '../examples/react/bench/comparison.mjs';
import { readHistory } from '../examples/react/bench/history.mjs';

const root = new URL('../', import.meta.url);
const suites = JSON.parse(await readFile(new URL('benchmarks/renderer-comparison.json', root), 'utf8'));
const start = '<!-- renderer-benchmarks:start -->';
const end = '<!-- renderer-benchmarks:end -->';
const latest = readHistory().records.at(-1);
const update = latest && compareGrid(latest, 2400, 2400).find(metric => metric.key === 'medianMs');

for (const lang of ['en', 'zh']) {
  const zh = lang === 'zh';
  const sections = [zh ? '## 性能对比' : '## Performance comparisons'];
  const report = `https://yamiyang.github.io/kinyo/react/trends/?lang=${lang}`;
  if (update?.kinyo != null && update.dom != null) {
    sections.push(zh
      ? `2,400 格全量更新的提交耗时中位数为 **Kinyo ${update.measured} ms · React DOM ${update.baseline} ms**。React 使用生产构建和 memo。[查看实测与方法](${report})。`
      : `The median commit time for updating all 2,400 cells was **Kinyo ${update.measured} ms · React DOM ${update.baseline} ms**. React uses a production build and memo. [Measurements and methodology](${report}).`);
  }
  if (suites.some(suite => suite.metrics.some(metric => metric.values.includes(null)))) {
    sections.push(zh ? '— 表示尚未记录实测结果。' : '— marks an unmeasured cell.');
  }
  for (const suite of suites) {
    sections.push('### ' + suite.title[lang], suite.workload[lang]);
    const row = cells => '| ' + cells.join(' | ') + ' |';
    sections.push([
      row([zh ? '指标' : 'Metric', ...suite.renderers]),
      row(['---', ...suite.renderers.map(() => '---:')]),
      ...suite.metrics.map(metric =>
        row([metric[lang] + (metric.unit ? ' (' + metric.unit + ')' : ''), ...metric.values.map(value => value ?? '—')]),
      ),
    ].join('\n'));
    if (suite.report) sections.push(zh ? `[实测报告](${suite.report})` : `[Run report](${suite.report})`);
  }
  sections.push(zh
    ? '[查看官网对比](https://yamiyang.github.io/kinyo/?lang=zh#/home/performance) · [测试口径与数据填写](benchmarks/README.md)'
    : '[Website comparison](https://yamiyang.github.io/kinyo/?lang=en#/home/performance) · [Method and data](benchmarks/README.md)');
  const file = new URL(zh ? 'README_CN.md' : 'README.md', root);
  const before = await readFile(file, 'utf8');
  const left = before.indexOf(start);
  const right = before.indexOf(end, left);
  if (left === -1 || right === -1) throw Error('Missing benchmark markers in ' + file.pathname);
  await writeFile(file, before.slice(0, left) + start + '\n\n' + sections.join('\n\n') + '\n\n' + before.slice(right));
}
