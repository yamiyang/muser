import { acceptsGlyphs, GlyphAtlas, glyphsReady, type Glyph } from './glyphs';
export type { Glyph } from './glyphs';

// Only share complete, position-independent drawings. Never memoize the
// painter itself: it can read reactive inputs and perform other work.
export interface Fill {
  /** Preserve local Canvas units for scaled native drawings. Brush uses device units. */
  scale?: number;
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
  if (box.scale) {
    const { width, height, color, radius, scale } = box;
    ctx.save();
    try {
      ctx.scale(scale, scale);
      fillBox(ctx, {
        width: width / scale,
        height: height / scale,
        color,
        radius: radius === null ? null : radius / scale,
      });
    } finally {
      ctx.restore();
    }
    return;
  }
  ctx.fillStyle = box.color;
  if (box.radius === null) ctx.fillRect(0, 0, box.width, box.height);
  else {
    ctx.beginPath();
    roundPath(ctx, 0, 0, box.width, box.height, box.radius);
    ctx.closePath();
    ctx.fill();
  }
}
function hasInk(m: TextMetrics) {
  return (
    Number.isFinite(m.width) &&
    m.width > 0 &&
    Number.isFinite(m.actualBoundingBoxLeft) &&
    Number.isFinite(m.actualBoundingBoxRight) &&
    m.actualBoundingBoxLeft + m.actualBoundingBoxRight > 0
  );
}
export function drawLabel(ctx: Context, label: Label, image?: Sprite, scale?: number): number {
  if (scale) {
    // Changing the font size is not equivalent to scaling a text matrix.
    ctx.save();
    try {
      ctx.scale(scale, scale);
      return drawLabel(ctx, label) * scale;
    } finally {
      ctx.restore();
    }
  }
  ctx.font = label.font;
  ctx.fillStyle = label.color;
  ctx.textAlign = label.align;
  ctx.textBaseline = label.baseline;
  if (label.value) ctx.fillText(label.value, label.x, label.y);
  const metrics = ctx.measureText(label.value);
  if (image) {
    image.left = image.right = undefined;
    if (hasInk(metrics)) {
      image.left = Math.floor(label.x - metrics.actualBoundingBoxLeft) - 2;
      image.right = Math.ceil(label.x + metrics.actualBoundingBoxRight) + 2;
    }
  }
  return metrics.width;
}
// A page is append-only. Live leaves retain just the pages they still use.
// Rasterize at (0, 0) before packing. Even integral translations can change
// the antialiasing of arcs on CPU-backed 2D canvases.
interface Sheet {
  canvas: OffscreenCanvas;
  context: Sprite['context'];
  text?: Label;
  customFont?: boolean;
  mounted?: Recovery[];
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
  left?: number;
  right?: number;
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

interface RunStyle<T> {
  box: Fill;
  label: Label;
  opaque: boolean;
  runs: Map<string, T>;
}

// Sprite and draw-command caches share the font invalidation, packing and
// admission policies. The values have different validity checks after loss.
abstract class Pictures<T extends { label: Label }> {
  protected declare mounting?: boolean;
  private items = new Map<string, T>();
  private styleOnlyCount = 0;
  // Repeated paints often change only the string, not the shape, colors or
  // font. One hot style per background avoids rebuilding long keys on hits.
  private hot = new Map<string, RunStyle<T>>();
  private page?: Sheet;
  private opaquePage?: Sheet;
  private pages = 0;
  private pack: boolean;
  constructor(private compact = false) {
    this.pack = compact;
  }

