import { graphemes, brushMeasure, brushLabel, type TextLine } from 'motmot-text';
import type { Brush } from 'motmot/core';
import { text, type Node } from './nodes';
import { normalize, type Props } from './primitives';
import type { Branch } from './tree';

export interface Inline {
  text: string;
  bold?: boolean;
  italic?: boolean;
  strike?: boolean;
  code?: boolean;
  color?: string;
  backgroundColor?: string;
  onClick?: () => void;
}
export function RichText({
  runs,
  selectable = true,
  ...props
}: Props & { runs: readonly Inline[]; selectable?: boolean }): Node {
  return text(runs.map((r) => r.text).join(''), { ...normalize(props), selectable, runs });
}
interface Part {
  run: Inline;
  index: number;
  start: number;
  end: number;
  font: string;
  x: number;
  width: number;
  y: number;
}
export function richLayout(
  value: string,
  runs: readonly Inline[],
  font: string,
  brush: Brush,
  ratio: number,
  limit: number,
  lineHeight: number
) {
  const lines: TextLine[] = [],
    parts: Part[] = [];
  let width = 0,
    start = 0,
    offset = 0,
    x = 0,
    y = 0;
  let stops = [0],
    positions = [0];
  function end() {
    const a = start,
      b = offset,
      indices = stops,
      xs = positions;
    lines.push({
      text: value.slice(a, b),
      start: a,
      end: b,
      width: x,
      y,
      xAt(at) {
        let i = indices.length - 1;
        while (i && indices[i] > at) i--;
        return xs[i];
      },
      indexAt(px) {
        for (let i = 1; i < xs.length; i++) if (px < (xs[i - 1] + xs[i]) / 2) return indices[i - 1];
        return b;
      },
    });
    width = Math.max(width, x);
    y += lineHeight;
    x = 0;
  }
  function begin() {
    start = offset;
    stops = [offset];
    positions = [0];
  }
  let index = 0,
    boundary = runs[0]?.text.length ?? 0;
  const typefaces = runs.map((run) => {
    let face = run.bold
      ? font.replace(/^(?:italic )?\S+ /, font.startsWith('italic ') ? 'italic 700 ' : '700 ')
      : font;
    if (run.italic && !face.startsWith('italic ')) face = 'italic ' + face;
    if (run.code) face = face.replace(/pr .+$/, 'pr monospace');
    return { face, measure: brushMeasure(brush, ratio, face) };
  });
  let part: Part | undefined;
  // Segment the concatenated text. A style boundary inside an emoji or accent
  // cannot create an extra caret stop or a line break.
  for (const glyph of graphemes(value)) {
    while (offset >= boundary && index + 1 < runs.length) boundary += runs[++index].text.length;
    if (/^[\r\n]/.test(glyph)) {
      end();
      offset += glyph.length;
      begin();
      part = undefined;
      continue;
    }
    const { face, measure } = typefaces[index];
    if (part?.index !== index) part = undefined;
    const past = offset + glyph.length;
    let advance = measure(value.slice(part?.start ?? offset, past));
    if (offset > start && (part?.x ?? x) + advance > limit) {
      end();
      begin();
      part = undefined;
      advance = measure(glyph);
    }
    if (!part) {
      part = { run: runs[index], index, start: offset, end: past, font: face, x, y, width: 0 };
      parts.push(part);
    }
    part.end = offset = past;
    part.width = advance;
    x = part.x + advance;
    stops.push(offset);
    positions.push(x);
  }
  end();
  const rowAt = (top: number) => Math.max(0, Math.min(lines.length - 1, Math.floor(top / lineHeight)));
  return {
    lines,
    width,
    height: y,
    lineHeight,
    parts,
    rowAt,
    hitTest(px: number, py: number) {
      return lines[rowAt(py)].indexAt(px);
    },
    caretAt(at: number, preferred?: number) {
      let row = lines.length - 1;
      if (preferred !== undefined && lines[preferred]?.end === at) row = preferred;
      else while (row && lines[row].start > at) row--;
      return { row, x: lines[row].xAt(at), y: lines[row].y };
    },
  };
}
export function drawRich(b: Brush, pr: number, n: Branch, x: number, y: number) {
  const label = n.label!,
    range = n.range;
  for (const p of label.rich!.parts) {
    const { run, index, width } = p,
      px = x + p.x,
      py = y + p.y,
      h = label.lineHeight;
    if (py + h <= 0 || py >= b.ctx.canvas.height / pr) continue;
    const hot = n.live.linkHover === index || n.live.linkFocus === index;
    const bg = hot ? '#dbeafe' : run.backgroundColor ?? (run.code ? '#eef2f6' : undefined);
    if (bg) b.rect([px, py, width, h], { fillStyle: bg });
    if (range && range[0] < p.end && range[1] > p.start) {
      const line = label.box.lines[label.box.rowAt(p.y)];
      const left = line.xAt(Math.max(range[0], p.start)),
        right = line.xAt(Math.min(range[1], p.end));
      b.rect([x + label.offset(line.width) + left, py, right - left, h], {
        fillStyle: 'rgba(51,99,255,0.24)',
      });
    }
    const fillStyle = run.color ?? (run.onClick ? '#2563eb' : n.style.color ?? '#152136');
    brushLabel(b, pr, label.value.slice(p.start, p.end), [px, py + h / 2], {
      font: p.font,
      fillStyle,
      textAlign: 'left',
      textBaseline: 'middle',
    });
    if (run.strike || n.style.textDecoration === 'line-through')
      b.rect([px, py + h / 2, width, 1 / pr], { fillStyle });
    if (run.onClick || n.style.textDecoration === 'underline')
      b.rect([px, py + h - 2, width, 1 / pr], { fillStyle });
  }
}
