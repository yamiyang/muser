import { Element, type Brush, useElement } from '../../../src';

class Row extends Element<{ value: number }> {
  state = { mark: 0 };
  render() {
    return (b: Brush) => {
      const n = this.props.value;
      if (!this.config.alpha) b.rect([0, 0, '100%', '100%'], { fillStyle: n % 2 ? '#d4eae5' : '#e3eaf7' });
      b.rect([2, 2, 9 + ((n * 13) % 82), 8], { fillStyle: this.config.alpha ? '#19857891' : '#116863' });
      b.rect([96 + this.state.mark, 2, 6, 8], { fillStyle: n % 3 ? '#dc7341' : '#374f8a' });
    };
  }
}

class PreconfiguredRow extends Row {
  created() {
    // A canvas can already have an alpha-enabled context when Motmot first
    // asks for the configured opaque context.
    this.canvas.getContext('2d', { alpha: true });
  }
  render() {
    return (b: Brush) => b.rect([this.props.value, 0, 24, 12], { fillStyle: '#e25d4b9c' });
  }
}

interface Frame {
  offset: number;
  edit?: number;
  mode?:
    | 'repeat'
    | 'cover'
    | 'stacked'
    | 'brush'
    | 'raw'
    | 'rotate'
    | 'scale'
    | 'transparent'
    | 'attach'
    | 'preconfigured';
}

class Board extends Element<Frame> {
  failOnce = false;
  sample = '';
  render() {
    return (b: Brush) => {
      const { offset, mode, edit } = this.props;
      useElement(Row, { key: 'header', width: 116, height: 12 })({ value: 18 }).paste({ x: 6, y: 4 });
      for (let i = 0; i < 10; i++) {
        const n = offset + i;
        const special = i === 4;
        const alpha = special && mode === 'transparent';
        const scaled = special && mode === 'scale';
        // Recycle the same ten children when scrolling, including the
        // incoming row whose old pixels may still be in the source band.
        const key = alpha
          ? 'alpha'
          : scaled
          ? 'scaled'
          : 'row' + ((special && mode === 'repeat' ? offset : n) % 10);
        const preconfigured = special && mode === 'preconfigured';
        const child = useElement(preconfigured ? PreconfiguredRow : Row, {
          key: preconfigured ? 'preconfigured' : key,
          width: 116,
          height: 12,
          alpha,
          pixelRatio: scaled ? 1 : this.PR,
        })({ value: n === edit ? n + 23 : n });
        const y = 20 + 12 * i;
        if (special && mode === 'rotate') child.rotate({ angle: Math.PI }).paste({ x: 122, y: y + 12 });
        else child.paste({ x: 6, y });
        if (special && mode === 'attach') child.element.attach(document.createElement('canvas'));
        if (i !== 3) continue;
        if (mode === 'brush') b.rect([44, y + 3, 40, 20], { fillStyle: '#d55529' });
        if (mode === 'raw') {
          const ctx = b.ctx;
          // Public context reads must see the new prefix and an untouched
          // background where later rows will be drawn.
          this.sample = ctx.getImageData(8 * this.PR, y * this.PR, 1, 24 * this.PR).data.join(',');
          ctx.fillStyle = '#395381';
          ctx.fillRect(34 * this.PR, y * this.PR, 22 * this.PR, 18 * this.PR);
        }
        if (this.failOnce) {
          this.failOnce = false;
          b.rect([0, 0, 128, 90], { fillStyle: '#ff00ff' });
          throw Error('interrupted composition');
        }
      }
      if (mode === 'cover' || mode === 'stacked')
        useElement(Row, { key: 'overlay', width: 80, height: 25 })({ value: 11 }).paste({ x: 3, y: 54 });
      if (mode === 'stacked')
        useElement(Row, { key: 'second', width: 42, height: 12 })({ value: 12 }).paste({ x: 48, y: 51 });
    };
  }
}

