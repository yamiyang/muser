// Glyph samples are precomposited on their real opaque fill. A single
// coverage mask would round differently on software and accelerated Canvas.
import type { Fill, Label, Sprite } from './sprites';

export interface Glyph {
  image: Sprite;
  left: number;
  right: number;
}

type Tile = Sprite['context'];
type Store = (
  source: Tile,
  left: number,
  top: number,
  pixels: number,
  width: number,
  label: Label
) => Sprite | undefined;
interface Cell {
  x: number;
  left: number;
  right: number;
  samples: Map<string, Glyph>;
}
interface Layout {
  width: number;
  step: number;
  cells: Cell[];
  digits?: boolean;
}

// Keep the origin, font and alignment fixed. An integer-looking advance may
// in fact be fractional, and two columns may need different raster phases.
export function acceptsGlyphs(label: Label) {
  return (
    label.value.length >= 2 &&
    label.value.length <= 32 &&
    /^[0-9a-zA-Z.:+/_-]+$/.test(label.value) &&
    /^(?:(?:normal|[1-9]00) )?\d+(?:\.\d+)?px monospace$/i.test(label.font)
  );
}

export function glyphsReady(glyphs: readonly Glyph[], checkContext: boolean) {
  let context: Tile | undefined;
  for (const glyph of glyphs) {
    const image = glyph.image;
    if (!image.revision) return false;
    if (checkContext && image.context !== context) {
      context = image.context;
      if (context.isContextLost?.()) return false;
    }
  }
  return true;
}

function layout(tile: Tile, label: Label, w: number, safe: number): Layout | undefined {
  const n = label.value.length;
  const width = tile.measureText(label.value).width;
  const step = width / n;
  if (!Number.isFinite(step) || step < 1 || width > w) return;
  const align = label.align;
  const origin =
    label.x - (align === 'center' ? width / 2 : align === 'right' || align === 'end' ? width : 0);
  const cells: Cell[] = [];
  for (let i = 0; i < n; i++) {
    const x = origin + step * i;
    const left = i === 0 ? Math.floor(x) : Math.round(x);
    const end = origin + step * (i + 1);
    const right = i === n - 1 ? Math.ceil(end) : Math.round(end);
    if (left < safe || right > w - safe || left >= right) return;
    cells.push({ x, left, right, samples: new Map() });
  }
  return { width, step, cells };
}

export class GlyphAtlas {
  private layouts = new Map<string, Layout>();
  private entries = 0;
  private words = 0;

  clear() {
    this.layouts.clear();
    this.entries = this.words = 0;
  }

