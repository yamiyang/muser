import { Pen, mono, sans, palettes, canvasPalettes } from './design';
import { en, t } from './locale';

declare const GRID_COMPARISON: {
  revision: string;
  cpu: string;
  browser: string;
  react: string;
  firstRounds: number;
  rounds: number;
  steps: number;
  rows: Array<{
    key: string;
    zh: string;
    en: string;
    shortZh: string;
    shortEn: string;
    unit: string;
    dom: number | null;
    kinyo: number | null;
    baseline: string;
    measured: string;
    relative: string;
    difference: string;
    direction: number;
  }>;
};

export const gridMetrics = GRID_COMPARISON.rows;

export function gridComparison(g: Pen, x: number, y: number, w: number, open: () => void) {
  const data = GRID_COMPARISON;
  const { p } = g;
  const small = w < 680;
  const pad = small ? 7 : 22;
  const rh = small ? 38 : 44;
  const font = small ? (w < 335 ? 11 : 12) : 15;
  const chart = gridMetrics.find(row => row.key === 'medianMs');
  const chartTop = y + (small ? 97 : 121);
  const top = chartTop + (chart?.kinyo != null && chart.dom != null ? 128 : 0);
  const height = rh * (data.rows.length + 1);
  const bottom = top + height;
  const end = bottom + (small ? 140 : 98);
  if (!g.visible(y, end - y)) return end;
  const accent = p.accent;
  const dark = p === palettes[1] || p === canvasPalettes[1];
  const more = dark ? '#ffb889' : '#a3430a';
  const title = 'Kinyo vs React DOM';
  g.line(x, y, x + w, y);
  g.heading(title, x, y + (small ? 33 : 47), small ? w : w - 200, small ? 24 : 34);
  const caption = small
    ? t('2,400 格全量更新 · 耗时越低越好', '2,400 cells · Full updates · Lower is better')
    : t(
        '2,400 格全量更新 · React 生产构建 + memo · Kinyo 缓存图层 · 耗时越低越好',
        '2,400 cells · Production React + memo · Cached Kinyo layers · Lower is better'
      );
  g.text(caption, x, y + (small ? 68 : 85), small ? 13 : 16, p.body, 450, 'left', sans, w);
  if (chart?.kinyo != null && chart.dom != null && g.visible(chartTop, 112)) {
    const max = Math.max(chart.kinyo, chart.dom);
    const barX = x + (small ? 93 : 126);
    const barWidth = x + w - (small ? 81 : 109) - barX;
    const label = t('提交耗时中位数', 'Median commit time');
    g.surface(x, chartTop, w, 112, 13, p.surface, p.line, 0);
    g.heading(label, x + 14, chartTop + 22, w - 28, small ? 13 : 15);
    const compare = (name: string, value: number, display: string, cy: number, color: string) => {
      g.box(barX, cy - 5, barWidth, 10, 5, p.line);
      if (max > 0 && value > 0) g.box(barX, cy - 5, barWidth * value / max, 10, 5, color);
      g.text(name, x + 14, cy, small ? 11 : 14, p.body, 550);
      g.text(display + ' ms', x + w - 14, cy, small ? 12 : 15, color, 640, 'right', mono);
    };
    compare('Kinyo 2D', chart.kinyo, chart.measured, chartTop + 55, accent);
    compare('React DOM', chart.dom, chart.baseline, chartTop + 84, p.body);
  }
  const left = x + pad;
  const react = x + w * (small ? 0.55 : 0.46);
  const kinyo = x + w * (small ? 0.76 : 0.69);
  const diff = x + w * 0.835;
  const last = x + w - pad;
  const right = (label: string, at: number, cy: number, color: string, bold = false) =>
    g.text(label, at, cy, font, color, bold ? 640 : 500, 'right', mono);
  g.surface(x, top, w, height, 13, p.surface, p.line, 0);
  const mid = top + rh / 2;
  const header = (label: string, at: number, color = p.body) =>
    g.text(label, at, mid, font, color, 620, 'right');
  g.text(t('指标', 'Metric') + ' · ms', left, mid, font, p.body, 600);
  header('React DOM', react);
  header('Kinyo', kinyo, accent);
  if (!small) header(t('差值', 'Difference'), diff);
  header(t('变化', 'Change'), last);
  data.rows.forEach((r, i) => {
    const rowY = top + (i + 1) * rh;
    if (!g.visible(rowY, rh)) return;
    const cy = rowY + rh / 2;
    const primary = r.key === 'medianMs';
    if (primary) g.box(x + 1, rowY, w - 2, rh, 0, p.pale);
    g.line(left, rowY, last, rowY);
    const start = g.readings?.length;
    const label = small ? t(r.shortZh, r.shortEn) : t(r.zh, r.en);
    const rate = r.unit === '%';
    const suffix = r.unit === 'KiB' ? ' KiB' : '';
    g.text(
      label + suffix,
      left,
      cy,
      font,
      primary ? accent : p.ink,
      primary ? 650 : 490,
      'left',
      sans,
      w * (small ? 0.335 : 0.3) - pad
    );
    right(r.baseline, react, cy, p.body);
    right(r.measured, kinyo, cy, accent, true);
    if (!small) right(r.difference + (rate && r.difference !== '—' ? ' pp' : ''), diff, cy, p.body);
    const change = rate && small && r.difference !== '—' ? r.difference + ' pp' : r.relative;
    right(change, last, cy, r.direction > 0 ? more : r.direction < 0 ? accent : p.muted, true);
    // Keep both renderer names with their values when the header has scrolled away.
    if (g.readings && start !== undefined) {
      const unit = rate ? '' : ' ' + r.unit;
      const name = [
        en ? r.en : r.zh,
        'React DOM ' + r.baseline + unit,
        'Kinyo ' + r.measured + unit,
        t('变化 ', 'Change ') + (rate && r.difference !== '—' ? r.difference + ' pp' : change),
      ].join(' · ');
      g.readings.splice(start, g.readings.length - start, {
        x,
        y: rowY,
        w,
        h: rh,
        label: name,
        role: 'listitem',
        order: start + g.actions.length,
      });
    }
  });
  const info = small
    ? [
        t('变化以 React DOM 为基准，负值更低。pp 为百分点。', 'Change vs React DOM. pp = percentage points.'),
        data.cpu + ' · Chromium ' + data.browser + ' · ' + data.revision,
      ]
    : [
        t(
          '变化以 React DOM 为基准，负值表示 Kinyo 更低。pp 表示百分点。',
          'Change vs React DOM. Negative means lower. pp = percentage points.'
        ),
        data.cpu +
          ' · Chromium ' +
          data.browser +
          ' · React ' +
          data.react +
          ' · ' +
          data.revision +
          t(' · 首屏 ' + data.firstRounds + ' 轮 · 更新 ', ' · ' + data.firstRounds + ' loads · Updates ') +
          data.rounds +
          ' × ' +
          data.steps,
      ];
  info.forEach((line, i) =>
    g.text(line, x, bottom + 23 + i * 22, small ? 11 : 13, p.muted, 440, 'left', sans, w)
  );
  const button = t('查看性能趋势', 'View trends');
  const bx = small ? x : x + w - 164;
  const by = small ? bottom + 68 : y + 34;
  const hot = g.action(bx, by, 164, 42, button, open);
  const color = g.face(bx, by, 164, 42, button, hot, 'secondary');
  g.text(button, bx + 17, by + 21, 14, color, 600);
  g.arrow(bx + 142, by + 21, -Math.PI / 4, color, 6);
  return end;
}
