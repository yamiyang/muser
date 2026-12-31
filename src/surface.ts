import { Canvas, isDOM } from './types';

export function allocate(): Canvas {
  if (typeof OffscreenCanvas === 'function') return new OffscreenCanvas(1, 1);
  if (typeof document !== 'undefined') return document.createElement('canvas');
  throw new Error('Rendering requires a canvas or OffscreenCanvas');
}

export function checkSize(width: number, height: number, scale: number) {
  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    !Number.isFinite(scale) ||
    width < 0 ||
    height < 0 ||
    scale <= 0
  )
    throw new RangeError('Invalid canvas dimensions or pixel ratio');
}
export function createSurface(width: number, height: number, scale: number) {
  checkSize(width, height, scale);
  if (typeof OffscreenCanvas === 'function')
    return new OffscreenCanvas(Math.round(width * scale), Math.round(height * scale));
  const canvas = allocate();
  resize(canvas, width, height, scale);
  return canvas;
}
export function resize(canvas: Canvas, width: number, height: number, scale: number, setStyle = true) {
  checkSize(width, height, scale);
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  if (setStyle && isDOM(canvas)) {
    canvas.style.width = width + 'px';
    canvas.style.height = height + 'px';
  }
}

export function context(canvas: Canvas, alpha: boolean) {
  const ctx = canvas.getContext('2d', { alpha });
  if (!ctx) throw new Error('Canvas 2D context is unavailable');
  return ctx as CanvasRenderingContext2D;
}

export function saved<T>(ctx: CanvasRenderingContext2D, fn: () => T): T {
  ctx.save();
  try {
    return fn();
  } finally {
    ctx.restore();
  }
}
