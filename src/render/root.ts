import type { RenderNode } from './node';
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

// An adapter supplies this narrow command stream only for retained
// components whose scene transaction is already open. Dynamic children
// can request a postorder commit during the callback.
export interface ComponentBatch {
  changes?: object[] & {
    programInstances?: number;
    transformInstances?: number;
    packedInstances?: number;
    loopInstances?: number;
    cpuInstances?: number;
  };
  active?: RenderNode;
  finishActive?: () => void;
}

// Non-raster children contribute to a retained scene owned by an ancestor.
// They participate in an ordinary commit, without a per-node canvas or frame.
export class ComponentRenderer {
  /** @internal */
  declare readonly stream?: ComponentBatch;
  /** @internal */
  declare readonly target?: object;
  constructor(readonly draw: () => void) {}
}
