import type { Muse } from '../muse';
import type { Values } from '../types';

export class WorkerBridge {
  readonly worker: Worker;
  readonly canvasMap: Record<string, OffscreenCanvas> = Object.create(null);
  on: Record<string, (payload: unknown) => void> = Object.create(null);
  constructor(script: string | URL, canvases: Record<string, HTMLCanvasElement>, options?: WorkerOptions) {
    this.worker = new Worker(script, options);
    this.worker.onmessage = ({ data }) => {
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
    this.worker.postMessage({ event, data }, transfer);
  }
  render(props: Values = {}) {
    this.emit('render', props);
  }
  destroy() {
    this.worker.terminate();
  }
}

export function receive(app: Muse) {
  if (typeof document !== 'undefined') throw new Error('Named canvases must be bound inside a Worker');
  const handle = ({ data: message }: MessageEvent) => {
    if (message?.event === 'init') {
      for (const node of app.childs) {
        const name = node.config.canvas;
        if (typeof name !== 'string') continue;
        const canvas = message.data[name];
        if (!(canvas instanceof OffscreenCanvas)) throw new Error('Missing worker canvas: ' + name);
        node.attach(canvas);
      }
    } else if (message?.event === 'render') {
      app.render(message.data);
    } else if (message?.event === 'destroy') app.destroy();
  };
  self.addEventListener('message', handle);
  return () => self.removeEventListener('message', handle);
}
