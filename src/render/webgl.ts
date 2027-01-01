import type { Presentation } from './presentation';
import type { Canvas } from '../types';
import { ready, readyPaint, type Paint, type Fill, type Sprite } from './sprites';

/** Policy for ordinary 2D roots in this JS realm. Keep auto for production.
 * The native diagnostic also records external roots and assumes all painter
 * access goes through Brush (including b.ctx), with no outside clip.
 * Direct reserves an unbound root canvas for WebGL2. Select it before
 * mounting, and use Brush or Element.context for 2D operations. */
export type BatchMode = 'auto' | 'canvas' | 'webgl' | 'native' | 'direct';
let policy: BatchMode = 'auto';
export function configure2DBatching(mode: BatchMode) {
  if (mode !== 'direct' && mode !== 'native' && mode !== 'auto' && mode !== 'canvas' && mode !== 'webgl')
    throw TypeError('Unknown 2D batch mode');
  policy = mode;
}
export interface BatchStats {
  /** Samples (including repeats) and distinct glyph images used by the GPU. */
  glyphs: number;
  glyphEntries: number;
  paths: number;
  /** Successful submissions into a root framebuffer, excluding compatibility copies. */
  directDraws: number;
  presentUploads: number;
  /** Retained painter layers. Upload bytes count RGBA payloads, not physical bus traffic. */
  layerDraws: number;
  layerCommands: number;
  layerReuses: number;
  layerUploads: number;
  layerUploadBytes: number;
  /** Current RGBA8 atlas and frozen image storage, excluding driver and canvas surfaces. */
  layerBytes: number;
  layerPeakBytes: number;
  layerFallbacks: number;
  /** Logical paint operations executed by successful GPU submissions. */
  commands: number;
  /** GPU submissions containing at least one native paint operation. */
  commandDraws: number;
  batches: number;
  instances: number;
  uploads: number;
  draws: number;
  fallbacks: number;
  backoffs: number;
}
const counters = new WeakMap<Canvas, BatchStats>();
const initial = (): BatchStats => ({
  glyphs: 0,
  glyphEntries: 0,
  paths: 0,
  directDraws: 0,
  presentUploads: 0,
  layerDraws: 0,
  layerCommands: 0,
  layerReuses: 0,
  layerUploads: 0,
  layerUploadBytes: 0,
  layerBytes: 0,
  layerPeakBytes: 0,
  layerFallbacks: 0,
  commands: 0,
  commandDraws: 0,
  batches: 0,
  instances: 0,
  uploads: 0,
  draws: 0,
  fallbacks: 0,
  backoffs: 0,
});
export function layerMode() {
  return policy;
}
export function batchStats(canvas: Canvas) {
  let stats = counters.get(canvas);
  if (!stats) counters.set(canvas, (stats = initial()));
  return stats;
}
export function get2DBatchStats(canvas: Canvas): Readonly<BatchStats> {
  return { ...(counters.get(canvas) ?? initial()) };
}

// Each quad is one of: solid/erase, a box with optional edge and text
// samples, or an existing bitmap. One ordered stream, no sorting by color.
// All positions are in physical pixels. GL blending is off, so transparent
// writes erase prior fragments and the atlas stays premultiplied.
const stride = 16;
const bitmap = 65535;
const vertex = `#version 300 es
layout(location=0) in vec4 rect;
layout(location=1) in vec4 sources;
layout(location=2) in vec4 style;
layout(location=3) in vec4 second;
flat out highp vec4 extra;
uniform vec2 scale;
out highp vec2 local;
flat out highp vec2 extent;
flat out highp vec4 uv;
flat out highp vec3 band;
flat out highp vec4 ink;
void main() {
  local = vec2(gl_VertexID & 1, gl_VertexID >> 1) * rect.zw;
  gl_Position = vec4((rect.xy + local) * scale + vec2(-1.,1.), 0., 1.);
  extent = rect.zw;
  uv = sources;
  extra = second;
  float r = floor(style.w / 256.);
  band = vec3(style.xy, r);
  ink = r == 255. ? vec4(0.) :
      vec4(floor(style.z / 256.), mod(style.z,256.), mod(style.w,256.), 255.) / 255.;
}`;
const fragment = `#version 300 es
precision highp float;
in highp vec2 local;
flat in highp vec2 extent;
flat in highp vec4 uv;
flat in highp vec3 band;
flat in highp vec4 ink;
flat in highp vec4 extra;
uniform highp sampler2D atlas;
out vec4 color;
void main() {
  vec2 d = min(local, extent - local);
  if (band.x == 65535. || (band.z < 255. && max(d.x,d.y) < band.z))
    color = texelFetch(atlas, ivec2(uv.xy + local), 0);
  else if (local.x >= band.x && local.x < band.y)
    color = texelFetch(atlas, ivec2(uv.zw + local - vec2(band.x,0.)), 0);
  else if (local.x >= extra.z && local.x < extra.w)
    color = texelFetch(atlas, ivec2(extra.xy + local - vec2(extra.z,0.)), 0);
  else color = ink;
}`;

