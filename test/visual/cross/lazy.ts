import { Element, Muser, useElement, type Brush } from '../../../src';

class Tile extends Element {
  state = { step: 0 };
  render() {
    return (b: Brush) => {
      const step = this.state.step;
      b.circleRect([0, 0, 16, 16, 3], { fillStyle: step % 2 ? '#ee6677' : '#334455' });
      b.text('A', [8, 8], {
        font: '10px monospace',
        fillStyle: '#ffffff',
        textAlign: 'center',
        textBaseline: 'middle',
      });
      if (step === 2) b.rect([2, 2, 4, 4], { fillStyle: '#11dd44' });
      if (step === 3) {
        const ctx = b.ctx;
        if (!ctx.isPointInPath(8, 8) || ctx.isPointInPath(0, 0)) throw Error('Missing current path');
        ctx.translate(2, 1);
        ctx.fillRect(0, 0, 3, 4);
      }
    };
  }
}
class Board extends Element {
  render() {
    return () => {
      for (let i = 0; i < 96; i++)
        useElement(Tile, { key: String(i), alpha: true, width: 16, height: 16 })({}).paste({
          x: (i % 12) * 16,
          y: Math.floor(i / 12) * 16,
        });
    };
  }
}
export async function lazy() {
  const Original = globalThis.OffscreenCanvas;
  let allocations = 0;
  const config = { width: 192, height: 128, pixelRatio: 1, alpha: true };
  const fast = document.createElement('canvas'),
    full = document.createElement('canvas');
  const root = new Board({ ...config, canvas: fast }),
    ref = new Board({ ...config, canvas: full, direct: false });
  const apps = [new Muser([root]), new Muser([ref])];
  const pixels = (canvas: HTMLCanvasElement) => canvas.getContext('2d')!.getImageData(0, 0, 192, 128).data;
  try {
    globalThis.OffscreenCanvas = new Proxy(Original, {
      construct(target, args) {
        allocations++;
        return Reflect.construct(target, args);
      },
    });
    const idle = new Tile({ width: 12, height: 10, alpha: true });
    idle.resize(18, 18);
    if (allocations) throw Error('Allocated unused private canvas');
    idle.destroy();
    apps[0].render();
    if (allocations > 3) throw Error('Expected shared initial pixels, allocated ' + allocations);
    const before = allocations;
    const child = root.childMap['2'];
    const owned = child.canvas;
    if (owned !== child.canvas || allocations !== before + 1) throw Error('Expected one stable private copy');
    globalThis.OffscreenCanvas = Original;
    apps[1].render();
    for (const step of [0, 1, 2, 3, 4]) {
      const pending = [];
      for (const app of apps) {
        if (step)
          for (const node of Object.values(app.childs[0].childMap)) pending.push(node.setState({ step }));
        app.flush();
      }
      await Promise.all(pending);
      const expected = pixels(full);
      const byte = pixels(fast).findIndex((v, i) => v !== expected[i]);
      if (byte !== -1) throw Error('Lazy mismatch at step ' + step + ' byte ' + byte);
    }
    return before;
  } finally {
    globalThis.OffscreenCanvas = Original;
    for (const app of apps) app.destroy();
  }
}
