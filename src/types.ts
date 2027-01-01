import type { Brush } from './brush';

export type Canvas = HTMLCanvasElement | OffscreenCanvas;
export type Values = Record<string, unknown>;
export type Painter = (brush: Brush) => void;
export interface ElementConfig {
  canvas?: Canvas | string;
  key?: string;
  width?: number;
  height?: number;
  alpha?: boolean;
  backgroundColor?: string;
  cache?: boolean;
  /** Auto-detect exposed state updates. Set false to disable for this subtree. */
  direct?: boolean;
  pixelRatio?: number;
  /** Follow a DOM canvas's CSS size and device pixel ratio. Size both axes
   * in CSS independently of the canvas's intrinsic width and height. */
  autoResize?: boolean;
  /** Allow native scrolling without waiting for wheel handlers on this root. */
  passiveWheel?: boolean;
}
export interface Offset {
  x?: number;
  y?: number;
}
export type Dispose = () => void;
export function isDOM(canvas: Canvas): canvas is HTMLCanvasElement {
  return typeof HTMLCanvasElement !== 'undefined' && canvas instanceof HTMLCanvasElement;
}
