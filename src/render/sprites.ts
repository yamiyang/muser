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
export interface Sprite {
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
  private version = fontVersion;
  private faces = faceList();
  private area = 0;
  private seen = new Set<string>();
  private hits = 0;
  private attempts = 0;
  private pause = 0;

  beginBatch() {
    const faces = faceList();
    if (
      this.version !== fontVersion ||
      this.faces.length !== faces.length ||
      this.faces.some((f, i) => f !== faces[i])
    ) {
      this.faces = faces;
      this.items.clear();
      this.seen.clear();
      this.area = this.attempts = this.hits = this.pause = 0;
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
        this.items.clear();
        this.area = 0;
        this.seen.clear();
        this.pause = 7;
        return;
      }
    }
    return this;
  }

  get(box: Fill, label: Label, unbacked = false) {
    this.attempts++;
    const { width: w, height: h } = box;
    // Colors have fixed syntax. Prefix the arbitrary font string by its
    // length so neither a font name nor a label can collide at the boundary.
    const key =
      `${w},${h},${box.radius},${box.color},${label.x},${label.y},${label.color},` +
      `${label.align},${label.baseline},${label.epoch ?? 0},${label.font.length}:${label.font}${label.value}`;
    const found = this.items.get(key);
    if (found && !found.context.isContextLost?.()) {
      this.hits++;
      return found;
    }
    if (found) {
      this.items.delete(key);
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
    try {
      canvas = new OffscreenCanvas(w, h);
      ctx = canvas.getContext('2d') as OffscreenCanvasRenderingContext2D | null;
    } catch {
      return;
    }

    if (!ctx || (ctx as Sprite['context']).isContextLost?.()) return;
    fillBox(ctx, box);
    const image: Sprite = { canvas, context: ctx, width: drawLabel(ctx, label), label: { ...label } };
    // A leaf can keep using this immutable picture after the index expires.
    canvas.addEventListener?.('contextrestored', () => {
      fillBox(image.context, box);
      drawLabel(image.context, image.label);
    });
    if (!unbacked) this.hits++;
    this.items.set(key, image);
    this.area += w * h;
    return image;
  }
}