type GL = WebGL2RenderingContext;
const edge = 2048;
const limit = 65536;
interface Slot {
  x: number;
  y: number;
  width: number;
  height: number;
  revision: number;
}

export function shader(gl: GL, program: WebGLProgram, type: number, code: string) {
  const s = gl.createShader(type);
  if (!s) throw Error('Cannot allocate batch shader');
  gl.shaderSource(s, code);
  gl.compileShader(s);
  gl.attachShader(program, s);
  gl.deleteShader(s);
}

// A shelf atlas. Its weak keys never retain a component or a retired bitmap.
// Repack on overflow, without overwriting a slot referenced by the current draw.
class Atlas {
  private slots = new WeakMap<OffscreenCanvas, Slot>();
  private left = 0;
  private top = 0;
  private row = 0;
  private data = new Uint16Array(0);
  commands = 0;
  glyphs = 0;
  paths = 0;
  private seen = new WeakSet<Sprite>();
  private fresh: Sprite[] = [];
  private packed = new Uint32Array(0);
  private prepared = new WeakMap<Paint, { frame: number; word: number; key: number; encoded: Uint32Array }>();
  private generation = 0;
  private frame = 0;
  private width = 0;
  private height = 0;
  private program: WebGLProgram;
  private texture: WebGLTexture;
  private allocated = false;
  private buffer: WebGLBuffer;
  private scale: WebGLUniformLocation | null;
  private resized = true;
  stalls = 0;
  constructor(readonly canvas: Canvas, readonly gl: GL, private stats: BatchStats, private borrowed = false) {
    const program = gl.createProgram(),
      texture = gl.createTexture(),
      buffer = gl.createBuffer();
    if (!program || !texture || !buffer) throw Error('WebGL allocation failed');
    this.program = program;
    this.texture = texture;
    this.buffer = buffer;
    shader(gl, program, gl.VERTEX_SHADER, vertex);
    shader(gl, program, gl.FRAGMENT_SHADER, fragment);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error('Batch program unavailable');
    gl.useProgram(program);
    this.scale = gl.getUniformLocation(program, 'scale');
    gl.disable(gl.DITHER);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    // A complete sampler for untextured draws without a 16 MiB atlas.
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, 1, 1);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 1);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    for (let i = 0; i < 4; i++) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, 4, gl.UNSIGNED_SHORT, false, stride * 2, i * 8);
      gl.vertexAttribDivisor(i, 1);
    }
  }
  begin(count: number, width: number, height: number) {
    const { gl, canvas } = this;
    if (gl.isContextLost()) throw Error('WebGL context lost');
    if (this.width !== width || this.height !== height) this.resized = true;
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
      this.resized = true;
    }
    this.width = width;
    this.height = height;
    this.frame++;
    this.commands = this.glyphs = this.paths = this.fresh.length = 0;
    if (this.data.length < count * stride) {
      this.data = new Uint16Array(stride * 2 ** Math.ceil(Math.log2(count)));
      this.packed = new Uint32Array(this.data.buffer);
      gl.bufferData(gl.ARRAY_BUFFER, this.data.byteLength, gl.DYNAMIC_DRAW);
    }
    if (this.resized) {
      if (gl.drawingBufferWidth !== width || gl.drawingBufferHeight !== height)
        throw Error('WebGL drawing buffer clamped');
      gl.viewport(0, 0, width, height);
      gl.uniform2f(this.scale, 2 / width, -2 / height);
    }
  }
  add(
    i: number,
    x: number,
    y: number,
    source: OffscreenCanvas,
    revision: number,
    region?: { x: number; y: number; width: number; height: number }
  ) {
    const w = source.width,
      h = source.height;
    // Do not allow signed/fractional placement to wrap in the packed vertex stream.
    if (
      !Number.isInteger(x) ||
      !Number.isInteger(y) ||
      x < 0 ||
      y < 0 ||
      !w ||
      !h ||
      x + (region?.width ?? w) > this.canvas.width ||
      y + (region?.height ?? h) > this.canvas.height
    )
      return false;
    const slot = this.slot(source, revision);
    if (!slot) return false;
    const d = this.data;
    let offset = i * stride;
    d[offset++] = x;
    d[offset++] = y;
    d[offset++] = region?.width ?? w;
    d[offset++] = region?.height ?? h;
    d[offset++] = slot.x + (region?.x ?? 0);
    d[offset++] = slot.y + (region?.y ?? 0);
    d[offset + 2] = bitmap;
    return true;
  }

  rectangles(data: Uint16Array, count: number, paths: number) {
    this.paths = paths;
    this.data.set(data.subarray(0, count * stride));
    this.commands = count;
    return true;
  }

  erase(i: number, x: number, y: number, w: number, h: number) {
    const d = this.data,
      p = i * stride;
    d[p] = x;
    d[p + 1] = y;
    d[p + 2] = w;
    d[p + 3] = h;
    d[p + 8] = d[p + 9] = d[p + 14] = d[p + 15] = 0;
    d[p + 11] = 0xff00;
  }
  append(index: number, x: number, y: number, list: Rectangles) {
    if (
      !Number.isInteger(x) ||
      !Number.isInteger(y) ||
      x < 0 ||
      y < 0 ||
      x + list.width > this.width ||
      y + list.height > this.height
    )
      return false;
    list.copy(this.data, index * stride, x, y);
    this.commands += list.count;
    this.paths += list.paths;
    return true;
  }

  private sample(offset: number, image: Sprite) {
    const r = image.region;
    const slot = this.slot(image.canvas, r?.sheet.revision ?? image.revision);
    if (!slot) return false;
    this.data[offset] = slot.x + (r?.x ?? 0);
    this.data[offset + 1] = slot.y + (r?.y ?? 0);
    return true;
  }

  private glyph(offset: number, image: Sprite) {
    if (!this.seen.has(image)) this.fresh.push(image);
    return this.sample(offset, image);
  }

  // The first two glyphs ride in the box instance. Longer runs use extra
  // image quads immediately following the box, preserving painter order.
  // Both physical children and logical pictures append the same quads.
  appendImage(i: number, x: number, y: number, box: Fill | undefined, image: Paint | Sprite) {
    if ('rgb' in image) {
      if (!box || !commandMode() || !this.paint(i, x, y, box, image)) return -1;
      return i + (image.glyphs ? image.glyphs.length - 1 : 1);
    }
    if (
      !ready(image) ||
      !this.add(i, x, y, image.canvas, image.region?.sheet.revision ?? image.revision, image.region)
    )
      return -1;
    return i + 1;
  }

  paint(i: number, x: number, y: number, box: Fill, paint: Paint) {
    if (
      !Number.isInteger(x) ||
      !Number.isInteger(y) ||
      x < 0 ||
      y < 0 ||
      x + box.width > this.width ||
      y + box.height > this.height
    )
      return false;
    const d = this.data;
    let offset = i * stride;
    d[offset++] = x;
    d[offset++] = y;
    // Positions can differ, but a repeated immutable paint has the same
    // dimensions and samples. Reuse it only within this synchronous pass.
    const glyphs = paint.glyphs;
    this.commands += paint.strip || glyphs ? 2 : 1;
    if (glyphs) {
      this.glyphs += glyphs.length;
      for (let j = 2; j < glyphs.length; j++) {
        const { left, image } = glyphs[j];
        if (!this.seen.has(image)) this.fresh.push(image);
        if (
          !this.add(
            i + j - 1,
            x + left,
            y,
            image.canvas,
            image.region?.sheet.revision ?? image.revision,
            image.region
          )
        )
          return false;
      }
    }
    const source = this.prepared.get(paint);
    const word = offset >>> 1;
    if (source?.frame === this.frame) {
      const words = this.packed;
      for (let j = 0; j < (stride - 2) / 2; j++) words[word + j] = words[source.word + j];
      return true;
    }
    if (!readyPaint(paint)) return false;
    if (source) {
      source.frame = this.frame;
      source.word = word;
      if (source.key === this.generation) {
        this.packed.set(source.encoded, word);
        return true;
      }
    }
    d[offset++] = box.width;
    d[offset++] = box.height;
    if (paint.corners && !this.sample(offset, paint.corners)) return false;
    d[offset + 10] = d[offset + 11] = 0;
    if (glyphs) {
      const a = glyphs[0],
        b = glyphs[1];
      if (!this.glyph(offset + 2, a.image)) return false;
      if (b) {
        if (!this.glyph(offset + 8, b.image)) return false;
        d[offset + 10] = b.left;
        d[offset + 11] = b.right;
      }
    } else if (paint.strip) {
      if (!this.sample(offset + 2, paint.strip)) return false;
      if (paint.borrowed !== undefined) d[offset + 2] += paint.left;
    }
    offset += 4;
    d[offset++] = glyphs ? glyphs[0].left : paint.left;
    d[offset++] = glyphs ? glyphs[0].right : paint.right;
    d[offset++] = paint.rgb >>> 8;
    const radius = paint.corners ? Math.ceil(box.radius!) + 1 : 0;
    d[offset] = (radius << 8) | (paint.rgb & 255);
    // Pixels already in this immutable subregion never move until a repack.
    // New entries on the same page still upload via their own first sample.
    this.prepared.set(paint, {
      frame: this.frame,
      word,
      key: this.generation,
      encoded: this.packed.slice(word, word + (stride - 2) / 2),
    });
    return true;
  }

  private slot(source: OffscreenCanvas, revision: number) {
    if (!this.allocated) {
      const gl = this.gl;
      const texture = gl.createTexture();
      if (!texture) throw Error('Cannot allocate texture atlas');
      gl.deleteTexture(this.texture);
      this.texture = texture;
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, edge, edge);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      this.allocated = true;
    }
    const w = source.width,
      h = source.height;
    let slot = this.slots.get(source);
    if (!slot || slot.width !== w || slot.height !== h) {
      if (this.left + w > edge) {
        this.left = 0;
        this.top += this.row;
        this.row = 0;
      }
      if (this.top + h > edge || w > edge) {
        this.generation++;
        this.slots = new WeakMap();
        this.left = this.top = this.row = 0;
        return false;
      }
      slot = { x: this.left, y: this.top, width: w, height: h, revision: -1 };
      this.slots.set(source, slot);
      this.left += w;
      this.row = Math.max(this.row, h);
    }
    if (slot.revision !== revision) {
      const gl = this.gl;
      gl.texSubImage2D(gl.TEXTURE_2D, 0, slot.x, slot.y, gl.RGBA, gl.UNSIGNED_BYTE, source);
      slot.revision = revision;
      this.stats.uploads++;
    }
    return slot;
  }
  draw(count: number, preserve: boolean) {
    const gl = this.gl;
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.data, 0, count * stride);
    if (!preserve) gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
    this.stats.draws++;
    // Checking for silent upload errors may wait for unrelated work on the
    // GPU queue. Keep the check and leave a congested device to other roots.
    const t = performance.now();
    if (gl.isContextLost() || gl.getError() !== gl.NO_ERROR) throw Error('Batch failed');
    if (!this.resized) {
      this.stalls = performance.now() - t >= 8 ? this.stalls + 2 : Math.max(0, this.stalls - 1);
    }
    for (const image of this.fresh) {
      if (this.seen.has(image)) continue;
      this.seen.add(image);
      this.stats.glyphEntries++;
    }
    this.resized = false;
    return this.canvas;
  }
  dispose() {
    this.gl.deleteTexture(this.texture);
    this.gl.deleteBuffer(this.buffer);
    this.gl.deleteProgram(this.program);
    if (!this.borrowed && !this.gl.isContextLost()) {
      this.canvas.width = this.canvas.height = 1;
      this.gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
  }
}

