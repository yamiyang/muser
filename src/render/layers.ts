import type { Canvas } from '../types';
import { context } from '../surface';
import type { Presentation } from './presentation';
import { rgb } from './sprites';
import { batchStats, layerMode, shader, type BatchStats, type Rectangles } from './webgl';

export interface CachedLayer {
  buffer?: Canvas;
  ctx?: CanvasRenderingContext2D;
  boxes?: Rectangles;
  pendingRaster?: boolean;
  changed?: boolean;
}

// A sequence of opaque fills is a complete representation of the layer.
// Only materialize a bitmap when drawing through a potentially transformed
// or clipped 2D context. Applying that state to individual fills is unsafe.
export function layerBitmap(layer: CachedLayer) {
  const buffer = layer.buffer!;
  if (layer.pendingRaster && layer.boxes) {
    const ctx = (layer.ctx ??= context(buffer, true));
    ctx.clearRect(0, 0, buffer.width, buffer.height);
    layer.boxes.replay(ctx);
    layer.pendingRaster = false;
  }
  return buffer;
}

// One ordered stream. Preserve premultiplication when uploading transparent
// layers. The last quad is the topmost one, independent of the update order.
const vertex = `#version 300 es
layout(location=0) in vec4 rect;
layout(location=1) in vec4 value;
uniform vec2 scale;
out highp vec2 uv;
flat out highp vec4 solid;
void main() {
  vec2 p = vec2(gl_VertexID & 1, gl_VertexID >> 1) * rect.zw;
  gl_Position = vec4((rect.xy+p)*scale+vec2(-1.,1.),0.,1.);
  uv = value.xy+p;
  solid = vec4(floor(value.x/256.),mod(value.x,256.),value.y,255.*value.z)/255.;
}`;
const fragment = `#version 300 es
precision highp float;
in highp vec2 uv;
flat in highp vec4 solid;
uniform highp sampler2D atlas;
out vec4 color;
void main() {
  color = solid.a == 1. ? solid : texelFetch(atlas,ivec2(uv),0);
}`;

type GL = WebGL2RenderingContext;
const maxBytes = 32 * 1024 * 1024;
const maxQuads = 16384;

function account(stats: BatchStats, bytes: number) {
  stats.layerBytes += bytes;
  stats.layerPeakBytes = Math.max(stats.layerPeakBytes, stats.layerBytes);
}

