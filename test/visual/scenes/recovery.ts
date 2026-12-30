import { Element, Muser, useElement, type Brush } from '../../../src';

const colors = ['#bb483c', '#0e9076', '#eaac36', '#73a2c6'];
class Tile extends Element {
  state = { primary: 0, secondary: 2, alternate: false };
  failure?: Error;
  render() {
    return (b: Brush) => {
      const value = this.state.alternate ? this.state.secondary : this.state.primary;
      if (this.failure) throw this.failure;
      b.rect([0, 0, 28, 18], { fillStyle: colors[value] });
    };
  }
}
class Cover extends Element {
  render() {
    return (b: Brush) => b.rect([0, 0, 20, 8], { fillStyle: '#f5f1df' });
  }
}
class Board extends Element {
  state = { x: 4, reverse: false, cover: -1 };
  render() {
    return () => {
      const { x, reverse, cover } = this.state;
      for (const [i, key] of (reverse ? ['b', 'a'] : ['a', 'b']).entries())
        useElement(Tile, { key, width: 28, height: 18 })({}).paste({ x: x + 32 * i, y: 6 });
      if (cover >= 0)
        useElement(Cover, { key: 'cover', width: 20, height: 8 })({}).paste({ x: cover, y: 11 });
    };
  }
}

export default async function draw(canvas: HTMLCanvasElement) {
  for (const direct of [true, false]) await sharedPlacement(direct);
  for (const pixelRatio of [2, 1])
    for (const direct of [true, false]) {
      const backgroundColor = '#183244';
      const root = new Board({ width: 80, height: 30, pixelRatio, canvas, backgroundColor, direct });
      const app = new Muser([root]);
      app.render();
      const tiles = [root.childMap.a, root.childMap.b] as Tile[];
      const reference = document.createElement('canvas');
      reference.width = canvas.width;
      reference.height = canvas.height;
      const ctx = reference.getContext('2d')!;
      ctx.scale(pixelRatio, pixelRatio);
      const pixels = (c: HTMLCanvasElement) => c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
      // Keep an independent model. A dropped write must not change the expected picture.
      const layout = { ...root.state };
      const model = tiles.map((tile) => ({ ...tile.state }));
      function compare(step: string) {
        ctx.fillStyle = backgroundColor;
        ctx.fillRect(0, 0, 80, 30);
        model.forEach((tile, i) => {
          ctx.fillStyle = colors[tile.alternate ? tile.secondary : tile.primary];
          ctx.fillRect(layout.x + 32 * (layout.reverse ? 1 - i : i), 6, 28, 18);
        });
        if (layout.cover >= 0) {
          ctx.fillStyle = '#f5f1df';
          ctx.fillRect(layout.cover, 11, 20, 8);
        }
        const expected = pixels(reference);
        const byte = pixels(canvas).findIndex((v, i) => v !== expected[i]);
        if (byte >= 0) throw Error(`${step}: byte ${byte}, DPR ${pixelRatio}, direct=${direct}`);
      }
      compare('initial');
      const failure = new Error('transient paint failure');
      tiles[1].failure = failure;
      const recolor = () => tiles.map((tile) => tile.setState({ primary: 1 }));
      const failed = Promise.allSettled(recolor());
      try {
        app.flush();
        throw Error('Expected a failed frame');
      } catch (error) {
        if (error !== failure) throw error;
      }
      if ((await failed).some((r) => r.status !== 'rejected' || r.reason !== failure))
        throw Error('Expected both writes to reject with the paint failure');
      compare('interrupted child batch');
      tiles[1].failure = undefined;
      const retry = recolor();
      app.flush();
      await Promise.all(retry);
      model.forEach((tile) => (tile.primary = 1));
      compare('retry identical state');

      let seed = 0x51a7,
        copies = 0;
      const random = (n: number) => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) >>> 8) % n;
      for (let step = 0; step < 96; step++) {
        const writes = [];
        const i = random(2);
        const patch =
          step % 4 === 0
            ? { alternate: !model[i].alternate }
            : random(2)
            ? { primary: random(4) }
            : { secondary: random(4) };
        writes.push(tiles[i].setState(patch));
        Object.assign(model[i], patch);
        if (step % 3 === 0) {
          Object.assign(layout, {
            x: random(21),
            reverse: !layout.reverse,
            cover: step % 6 ? -1 : random(61),
          });
          writes.push(root.setState(layout));
        }
        if (step % 5 === 0) {
          const other = model[1 - i];
          other.alternate = !other.alternate;
          writes.push(tiles[1 - i].setState({ alternate: other.alternate }));
        }
        copies += app.flush();
        await Promise.all(writes);
        compare('frame ' + step);
      }
      if (copies > 0 !== direct) throw Error('Unexpected direct path coverage');
      app.destroy();
    }
}
// Place the same node twice, with a different dependency in each copy.
class Shared extends Element<{ left: boolean }> {
  state = { a: 0, b: 0 };
  render() {
    return (b: Brush) =>
      b.rect([0, 0, 10, 10], { fillStyle: colors[this.props.left ? this.state.a : this.state.b] });
  }
}

class Pair extends Element {
  render() {
    const draw = useElement(Shared, { key: 'tile', width: 10, height: 10 });
    return () => {
      draw({ left: true }).paste();
      draw({ left: false }).paste({ x: 10 });
    };
  }
}

async function sharedPlacement(direct: boolean) {
  const canvas = document.createElement('canvas');
  const root = new Pair({ canvas, width: 20, height: 10, pixelRatio: 1, direct });
  const app = new Muser([root]);
  app.render();
  for (const patch of [{ a: 1 }, { b: 2 }]) {
    const pending = root.childMap.tile.setState(patch);
    app.flush();
    await pending;
    const ctx = canvas.getContext('2d')!;
    const rgb = (x: number) => [...ctx.getImageData(x, 0, 1, 1).data.slice(0, 3)].join();
    if (rgb(0) !== '14,144,118' || rgb(10) !== ('a' in patch ? '187,72,60' : '234,172,54'))
      throw Error('Lost a dependency of a repeated child');
  }
  app.destroy();
}
