import type { RenderNode, Brush } from 'motmot/core';
import type { LayoutNode } from 'motmot-layout';
import type { ControlProps, Style } from './nodes';
import type { SemanticRole } from './semantics';

/** Optional services supplied by a UI library. One adapter per application, never a global registry. */
export interface ControlHost {
  measure?(control: ControlProps<any>, style: Style, brush: Brush, ratio: number): LayoutNode['measure'];
  describe?(
    element: RenderNode | undefined,
    props: object,
    zh: boolean
  ): {
    role?: SemanticRole;
    name?: string;
    disabled?: boolean;
    checked?: boolean;
    private?: boolean;
    focusable?: boolean;
    editor?: { readonly editing: boolean };
    activate?: () => void;
  };
  focus?(element: RenderNode): boolean;
  select?(element: RenderNode, start?: number, end?: number): boolean;
  tabStop?(control: ControlProps<any>): boolean;
  focusVisible?(element: RenderNode): void;
  bindTraversal?(
    canvas: HTMLCanvasElement,
    move: (reverse: boolean, active?: RenderNode) => boolean
  ): () => void;
  active?(canvas: HTMLCanvasElement): RenderNode | undefined;
  editing?(canvas: HTMLCanvasElement): boolean;
  blur?(canvas: HTMLCanvasElement): void;
  blurDetached?(canvas: HTMLCanvasElement): void;
  dismiss?(canvas: HTMLCanvasElement): boolean;
}
