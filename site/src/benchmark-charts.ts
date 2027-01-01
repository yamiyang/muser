import { Pen, mono, sans } from './design';
import { en, t } from './locale';
import { gridUpdate } from './comparison';

type Localized = { zh: string; en: string };
type Suite = {
  id: string;
  title: Localized;
  renderers: string[];
  metrics: Array<Localized & { id: string; unit: string; values: Array<number | null> }>;
};
declare const RENDERER_COMPARISON: Suite[];

type Chart = {
  title: string;
  metric: string;
  unit: string;
  values: { renderer: string; value: number | null }[];
};

const height = 224;
const local = (text: Localized) => en ? text.en : text.zh;

const charts: Chart[] = [{
  title: t('2,400 格全量更新', '2,400 cells, full update'),
  metric: t('提交耗时中位数', 'Median commit time'),
  unit: 'ms',
  values: [
    { renderer: 'Kinyo 2D', value: gridUpdate?.kinyo ?? null },
    { renderer: 'React DOM', value: gridUpdate?.dom ?? null },
  ],
}];
for (const [suiteId, metricId] of [['2d', 'first-frame'], ['3d', 'wheel-update-p95']]) {
  const suite = RENDERER_COMPARISON.find(item => item.id === suiteId);
  const metric = suite?.metrics.find(item => item.id === metricId);
  if (!suite || !metric) continue;
  charts.push({
    title: local(suite.title), metric: local(metric), unit: metric.unit,
    values: suite.renderers.map((renderer, index) => ({ renderer, value: metric.values[index] ?? null })),
  });
}

function drawChart(g: Pen, x: number, y: number, w: number, chart: Chart) {
  if (!g.visible(y, height)) return;

  const { p } = g;
  g.surface(x, y, w, height, 14, p.surface, p.line, 0);
  g.heading(chart.title, x + 16, y + 27, w - 32, 17);
  g.text(chart.metric, x + 16, y + 49, 12, p.body, 500, 'left', sans, w - 32);

  const base = y + 170;
  const span = (w - 32) / chart.values.length;
  const barWidth = Math.min(48, span * 0.56);
  const max = Math.max(0, ...chart.values.map(({ value }) => value ?? 0));
  g.line(x + 16, base, x + w - 16, base);

  const readingStart = g.readings?.length ?? 0;
  const values = chart.values.map(({ renderer, value }, index) => {
    const cx = x + 16 + (index + 0.5) * span;
    const color = index === 0 ? p.accent : index === 1 ? p.body : p.muted;
    const barHeight = max > 0 && value != null ? 86 * value / max : 0;
    const position = value === null ? base - 45 : base - barHeight - 13;
    const display = value === null ? '—' : value.toLocaleString(en ? 'en-US' : 'zh-CN', { maximumFractionDigits: 2 }) + ' ' + chart.unit;
    if (barHeight > 0) {
      g.box(cx - barWidth / 2, base - barHeight, barWidth, barHeight, Math.min(5, barHeight / 2), color);
    }
    g.text(display, cx, position, 12, value === null ? p.muted : color, 620, 'center', mono, span - 3);
    const label = g.layout(renderer, span - 3, 13, 11, 560);
    label.lines.forEach(line =>
      g.text(line.text, cx, base + 15 + line.y, 11, color, 560, 'center', sans, span - 3),
    );
    return renderer + ' ' + (value === null ? t('待测', 'pending') : display);
  });
  if (g.readings) {
    g.readings.splice(readingStart, g.readings.length - readingStart, {
      x, y: y + 37, w, h: height - 37,
      label: [chart.metric, ...values].join(' · '),
      role: 'listitem', order: readingStart + g.actions.length,
    });
  }
}

export function benchmarkCharts(g: Pen, x: number, y: number, w: number) {
  const row = w >= 760;
  const gap = 14;
  const width = row ? (w - 2 * gap) / 3 : w;
  const top = y + 83;
  g.heading(t('性能对比', 'Benchmarks'), x, y + 29, w, row ? 36 : 28);
  g.text(t('耗时越低越好 · — 待测', 'Lower is better · — Pending'), x, y + 58, 13, g.p.body, 500);

  charts.forEach((chart, index) => {
    drawChart(g, x + (row ? index * (width + gap) : 0), top + (row ? 0 : index * (height + gap)), width, chart);
  });
  const rows = row ? 1 : charts.length;
  return top + rows * (height + gap) - gap;
}