// Uploading many distinct mutable canvases can cost more than drawing
// them in place. Retained sprite pages are shared by many leaf instances.
export function directMode() {
  return policy === 'direct';
}
export function uploadBudget() {
  return directMode() || policy === 'webgl' || policy === 'native' ? limit : 8;
}
export function mayBatch(count: number) {
  return (
    typeof OffscreenCanvas === 'function' &&
    count <= limit &&
    (directMode()
      ? count >= 1
      : policy === 'webgl' || policy === 'native'
      ? count >= 2
      : policy === 'auto' && count >= 384)
  );
}

// A caller can retain a reference to a supplied 2D context outside Motmot.
// Only the explicit diagnostic mode assumes all access goes through Brush.
export function canRecord(owned: boolean) {
  return policy === 'native' || ((policy === 'auto' || directMode()) && owned);
}
export function commandMode() {
  return directMode() || policy === 'auto' || policy === 'native';
}

// Reusable command buffer. Snapshot numeric values at issue time, never
// caller-owned styles or coordinate arrays. A barrier can synchronously
// replay just this prefix without re-running the component or its hooks.
export class Rectangles {
  constructor(readonly width = 8192, readonly height = 8192) {}
  private data = new Uint16Array(stride * 4);
  private colors: string[] = [];
  private declare replays?: { start: number; end: number; draw: (ctx: CanvasRenderingContext2D) => void }[];
  count = 0;
  get paths() {
    return this.replays?.length ?? 0;
  }
  reset() {
    this.count = 0;
    if (this.replays) this.replays.length = 0;
  }
  recordPath(start: number, draw: (ctx: CanvasRenderingContext2D) => void) {
    (this.replays ??= []).push({ start, end: this.count, draw });
  }
  canErase = true;
  push(x: number, y: number, w: number, h: number, color: string, rgb: number) {
    if (
      (!color && !this.canErase) ||
      this.count >= limit ||
      !Number.isInteger(x) ||
      !Number.isInteger(y) ||
      !Number.isInteger(w) ||
      !Number.isInteger(h) ||
      x < 0 ||
      y < 0 ||
      w < 0 ||
      h < 0 ||
      x + w > this.width ||
      y + h > this.height
    )
      return false;
    let offset = this.count * stride;
    if (offset === this.data.length) {
      const next = new Uint16Array(this.data.length * 2);
      next.set(this.data);
      this.data = next;
    }
    const d = this.data;
    d[offset++] = x;
    d[offset++] = y;
    d[offset++] = w;
    d[offset] = h;
    d[offset + 7] = rgb >>> 8;
    d[offset + 8] = color ? rgb & 255 : 0xff00;
    this.colors[this.count++] = color;
    return true;
  }

