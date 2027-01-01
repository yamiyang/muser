import { drawParagraph, layoutText, metrics } from '@kinyo/ui/text';

const canvas = document.querySelector('canvas')!;
canvas.width = 320;
canvas.height = 180;
const ctx = canvas.getContext('2d')!;
ctx.font = '18px system-ui';
const paragraph = layoutText('Motmot Text 👩‍💻 把文字排在画布上。Click to place the caret.', {
  measure: (s) => metrics(ctx, s).width,
  width: 280,
  lineHeight: 30,
});
function paint(index: number) {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  drawParagraph(ctx, paragraph, 20, 20);
  const caret = paragraph.caretAt(index);
  ctx.fillRect(20 + caret.x, 25 + caret.y, 2, 20);
}
paint(0);
canvas.onclick = (e) => {
  const x = (e.offsetX * canvas.width) / canvas.clientWidth;
  const y = (e.offsetY * canvas.height) / canvas.clientHeight;
  paint(paragraph.hitTest(x - 20, y - 20));
};