// Use one bounded atlas per root. A layer that changes from an opaque fill
// stream to arbitrary Canvas drawing gets an atlas slot on first use. Only
// the texture layout changes on repack, never the order of painter calls.
class LayerAtlas {
  private program?: WebGLProgram;
  private texture?: WebGLTexture;
  private array?: WebGLVertexArrayObject;
  private buffer?: WebGLBuffer;
  private vertices = new Uint16Array(0);
  private uploaded: (Canvas | undefined)[] = [];
  private columns = 0;
  private rows = 0;
  private extent = 0;
  private allocated = 0;
  private validate = true;
  constructor(
    private gl: GL,
    private stats: BatchStats,
    private width: number,
    private height: number,
    private direct: boolean,
    private budget: number
  ) {}
  init() {
    const { gl, width, height } = this;
    if (gl.drawingBufferWidth !== width || gl.drawingBufferHeight !== height) throw Error('Clamped output');
    this.extent = Math.min(65535, gl.getParameter(gl.MAX_TEXTURE_SIZE));
    const program = (this.program = gl.createProgram() ?? undefined);
    const buffer = (this.buffer = gl.createBuffer() ?? undefined);
    const array = (this.array = gl.createVertexArray() ?? undefined);
    if (!program || !buffer || !array) throw Error('Layer allocation failed');
    gl.bindVertexArray(array);
    shader(gl, program, gl.VERTEX_SHADER, vertex);
    shader(gl, program, gl.FRAGMENT_SHADER, fragment);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error('Layer program unavailable');
    gl.useProgram(program);
    gl.uniform2f(gl.getUniformLocation(program, 'scale'), 2 / width, -2 / height);
    gl.viewport(0, 0, width, height);
    gl.disable(gl.DITHER);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 1);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    for (let i = 0; i < 2; i++) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, 4, gl.UNSIGNED_SHORT, false, 16, i * 8);
      gl.vertexAttribDivisor(i, 1);
    }
  }
  private reserve(count: number) {
    const { gl, width, height } = this;
    if (this.texture && this.columns * this.rows >= count) return;
    // A complete sampler is required even for a solid-only batch.
    let columns = 0,
      rows = 0;
    if (count) {
      for (let i = 1; i <= count && i * width <= this.extent; i++) {
        const h = Math.ceil(count / i);
        if (h * height <= this.extent && (!columns || h * i < columns * rows)) {
          columns = i;
          rows = h;
          if (columns * rows === count) break;
        }
      }
      if (!columns || columns * rows * width * height * 4 > this.budget) throw Error('Atlas size');
    }
    if (this.texture) gl.deleteTexture(this.texture);
    const texture = (this.texture = gl.createTexture() ?? undefined);
    if (!texture) throw Error('Texture allocation failed');
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, columns * width || 1, rows * height || 1);
    if (gl.getError() !== gl.NO_ERROR) throw Error('Atlas unavailable');
    account(this.stats, (columns * rows * width * height * 4 || 4) - this.allocated);
    this.allocated = columns * rows * width * height * 4 || 4;
    this.columns = columns;
    this.rows = rows;
    this.uploaded.length = 0;
    this.validate = true;
  }
  render(layers: CachedLayer[], count: number, images: number, color: number, opaque: boolean) {
    const { gl, width, height, stats } = this;
    if (gl.isContextLost()) throw Error('Lost compositor');
    this.reserve(images);
    if (this.vertices.length < count * 8) {
      this.vertices = new Uint16Array(8 * 2 ** Math.ceil(Math.log2(count)));
      gl.bufferData(gl.ARRAY_BUFFER, this.vertices.byteLength, gl.DYNAMIC_DRAW);
      this.validate = true;
    }
    const v = this.vertices;
    let n = 0,
      slot = 0;
    for (const layer of layers) {
      if (layer.boxes) {
        layer.boxes.layerQuads(v, n);
        n += layer.boxes.count * 8;
      } else {
        const x = (slot % this.columns) * width;
        const y = Math.floor(slot / this.columns) * height;
        const source = layer.buffer!;
        if (layer.changed || this.uploaded[slot] !== source) {
          if (source.width !== width || source.height !== height) throw Error('Layer size changed');
          if (this.uploaded[slot] !== source) this.validate = true;
          gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, gl.RGBA, gl.UNSIGNED_BYTE, source);
          this.uploaded[slot] = source;
          stats.layerUploads++;
          stats.layerUploadBytes += width * height * 4;
        }
        v[n++] = 0;
        v[n++] = 0;
        v[n++] = width;
        v[n++] = height;
        v[n++] = x;
        v[n++] = y;
        v[n++] = 0;
        v[n++] = 0;
        slot++;
      }
    }
    this.uploaded.length = slot;
    if (count) gl.bufferSubData(gl.ARRAY_BUFFER, 0, v, 0, count * 8);
    // In WebGL an upload can fail without throwing. Never use the previous
    // frame's vertices or stale texture data. Check before touching the
    // framebuffer, leaving the rasterization itself asynchronous on reuse.
    if (gl.getError() !== gl.NO_ERROR) throw Error('Layer upload failed');
    if (color < 0) gl.clearColor(0, 0, 0, opaque ? 1 : 0);
    else gl.clearColor((color >>> 16) / 255, ((color >>> 8) & 255) / 255, (color & 255) / 255, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (count) gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
    if (gl.isContextLost() || (this.validate && gl.getError() !== gl.NO_ERROR))
      throw Error('Layer composition failed');
    this.validate = false;
    stats.layerDraws++;
    stats.layerCommands += count - images;
    if (this.direct) stats.directDraws++;
    return gl.canvas;
  }
  get lost() {
    return this.gl.isContextLost();
  }
  dispose(restored: boolean, frozen = false) {
    const { gl } = this;
    this.stats.layerBytes -= this.allocated;
    this.allocated = 0;
    // Old objects are invalid in the restored context. Deleting them
    // would itself raise INVALID_OPERATION on the first recovered frame.
    if (restored || gl.isContextLost()) return;
    gl.disable(gl.BLEND);
    gl.clearColor(0, 0, 0, 0);
    gl.useProgram(null);
    gl.bindVertexArray(null);
    if (this.array) gl.deleteVertexArray(this.array);
    if (this.texture) gl.deleteTexture(this.texture);
    if (this.buffer) gl.deleteBuffer(this.buffer);
    if (this.program) gl.deleteProgram(this.program);
    this.texture = this.array = this.program = this.buffer = undefined;
    if (!this.direct && !frozen) {
      gl.canvas.width = gl.canvas.height = 1;
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
  }
}

