import { readFile, writeFile } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const suites = JSON.parse(await readFile(new URL('benchmarks/renderer-comparison.json', root), 'utf8'));
const start = '<!-- renderer-benchmarks:start -->';
const end = '<!-- renderer-benchmarks:end -->';

for (const lang of ['en', 'zh']) {
  const zh = lang === 'zh';
  const sections = [zh ? '## 性能对比' : '## Performance comparisons'];
  sections.push(
    zh
      ? '— 表示尚未记录实测结果。已有的 [React DOM 网格实测](https://yamiyang.github.io/kinyo/react/trends/?lang=zh) 单独保留。'
      : '— marks an unmeasured cell. The existing [React DOM grid measurements](https://yamiyang.github.io/kinyo/react/trends/?lang=en) use a separate workload.',
  );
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
    ? '[查看官网对比](https://yamiyang.github.io/kinyo/?lang=zh#/experiments/benchmarks) · [测试口径与数据填写](benchmarks/README.md)'
    : '[Website comparison](https://yamiyang.github.io/kinyo/?lang=en#/experiments/benchmarks) · [Method and data](benchmarks/README.md)');
  const file = new URL(zh ? 'README_CN.md' : 'README.md', root);
  const before = await readFile(file, 'utf8');
  const left = before.indexOf(start);
  const right = before.indexOf(end, left);
  if (left === -1 || right === -1) throw Error('Missing benchmark markers in ' + file.pathname);
  await writeFile(file, before.slice(0, left) + start + '\n\n' + sections.join('\n\n') + '\n\n' + before.slice(right));
}
