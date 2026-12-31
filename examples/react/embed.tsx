// Adapter for the all-Canvas site. The React subtree is the same as the standalone Vite demo.
import { createRoot, type Frame } from 'motmot-react';
import { Track } from './Track';

export function mount(canvas: HTMLCanvasElement, english: boolean, onFrame: (f: Frame) => void) {
  const root = createRoot(canvas, { width: 1, height: 272 });
  return {
    render(width: number, ratio: number, worker: boolean, cache: boolean) {
      root.render(<Track width={width} english={english} />, {
        width,
        height: 272,
        pixelRatio: ratio,
        worker,
        cache,
        onFrame,
      });
    },
    destroy: root.unmount,
  };
}
