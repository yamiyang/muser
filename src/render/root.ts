import type { Canvas } from '../types';

// An exclusive renderer owns its root context (e.g. WebGL2). The View still
// tracks its reads, frame completion, lifecycle and retries. It must never
// acquire a Canvas 2D context or clear this surface behind the renderer.
export class RootRenderer {
  constructor(readonly draw: (canvas: Canvas) => void) {}
}
