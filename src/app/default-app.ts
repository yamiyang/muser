import { createApp as mount, type Options } from './app';
import { uiHost } from 'motmot-ui/native';

/** The convenience entry point includes the standard UI library. */
export function createApp(canvas: HTMLCanvasElement, options: Options = {}): ReturnType<typeof mount> {
  return mount(canvas, { ...options, controls: options.controls ?? uiHost });
}
