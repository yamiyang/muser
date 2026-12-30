import { Element, regions, type Region } from '../../../src';

interface Stripe extends Region {
  id: number;
}

function paintStripe(ctx: CanvasRenderingContext2D, { id, w, h }: Stripe) {
  ctx.fillStyle = id % 2 ? '#206968b0' : '#e87838b0';
  // Paint across the left edge to check clipping. The transparent
  // remainder must replace, rather than blend with, the row below.
  ctx.fillRect(-2, 2, 8 + ((id * 7) % (w - 8)), h - 4);
}

class List extends Element<{ items: Stripe[] }> {
  paints = 0;
  targets = new Set<HTMLCanvasElement>();
  render() {
    return regions(
      () => this.props.items,
      (ctx, item) => {
        this.paints++;
        this.targets.add(ctx.canvas);
        paintStripe(ctx, item);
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
  clippedRows();
  largeRows();
}

function clippedRows() {
  const canvas = document.createElement('canvas');
  const ratio = 1.25;
  const list = new List({ canvas, width: 26, height: 26, pixelRatio: ratio, alpha: true });
  const reference = document.createElement('canvas');
  reference.width = canvas.width;
  reference.height = canvas.height;
  const ctx = reference.getContext('2d')!;
  const pixels = (c: HTMLCanvasElement) => c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
  function frame(step: string, items: Stripe[], paints: number) {
    list.paints = 0;
    list.init({ items });
    if (list.paints !== paints) throw Error(step + ' painted ' + list.paints + ' regions');
    // The reference uses native Canvas clipping for every item, including
    // off-canvas ones. It deliberately does not share regions()'s culling.
    ctx.clearRect(0, 0, reference.width, reference.height);
    for (const item of items) {
      ctx.save();
      ctx.translate(item.x * ratio, item.y * ratio);
      ctx.scale(ratio, ratio);
      ctx.beginPath();
      ctx.rect(0, 0, item.w, item.h);
      ctx.clip();
      if (item.fill) {
        ctx.fillStyle = item.fill;
        ctx.fillRect(0, 0, item.w, item.h);
      }
      paintStripe(ctx, item);
      ctx.restore();
    }
    const expected = pixels(reference);
    const byte = pixels(canvas).findIndex((v, i) => v !== expected[i]);
    if (byte !== -1) throw Error(step + ' differs from native Canvas at RGBA byte ' + byte);
  }
  const windowAt = (top: number) =>
    Array.from({ length: 12 }, (_, id) => ({ id, x: 0, y: (id - top) * 8, w: 24, h: 8 }));
  // 26 logical pixels round up to 33 backing pixels. Keep the sliver at
  // x = 26, the reversed clip and partial rows on both sides of the strip.
  frame(
    'fractional edges',
    [
      ...windowAt(3.5),
      { id: 21, x: 26, y: 0, w: 10, h: 18, fill: '#f5e222' },
      { id: 22, x: 31, y: 32, w: -12, h: -13, fill: '#84237684' },
      { id: 23, x: 51, y: 0, w: -12, h: 18, fill: '#fff' },
    ],
    6
  );
  frame('all rows outside', windowAt(20), 0);
  frame('return to rows', windowAt(4), 4);
  list.resize(26, 24, ratio);
  reference.height = canvas.height;
  frame('aligned scroll', windowAt(5), 1);
  frame('reverse scroll', windowAt(4), 1);
  list.destroy();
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