  // Pack only whole unscaled bitmaps. Multiple glyphs/sprites can then
  // reach the GPU in a single upload without changing the text rasterizer.
  protected reserve(width: number, height: number, opaque: boolean, eager = false): Region | undefined {
    if ((!eager && (!this.pack || this.items.size + this.styleOnlyCount < 8)) || width > 256 || height > 256)
      return;
    let sheet = opaque ? this.opaquePage : this.page;
    if (sheet && (width > sheet.canvas.width || sheet.context.isContextLost?.())) sheet = undefined;
    if (sheet && sheet.x + width > sheet.canvas.width) {
      sheet.x = 0;
      sheet.y += sheet.row;
      sheet.row = 0;
    }
    if (!sheet || sheet.y + height > sheet.canvas.height) {
      // Mounts and isolated edits interleave writes and reads. Small pages bound the cost
      // of copying a still-referenced backing store on software canvases.
      if (this.pages >= (this.compact ? 24 : 12)) return;
      // A root may contain just one label. Start with a small page. For
      // incremental insertions, keep isolated labels at their exact size.
      const small = this.compact || (eager && this.mounting && !this.pages);
      const canvas = small
        ? new OffscreenCanvas(Math.max(128, width), Math.max(96, height))
        : new OffscreenCanvas(512, 256);
      const context = canvas.getContext('2d', { alpha: !opaque }) as Sprite['context'] | null;
      if (!context || !context.canvas || !context.drawImage || context.isContextLost?.()) return;
      sheet = { canvas, context, revision: 0, x: 0, y: 0, row: 0 };
      if (this.mounting) watchMount(sheet);
      if (opaque) this.opaquePage = sheet;
      else this.page = sheet;
      this.pages++;
    }
    const region = { sheet, x: sheet.x, y: sheet.y, width, height };
    sheet.x += width;
    sheet.row = Math.max(sheet.row, height);
    return region;
  }
  protected clear() {
    this.items.clear();
    this.styleOnlyCount = 0;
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
  protected hits = 0;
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

  // Keep a bounded logical-pixel budget on high-density screens too.
  private capacity(box: Fill) {
    return box.scale ? Math.min(4, Math.max(1, box.scale * box.scale)) * 1024 * 1024 : 1024 * 1024;
  }

  protected recycleIndex() {
    return false;
  }
  protected abstract valid(image: T): boolean;
  protected abstract create(box: Fill, label: Label, opaque: boolean): T | undefined;

  protected find(box: Fill, label: Label, unbacked: boolean, opaque: boolean, lookupOnly = false) {
    if (!lookupOnly) this.attempts++;
    const { width: w, height: h } = box;
    let style = this.hot.get(box.color);
    let cached: T | undefined;
    if (style) {
      const b = style.box,
        l = style.label;
      if (
        opaque === style.opaque &&
        w === b.width &&
        h === b.height &&
        box.radius === b.radius &&
        box.scale === b.scale &&
        label.x === l.x &&
        label.y === l.y &&
        label.color === l.color &&
        label.align === l.align &&
        label.baseline === l.baseline &&
        (label.epoch ?? 0) === (l.epoch ?? 0) &&
        label.font === l.font
      ) {
        cached = style.runs.get(label.value);
        if (cached && this.valid(cached)) {
          if (!lookupOnly) this.hits++;
          return cached;
        }
      } else return lookupOnly ? undefined : this.findFull(box, label, unbacked, opaque);
    }
    if (lookupOnly) return;
    if (!this.mounting || !unbacked) return this.findFull(box, label, unbacked, opaque, style);
    // A mount index lasts one traversal. For the first style per color,
    // style + value already identifies the drawing, even on the first miss.
    if (!cached && (this.items.size + this.styleOnlyCount >= 1024 || this.area + w * h > this.capacity(box)))
      return;
    const { font, color, align, baseline, value, x, y, epoch } = label;
    const image = this.create(box, { font, color, align, baseline, value, x, y, epoch }, opaque);
    if (!image) return;
    if (!style) {
      style = { box: { ...box }, label: image.label, opaque, runs: new Map() };
      this.hot.set(box.color, style);
    }
    style.runs.set(value, image);
    if (!cached) {
      this.styleOnlyCount++;
      this.area += w * h;
    }
    return image;
  }

  private findFull(box: Fill, label: Label, unbacked: boolean, opaque: boolean, style?: RunStyle<T>) {
    const { width: w, height: h } = box;
    // Colors have fixed syntax. Prefix the arbitrary font string by its
    // length so neither a font name nor a label can collide at the boundary.
    const key =
      `${opaque ? 1 : 0},${w},${h},${box.scale ?? 1},${box.radius},${box.color},${label.x},${label.y},${
        label.color
      },` +
      `${label.align},${label.baseline},${label.epoch ?? 0},${label.font.length}:${label.font}${label.value}`;
    const found = this.items.get(key);
    if (found && this.valid(found)) {
      this.hits++;
      return found;
    }
    if (found) {
      this.items.delete(key);
      // A lost secondary style must not evict a valid mount-only run
      // with the same background (e.g. on the other alpha page).
      if (style?.runs.get(label.value) === found) style.runs.delete(label.value);
      this.area -= w * h;
    }
    // A new leaf needs a surface either way. Share the first one directly.
    // Existing private surfaces only admit repeat sightings.
    if (!unbacked && !this.seen.has(key)) {
      if (this.seen.size >= 1024) this.seen.clear();
      this.seen.add(key);
      return;
    }
    if (this.items.size + this.styleOnlyCount >= 1024 || this.area + w * h > this.capacity(box)) {
      if (w * h > 1024 * 1024 || !this.recycleIndex()) return;
      this.items.clear();
      this.hot.clear();
      this.area = 0;
      style = undefined;
    }
    // Read only the declared fields, including inherited and non-enumerable
    // properties. Do not evaluate an unrelated application getter.
    const { font, color, align, baseline, value, x, y, epoch } = label;
    const image = this.create(box, { font, color, align, baseline, value, x, y, epoch }, opaque);
    if (!image) return;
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

function sameTypography(a: Label, b: Label) {
  return a.font === b.font && a.align === b.align && a.baseline === b.baseline && a.epoch === b.epoch;
}

export class Sprites extends Pictures<Sprite> {
  // Only the short-lived mount index retains these scratch canvases.
  // Published sprites and their restore handlers never capture the index.
  private declare backgrounds?: Map<string, Sprite['context']>;
  private declare firstFrame?: boolean;
  private declare measurements?: { text: Label; metrics: Map<string, TextMetrics> };
  static mount(firstFrame = false) {
    const pool = new Sprites();
    // Multiple layers depend on every shared page. Only enable this path
    // on contexts that can report loss. In particular WebKitGTK can round
    // clipped text differently in a translated atlas. Keep exact, local
    // bitmaps there and still share identical complete runs.
    if (
      typeof OffscreenCanvasRenderingContext2D === 'undefined' ||
      typeof (OffscreenCanvasRenderingContext2D.prototype as Sprite['context']).isContextLost !== 'function'
    )
      return pool.beginBatch();
    pool.mounting = true;
    pool.firstFrame = firstFrame;
    pool.backgrounds = new Map();
    return pool.beginBatch(true);
  }

  // Rewriting a scratch canvas after each copy makes the browser preserve
  // snapshots of it. Rasterize common backgrounds once at their local origin
  // so translated arcs never change the antialiasing of a rounded corner.
  private background(box: Fill, opaque: boolean) {
    const { width, height, radius, color } = box;
    const backgrounds = this.backgrounds!;
    const key = +opaque + ',' + width + ',' + height + ',' + radius + ',' + color;
    const hit = backgrounds.get(key);
    if (hit && !hit.isContextLost?.()) return hit;
    if (backgrounds.size >= 16 || width * height > 4096) return;
    let ctx: Sprite['context'] | null;
    try {
      ctx = new OffscreenCanvas(width, height).getContext('2d', { alpha: !opaque }) as
        | Sprite['context']
        | null;
    } catch {
      return;
    }
    if (!ctx) return;
    fillBox(ctx, box);
    if (ctx.isContextLost?.()) return;
    backgrounds.set(key, ctx);
    ctx.canvas.addEventListener?.('contextrestored', () => backgrounds.delete(key));
    return ctx;
  }

  private measure(ctx: Sprite['context'], label: Label) {
    // Reuse exact measurements across colors and pages in this synchronous
    // traversal only. Custom faces can change even between two painters.
    let sample = this.measurements;
    if (!sample || !sameTypography(sample.text, label)) {
      sample = this.measurements = { text: label, metrics: new Map() };
    }
    let m = sample.metrics.get(label.value);
    if (!m) {
      m = ctx.measureText(label.value);
      sample.metrics.set(label.value, m);
    }
    return m;
  }

  private mountLabel(image: Sprite, box: Fill, opaque: boolean) {
    const { context: ctx, region, label } = image;
    if (
      !region ||
      !label.value ||
      !Number.isInteger(label.x) ||
      !Number.isInteger(label.y) ||
      typeof ctx.clip !== 'function' ||
      typeof ctx.rect !== 'function'
    )
      return false;
    const bg = box.radius === null ? undefined : this.background(box, opaque);
    if (box.radius !== null && !bg) return false;
    // Preserve the defaults for invalid Canvas font/align assignments.
    // Keep one saved state across a run instead of re-parsing each label.
    const { sheet, x, y } = region;
    const last = sheet.text;
    const shared = (fonts as (FontFaceSet & { size?: number }) | undefined)?.size === 0;
    if (!shared || sheet.customFont || !last || !sameTypography(last, label)) {
      if (last) ctx.restore();
      ctx.save();
      ctx.font = label.font;
      ctx.textAlign = label.align;
      ctx.textBaseline = label.baseline;
      sheet.text = label;
      sheet.customFont = !shared;
    }
    const m = shared ? this.measure(ctx, label) : ctx.measureText(label.value);
    if (!shared) this.measurements = undefined;
    // A translated clip may round the ink on an edge differently (notably
    // high-DPI italics). Render those tiles at their local origin instead.
    if (
      !(
        label.x >= m.actualBoundingBoxLeft + 2 &&
        label.x + m.actualBoundingBoxRight + 2 <= box.width &&
        label.y >= m.actualBoundingBoxAscent + 2 &&
        label.y + m.actualBoundingBoxDescent + 2 <= box.height
      )
    ) {
      paintSprite({ image, box, opaque, generation: 0 }, bg);
      return true;
    }
    if (bg) ctx.drawImage(bg.canvas, x, y);
    else {
      ctx.fillStyle = box.color;
      ctx.fillRect(x, y, box.width, box.height);
    }
    ctx.fillStyle = label.color;
    ctx.save();
    try {
      // Metrics alone cannot protect neighbors from color glyphs or hinting.
      ctx.beginPath();
      ctx.rect(x, y, box.width, box.height);
      ctx.clip();
      ctx.fillText(label.value, x + label.x, y + label.y);
    } finally {
      ctx.restore();
    }
    image.width = m.width;
    if (!ctx.isContextLost?.() && !bg?.isContextLost?.()) {
      image.revision = 1;
      region.sheet.revision++;
    }
    return true;
  }

  get(box: Fill, label: Label, unbacked = false, opaque = false) {
    return this.find(box, label, unbacked, opaque);
  }
  // Borrow just the ink band of an existing, immutable packed run. Neither
  // re-rasterize text nor construct a new surface when switching backends.
  peek(box: Fill, label: Label, opaque: boolean) {
    return this.find(box, label, true, opaque, true);
  }
  protected valid(image: Sprite) {
    return ready(image);
  }
  protected create(box: Fill, label: Label, opaque: boolean) {
    const { width: w, height: h } = box;
    // Allocation is optional. An exhausted or unavailable backend should
    // still draw the label onto its original surface.
    let canvas: OffscreenCanvas;
    let ctx: OffscreenCanvasRenderingContext2D | null;
    let region: Region | undefined;
    try {
      region = this.reserve(w, h, opaque, this.firstFrame && !!label.value);
      canvas = region?.sheet.canvas ?? new OffscreenCanvas(w, h);
      ctx =
        region?.sheet.context ??
        (canvas.getContext('2d', { alpha: !opaque }) as OffscreenCanvasRenderingContext2D | null);
    } catch {
      return;
    }

    if (!ctx || (ctx as Sprite['context']).isContextLost?.()) return;
    const image: Sprite = {
      canvas,
      context: ctx,
      region,
      revision: 0,
      width: 0,
      label,
    };
    if (!box.scale && this.backgrounds && this.mountLabel(image, box, opaque) && !image.revision) return;
    const entry = { image, box, opaque, generation: image.revision };
    if (!image.revision && !paintSprite(entry)) return;
    if (region?.sheet.mounted) region.sheet.mounted.push(entry);
    else canvas.addEventListener?.('contextrestored', () => paintSprite(entry));
    return image;
  }
}

interface Recovery {
  image: Sprite;
  box: Fill;
  opaque: boolean;
  generation: number;
}

// One listener per page. Never retain the traversal index or scratch backgrounds.
function watchMount(sheet: Sheet) {
  const entries: Recovery[] = [];
  sheet.mounted = entries;
  sheet.canvas.addEventListener?.('contextrestored', () => {
    sheet.text = undefined;
    for (const entry of entries) entry.image.revision = 0;
    for (const entry of entries) {
      try {
        paintSprite(entry);
      } catch {
        // Keep this slot invalid so its owner replays the original drawing.
        // A failed allocation or copy must not strand the rest of the page.
      }
    }
  });
}

function paintSprite(entry: Recovery, background?: Sprite['context']) {
  const { image, box, opaque } = entry;
  const { region } = image;
  const { width: w, height: h } = box;
  // A failed restoration must not expose a cleared region as a cache hit.
  const next = ++entry.generation;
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
    if (background) c.drawImage(background.canvas, 0, 0);
    else fillBox(c, box);
    image.width = drawLabel(c, image.label, region && image, box.scale);
    if (c.isContextLost?.() || background?.isContextLost?.()) return false;
    if (region) {
      image.context.drawImage(c.canvas, region.x, region.y);
      if (image.context.isContextLost?.()) return false;
      region.sheet.revision++;
    }
    image.revision = next;
    return true;
  } finally {
    if (region) c.restore();
  }
}

/** Only definite, opaque sRGB colors are safe for the solid shader. */
export function rgb(color: string): number {
  if (typeof color !== 'string') return -1;
  if (color.length === 7 && /^#[a-f0-9]{6}$/i.test(color)) return parseInt(color.slice(1), 16);
  if (color.length !== 4 || !/^#[a-f0-9]{3}$/i.test(color)) return -1;
  const n = parseInt(color.slice(1), 16);
  return ((n & 0xf00) * 256 + (n & 0xf0) * 16 + (n & 0xf)) * 17;
}

export interface Paint {
  rgb: number;
  corners?: Sprite;
  strip?: Sprite;
  glyphs?: readonly Glyph[];
  // During warmup the text may still reside inside a complete sprite.
  // Invalidate that subrange after *any* re-rasterization of the source.
  borrowed?: number;
  /** A full-height run in the half-open backing-pixel interval [left, right). */
  left: number;
  right: number;
  /** The original Canvas text advance, independent of the cropped width. */
  width: number;
  label: Label;
}

export function readyPaint(paint: Paint) {
  return (
    (!paint.corners || ready(paint.corners)) &&
    (!paint.strip || ready(paint.strip)) &&
    (!paint.glyphs || glyphsReady(paint.glyphs, true)) &&
    (paint.borrowed === undefined || paint.strip?.revision === paint.borrowed)
  );
}

// Restore already committed ink even if a web font has changed since the
// paint. Corner templates contain the full blank tile, and text samples
// include their exact, opaque background where they replace that template.
export function copyPaint(ctx: CanvasRenderingContext2D, box: Fill, paint: Paint, x: number, y: number) {
  if (!readyPaint(paint)) return false;
  if (paint.borrowed !== undefined) {
    copySprite(ctx, paint.strip!, x, y);
    return true;
  }
  if (paint.corners) copySprite(ctx, paint.corners, x, y);
  else {
    const previous = ctx.fillStyle;
    ctx.fillStyle = box.color;
    ctx.fillRect(x, y, box.width, box.height);
    ctx.fillStyle = previous;
  }
  if (paint.strip) copySprite(ctx, paint.strip, x + paint.left, y);
  if (paint.glyphs) for (const glyph of paint.glyphs) copySprite(ctx, glyph.image, x + glyph.left, y);
  return true;
}

const noText: Label = {
  value: '',
  font: '10px sans-serif',
  color: '#000000',
  align: 'left',
  baseline: 'alphabetic',
  x: 0,
  y: 0,
};

// Canvas text compositing rounds differently across backends. Rasterize the
// whole run once on its real fill, at the original coordinates. A single
// alpha mask cannot reproduce overlapping glyphs or color fonts exactly.
export class Paints extends Pictures<Paint> {
  private templates = new Sprites();
  private glyphs = new GlyphAtlas();
  private recombined = false;
  protected clear() {
    super.clear();
    this.glyphs.clear();
    this.recombined = false;
  }

  // A stream of counters can exhaust the word index even when all character
  // samples fit on one page. Evict the mappings without losing the samples.
  protected recycleIndex() {
    return this.recombined;
  }
  private tile?: Sprite['context'];
  private opaqueTile?: Sprite['context'];

  private warm?: Sprites;
  beginBatch(dense = true, warm?: Sprites): this | undefined {
    this.warm = warm;
    if (super.beginBatch(dense) && this.templates.beginBatch(true)) return this;
  }

  get(box: Fill, label: Label, opaque: boolean): Paint | undefined {
    return this.find(box, label, true, opaque);
  }

  protected valid(image: Paint) {
    // Check the actual contexts together, after *all* painters have run.
    // Restores invalidate the corresponding entries in the meantime.
    return (
      image.corners?.revision !== 0 &&
      image.strip?.revision !== 0 &&
      (!image.glyphs || glyphsReady(image.glyphs, false)) &&
      (image.borrowed === undefined || image.strip?.revision === image.borrowed)
    );
  }

  protected create(box: Fill, label: Label, opaque: boolean): Paint | undefined {
    const { width: w, height: h } = box;
    const color = rgb(box.color);
    const radius = box.radius ?? 0;
    if (
      color < 0 ||
      !Number.isInteger(w) ||
      !Number.isInteger(h) ||
      w <= 0 ||
      h <= 0 ||
      !Number.isFinite(radius) ||
      radius < 0 ||
      // The shader reserves 255 for erase commands in its one-byte corner extent.
      Math.ceil(radius) + 1 >= 255 ||
      radius * 2 > Math.min(w, h)
    )
      return;
    const corners = radius ? this.templates.get(box, noText, true, opaque) : undefined;
    if (radius && !corners) return;
    if (!label.value) return { rgb: color, corners, left: 0, right: 0, width: 0, label };

    if (
      rgb(label.color) < 0 ||
      !Number.isFinite(label.x) ||
      !Number.isFinite(label.y) ||
      label.value.length > 128 ||
      label.font.length > 256 ||
      !/\dpx\s/.test(label.font) ||
      w > 256 ||
      h > 256
    )
      return;

    const safe = radius ? Math.ceil(radius) + 1 : 0;
    const previous = this.warm?.peek(box, label, opaque);
    const candidate = acceptsGlyphs(label);
    if (!candidate && previous?.region) {
      const borrowed = this.borrow(previous, label, w, safe, color, corners);
      if (borrowed) return borrowed;
    }
    try {
      let tile = opaque ? this.opaqueTile : this.tile;
      if (!tile || tile.canvas.width !== w || tile.canvas.height !== h || tile.isContextLost?.()) {
        const canvas = new OffscreenCanvas(w, h);
        tile = canvas.getContext('2d', { alpha: !opaque }) as Sprite['context'] | undefined;
        if (!tile || tile.isContextLost?.()) return;
        if (opaque) this.opaqueTile = tile;
        else this.tile = tile;
      }

      if (candidate) {
        const run = this.glyphs.get(
          tile,
          box,
          label,
          opaque,
          safe,
          (source, left, top, pixels, width, char) =>
            this.store(source, opaque, left, top, pixels, h, width, char)
        );
        if (fonts?.status === 'loading') return;
        if (run) {
          this.hits++;
          this.recombined = true;
          return { rgb: color, corners, label, ...run };
        }
        if (previous?.region) {
          const borrowed = this.borrow(previous, label, w, safe, color, corners);
          if (borrowed) return borrowed;
        }
      }
      tile.save();
      try {
        tile.font = label.font;
        tile.textAlign = label.align;
        tile.textBaseline = label.baseline;
        const m = tile.measureText(label.value);
        if (fonts?.status === 'loading' || !hasInk(m)) return;
        // Include the ink overhang and two extra device pixels for hinting
        // and subpixel AA. Do not assume vertical font bounds enclose emoji.
        const left = Math.max(0, Math.floor(label.x - m.actualBoundingBoxLeft) - 2);
        const right = Math.min(w, Math.ceil(label.x + m.actualBoundingBoxRight) + 2);
        if (left < safe || right > w - safe || left >= right) return;
        tile.fillStyle = box.color;
        tile.fillRect(0, 0, w, h);
        tile.fillStyle = label.color;
        tile.fillText(label.value, label.x, label.y);
        if (tile.isContextLost?.()) return;

        const strip = this.store(tile, opaque, left, 0, right - left, h, m.width, label);
        if (!strip) return;
        return { rgb: color, corners, strip, left, right, width: m.width, label };
      } finally {
        tile.restore();
      }
    } catch {
      // Optional allocation, text metrics or packing may be unavailable.
      return;
    }
  }

  private store(
    tile: Sprite['context'],
    opaque: boolean,
    left: number,
    top: number,
    length: number,
    h: number,
    width: number,
    label: Label
  ): Sprite | undefined {
    const region = this.reserve(length, h, opaque, true);
    if (!region) return;
    const { sheet } = region;
    sheet.context.drawImage(tile.canvas, left, top, length, h, region.x, region.y, length, h);
    if (tile.isContextLost?.() || sheet.context.isContextLost?.()) return;
    sheet.revision++;
    const strip: Sprite = {
      region,
      revision: 1,
      label,
      width,
      canvas: sheet.canvas,
      context: sheet.context,
    };
    // A restored page is empty. Old views must replay their full command
    // rather than read a stale slot or remeasure with a different font.
    sheet.canvas.addEventListener?.(
      'contextrestored',
      () => {
        strip.revision = 0;
      },
      { once: true }
    );
    return strip;
  }

  private borrow(
    previous: Sprite,
    label: Label,
    w: number,
    safe: number,
    color: number,
    corners?: Sprite
  ): Paint | undefined {
    if (
      previous?.region &&
      previous.width > 0 &&
      previous.left !== undefined &&
      previous.right !== undefined
    ) {
      const left = Math.max(0, previous.left),
        right = Math.min(w, previous.right);
      if (left >= safe && right <= w - safe && left < right) {
        return {
          rgb: color,
          corners,
          strip: previous,
          borrowed: previous.revision,
          left,
          right,
          width: previous.width,
          label,
        };
      }
    }
  }
}
