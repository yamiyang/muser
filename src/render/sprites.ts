// Only share complete, position-independent drawings. Never memoize the
// painter itself: it can read reactive inputs and perform other work.
export interface Fill {
  width: number;
  height: number;
  color: string;
  radius: number | null;
}
export interface Label {
  value: string;
  x: number;
  y: number;
  font: string;
  color: string;
  align: CanvasTextAlign;
  baseline: CanvasTextBaseline;
  epoch?: number;
}
type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
export function roundPath(c: Context, a: number, b: number, w: number, h: number, r: number) {
  c.moveTo(a + r, b);
  c.arcTo(a + w, b, a + w, b + h, r);
  c.arcTo(a + w, b + h, a, b + h, r);
  c.arcTo(a, b + h, a, b, r);
  c.arcTo(a, b, a + w, b, r);
}
export function fillBox(ctx: Context, box: Fill) {
  ctx.fillStyle = box.color;
  if (box.radius === null) ctx.fillRect(0, 0, box.width, box.height);
  else {
    ctx.beginPath();
    roundPath(ctx, 0, 0, box.width, box.height, box.radius);
    ctx.closePath();
    ctx.fill();
  }
}
export function drawLabel(ctx: Context, label: Label) {
  ctx.font = label.font;
  ctx.fillStyle = label.color;
  ctx.textAlign = label.align;
  ctx.textBaseline = label.baseline;
  if (label.value) ctx.fillText(label.value, label.x, label.y);
  return ctx.measureText(label.value).width;
}
// A page is append-only. Live leaves retain just the pages they still use.
// Rasterize at (0, 0) before packing. Even integral translations can change
// the antialiasing of arcs on CPU-backed 2D canvases.
interface Sheet {
  canvas: OffscreenCanvas;
  context: Sprite['context'];
  tile?: Sprite['context'];
  revision: number;
  x: number;
  y: number;
  row: number;
}
interface Region {
  sheet: Sheet;
  x: number;
  y: number;
  width: number;
  height: number;
}

export function ready(image: Sprite) {
  return image.revision > 0 && !image.context.isContextLost?.();
}

export function copySprite(ctx: CanvasRenderingContext2D, sprite: Sprite, x: number, y: number) {
  const r = sprite.region;
  if (r) ctx.drawImage(sprite.canvas, r.x, r.y, r.width, r.height, x, y, r.width, r.height);
  else ctx.drawImage(sprite.canvas, x, y);
}

export interface Sprite {
  region?: Region;
  revision: number;
  label: Label;
  canvas: OffscreenCanvas;
  context: OffscreenCanvasRenderingContext2D & { isContextLost?(): boolean };
  width: number;
}
const fonts =
  typeof document === 'undefined' ? (globalThis as { fonts?: FontFaceSet }).fonts : document.fonts;
// Older TypeScript DOM definitions omit the iterable FontFaceSet members.
function faceList() {
  const set = fonts as (FontFaceSet & Iterable<FontFace>) | undefined;
  return set?.[Symbol.iterator] ? Array.from(set) : [];
}
let fontVersion = 0;
fonts?.addEventListener('loadingdone', () => fontVersion++);
fonts?.addEventListener('loadingerror', () => fontVersion++);

export class Sprites {
  private items = new Map<string, Sprite>();
  // Repeated paints often change only the string, not the shape, colors or
  // font. One hot style per background avoids rebuilding long keys on hits.
  private hot = new Map<string, { box: Fill; label: Label; opaque: boolean; runs: Map<string, Sprite> }>();
  private page?: Sheet;
  private opaquePage?: Sheet;
  private pages = 0;
  private pack: boolean;
  constructor(private compact = false) {
    this.pack = compact;
  }

  // Pack only whole unscaled bitmaps. Multiple glyphs/sprites can then
  // reach the GPU in a single upload without changing the text rasterizer.
  private reserve(width: number, height: number, opaque: boolean): Region | undefined {
    if (!this.pack || this.items.size < 8 || width > 256 || height > 256) return;
    let sheet = opaque ? this.opaquePage : this.page;
    if (sheet && width > sheet.canvas.width) sheet = undefined;
    if (sheet && sheet.x + width > sheet.canvas.width) {
      sheet.x = 0;
      sheet.y += sheet.row;
      sheet.row = 0;
    }
    if (!sheet || sheet.y + height > sheet.canvas.height) {
      // Mounts and isolated edits interleave writes and reads. Small pages bound the cost
      // of copying a still-referenced backing store on software canvases.
      if (this.pages >= (this.compact ? 24 : 12)) return;
      const canvas = this.compact
        ? new OffscreenCanvas(Math.max(128, width), Math.max(96, height))
        : new OffscreenCanvas(512, 256);
      const context = canvas.getContext('2d', { alpha: !opaque }) as Sprite['context'] | null;
      if (!context || !context.canvas || !context.drawImage || context.isContextLost?.()) return;
      sheet = { canvas, context, revision: 0, x: 0, y: 0, row: 0 };
      if (opaque) this.opaquePage = sheet;
      else this.page = sheet;
      this.pages++;
    }
    const region = { sheet, x: sheet.x, y: sheet.y, width, height };
    sheet.x += width;
    sheet.row = Math.max(sheet.row, height);
    return region;
  }
  private clear() {
    this.items.clear();
    this.hot.clear();
    this.page = this.opaquePage = undefined;
    this.pages = 0;
    this.seen.clear();
    this.area = 0;
  }
  private version = fontVersion;
  private faces = faceList();
  private area = 0;
  private seen = new Set<string>();
  private hits = 0;
  private attempts = 0;
  private pause = 0;

