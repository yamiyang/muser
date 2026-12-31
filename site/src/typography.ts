import { layoutText, drawParagraph } from 'motmot-text';
import { Pen, mono } from './design';
import { t } from './locale';

let narrow = false;
let index = 10;
let preferredRow: number | undefined;
export function typography(g: Pen, x: number, y: number, w: number, request: () => void) {
  const { p, c } = g;
  const width = Math.floor((w - 40) * (narrow ? 0.68 : 1));
  const sample = t(
    'Motmot Text 把「文字」排进画布。试着点击 👩‍💻 或 café，再切换栏宽，看看光标停在哪里。英文单词 Canvas 和中文标点，会怎样换行？',
    'Motmot Text keeps words, emoji 👩‍💻 and punctuation together. Click café or 「画布」, then change the line width. Watch the caret follow the same character.'
  );
  const box = layoutText(sample, { width, lineHeight: 32, measure: (s) => g.width(s, 18) });
  const tx = x + 20,
    ty = y + 68;
  const caret = box.caretAt(index, preferredRow);
  g.box(x, y, w, box.height + 131, 14, p.surface, p.line);
  g.text(width + ' px', tx, y + 30, 14, p.body, 500, 'left', mono);
  const toggle = narrow ? t('加宽', 'Widen') : t('收窄', 'Narrow');
  const hot = g.action(x + w - 108, y + 11, 90, 38, toggle, () => {
    narrow = !narrow;
    preferredRow = undefined;
    request();
  });
  g.box(x + w - 108, y + 11, 90, 38, 9, hot ? p.pale : p.soft);
  g.text(toggle, x + w - 63, y + 30, 14, p.accent, 590, 'center');
  g.line(tx, y + 57, tx + width, y + 57, p.line);
  g.line(tx + width, y + 54, tx + width, y + 60, p.accent, 2);
  g.box(tx - 4, ty + caret.y, width + 8, 32, 5, p.pale);
  g.font(18);
  c.fillStyle = p.ink;
  drawParagraph(c, box, tx, ty);
  g.box(tx + caret.x, ty + caret.y + 5, 2, 22, 1, p.accent);
  box.lines.forEach((line) => {
    g.action(
      tx,
      ty + line.y,
      width,
      32,
      line.text,
      (pointerX = tx) => {
        preferredRow = box.rowAt(line.y);
        index = box.hitTest(pointerX - tx, line.y);
        request();
      },
      'text'
    );
  });
  g.text(
    t('第 ' + (caret.row + 1) + ' 行', 'Line ' + (caret.row + 1)) +
      ' / ' +
      box.lines.length +
      '     UTF-16  ' +
      index,
    tx,
    ty + box.height + 30,
    13,
    p.body,
    480,
    'left',
    mono
  );
  return y + box.height + 131;
}
