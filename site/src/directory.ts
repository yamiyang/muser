import { Example, Group, groups, groupPath, sections } from './catalog';
import { Pen, mono, sans } from './design';
import { en, t } from './locale';

const companions = [
  {
    name: 'motmot-three',
    label: t('3D 组件', '3D Kit'),
    words: 'three.js threejs webgl 3d 三维 旋钮 开关 按键 标签 柱状图 knob3d switch3d button3d label3d barseries3d slider3d segmented3d pad3d indicator3d progress3d 滑杆 分段 触控板 指示灯 进度条 xy',
    path: 'three/components/',
  },
  {
    name: 'motmot-table',
    label: t('虚拟表格', 'Virtual table'),
    words: 'table 表格 数据网格 virtual datagrid',
    path: 'examples/table',
  },
  {
    name: 'motmot-layout',
    label: t('布局引擎', 'Layout engine'),
    words: 'layout 布局 flex',
    path: 'docs/ecosystem',
  },
  {
    name: 'motmot-text',
    label: t('文本排版', 'Text layout'),
    words: 'text 文字 文本 排版 typography',
    path: 'docs/text',
  },
];
type Go = (path: string) => void;

export function companionLinks(g: Pen, x: number, y: number, w: number, go: Go, query: string) {
  const term = query
    .trim()
    .toLowerCase()
    .replace(/[\s_-]/g, '');
  const links = companions.filter(({ name, words }) => (name + words).replace(/[\s_-]/g, '').includes(term));
  if (!links.length) return y;
  const { p } = g,
    columns = w < 540 ? 1 : w < 980 ? Math.min(2, links.length) : links.length;
  g.text(t('生态包', 'Ecosystem'), x, y + 17, 18, p.ink, 640);
  const width = (w + 14) / columns - 14;
  links.forEach(({ name, label, path }, i) => {
    const left = x + (i % columns) * (width + 14),
      top = y + 42 + Math.floor(i / columns) * 66;
    if (!g.visible(top, 56)) return;
    const hot = g.action(left, top, width, 56, label, () => go(path));
    g.box(left, top, width, 56, 12, p.surface, hot ? p.accent : p.line);
    const size = g.text(label, left + 16, top + 28, 14, hot ? p.accent : p.ink, 580);
    g.text(name, left + size + 26, top + 28, 12, p.muted, 450, 'left', mono, width - size - 65);
    g.arrow(left + width - 23, top + 28, -Math.PI / 4, hot ? p.accent : p.muted, 6);
  });
  return y + 42 + Math.ceil(links.length / columns) * 66;
}

export function directory(g: Pen, x: number, y: number, w: number, list: Example[], go: Go) {
  const { p } = g;
  const stacks: Group[][] =
    w >= 1100
      ? [['basic', 'layout', 'canvas'], ['forms'], ['navigation', 'feedback'], ['data', 'media']]
      : w >= 820
      ? [
          ['basic', 'layout', 'navigation', 'media'],
          ['forms', 'canvas'],
          ['data', 'feedback'],
        ]
      : w >= 540
      ? [
          ['basic', 'layout', 'navigation', 'data', 'media'],
          ['forms', 'feedback', 'canvas'],
        ]
      : [groups];
  const margin = 16,
    row = w < 540 ? 46 : 39,
    width = (w + margin) / stacks.length - margin;
  const levels = stacks.map(() => y);
  let col = 0;
  for (const stack of stacks) {
    if (!list.some((demo) => stack.includes(demo.group))) continue;
    for (const group of stack) {
      const items = list.filter((d) => d.group === group);
      if (!items.length) continue;
      const left = x + col * (width + margin),
        top = levels[col],
        height = items.length * row + 68;
      levels[col] += height + margin;
      if (!g.visible(top, height)) continue;
      g.box(left, top, width, height, 15, p.surface, p.line);
      if (g.visible(top, 54)) {
        const hot = g.action(left, top, width, 54, sections[group], () => go(groupPath(group)));
        const size = g.text(sections[group], left + 18, top + 28, 17, hot ? p.accent : p.ink, 650);
        g.text(
          String(items.length).padStart(2, '0'),
          left + size + 28,
          top + 29,
          13,
          p.accent,
          520,
          'left',
          mono
        );
        g.arrow(left + width - 24, top + 28, 0, p.accent, 6);
      }
      g.line(left + 16, top + 54, left + width - 16, top + 54);
      items.forEach((d, i) => {
        const at = top + 59 + i * row;
        if (!g.visible(at, row)) return;
        const hot = g.action(left + 7, at, width - 14, row, d.key, () => go('components/' + d.key));
        if (hot) g.box(left + 7, at, width - 14, row, 8, p.pale);
        const size = g.text(
          en ? d.key : d.label,
          left + 18,
          at + row / 2,
          14,
          hot ? p.accent : p.body,
          500,
          'left',
          en ? mono : sans
        );
        if (!en || d.key.toLowerCase() !== d.label.toLowerCase().replace(/[\s-]/g, '')) {
          g.text(
            en ? d.label : d.key,
            left + width - 18,
            at + row / 2,
            12,
            hot ? p.accent : p.muted,
            420,
            'right',
            en ? sans : mono,
            width - size - 44
          );
        }
      });
    }
    col++;
  }
  return Math.max(...levels);
}
