import { Pen, mono, sans } from './design';
import { en, t } from './locale';
import { guideText } from './tutorial';

type Localized = { zh: string; en: string };
type Suite = {
  title: Localized;
  workload: Localized;
  renderers: string[];
  report: string | null;
  metrics: Array<Localized & { unit: string; values: Array<number | null> }>;
};
declare const RENDERER_COMPARISON: Suite[];

const local = (text: Localized) => en ? text.en : text.zh;

export function benchmarkMatrix(
  g: Pen, x: number, y: number, w: number, docs: () => void, external: (href: string) => void,
) {
  const { p } = g;
  const small = w < 640;
  const body = small ? 12 : 15;
  const padding = small ? 9 : 20;
  const metricWidth = Math.floor(w * (small ? 0.40 : 0.43));
  g.heading(t('2D / 3D 性能对比', '2D / 3D benchmarks'), x, y + 43, w, small ? 28 : 44);
  y = guideText(
    g,
    t('每行条长按本行数值缩放，越短越好。— 表示待测。',
      'Bars are scaled within each row. Shorter is better. A dash marks a pending result.'),
    x, y + 83, w,
  );

  for (const suite of RENDERER_COMPARISON) {
    const cell = (w - metricWidth) / suite.renderers.length;
    y += 38;
    g.heading(local(suite.title), x, y, w, small ? 22 : 30);
    y = guideText(g, local(suite.workload), x, y + 26, w) + 18;
    const headerHeight = small ? 59 : 48;
    const rowHeight = small ? 60 : 49;
    const height = headerHeight + rowHeight * suite.metrics.length;
    if (g.visible(y, height)) {
      g.surface(x, y, w, height, 14, p.surface, p.line);
      g.text(t('指标', 'Metric'), x + padding, y + headerHeight / 2, body, p.muted, 590);
      suite.renderers.forEach((renderer, index) => {
        const middle = x + metricWidth + (index + 0.5) * cell;
        const label = g.layout(renderer, cell - 6, body + 3, body, 610);
        label.lines.forEach(line =>
          g.text(line.text, middle, y + (headerHeight - label.height + label.lineHeight) / 2 + line.y,
            body, index === 0 ? p.accent : p.body, 610, 'center', sans, cell - 6),
        );
      });
      suite.metrics.forEach((metric, row) => {
        const rowY = y + headerHeight + row * rowHeight;
        if (!g.visible(rowY, rowHeight)) return;
        const center = rowY + rowHeight / 2;
        const label = local(metric) + (metric.unit ? ' · ' + metric.unit : '');
        g.line(x + padding, rowY, x + w - padding, rowY);
        const start = g.readings?.length ?? 0;
        const wrapped = g.layout(label, metricWidth - padding - 6, body + 4, body, 520);
        wrapped.lines.forEach(line =>
          g.text(line.text, x + padding, center - (wrapped.height - wrapped.lineHeight) / 2 + line.y,
            body, p.ink, 520, 'left', sans, metricWidth - padding - 6),
        );
        const max = Math.max(0, ...metric.values.map(value => value ?? 0));
        metric.values.forEach((value, index) => {
          const centerX = x + metricWidth + (index + 0.5) * cell;
          const display = value === null ? '—' : value.toLocaleString(en ? 'en-US' : 'zh-CN');
          const color = index === 0 ? p.accent : p.body;
          g.text(display, centerX, center - (value === null ? 0 : 5), body, value === null ? p.muted : color,
            550, 'center', mono, cell - 6);
          if (value !== null) {
            const width = cell - 16;
            const left = centerX - width / 2;
            g.box(left, center + 9, width, 4, 2, p.line);
            if (max > 0 && value > 0) g.box(left, center + 9, width * value / max, 4, 2, color);
          }
        });
        if (g.readings) {
          const values = suite.renderers.map((renderer, index) => {
            const value = metric.values[index];
            return renderer + ' ' + (value === null ? t('未测量', 'unmeasured') : value);
          });
          g.readings.splice(start, g.readings.length - start, {
            x, y: rowY, w, h: rowHeight, label: [label, ...values].join(' · '),
            role: 'listitem', order: start + g.actions.length,
          });
        }
      });
    }
    y += height;
    if (suite.report) {
      const report = suite.report;
      g.button(x, y + 12, 180, t('查看实测报告', 'Open run report'), () => external(report), false);
      y += 62;
    }
  }
  g.button(x, y + 26, 218, t('测试口径与数据填写', 'Method and data'), docs, false);
  return y + 88;
}
