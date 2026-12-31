import { Element, Muser, useElement, type Brush } from '../../../src';

// Match a private intermediate bitmap even if its children change later.
// Use a canvas supplied by the caller so we can inspect actual copies
// without asking the engine to expose its private surfaces.
export async function strips() {
  if (typeof OffscreenCanvas !== 'function') return;
  for (const mode of [
    'read',
    'replace',
    'rotate',
    'fade',
    'clip',
    'overlap',
    'fraction',
    'update',
    'retry',
  ]) {
    const render = async (direct: boolean) => {
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d')!;
      const frames: Uint8ClampedArray[] = [];
      const capture = (c: CanvasRenderingContext2D) =>
        frames.push(c.getImageData(0, 0, c.canvas.width, c.canvas.height).data);
      const lifecycle: string[] = [];
      let copies = 0;
      const copy = ctx.drawImage;
      ctx.drawImage = function (this: CanvasRenderingContext2D, ...args: Parameters<typeof copy>) {
        copies++;
        Reflect.apply(copy, this, args);
      } as typeof copy;
      class Tile extends Element<{ id: number; active: boolean }> {
        state = { value: 0 };
        render() {
          return (b: Brush) => {
            lifecycle.push('paint' + this.props.id);
            b.circleRect([0, 0, 28, 24, 4], {
              fillStyle: this.state.value || this.props.active ? '#ec5233' : '#234567',
            });
          };
        }
        rendered() {
          lifecycle.push('ready' + this.props.id);
        }
        destroyed() {
          lifecycle.push('destroy' + this.props.id);
        }
      }
      let failed = false;
      class Row extends Element {
        state = { active: false };
        render() {
          return () => {
            const active = !!this.state.active;
            for (let i = 0; i < 30; i++) {
              const tile = useElement(Tile, { key: String(i), alpha: true, width: 28, height: 24 });
              const x = mode === 'overlap' ? 24 * i : i * 30;
              tile({ id: i, active }).paste({ x });
              if (active && !failed && i === 1) {
                failed = true;
                throw Error('interrupted');
              }
            }
          };
        }
      }
      class Board extends Element {
        render() {
          const make = useElement(Row, {
            key: 'row',
            width: mode === 'clip' ? 887 : 900,
            height: 24,
            alpha: true,
          });
          return () => {
            const row = make({});
            if (mode === 'rotate') row.rotate({ angle: 0.03 });
            if (mode === 'fade') ctx.globalAlpha = 0.42;
            row.paste({ x: mode === 'fraction' ? 3.5 : 4, y: 2 });
          };
        }
      }
      const root = new Board({ canvas, width: 920, height: 58, alpha: true, pixelRatio: 1, direct });
      const app = new Muser([root]);
      try {
        app.render();
        capture(ctx);
        if (mode === 'read' && direct && copies !== 30)
          throw Error('Expected a single pass from private tiles to root, saw ' + copies);
        const row = root.childMap.row;
        if (mode === 'retry') {
          const failedUpdate = row.setState({ active: true });
          try {
            app.flush();
            throw Error('Expected the interrupted update to fail');
          } catch (error) {
            if (!(error instanceof Error) || error.message !== 'interrupted') throw error;
          }
          if (
            await failedUpdate.then(
              () => true,
              () => false
            )
          )
            throw Error('Failed frame resolved');
          capture(ctx);
          capture(row.context);
          if (frames[2][(6 * 900 + 6) * 4] !== 0x23) throw Error('Prior strip lost after a failed repaint');
          const retry = row.setState({ active: true });
          app.flush();
          await retry;
          capture(ctx);
          if (frames[3][(8 * 920 + 10) * 4] !== 0xec) throw Error('Retry did not publish new pixels');
        } else if (mode === 'replace') {
          // Removing a source must not erase its last committed image.
          row.childMap['5'].destroy();
        } else if (mode === 'update') {
          const done = row.childMap['7'].setState({ value: 1 });
          app.flush();
          await done;
          capture(ctx);
        }
        capture(row.context);
        capture(row.context);
      } finally {
        app.destroy();
      }
      return { frames, lifecycle };
    };
    const plain = await render(false);
    const actual = await render(true);
    if (mode !== 'update' && actual.lifecycle.join() !== plain.lifecycle.join())
      throw Error('Unexpected strip lifecycle ' + mode);
    actual.frames.forEach((frame, i) => {
      const reference = plain.frames[i];
      const byte = frame.findIndex((c, j) => c !== reference[j]);
      if (frame.length !== reference.length || byte !== -1)
        throw Error('Strip ' + mode + ' frame ' + i + ' differs at byte ' + byte);
    });
  }
}