  beginBatch(dense = false) {
    // When switching to larger pages for dense updates, discard the
    // lookup table so hundreds of old tiles cannot trigger individual uploads.
    // Views still hold the last successfully published pixels.
    if (dense && (!this.pack || this.compact)) {
      this.compact = false;
      this.clear();
      this.pack = true;
      this.attempts = this.hits = this.pause = 0;
    }
    const faces = faceList();
    if (
      this.version !== fontVersion ||
      this.faces.length !== faces.length ||
      this.faces.some((f, i) => f !== faces[i])
    ) {
      this.faces = faces;
      this.clear();
      this.attempts = this.hits = this.pause = 0;
      this.version = fontVersion;
    }
    if (fonts?.status === 'loading') return;
    if (this.pause > 0) {
      this.pause--;
      return;
    }
    if (this.attempts >= 1024) {
      // A stream of unique labels should only pay for occasional sampling.
      const cold = this.hits * 32 < this.attempts;
      this.attempts = this.hits = 0;
      if (cold) {
        this.clear();
        this.pause = 7;
        return;
      }
    }
    return this;
  }

  get(box: Fill, label: Label, unbacked = false, opaque = false) {
    this.attempts++;
    const { width: w, height: h } = box;
    let style = this.hot.get(box.color);
    if (style) {
      const b = style.box,
        l = style.label;
      if (
        opaque === style.opaque &&
        w === b.width &&
        h === b.height &&
        box.radius === b.radius &&
        label.x === l.x &&
        label.y === l.y &&
        label.color === l.color &&
        label.align === l.align &&
        label.baseline === l.baseline &&
        label.epoch === l.epoch &&
        label.font === l.font
      ) {
        const cached = style.runs.get(label.value);
        if (cached && ready(cached)) {
          this.hits++;
          return cached;
        }
      } else style = undefined;
    }
    // Colors have fixed syntax. Prefix the arbitrary font string by its
    // length so neither a font name nor a label can collide at the boundary.
    const key =
      `${opaque ? 1 : 0},${w},${h},${box.radius},${box.color},${label.x},${label.y},${label.color},` +
      `${label.align},${label.baseline},${label.epoch ?? 0},${label.font.length}:${label.font}${label.value}`;
    const found = this.items.get(key);
    if (found && ready(found)) {
      this.hits++;
      return found;
    }
    if (found) {
      this.items.delete(key);
      this.hot.delete(box.color);
      style = undefined;
      this.area -= w * h;
    }
    // A new leaf needs a surface either way. Share the first one directly.
    // Existing private surfaces only admit repeat sightings.
    if (!unbacked && !this.seen.has(key)) {
      if (this.seen.size >= 1024) this.seen.clear();
      this.seen.add(key);
      return;
    }
    if (this.items.size >= 1024 || this.area + w * h > 1024 * 1024) return;
    // Allocation is optional. An exhausted or unavailable backend should
    // still draw the label onto its original surface.
    let canvas: OffscreenCanvas;
    let ctx: OffscreenCanvasRenderingContext2D | null;
    let region: Region | undefined;
    try {
      region = this.reserve(w, h, opaque);
      canvas = region?.sheet.canvas ?? new OffscreenCanvas(w, h);
      ctx =
        region?.sheet.context ??
        (canvas.getContext('2d', { alpha: !opaque }) as OffscreenCanvasRenderingContext2D | null);
    } catch {
      return;
    }

    if (!ctx || (ctx as Sprite['context']).isContextLost?.()) return;
    // Read only the declared fields, including inherited and non-enumerable
    // properties. Do not evaluate an unrelated application getter.
    const { font, color, align, baseline, value, x, y, epoch } = label;
    const image: Sprite = {
      canvas,
      context: ctx,
      region,
      revision: 0,
      width: 0,
      label: { font, color, align, baseline, value, x, y, epoch },
    };
    const paint = () => {
      // A failed restoration must not expose a cleared region as a cache hit.
      const next = image.revision + 1;
      image.revision = 0;
      let c = image.context;
      if (region) {
        const sheet = region.sheet;
        let tile = sheet.tile;
        if (!tile || tile.isContextLost?.() || tile.canvas.width !== w || tile.canvas.height !== h) {
          try {
            const surface = new OffscreenCanvas(w, h);
            tile = surface.getContext('2d', { alpha: !opaque }) as Sprite['context'] | undefined;
          } catch {
            return false;
          }
          if (!tile || tile.isContextLost?.()) return false;
          sheet.tile = tile;
        } else tile.clearRect(0, 0, w, h);
        c = tile;
        c.save();
      }
      try {
        fillBox(c, box);
        image.width = drawLabel(c, image.label);
        if (c.isContextLost?.()) return false;
        if (region) {
          image.context.drawImage(c.canvas, region.x, region.y);
          region.sheet.revision++;
        }
        image.revision = next;
        return true;
      } finally {
        if (region) c.restore();
      }
    };
    if (!paint()) return;
    canvas.addEventListener?.('contextrestored', paint);
    if (!unbacked) this.hits++;
    this.items.set(key, image);
    if (!style && !this.hot.has(box.color)) {
      style = { box: { ...box }, label: image.label, opaque, runs: new Map() };
      this.hot.set(box.color, style);
    }
    style?.runs.set(value, image);
    this.area += w * h;
    return image;
  }
}
