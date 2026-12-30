import { Element, regions, type Region } from '../../../src';

interface Stripe extends Region {
  id: number;
}

class List extends Element<{ items: Stripe[] }> {
  paints = 0;
  targets = new Set<HTMLCanvasElement>();
  render() {
    return regions(
      () => this.props.items,
      (ctx, { id, w, h }) => {
        this.paints++;
        this.targets.add(ctx.canvas);
        ctx.fillStyle = id % 2 ? '#206968b0' : '#e87838b0';
        // Paint across the left edge to check clipping. The transparent
        // remainder must replace, rather than blend with, the row below.
        ctx.fillRect(-2, 2, 8 + ((id * 7) % (w - 8)), h - 4);
      },
      (item) => item.id
    );
  }
}

function rows(ids: number[], w = 84): Stripe[] {
  return [
    ...ids.map((id, i) => ({
      id,
      x: 6,
      y: 6 + i * 14,
      w,
      h: 14,
      fill: id % 3 ? undefined : '#57699455',
    })),
    // Unchanged pixels outside the destination must survive the copy.
    { id: 17, x: 98, y: 6, w: 20, h: 84, fill: '#183652' },
  ];
}

export default function draw(canvas: HTMLCanvasElement) {
  const config = { width: 124, height: 96, alpha: true, pixelRatio: 2 };
  const reference = document.createElement('canvas');
  const list = new List({ ...config, canvas });
  const full = new List({ ...config, canvas: reference, cache: false });
  const pixels = (c: HTMLCanvasElement) => c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
  function compare(step: string) {
    const expected = pixels(reference);
    const actual = pixels(canvas);
    if (actual.length !== expected.length) throw Error(step + ' has different surface sizes');
    const byte = actual.findIndex((v, i) => v !== expected[i]);
    if (byte !== -1) throw Error(step + ' differs from a full repaint at RGBA byte ' + byte);
  }
  function frame(step: string, items: Stripe[], paints?: number) {
    for (const root of [list, full]) {
      root.paints = 0;
      root.init({ items });
    }
    if (full.paints !== items.length) throw Error(step + ' skipped a reference region');
    if (paints !== undefined && list.paints !== paints)
      throw Error(step + ' repainted ' + list.paints + ' regions');
    compare(step);
  }

  frame('initial', rows([0, 1, 2, 3, 4, 5]));
  frame('scroll up', rows([1, 2, 3, 4, 5, 6]), 1);
  frame('scroll down', rows([0, 1, 2, 3, 4, 5]), 1);
  frame('move and replace', rows([1, 2, 3, 9, 5, 6]));
  const overlay = { id: 19, x: 50, y: 12, w: 66, h: 72, fill: '#efc07299' };
  frame('cover rows', [...rows([1, 2, 3, 9, 5, 6]), overlay], 1);
  frame('scroll behind overlay', [...rows([2, 3, 9, 5, 6, 7]), overlay], 2);
  frame('remove overlay', rows([2, 3, 9, 5, 6, 7]), 0);
  frame('narrow rows', rows([2, 3, 9, 5, 6, 7], 76));
  for (const root of [list, full]) root.resize(128, 100);
  compare('resize surface');
  frame('scroll after resize', rows([3, 9, 5, 6, 7, 8], 76), 1);
  largeRows();
}

function largeRows() {
  // Keep the reference image small. These two detached surfaces exercise
  // scrolling more than a megapixel in one overlapping run at DPR 2.
  const config = { width: 1124, height: 580, pixelRatio: 2, alpha: false };
  const list = new List({ ...config, canvas: document.createElement('canvas') });
  const full = new List({ ...config, canvas: document.createElement('canvas'), cache: false });
  const marker = { id: 61, x: 704, y: 40, w: 392, h: 470, fill: '#efc072' };
  function scroll(offset: number, edited = false, covered = false) {
    const items = Array.from({ length: 10 }, (_, i) => {
      const n = offset + i;
      const id = edited && n === 6 ? 73 : n;
      const fill = id % 2 ? '#d6eae2' : '#e4eaf8';
      return { id, x: 12, y: 10 + i * 56, w: 1100, h: 56, fill };
    });
    if (covered) items.push(marker);
    for (const root of [list, full]) root.init({ items });
  }
  function pixels(root: List) {
    const c = root.context;
    return new Uint32Array(c.getImageData(0, 0, c.canvas.width, c.canvas.height).data.buffer);
  }
  function compare(step: string) {
    const a = pixels(list),
      b = pixels(full);
    for (let i = 0; i < a.length; i++)
      if (a[i] !== b[i]) throw Error('Large ' + step + ' differs from a full repaint at pixel ' + i);
  }

  scroll(0);
  list.targets.clear();
  list.paints = 0;
  scroll(1);
  scroll(3);
  if (list.paints !== 3 || list.targets.size !== 1 || list.targets.has(list.canvas as HTMLCanvasElement))
    throw Error('Large shifts should draw three incoming rows on one reusable strip');
  compare('forward shift');
  scroll(2);
  compare('reverse shift');
  scroll(2, true);
  compare('single edit');
  scroll(3, true);
  scroll(4, true, true);
  compare('overlay');
  scroll(5, true);
  scroll(3, true);
  compare('scroll after uncovering');
  for (let i = 4; i <= 15; i++) scroll(i);
  compare('circular strip wrap');
  for (let i = 14; i >= 1; i--) scroll(i);
  compare('reverse wrap');
  list.destroy();
  full.destroy();
}
