import { disposeAll, type RenderNode } from './render/node';
import type { Dispose, Values } from './types';
import { receive } from './worker/bridge';

export type Plugin = (app: Mot) => void | Dispose;

export class Mot {
  private extensions = new Map<Plugin, Dispose>();
  private disconnect?: Dispose;
  private closed = false;
  constructor(readonly childs: RenderNode[]) {
    if (childs.some((node) => typeof node.config.canvas === 'string')) this.disconnect = receive(this);
  }
  render(props: Values = {}) {
    this.commit(props);
  }
  /** Commit queued setState calls inside an existing frame. Returns the number
   * of components copied straight to a root, excluding ordinary repaints. */
  flush() {
    return this.commit();
  }
  // Roots have independent canvases and frame promises. Commit each one
  // before rethrowing the first error. A successful root stays committed.
  private commit(props?: Values) {
    if (this.closed) throw new Error('Application has been destroyed');
    let direct = 0;
    let failed = false;
    let first: unknown;
    for (const node of this.childs) {
      try {
        if (props !== undefined) node.init(props);
        else if (node.view.frames.flush()) direct += node.view.directCount;
      } catch (error) {
        if (!failed) first = error;
        failed = true;
      }
    }
    if (failed) throw first;
    return direct;
  }
  use(plugin: Plugin) {
    if (this.closed) throw new Error('Application has been destroyed');
    if (!this.extensions.has(plugin)) {
      const cleanup = plugin(this);
      this.extensions.set(plugin, () => {
        if (cleanup) cleanup();
      });
    }
    return this;
  }
  destroy() {
    if (this.closed) return;
    this.closed = true;
    const plugins = Array.from(this.extensions.values()).reverse();
    this.extensions.clear();
    disposeAll([() => this.disconnect?.(), ...plugins, ...this.childs.map((node) => () => node.destroy())]);
  }
}
export function usePlugin(app: Mot, plugin: Plugin) {
  return app.use(plugin);
}