export class LayerStack {
  private atlas?: LayerAtlas;
  private frames = 0;
  private below?: ImageBitmap;
  private above?: ImageBitmap;
  private first = 0;
  private end = 0;
  private color = -1;
  private readonly mode = layerMode();
  private failed = false;
  private stats: BatchStats;
  constructor(private canvas: Canvas, private presentation?: Presentation) {
    this.stats = batchStats(canvas);
  }
  private open(width: number, height: number, budget = maxBytes) {
    const auto = this.mode === 'auto';
    const gl =
      this.presentation?.gl ??
      (new OffscreenCanvas(width, height).getContext('webgl2', {
        alpha: true,
        antialias: false,
        depth: false,
        stencil: false,
        failIfMajorPerformanceCaveat: auto,
      }) as GL | null);
    if (!gl) throw Error('No WebGL2');
    const atlas = (this.atlas = new LayerAtlas(gl, this.stats, width, height, !!this.presentation, budget));
    if (auto && !this.presentation) {
      const info = gl.getExtension('WEBGL_debug_renderer_info');
      if (
        info &&
        /swiftshader|llvmpipe|software rasterizer/i.test(gl.getParameter(info.UNMASKED_RENDERER_WEBGL))
      )
        throw Error('No hardware renderer');
    }
    atlas.init();
    return atlas;
  }
  // A Canvas root must remain readable through its original 2D context.
  // Avoid crossing from WebGL back to it once per frame. After several
  // similar updates, flatten the unchanged prefix including the backdrop.
  // A suffix is safe to flatten only when it is binary-alpha: otherwise
  // changing the order of 8-bit rounding can change overlapping pixels.
  private cached(ctx: CanvasRenderingContext2D, layers: CachedLayer[], color: number, opaque: boolean) {
    let first = 0,
      end = layers.length;
    while (first < end && !layers[first].changed) first++;
    while (first < end && !layers[end - 1].changed && layers[end - 1].boxes) end--;
    if (layers.length - end < 2) end = layers.length;
    if (this.below && this.atlas!.lost) return this.fallback();
    if (this.below && first >= this.first && end <= this.end && color === this.color) {
      first = this.first;
      end = this.end;
    } else if (first !== this.first || end !== this.end || color !== this.color) {
      this.dispose();
      this.first = first;
      this.end = end;
      this.color = color;
    }
    if (first < 3 || first === layers.length) return false;
    const { width, height } = this.canvas;
    if (!this.below) {
      if (++this.frames < 6) return false;
      const lower = layers.slice(0, first);
      const upper = layers.slice(end);
      let count = 0,
        images = 0;
      for (const layer of lower) {
        if (layer.boxes) count += layer.boxes.count;
        else {
          count++;
          images++;
        }
      }
      // Count both the source atlas and destination during snapshot creation.
      const bytes = width * height * 4;
      const remaining = maxBytes - bytes * (upper.length ? 2 : 1);
      const size = upper.reduce((n, layer) => n + layer.boxes!.count, 0);
      if (size + count > maxQuads || (bytes * images || 4) > remaining) return this.fallback();
      const atlas = this.open(width, height, remaining);
      this.below = (
        atlas.render(lower, count, images, color, opaque) as OffscreenCanvas
      ).transferToImageBitmap();
      account(this.stats, bytes);
      if (upper.length) {
        this.above = (atlas.render(upper, size, 0, -1, false) as OffscreenCanvas).transferToImageBitmap();
        account(this.stats, bytes);
      }
      // A transferred bitmap may still reference the original GPU context.
      // Release the atlas now, but defer context loss until snapshots close.
      atlas.dispose(false, true);
    }
    if (!opaque) ctx.clearRect(0, 0, width, height);
    ctx.drawImage(this.below, 0, 0);
    for (let i = first; i < end; i++) ctx.drawImage(layerBitmap(layers[i]), 0, 0);
    if (this.above) ctx.drawImage(this.above, 0, 0);
    this.stats.layerReuses++;
    return true;
  }
  private fallback() {
    this.dispose();
    this.stats.layerFallbacks++;
    return false;
  }
  composite(
    ctx: CanvasRenderingContext2D,
    layers: CachedLayer[],
    background: string | undefined,
    opaque: boolean
  ) {
    const { width, height } = this.canvas;
    const color = background ? rgb(background) : -1;
    if (
      this.failed ||
      !width ||
      !height ||
      width > 8192 ||
      height > 8192 ||
      width * height * 4 > maxBytes ||
      (background && color < 0)
    )
      return this.fallback();
    try {
      if (this.mode === 'auto' && !this.presentation) return this.cached(ctx, layers, color, opaque);
      let count = 0,
        images = 0;
      for (const layer of layers) {
        if (layer.boxes) count += layer.boxes.count;
        else {
          images++;
          count++;
        }
      }
      if (count > maxQuads || width * height * 4 * images > maxBytes) return this.fallback();
      const atlas = this.atlas ?? this.open(width, height);
      const output = atlas.render(layers, count, images, color, opaque);
      if (this.presentation) this.presentation.drawn = true;
      else {
        ctx.clearRect(0, 0, width, height);
        ctx.drawImage(output, 0, 0);
      }
      return true;
    } catch {
      // The compatibility presenter shares this GL context. A failed batch
      // can leave multiple errors (e.g. buffer allocation and sub-data).
      // Don't attribute its remaining errors to the recovery upload.
      const gl = this.presentation?.gl;
      if (gl && !gl.isContextLost()) {
        for (let i = 0; i < 8; i++) {
          if (gl.getError() === gl.NO_ERROR) break;
        }
      }
      this.failed = true;
      return this.fallback();
    }
  }
  get changedMode() {
    return this.mode !== layerMode();
  }
  dispose(restored = false) {
    for (const image of [this.below, this.above]) {
      if (!image) continue;
      this.stats.layerBytes -= image.width * image.height * 4;
      image.close();
    }
    this.below = this.above = undefined;
    this.atlas?.dispose(restored);
    this.atlas = undefined;
    if (this.mode === 'auto' && !this.presentation) this.frames = 0;
  }
}
