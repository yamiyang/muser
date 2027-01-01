import { Pen, mono, sans } from './design';
import { en, locale, t } from './locale';
import { gridMetrics } from './comparison';

type Localized = { zh: string; en: string };
type Metric = { label: string; unit: string; values: Array<number | null> };
type Chart = { title: string; renderers: string[]; metrics: Metric[] };
type Suite = {
  title: Localized;
  renderers: string[];
  metrics: Array<Localized & Omit<Metric, 'label'>>;
};
declare const RENDERER_COMPARISON: Suite[];

const local = (text: Localized) => en ? text.en : text.zh;
const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
const charts: Chart[] = [
  {
    title: t('2,400 格网格', '2,400-cell grid'),
    renderers: ['Kinyo 2D', 'React DOM'],
    metrics: gridMetrics
      .filter(metric => ['fcpMs', 'mountMs', 'medianMs', 'p95Ms'].includes(metric.key))
      .map(metric => ({
        label: en ? metric.shortEn : metric.shortZh,
        unit: metric.unit,
        values: [metric.kinyo, metric.dom],
      })),
  },
  ...RENDERER_COMPARISON.map(suite => ({
    title: local(suite.title),
    renderers: suite.renderers,
    metrics: suite.metrics.map(metric => ({ label: local(metric), unit: metric.unit, values: metric.values })),
  })),
];

function drawMetric(g: Pen, x: number, y: number, w: number, metric: Metric, renderers: string[], colors: string[]) {
  const readingStart = g.readings?.length ?? 0;
  const base = y + 69;
  const slot = w / renderers.length;
  const barWidth = Math.min(31, slot * 0.61);
  const max = Math.max(0, ...metric.values.map(value => value ?? 0));
  g.line(x, base, x + w, base);
  const values = renderers.map((renderer, index) => {
    const value = metric.values[index];
    const color = colors[index];
    const center = x + (index + 0.5) * slot;
    const height = value !== null && max > 0 ? 46 * value / max : 0;
    const text = value === null ? '—' : number.format(value);
    if (height > 0) {
      g.box(center - barWidth / 2, base - height, barWidth, height, Math.min(4, height / 2), color);
    }
    g.text(text, center, value === null ? base - 23 : base - height - 11,
      11, value === null ? g.p.muted : color, 620, 'center', mono, slot - 3);
    return renderer + ' ' + (value === null ? t('待测', 'pending') : text + (metric.unit ? ' ' + metric.unit : ''));
  });
  const label = metric.label + (metric.unit ? ' (' + metric.unit + ')' : '');
  const wrapped = g.layout(label, w, 14, 12, 550);
  wrapped.lines.forEach(line =>
    g.text(line.text, x + w / 2, base + 15 + line.y, 12, g.p.ink, 550, 'center', sans, w),
  );
  if (g.readings) {
    g.readings.splice(readingStart, g.readings.length - readingStart, {
      x, y, w, h: 102, label: [metric.label, ...values].join(' · '),
      role: 'listitem', order: readingStart + g.actions.length,
    });
  }
}

function drawChart(g: Pen, x: number, y: number, w: number, chart: Chart) {
  const { p } = g;
  const cols = w >= 630 ? chart.metrics.length : 2;
  const rows = Math.ceil(chart.metrics.length / cols);
  const rowHeight = 110;
  const height = 68 + rows * rowHeight + 10;
  if (!g.visible(y, height)) return y + height;
  const colors = [p.accent, p.body, p.muted];
  const gap = 18;
  const width = (w - 30 - (cols - 1) * gap) / cols;
  g.surface(x, y, w, height, 14, p.surface, p.line, 0);
  g.heading(chart.title, x + 15, y + 21, w - 30, 17);
  let legend = x + 15;
  chart.renderers.forEach((renderer, index) => {
    g.box(legend, y + 42, 8, 8, 2, colors[index]);
    legend += 13 + g.text(renderer, legend + 13, y + 46, 11, p.body, 550) + 13;
  });
  chart.metrics.forEach((metric, index) => {
    const top = y + 68 + Math.floor(index / cols) * rowHeight;
    if (g.visible(top, rowHeight)) {
      drawMetric(g, x + 15 + (index % cols) * (width + gap), top, width, metric, chart.renderers, colors);
    }
  });
  return y + height;
}

export function benchmarkCharts(g: Pen, x: number, y: number, w: number) {
  g.heading(t('性能对比', 'Benchmarks'), x, y + 29, w, w >= 760 ? 36 : 28);
  const hasMissing = charts.some(chart => chart.metrics.some(metric => metric.values.includes(null)));
  const note = hasMissing
    ? t('每项独立缩放 · — 待测', 'Each metric uses its own scale · — Pending')
    : t('每项独立缩放 · Apple M4 Pro 实测', 'Each metric uses its own scale · Apple M4 Pro');
  g.text(note, x, y + 58, 13, g.p.body, 500, 'left', sans, w);
  const top = y + 82;
  const gap = 12;
  if (w >= 960) {
    const width = (w - (charts.length - 1) * gap) / charts.length;
    return Math.max(...charts.map((chart, index) => drawChart(g, x + index * (width + gap), top, width, chart)));
  }
  let next = top;
  for (const chart of charts) next = drawChart(g, x, next, w, chart) + gap;
  return next - gap;
}
