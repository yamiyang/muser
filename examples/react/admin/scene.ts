export const family = 'Arial, "PingFang SC", sans-serif';
export type Page = 'overview' | 'orders' | 'inventory';
export type Rect = { x: number; y: number; w: number; h: number };
export type Hit = Rect & { id: string; label: string };
export type Item =
  | (Rect & { kind: 'box'; fill: string; radius?: number; stroke?: string })
  | {
      kind: 'text';
      x: number;
      y: number;
      value: string;
      size: number;
      color: string;
      bold?: boolean;
      align?: 'left' | 'center' | 'right';
      width?: number;
    }
  | (Rect & { kind: 'path'; d: string; fill?: string; stroke?: string; line?: number });
// Item coordinates are local to the panel. Text x is the alignment anchor,
// y is the vertical center. Path data starts at its own local (0,0).
// Panel backgrounds are opaque. Panel order is paint order.
export interface Panel extends Rect {
  key: string;
  fill: string;
  items: Item[];
  hits: Hit[];
}
export type Mount = (
  host: HTMLElement,
  width: number,
  height: number,
  ratio: number
) => {
  render(panels: Panel[], done: () => void): void;
  destroy(): void;
};