export default async function draw(canvas: HTMLCanvasElement) {
  const config = { width: 128, height: 144, pixelRatio: 2, backgroundColor: '#27344d' };
  const reference = document.createElement('canvas');
  const board = new Board({ ...config, canvas });
  const full = new Board({ ...config, canvas: reference, cache: false });
  const pixels = (c: HTMLCanvasElement) => c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
  function compare(step: string) {
    const expected = pixels(reference);
    const byte = pixels(canvas).findIndex((v, i) => v !== expected[i]);
    if (byte !== -1) throw Error(step + ' differs from full composition at RGBA byte ' + byte);
    if (board.sample !== full.sample) throw Error(step + ' read stale pixels during composition');
  }
  function frame(offset: number, mode?: Frame['mode'], edit?: number) {
    for (const root of [board, full]) root.init({ offset, mode, edit });
    compare(mode ?? 'offset ' + offset + ', edit ' + edit);
  }

  frame(0);
  frame(1);
  frame(4);
  frame(3);
  frame(3, undefined, 6);
  await Promise.all([board, full].map((root) => root.childMap.row5.setState({ mark: 8 })));
  compare('child update');
  frame(4);
  for (const mode of ['repeat', 'cover', 'brush', 'raw', 'rotate', 'scale', 'transparent'] as const) {
    frame(5, mode);
    frame(6, mode, 10);
    frame(4);
  }

  frame(4, 'cover');
  frame(4, 'cover', 7); // Changing a covered child must not erase the overlay.
  frame(4, 'cover');
  // The cover spans a 3px background gap and parts of three rows. Closing
  // it should restore just those intersections from the original children.
  const ctx = canvas.getContext('2d')!;
  const { drawImage, clearRect } = ctx;
  const draws: number[][] = [];
  const clears: number[][] = [];
  ctx.drawImage = new Proxy(drawImage, {
    apply(target, self, args) {
      draws.push(args.slice(1));
      return Reflect.apply(target, self, args);
    },
  });
  ctx.clearRect = new Proxy(clearRect, {
    apply(target, self, args) {
      clears.push(args);
      return Reflect.apply(target, self, args);
    },
  });
  try {
    frame(4);
  } finally {
    Object.assign(ctx, { drawImage, clearRect });
  }
  const expected = [
    [0, 20, 154, 4, 12, 108, 154, 4],
    [0, 0, 154, 24, 12, 112, 154, 24],
    [0, 0, 154, 22, 12, 136, 154, 22],
  ];
  if (JSON.stringify(draws) !== JSON.stringify(expected) || JSON.stringify(clears) !== '[[6,108,160,50]]')
    throw Error('Unexpected coverage on dismissal: ' + JSON.stringify({ draws, clears }));
  for (const mode of ['raw', 'rotate', 'stacked'] as const) {
    frame(4, 'cover');
    frame(4, mode);
    frame(4);
  }
  frame(4, 'cover');
  frame(4, undefined, 7); // A changed row must be restored in full, beyond the cover.
  frame(4);

  frame(5, 'preconfigured');
  frame(6, 'preconfigured');
  frame(4);
  for (const surface of [canvas, reference]) surface.getContext('2d')!.globalAlpha = 0.6;
  frame(5);
  for (const surface of [canvas, reference]) surface.getContext('2d')!.globalAlpha = 1;
  frame(4);
  for (const surface of [canvas, reference]) surface.width += 2;
  frame(5);
  for (const surface of [canvas, reference]) surface.width -= 2;
  frame(4);

  board.failOnce = true;
  const next = { offset: 5, mode: undefined, edit: undefined };
  try {
    board.init(next);
    throw Error('Expected interrupted composition');
  } catch (error) {
    if (!(error instanceof Error) || error.message !== 'interrupted composition') throw error;
  }
  board.init(next);
  full.init(next);
  compare('retry identical props after failure');
  frame(7, 'attach');
  frame(6);
}