  // Exercise all ten digits at every distinct subpixel origin together. The
  // first column contains the full run. Each other column contains just
  // one glyph on the same background, with no clipping at cell boundaries.
  // A single readback proves both matching pixels and absence of overhang.
  // Integer font bounds alone are too conservative at fractional origins.
  private validate(tile: Tile, box: Fill, label: Label, line: Layout, digits: boolean, store: Store) {
    const { width: w, height: h } = box;
    const { cells, step } = line;
    // Avoid an unbounded stream of readbacks for one-off text.
    if (!digits && this.words++ >= 8) return false;
    const rows = digits ? 10 : 1;
    if (this.entries + rows * cells.length > 1024) return false;
    // One extra column of background is the exact premultiplied reference.
    const stride = (cells.length + 1) * w + 1;
    if (stride > 8192 || stride * h * rows > 2 ** 21) return false;
    const canvas = new OffscreenCanvas(stride, h * rows);
    const c = canvas.getContext('2d') as Tile | null;
    if (!c || c.isContextLost?.()) return false;
    c.fillStyle = box.color;
    c.fillRect(0, 0, stride, h * rows);
    c.font = label.font;
    c.textAlign = 'left';
    c.textBaseline = label.baseline;
    c.fillStyle = label.color;
    const additions: [Cell, string, number, number][] = [];
    for (let row = 0; row < rows; row++) {
      let text = label.value;
      if (digits) {
        text = '';
        for (let i = 0; i < cells.length; i++) text += (row + i) % 10;
      }
      tile.textAlign = label.align;
      if (tile.measureText(text).width !== line.width) return false;
      tile.fillStyle = box.color;
      tile.fillRect(0, 0, w, h);
      tile.fillStyle = label.color;
      tile.fillText(text, label.x, label.y);
      c.drawImage(tile.canvas, 0, row * h);
      tile.textAlign = 'left';
      for (let i = 0; i < cells.length; i++) {
        const char = text[i];
        const cell = cells[i];
        const { x, left, right } = cell;
        const glyph = cell.samples.get(char);
        const offset = (i + 1) * w;
        if (!glyph?.image.revision) {
          if (tile.measureText(char).width !== step) return false;
          c.save();
          c.beginPath();
          c.rect(offset, row * h, w, h);
          c.clip();
          c.fillText(char, offset + x, row * h + label.y);
          c.restore();
          additions.push([cell, char, row, offset]);
          continue;
        }
        const image = glyph.image;
        const region = image.region!;
        c.drawImage(
          image.canvas,
          region.x,
          region.y,
          right - left,
          h,
          offset + left,
          row * h,
          right - left,
          h
        );
      }
    }
    const bytes = c.getImageData(0, 0, stride, rows * h).data;
    if (c.isContextLost?.() || tile.isContextLost?.()) return false;
    const pixels = new Uint32Array(bytes.buffer, bytes.byteOffset, bytes.length / 4);
    for (let row = 0; row < pixels.length; row += stride) {
      const background = pixels[row + stride - 1];
      for (let x = 0; x < w; x++) {
        const full = pixels[row + x];
        let covered = false;
        for (let i = 0; i < cells.length; i++) {
          const inside = x >= cells[i].left && x < cells[i].right;
          const sample = pixels[row + (i + 1) * w + x];
          if (sample !== (inside ? full : background)) return false;
          covered ||= inside;
        }
        if (!covered && full !== background) return false;
      }
    }
    for (const [cell, char, row, offset] of additions) {
      const { left, right, x } = cell;
      const image = store(c, offset + left, row * h, right - left, step, {
        ...label,
        value: char,
        align: 'left',
        x,
      });
      if (!image) return false;
      this.entries++;
      cell.samples.set(char, { left, right, image });
    }
    return true;
  }

  get(tile: Tile, box: Fill, label: Label, opaque: boolean, safe: number, store: Store) {
    const { width: w, height: h } = box;
    const { value, font, color, x, y, align, baseline } = label;
    const key =
      `${w},${h},${safe},${opaque},${box.color},${color},${x},${y},${align},${baseline},` +
      `${label.epoch ?? 0},${value.length},${font}`;
    let line = this.layouts.get(key);
    const digits = /^\d+$/.test(value);
    if (digits && line?.digits === false) return;
    tile.save();
    try {
      tile.font = font;
      tile.textAlign = align;
      tile.textBaseline = baseline;
      if (!line) {
        if (this.layouts.size >= 64) return;
        line = layout(tile, label, w, safe);
        if (!line) return;
        this.layouts.set(key, line);
      } else if (tile.measureText(value).width !== line.width) return;
      if (digits) {
        // A page restoration leaves old samples invalid even if the new
        // page has the same dimensions. Recheck the layout before reuse.
        if (line.digits && line.cells.some((cell, i) => !cell.samples.get(value[i])?.image.revision))
          line.digits = undefined;
        if (line.digits === undefined) line.digits = this.validate(tile, box, label, line, true, store);
        if (!line.digits) return;
      } else {
        // Non-digit runs can form ligatures. Check every unseen sequence
        // and let the ordinary full-run painter handle uncertain shaping.
        if (!this.validate(tile, box, label, line, false, store)) return;
      }
      const glyphs = line.cells.map((cell, i) => cell.samples.get(value[i])!);
      if (!glyphsReady(glyphs, true)) return;
      return { glyphs, width: line.width, left: glyphs[0].left, right: glyphs[glyphs.length - 1].right };
    } finally {
      tile.restore();
    }
  }
}
