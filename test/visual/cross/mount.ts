import { Element, Muser, useElement, type Brush } from '../../../src';

// More unique labels than a single page. Alternate opaque and transparent
// tiles and put some ink well outside its bounds. Compare every byte to
// independent local canvases, including intermediate reads during mount.
export async function mount() {
  // Exercise both lazy small containers and preallocated intermediates.
  for (const [columns, ratio] of [
    [24, 1],
    [32, 1],
    [32, 2],
  ]) {
    const width = columns * 28;
    const runs: { pixels: Uint8ClampedArray[]; events: string[] }[] = [];
    for (const direct of [false, true]) {
      const canvas = document.createElement('canvas');
      const pixels: Uint8ClampedArray[] = [];
      const events: string[] = [];
      runs.push({ pixels, events });
      const capture = (ctx: CanvasRenderingContext2D) =>
        pixels.push(ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height).data);
      class Label extends Element<{ index: number }> {
        state = { step: 0 };
        created() {
          events.push('create' + this.props.index);
        }
        rendered() {
          events.push('mount' + this.props.index);
          if (this.props.index === 51) capture(this.view.parent!.context);
        }
        updated() {
          events.push('update' + this.props.index);
        }
        destroyed() {
          events.push('destroy' + this.props.index);
        }
        render() {
          return (b: Brush) => {
            const n = this.props.index;
            const color = this.state.step ? '#438bef' : n % 3 ? '#456' : '#fb6342';
            if (n % 5) b.circleRect([0, 0, 26, 22, (n % 4) + 1.5], { fillStyle: color });
            b.text((n % 4 ? '' : 'overhang') + (n + this.state.step), [13, 11], {
              font: 'italic 13pr monospace',
              fillStyle: '#ffffff',
              textAlign: 'center',
              textBaseline: 'middle',
            });
          };
        }
      }
      class Strip extends Element<{ row: number }> {
        render() {
          return (b: Brush) => {
            for (let i = 0; i < columns; i++) {
              const index = this.props.row * columns + i;
              useElement(Label, { key: String(i), width: 26, height: 22, alpha: index % 2 === 0 })({
                index,
              }).paste({ x: i * 28 });
              if (index === 18) b.rect([0, 0, 19, 9], { fillStyle: '#37a' });
            }
          };
        }
      }
      class Board extends Element {
        render() {
          return () => {
            for (let row = 0; row < 10; row++)
              useElement(Strip, { key: String(row), width, height: 24, alpha: true })({ row }).paste({
                y: row * 24,
              });
          };
        }
      }
      const root = new Board({ canvas, direct, pixelRatio: ratio, width, height: 240, alpha: true });
      const app = new Muser([root]);
      try {
        app.render();
        capture(canvas.getContext('2d')!);
        const strip = root.childMap['7'];
        const pending = strip.childMap['22'].setState({ step: 1 });
        app.flush();
        await pending;
        capture(canvas.getContext('2d')!);
        capture(strip.childMap['20'].context);
      } finally {
        app.destroy();
      }
    }
    const [reference, actual] = runs;
    if (actual.events.join() !== reference.events.join() || actual.pixels.length !== 4)
      throw Error('Mount lifecycle diverged');
    actual.pixels.forEach((frame, i) => {
      const expected = reference.pixels[i];
      const byte = frame.findIndex((x, j) => expected[j] !== x);
      if (frame.length !== expected.length || byte !== -1)
        throw Error(
          `Mount ${columns} columns at DPR ${ratio}, frame ${i} byte ${byte} got ${frame[byte]} vs ${expected[byte]}`
        );
    });
  }
}
