import type { Canvas } from '../types';

/** Policy for ordinary 2D roots in this JS realm. Even forced WebGL keeps the
 * normal Canvas path whenever the copies cannot be reproduced exactly. */
export type BatchMode = 'auto' | 'canvas' | 'webgl';
let policy: BatchMode = 'auto';
export function configure2DBatching(mode: BatchMode) {
  if (mode !== 'auto' && mode !== 'canvas' && mode !== 'webgl') throw TypeError('Unknown 2D batch mode');
  policy = mode;
}
export interface BatchStats {
  batches: number;
  instances: number;
  uploads: number;
  draws: number;
  fallbacks: number;
  backoffs: number;
}
const counters = new WeakMap<Canvas, BatchStats>();
const initial = (): BatchStats => ({
  batches: 0,
  instances: 0,
  uploads: 0,
  draws: 0,
  fallbacks: 0,
  backoffs: 0,
});
export function get2DBatchStats(canvas: Canvas): Readonly<BatchStats> {
  return { ...(counters.get(canvas) ?? initial()) };
}

// Only the compositor uses this canvas. The app keeps its original 2D root,
// current path, clip, event target and readback semantics.
const vertex = `#version 300 es
layout(location=0) in vec4 dstSrc;
layout(location=1) in vec2 size;
uniform vec2 scale;
out highp vec2 pixel;
void main() {
  vec2 delta = vec2(gl_VertexID & 1, gl_VertexID >> 1) * size;
  gl_Position = vec4((dstSrc.xy + delta) * scale + vec2(-1.,1.), 0., 1.);
  pixel = dstSrc.zw + delta;
}`;
const fragment = `#version 300 es
precision highp float;
in highp vec2 pixel;
uniform highp sampler2D atlas;
out vec4 color;
void main() { color = texelFetch(atlas, ivec2(pixel), 0); }`;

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

function shader(gl: GL, program: WebGLProgram, type: number, code: string) {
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
  private program: WebGLProgram;
  private texture: WebGLTexture;
  private buffer: WebGLBuffer;
  private scale: WebGLUniformLocation | null;
  private resized = true;
  stalls = 0;
  constructor(readonly canvas: OffscreenCanvas, readonly gl: GL, private stats: BatchStats) {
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
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, edge, edge);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 1);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    for (let i = 0; i < 2; i++) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, i ? 2 : 4, gl.UNSIGNED_SHORT, false, 12, i * 8);
      gl.vertexAttribDivisor(i, 1);
    }
  }
  begin(count: number, width: number, height: number) {
    const { gl, canvas } = this;
    if (gl.isContextLost()) throw Error('WebGL context lost');
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
      this.resized = true;
    }
    if (this.data.length < count * 6) {
      this.data = new Uint16Array(6 * 2 ** Math.ceil(Math.log2(count)));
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
    let slot = this.slots.get(source);
    if (!slot || slot.width !== w || slot.height !== h) {
      if (this.left + w > edge) {
        this.left = 0;
        this.top += this.row;
        this.row = 0;
      }
      if (this.top + h > edge || w > edge) {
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
    const d = this.data;
    let offset = i * 6;
    d[offset++] = x;
    d[offset++] = y;
    d[offset++] = slot.x + (region?.x ?? 0);
    d[offset++] = slot.y + (region?.y ?? 0);
    d[offset++] = region?.width ?? w;
    d[offset] = region?.height ?? h;
    return true;
  }
  draw(count: number) {
    const gl = this.gl;
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.data, 0, count * 6);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
    this.stats.draws++;
    // Checking for silent upload errors may wait for unrelated work on the
    // GPU queue. Keep the check and leave a congested device to other roots.
    const t = performance.now();
    if (gl.isContextLost() || gl.getError() !== gl.NO_ERROR) throw Error('Batch failed');
    if (!this.resized) {
      this.stalls = performance.now() - t >= 8 ? this.stalls + 2 : Math.max(0, this.stalls - 1);
    }
    this.resized = false;
    return this.canvas;
  }
  dispose() {
    this.gl.deleteTexture(this.texture);
    this.gl.deleteBuffer(this.buffer);
    this.gl.deleteProgram(this.program);
    if (!this.gl.isContextLost()) {
      this.canvas.width = this.canvas.height = 1;
      this.gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
  }
}

// Uploading many distinct mutable canvases can cost more than drawing
// them in place. Retained sprite pages are shared by many leaf instances.
export function uploadBudget() {
  return policy === 'webgl' ? limit : 8;
}
export function mayBatch(count: number) {
  return (
    typeof OffscreenCanvas === 'function' &&
    count <= limit &&
    (policy === 'webgl' ? count >= 2 : policy === 'auto' && count >= 384)
  );
}

export class Batch2D {
  private atlas?: Atlas;
  private failed = false;
  private passes = 0;
  private policy = policy;
  private stats: BatchStats;
  constructor(canvas: Canvas) {
    this.stats = counters.get(canvas) ?? initial();
    counters.set(canvas, this.stats);
  }
  private lost = () => {
    this.failed = true;
    this.dispose();
  };
  private create(w: number, h: number) {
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
    if (this.failed) return false;
    const attrs = ctx.getContextAttributes?.() as { colorSpace?: string; colorType?: string } | undefined;
    if (
      (attrs?.colorSpace && attrs.colorSpace !== 'srgb') ||
      (attrs?.colorType && attrs.colorType !== 'unorm8')
    )
      return false;
    // Short-lived bursts do not amortize device startup. Keep the first
    // few paints on Canvas while the browser drains initial raster work.
    if (this.policy === 'auto' && this.passes++ < 8) return false;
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
      const image = atlas.draw(count);
      clear?.();
      ctx.drawImage(image, 0, 0);
      this.stats.batches++;
      this.stats.instances += count;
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
  dispose() {
    this.atlas?.canvas.removeEventListener('webglcontextlost', this.lost);
    this.atlas?.dispose();
    this.atlas = undefined;
  }
}
