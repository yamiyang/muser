import { context } from '../surface';
import { isDOM, type Canvas } from '../types';

// GL binding is permanent, even when a root is detached or the policy
// changes. Keep the 2D identity, never the old owner or its callbacks.
const surfaces = new WeakMap<
  Canvas,
  { gl: WebGL2RenderingContext; ctx: CanvasRenderingContext2D; exposed: boolean }
>();

// A canvas has exactly one native context type. Only the presentation target
// is bound to GL. All unsupported operations, including synchronous pixel
// queries, use the same native 2D backing store for its entire lifetime.
export class Presentation {
  private texture?: WebGLTexture;
  private framebuffer?: WebGLFramebuffer;
  drawn = false;
  private constructor(
    readonly canvas: Canvas,
    readonly gl: WebGL2RenderingContext,
    readonly ctx: CanvasRenderingContext2D,
    private restore: () => void
  ) {
    canvas.addEventListener('webglcontextlost', this.lost);
    canvas.addEventListener('webglcontextrestored', this.restored);
  }
  static has(canvas: Canvas) {
    return surfaces.has(canvas);
  }
  get exposed() {
    return surfaces.get(this.canvas)!.exposed;
  }
  expose() {
    surfaces.get(this.canvas)!.exposed = true;
  }
  static create(canvas: Canvas, alpha: boolean, restore: () => void) {
    const previous = surfaces.get(canvas);
    if (previous) {
      previous.ctx.canvas.width = canvas.width;
      previous.ctx.canvas.height = canvas.height;
      return new Presentation(canvas, previous.gl, previous.ctx, restore);
    }
    if (typeof OffscreenCanvas !== 'function' || !canvas.addEventListener) return;
    // Allocate the fallback *before* making an irreversible context choice.
    const shadow = isDOM(canvas)
      ? canvas.ownerDocument.createElement('canvas')
      : new OffscreenCanvas(canvas.width, canvas.height);
    shadow.width = canvas.width;
    shadow.height = canvas.height;
    const ctx = context(shadow, alpha);
    let gl: WebGL2RenderingContext | null;
    try {
      gl = canvas.getContext('webgl2', {
        alpha,
        depth: false,
        stencil: false,
        antialias: false,
        preserveDrawingBuffer: true,
        premultipliedAlpha: true,
      }) as WebGL2RenderingContext | null;
    } catch {
      return;
    }
    if (!gl || typeof gl.blitFramebuffer !== 'function') return;
    const settings = gl.getContextAttributes();
    if (
      settings &&
      (!settings.preserveDrawingBuffer ||
        !settings.premultipliedAlpha ||
        settings.antialias ||
        settings.alpha !== alpha)
    )
      throw Error('An exclusive WebGL root requires a fresh canvas or compatible context attributes');
    surfaces.set(canvas, { ctx, gl, exposed: false });
    return new Presentation(canvas, gl, ctx, restore);
  }
  private lost = (e: Event) => {
    e.preventDefault();
  };
  private restored = () => {
    this.framebuffer = this.texture = undefined;
    this.restore();
  };
  // Only a frame completed by Canvas 2D needs this copy. No canvas readback,
  // re-entry into the component tree, or CPU copy on successful GL batches.
  present() {
    const { gl, ctx } = this;
    const { width: w, height: h } = ctx.canvas;
    if (gl.isContextLost() || !w || !h || (ctx as { isContextLost?(): boolean }).isContextLost?.())
      return false;
    if (gl.drawingBufferWidth !== w || gl.drawingBufferHeight !== h)
      throw Error('Root WebGL drawing buffer clamped');
    const texture = this.texture ?? gl.createTexture();
    const fb = this.framebuffer ?? gl.createFramebuffer();
    if (!texture || !fb) throw Error('Root presentation allocation failed');
    this.texture = texture;
    this.framebuffer = fb;
    const previous = gl.getParameter(gl.TEXTURE_BINDING_2D);
    try {
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 1);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, ctx.canvas);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
      gl.blitFramebuffer(0, 0, w, h, 0, h, w, 0, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      if (gl.isContextLost()) return false;
      if (gl.getError() !== gl.NO_ERROR) throw Error('Root presentation failed');
      return true;
    } finally {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
      gl.bindTexture(gl.TEXTURE_2D, previous);
    }
  }
  dispose() {
    this.canvas.removeEventListener('webglcontextlost', this.lost);
    this.canvas.removeEventListener('webglcontextrestored', this.restored);
    if (this.texture) this.gl.deleteTexture(this.texture);
    if (this.framebuffer) this.gl.deleteFramebuffer(this.framebuffer);
  }
}
