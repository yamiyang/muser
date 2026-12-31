import { drawRuns } from 'motmot-text';
import { Pen, mono, sans, wordmark } from './design';
import { dotMark } from './lab';
import { en, t } from './locale';

declare const MOTMOT_VERSION: string;

export function canvasIntro(
  g: Pen,
  x: number,
  y: number,
  w: number,
  mobile: boolean,
  go: (path: string) => void,
  openLab: () => void,
  scene: (g: Pen, x: number, y: number, w: number, h: number) => void
) {
  const { p } = g;
  const h = mobile ? Math.min(370, w * 1.01) : Math.min(510, w * 0.43);
  const font = en
    ? mobile
      ? Math.min(60, w / 8.1)
      : Math.min(68, w / 16.6)
    : mobile
    ? Math.min(57, w / 7.45)
    : Math.min(76, w / 14.65);
  const ty = mobile ? y + 50 : y + Math.max(70, (h - font * 2.12 - 151) / 2);
  const a = ty + font * 0.92 + 14,
    b = a + font * 1.17;
  const cy = b + font * 0.58 + 29,
    fs = mobile ? 14 : Math.min(18, w / 62);
  const btn = cy + fs * 1.76 + 36,
    bw = Math.min(150, (w - 12) / 2);
  if (btn + 110 > 0) {
    g.box(x, ty - 14, 145, 28, 14, p.pale);
    g.circle(x + 15, ty, 3.5, p.accent);
    g.text('v' + MOTMOT_VERSION, x + 26, ty + 1, 13, p.accent, 550, 'left', mono);
    g.arrow(x + 129, ty, -Math.PI / 4, p.accent, 5);
    g.action(x, ty - 14, 145, 28, t('版本说明', 'Release notes'), () => go('docs/changes'));
    g.font(font, 720);
    g.c.fillStyle = p.ink;
    g.c.textBaseline = 'middle';
    const title = drawRuns(
      g.c,
      [
        { text: t('用', 'Build'), gap: font * 0.18 },
        {
          text: 'Canvas',
          font: 'italic ' + Math.round(font * 1.14) + 'px ' + wordmark,
          color: p.accent,
          dy: font * 0.025,
          gap: font * 0.17,
        },
        { text: t('构建', 'UIs') },
      ],
      x,
      a
    );
    const last = title[title.length - 1];
    g.readings?.push({
      x,
      y: a - font / 2,
      w: last.x + last.metrics.actualBoundingBoxRight - x,
      h: font,
      label: t('用 Canvas 构建', 'Build Canvas UIs'),
      role: 'heading',
      order: g.order,
    });
    if (g.record)
      title.forEach(({ x, y, metrics: m }, i) =>
        g.record?.({
          x: x - m.actualBoundingBoxLeft,
          y: y - m.actualBoundingBoxAscent,
          w: m.actualBoundingBoxLeft + m.actualBoundingBoxRight,
          h: m.actualBoundingBoxAscent + m.actualBoundingBoxDescent,
          label: i === 1 ? 'Canvas' : 'Text',
        })
      );
    const end = x + g.text(t('交互式界面', 'in TypeScript'), x, b, font, p.ink, 720);
    g.circle(end + font * 0.2, b + font * 0.33, font * 0.089, p.accent);
    g.text(
      t(
        mobile
          ? 'Motmot 用 TypeScript 构建 Canvas 界面。'
          : 'Motmot 是一个基于 TypeScript 的 Canvas 2D 组件框架。',
        mobile
          ? 'Motmot brings reusable controls to Canvas.'
          : 'Motmot brings components and events to Canvas 2D.'
      ),
      x,
      cy,
      fs,
      p.body,
      400,
      'left',
      sans,
      mobile ? w : w * 0.5
    );
    g.text(
      mobile
        ? t('用组件搭建表单、表格和可视化应用。', 'Compose forms, tables and live graphics.')
        : t(
            '用可复用的组件，搭建表单、数据表格和可视化应用。',
            'Compose forms, virtual tables and live graphics.'
          ),
      x,
      cy + fs * 1.76,
      fs,
      p.body,
      400,
      'left',
      sans,
      mobile ? w : w * 0.5
    );
    g.button(x, btn, bw, t('互动教程', 'Try tutorial'), () => go('docs/start'));
    g.button(x + bw + 12, btn, bw, t('浏览组件', 'Components'), () => go('components'), false, 'grid');
    const hintY = btn + 83;
    const hint = mobile
      ? t('轻触，让整页化为粒子', 'Tap to scatter the entire page')
      : t('按住空格，让整页化为粒子', 'Hold Space to scatter the entire page');
    const hintHot = g.action(x, hintY - 17, Math.min(w, 285), 34, hint, openLab);
    const ink = hintHot ? p.accent : p.body;
    if (mobile) dotMark(g, x + 8, hintY, p.accent);
    else {
      g.box(x, hintY - 10, 31, 20, 5, p.surface, hintHot ? p.accent : p.line);
      g.line(x + 7, hintY, x + 7, hintY + 3, ink, 1.25);
      g.line(x + 7, hintY + 3, x + 24, hintY + 3, ink, 1.25);
      g.line(x + 24, hintY + 3, x + 24, hintY, ink, 1.25);
    }
    g.text(hint, x + (mobile ? 24 : 41), hintY, 13, ink, 480);
  }
  if (mobile) {
    scene(g, x, btn + 110, w, h);
    return btn + h + 138;
  }
  const area = Math.max(400, h);
  scene(g, x + w * 0.51, y + 25, w * 0.49, area - 8);
  return Math.max(y + area + 49, btn + 110);
}
