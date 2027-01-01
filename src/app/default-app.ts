import { createApp as mount, type FullscreenOptions, type Options } from './app';
import { uiHost } from 'motmot-ui';

/** Create a fullscreen app or mount it on a caller-supplied canvas. */
export function createApp(options?: FullscreenOptions): ReturnType<typeof mount>;
export function createApp(canvas: HTMLCanvasElement, options?: Options): ReturnType<typeof mount>;
export function createApp(target?: HTMLCanvasElement | FullscreenOptions, options: Options = {}) {
  if (target && 'getContext' in target) {
    return mount(target, { ...options, controls: options.controls ?? uiHost });
  }
  return mount({ ...target, controls: target?.controls ?? uiHost });
}
