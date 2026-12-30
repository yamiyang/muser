import { disposeAll, type Element } from './element';
import type { Dispose, Values } from './types';
import { receive } from './worker/bridge';

export type Plugin = (app: Muse) => void | Dispose;

export class Muse {
  private extensions = new Map<Plugin, Dispose>();
  private disconnect?: Dispose;
  private closed = false;
  constructor(readonly childs: Element[]) {
    if (childs.some((node) => typeof node.config.canvas === 'string')) this.disconnect = receive(this);
  }
  render(props: Values = {}) {
    if (this.closed) throw new Error('Application has been destroyed');
    for (const node of this.childs) node.init(props);
  }
  /** Commit queued setState calls inside an existing frame. Returns the number
   * of components copied straight to a root, excluding ordinary repaints. */
  flush() {
    if (this.closed) throw new Error('Application has been destroyed');
    let direct = 0;
    for (const node of this.childs) if (node.view.frames.flush()) direct += node.view.directCount;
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
export function usePlugin(app: Muse, plugin: Plugin) {
  return app.use(plugin);
}