  copy(target: Uint16Array, offset: number, x: number, y: number) {
    const d = this.data;
    for (let i = 0; i < this.count * stride; i += stride, offset += stride) {
      target[offset] = d[i] + x;
      target[offset + 1] = d[i + 1] + y;
      target[offset + 2] = d[i + 2];
      target[offset + 3] = d[i + 3];
      target[offset + 14] = target[offset + 15] = 0;
      target[offset + 8] = target[offset + 9] = 0;
      target[offset + 10] = d[i + 10];
      target[offset + 11] = d[i + 11];
    }
  }

  // Opaque fills only. A layer with erases or vector paths uses a texture.
  layerQuads(to: Uint16Array, offset: number) {
    for (let i = 0; i < this.count * stride; i += stride) {
      to[offset++] = this.data[i];
      to[offset++] = this.data[i + 1];
      to[offset++] = this.data[i + 2];
      to[offset++] = this.data[i + 3];
      to[offset++] = this.data[i + 10];
      to[offset++] = this.data[i + 11];
      to[offset++] = 1;
      to[offset++] = 0;
    }
  }
  submit(batch: Batch2D, ctx: CanvasRenderingContext2D) {
    return batch.run(ctx, this.count, (atlas) => atlas.rectangles(this.data, this.count, this.paths));
  }

