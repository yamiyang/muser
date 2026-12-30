import type { Canvas } from '../types';

// An exclusive renderer owns its root context (e.g. WebGL2). The View still
// tracks its reads, frame completion, lifecycle and retries. It must never
// acquire a Canvas 2D context or clear this surface behind the renderer.
export class RootRenderer {
  constructor(
    readonly draw: (canvas: Canvas) => void,
    /** Resubmit after independent retained children change. No parent inputs changed. */
    readonly refresh?: (canvas: Canvas, update: () => void) => void
  ) {}
}

// Non-raster children contribute to a retained scene owned by an ancestor.
// They participate in an ordinary commit, without a per-node canvas or frame.
export class ComponentRenderer {
  constructor(readonly draw: () => void) {}
}
