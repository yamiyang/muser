import type { Fill, Label, Paint, Sprite } from './sprites';

// A logical leaf in a disjoint composition. Positions are in backing pixels.
// Records belong to the component, images to the renderer. No View, event
// bus, backing store or second state tree is needed per logical leaf.
export interface Picture {
  order: number;
  x: number;
  y: number;
  fill: Fill;
  label?: Label;
  sprite?: Sprite;
  picture?: Paint;
  placement?: PictureGroup;
  prepare(): boolean;
  published(): void;
}

export interface PictureGroup {
  request(item: Picture): Promise<void> | undefined;
}

type Arg = string | number;
// Only cache exact, accepted syntax, never browser-dependent font metrics or pixels.
const colors = new Set<string>();
let recentFont: string | undefined;
function hex(value: Arg): value is string {
  if (typeof value !== 'string') return false;
  if (colors.has(value)) return true;
  if (!/^#(?:[a-f0-9]{3}|[a-f0-9]{6})$/i.test(value)) return false;
  if (colors.size < 32) colors.add(value);
  return true;
}
function corner(a: Arg[], i: number, x1: number, y1: number, x2: number, y2: number, r: number) {
  return (
    a[i] === 'arcTo' &&
    a[i + 1] === x1 &&
    a[i + 2] === y1 &&
    a[i + 3] === x2 &&
    a[i + 4] === y2 &&
    a[i + 5] === r
  );
}

// Invert the same closed path produced by roundPath. Each coordinate,
// direction, radius and corner must match. A nearly identical drawing is
// still a different drawing and falls back to Canvas.
function rounded(a: Arg[], i: number, w: number, h: number) {
  const r = a[i + 1];
  if (typeof r !== 'number' || r <= 0 || 2 * r > Math.min(w, h) || a[i + 2] !== 0) return;
  if (
    corner(a, i + 3, w, 0, w, h, r) &&
    corner(a, i + 9, w, h, 0, h, r) &&
    corner(a, i + 15, 0, h, 0, 0, r) &&
    corner(a, i + 21, 0, 0, w, 0, r) &&
    a[i + 27] === 'closePath' &&
    a[i + 28] === 'fill'
  )
    return r;
}

// Lower a recorded Canvas stream to the same Fill and Label understood by
// Brush, the sprite atlas and the WebGL command compositor. Retain the full
// stream for later context reads. Never invoke the component to probe it.
export function lowerPicture(item: Picture, a: Arg[], w: number, h: number, scale: number) {
  if (!a.length || a.length > 72 || w * h * scale * scale > 16384) return false;
  let color = '#000000',
    font: string | undefined;
  let align: CanvasTextAlign = 'start',
    baseline: CanvasTextBaseline = 'alphabetic';
  let background: string | undefined;
  let radius: number | null = null;
  let label: Label | undefined;
  for (let i = 0; i < a.length; ) {
    const op = a[i++];
    const value = a[i];
    switch (op) {
      case 'fillStyle':
        if (!hex(value)) return false;
        color = value;
        i++;
        break;
      case 'font':
        if (
          font ||
          typeof value !== 'string' ||
          value.length > 256 ||
          (value !== recentFont &&
            !/^(?:(?:normal|italic|bold|[1-9]00) )?\d+(?:\.\d+)?px (?:monospace|sans-serif|serif|system-ui)$/i.test(
              value
            ))
        )
          return false;
        font = recentFont = value;
        i++;
        break;
      case 'textAlign':
        if (
          value !== 'start' &&
          value !== 'end' &&
          value !== 'left' &&
          value !== 'right' &&
          value !== 'center'
        )
          return false;
        align = value;
        i++;
        break;
      case 'textBaseline':
        if (
          value !== 'alphabetic' &&
          value !== 'middle' &&
          value !== 'top' &&
          value !== 'bottom' &&
          value !== 'hanging' &&
          value !== 'ideographic'
        )
          return false;
        baseline = value;
        i++;
        break;
      case 'beginPath':
        break;
      case 'moveTo': {
        if (background) return false;
        const r = rounded(a, i - 1, w, h);
        if (!r) return false;
        radius = r * scale;
        if (radius / scale !== r) return false;
        background = color;
        i += 28;
        break;
      }
      case 'rect':
      case 'fillRect':
        if (background || a[i++] !== 0 || a[i++] !== 0 || a[i++] !== w || a[i++] !== h) return false;
        if (op === 'rect') {
          if (a[i] === 'closePath') i++;
          if (a[i++] !== 'fill') return false;
        }
        background = color;
        break;
      case 'fillText': {
        if (i + 3 !== a.length || typeof value !== 'string' || value.length > 128) return false;
        const x = a[i + 1],
          y = a[i + 2];
        if (typeof x !== 'number' || typeof y !== 'number') return false;
        label = {
          value,
          x,
          y,
          color,
          font: font ?? '10px sans-serif',
          align,
          baseline,
        };
        i += 3;
        break;
      }
      default:
        return false;
    }
  }
  if (!background && !label) return false;
  item.fill = {
    width: w * scale,
    height: h * scale,
    color: background ?? '#00000000',
    radius,
  };
  if (scale !== 1) {
    if ((w * scale) / scale !== w || (h * scale) / scale !== h) return false;
    item.fill.scale = scale;
  }
  item.label = label;
  return true;
}
