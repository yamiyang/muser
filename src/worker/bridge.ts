import type { Muse } from '../muse';
import type { Values } from '../types';

export class WorkerBridge {
  readonly worker: Worker;
  readonly canvasMap: Record<string, OffscreenCanvas> = Object.create(null);
  on: Record<string, (payload: unknown) => void> = Object.create(null);
  /** Native worker failures. Custom messages named "error" still go to on.error. */
  onerror?: (event: ErrorEvent) => void;
  onmessageerror?: (event: MessageEvent) => void;
  private closed = false;
  private readonly failed = (event: ErrorEvent) => this.onerror?.(event);
  private readonly unreadable = (event: MessageEvent) => this.onmessageerror?.(event);
  constructor(script: string | URL, canvases: Record<string, HTMLCanvasElement>, options?: WorkerOptions) {
    this.worker = new Worker(script, options);
    this.worker.addEventListener('error', this.failed);
    this.worker.addEventListener('messageerror', this.unreadable);
    this.worker.onmessage = ({ data }) => {
      if (this.closed) return;
      const event = typeof data === 'string' ? data : data?.event;
      if (Object.prototype.hasOwnProperty.call(this.on, event)) this.on[event](data?.data);
    };
    try {
      for (const [name, canvas] of Object.entries(canvases))
        this.canvasMap[name] = canvas.transferControlToOffscreen();
      this.emit('init', this.canvasMap, Object.values(this.canvasMap));
    } catch (error) {
      this.destroy();
      throw error;
    }
  }
  emit(event: string, data?: unknown, transfer: Transferable[] = []) {
    if (this.closed) throw new Error('WorkerBridge has been destroyed');
    this.worker.postMessage({ event, data }, transfer);
  }
  render(props: Values = {}) {
    this.emit('render', props);
  }
  destroy() {
    if (this.closed) return;
    this.closed = true;
    this.worker.onmessage = null;
    this.worker.removeEventListener('error', this.failed);
    this.worker.removeEventListener('messageerror', this.unreadable);
    this.worker.terminate();
  }
}

export function receive(app: Muse) {
  if (typeof document !== 'undefined') throw new Error('Named canvases must be bound inside a Worker');
  let ready = false;
  const handle = (event: MessageEvent) => {
    const message = event.data;
    try {
      if (message?.event === 'init') {
        ready = false;
        // Check all names before replacing any surface.
        const bindings = [];
        for (const node of app.childs) {
          const name = node.config.canvas;
          if (typeof name !== 'string') continue;
          const canvas = message.data?.[name];
          if (!(canvas instanceof OffscreenCanvas)) throw new Error('Missing worker canvas: ' + name);
          bindings.push({ node, canvas });
        }
        for (const { node, canvas } of bindings) node.attach(canvas);
        ready = true;
      } else if (message?.event === 'render') {
        if (!ready) throw new Error('Initialize worker canvases before rendering');
        app.render(message.data);
      } else if (message?.event === 'destroy') app.destroy();
    } catch (error) {
      // Later listeners can publish an ImageBitmap for this very message.
      // Suppress that publication while preserving native worker error reporting.
      event.stopImmediatePropagation();
      throw error;
    }
  };
  self.addEventListener('message', handle);
  return () => self.removeEventListener('message', handle);
}
