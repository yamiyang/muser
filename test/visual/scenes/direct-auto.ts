import { type Brush, Element, useElement } from '../../../src';

class Tile extends Element {
  state = { x: 0 };
  render() {
    return (b: Brush) => {
      if (!this.config.alpha) b.rect([0, 0, 48, 40], { fillStyle: '#153f38' });
      b.rect([this.state.x, 0, 24, 40], { fillStyle: this.config.alpha ? '#168265aa' : '#ee7744' });
    };
  }
}

class Row extends Element {
  paints = 0;
  render() {
    const a = useElement(Tile, { key: 'a', width: 48, height: 40, alpha: true });
    const b = useElement(Tile, { key: 'b', width: 48, height: 40 });
    return () => {
      this.paints++;
      a({}).paste({ x: 4, y: 4 });
      b({}).paste({ x: 60, y: 4 });
    };
  }
}

class Board extends Element<{ x: number; cover: 'none' | 'tile' | 'brush' }> {
  paints = 0;
  get row() {
    return this.childMap.row as Row;
  }
  render() {
    const row = useElement(Row, { key: 'row', width: 112, height: 48, alpha: true });
    const overlay = useElement(Tile, { key: 'overlay', width: 48, height: 40 });
    return (b: Brush) => {
      this.paints++;
      const { x, cover } = this.props;
      row({}).paste({ x, y: 12 });
      if (cover === 'tile') overlay({}).paste({ x: x + 76, y: 26 });
      if (cover === 'brush') b.rect([x + 68, 24, 32, 24], { fillStyle: '#addfc6' });
    };
  }
}

export default async function draw(canvas: HTMLCanvasElement) {
  const config = { width: 192, height: 76, pixelRatio: 2, alpha: true };
  const reference = document.createElement('canvas');
  const board = new Board({ ...config, canvas });
  const full = new Board({ ...config, canvas: reference, direct: false });
  const pixels = (c: HTMLCanvasElement) => c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
  function compare(step: string) {
    const expected = pixels(reference);
    const byte = pixels(canvas).findIndex((v, i) => v !== expected[i]);
    if (byte !== -1) throw Error(step + ' differs from full composition at RGBA byte ' + byte);
  }
  function place(x: number, cover: Board['props']['cover']) {
    for (const root of [board, full]) root.init({ x, cover });
    compare('Move to ' + x + ' with ' + cover);
  }
  async function update(changes: { a?: number; b?: number }, direct: boolean) {
    const step = 'Move ' + JSON.stringify(changes);
    const before = [board.paints, board.row.paints, full.paints, full.row.paints];
    for (const key of Object.keys(changes)) {
      if (board.row.childMap[key].canRenderDirect() !== direct || full.row.childMap[key].canRenderDirect())
        throw Error(step + ' selected the wrong path for ' + key);
    }
    await Promise.all(
      [board, full].flatMap(({ row }) =>
        Object.entries(changes).map(([key, x]) => row.childMap[key].setState({ x }))
      )
    );
    compare(step);
    if (full.paints !== before[2] + 1 || full.row.paints !== before[3] + 1)
      throw Error(step + ' should repaint both reference parents once');
    const expected = direct ? 0 : 1;
    if (board.paints !== before[0] + expected || board.row.paints !== before[1] + expected)
      throw Error(step + ' expected ' + expected + ' paint(s) for each parent');
  }

  place(12, 'none');
  // The second tile is pasted later but never touches the transparent first tile.
  await update({ a: 12 }, true);
  await update({ a: 24 }, true);
  await update({ b: 16 }, true);
  place(56, 'none'); // The cached row must contain the latest pixels after the move.
  place(56, 'tile');
  await update({ b: 0 }, false);
  place(56, 'none');
  await update({ b: 24 }, true);

  // Both invalidations are queued before the same animation frame.
  await update({ a: 4, b: 8 }, true);
  place(28, 'brush');
  await update({ b: 20 }, false);
}