  replay(ctx: CanvasRenderingContext2D, preservePath = false) {
    const d = this.data;
    // A root shadow receives only the child's pixels. Replaying its
    // beginPath() would replace the parent's path even under save/restore.
    const replays = preservePath ? undefined : this.replays;
    let next = 0;
    ctx.save();
    try {
      for (let i = 0, p = 0; i < this.count; i++, p += stride) {
        const path = replays?.[next];
        if (path && path.start === i) {
          path.draw(ctx);
          next++;
          i = path.end - 1;
          p = i * stride;
          continue;
        }
        const color = this.colors[i];
        if (color) {
          ctx.fillStyle = color;
          ctx.fillRect(d[p], d[p + 1], d[p + 2], d[p + 3]);
        } else ctx.clearRect(d[p], d[p + 1], d[p + 2], d[p + 3]);
      }
    } finally {
      ctx.restore();
    }
  }
}

export class Batch2D {
  private atlas?: Atlas;
  private failed = false;
  private passes = 0;
  private lastPass = 0;
  private policy = policy;
  private stats: BatchStats;
  constructor(canvas: Canvas, private presentation?: Presentation) {
    this.stats = batchStats(canvas);
  }
  get acceptsCommands() {
    return (
      commandMode() &&
      (this.policy !== policy || (!this.failed && (directMode() || policy === 'native' || this.passes >= 8)))
    );
  }
  private lost = () => {
    this.failed = true;
    this.dispose();
  };
  private create(w: number, h: number) {
    if (this.presentation) return new Atlas(this.presentation.canvas, this.presentation.gl, this.stats, true);
    const canvas = new OffscreenCanvas(w, h);
    const gl = canvas.getContext('webgl2', {
      alpha: true,
      premultipliedAlpha: true,
      depth: false,
      antialias: false,
      failIfMajorPerformanceCaveat: policy === 'auto',
    }) as GL | null;
    if (!gl) return;
    if (policy === 'auto') {
      const info = gl.getExtension('WEBGL_debug_renderer_info');
      if (
        info &&
        /swiftshader|llvmpipe|software rasterizer/i.test(gl.getParameter(info.UNMASKED_RENDERER_WEBGL))
      ) {
        gl.getExtension('WEBGL_lose_context')?.loseContext();
        return;
      }
    }
    try {
      const atlas = new Atlas(canvas, gl, this.stats);
      canvas.addEventListener('webglcontextlost', this.lost);
      return atlas;
    } catch (error) {
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      throw error;
    }
  }
  run(ctx: CanvasRenderingContext2D, count: number, pack: (atlas: Atlas) => boolean, clear?: () => void) {
    if (this.policy !== policy) {
      this.dispose();
      this.failed = false;
      this.passes = 0;
      this.policy = policy;
    }
    if (this.failed || this.presentation?.gl.isContextLost()) return false;
    const attrs = ctx.getContextAttributes?.() as { colorSpace?: string; colorType?: string } | undefined;
    if (
      (attrs?.colorSpace && attrs.colorSpace !== 'srgb') ||
      (attrs?.colorType && attrs.colorType !== 'unorm8')
    )
      return false;
    // Short-lived bursts do not amortize device startup. Keep the first
    // few paints on Canvas while the browser drains initial raster work.
    if (this.policy === 'auto' && this.passes < 8) {
      // A busy UI or occasional invalidations do not amortize startup.
      // Require a sustained burst. Retry naturally when the cadence recovers.
      const now = performance.now();
      this.passes = now - this.lastPass > 50 ? 1 : this.passes + 1;
      this.lastPass = now;
      return false;
    }
    const { width, height } = ctx.canvas;
    if (!width || !height || width > 8192 || height > 8192 || width * height > 8 * 1024 * 1024) return false;
    try {
      const atlas = (this.atlas ??= this.create(width, height));
      if (!atlas) {
        this.failed = true;
        this.stats.fallbacks++;
        return false;
      }
      atlas.begin(count, width, height);
      if (!pack(atlas)) {
        this.stats.fallbacks++;
        return false;
      }
      const image = atlas.draw(count, !!this.presentation && !!clear);
      if (this.presentation) {
        this.stats.directDraws++;
        this.presentation.drawn = true;
      } else {
        clear?.();
        ctx.drawImage(image, 0, 0);
      }
      this.stats.glyphs += atlas.glyphs;
      this.stats.paths += atlas.paths;
      this.stats.batches++;
      this.stats.instances += count;
      if (atlas.commands) {
        this.stats.commands += atlas.commands;
        this.stats.commandDraws++;
      }
      // Two stalls in three regular submissions exceed half a frame each.
      // This batch succeeded. Fall back on subsequent frames only.
      if (this.policy === 'auto' && atlas.stalls >= 3) {
        this.stats.backoffs++;
        this.failed = true;
        this.dispose();
      }
      return true;
    } catch {
      this.stats.fallbacks++;
      this.failed = true;
      this.dispose();
      return false;
    }
  }
  present() {
    if (this.presentation?.present()) this.stats.presentUploads++;
  }
  restored() {
    this.atlas = undefined;
    this.failed = false;
    this.present();
  }
  dispose() {
    this.atlas?.canvas.removeEventListener('webglcontextlost', this.lost);
    this.atlas?.dispose();
    this.atlas = undefined;
  }
}
