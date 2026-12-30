import { Element, Muser, useElement, type Brush } from '../../../src';

class Tile extends Element<{ index: number }> {
  state = { step: 0 };
  measured = 0;
  path = false;
  render() {
    return (b: Brush) => {
      const i = this.props.index;
      const step = this.state.step;
      const radius = step % 2 ? 5 : 2;
      const fillStyle = i % 2 ? '#324960' : '#257568';
      if (step === 4) b.rect([0, 0, 28, 24], { fillStyle });
      else b.circleRect([0, 0, 28, 24, radius], { fillStyle });
      if (step === 8) return;
      const value = String((i % 2) + step);
      if (i % 4 < 2) {
        b.text(value, [14, 12], {
          font: '12pr monospace',
          fillStyle: '#ffffff',
          textAlign: 'center',
          textBaseline: 'middle',
        });
      } else {
        this.measured = b.paintLabel({
          value,
          x: 14 * this.PR,
          y: 12 * this.PR,
          font: 12 * this.PR + 'px monospace',
          color: '#ffffff',
          align: 'center',
          baseline: 'middle',
          epoch: step === 6 ? 1 : 0,
        });
      }
      if (step === 2 && i % 8 === 1) b.rect([0, 0, 8, 4], { fillStyle: '#f89b4d' });
      if (step === 3 && i % 8 === 0) {
        // A native read after a cache hit must see the current rounded path.
        const ctx = b.ctx;
        this.path = ctx.isPointInPath(8 * this.PR, 8 * this.PR) && !ctx.isPointInPath(0, 0);
        ctx.strokeStyle = '#ffdd00';
        ctx.stroke();
      }
    };
  }
}
class Stage extends Element {
  render() {
    return () => {
      for (let i = 0; i < 64; i++) {
        useElement(Tile, { width: 28, height: 24, key: String(i), alpha: true })({ index: i }).paste({
          x: 30 * (i % 8),
          y: 26 * Math.floor(i / 8),
        });
      }
    };
  }
}

export default function draw(canvas: HTMLCanvasElement) {
  for (const ratio of [2, 1]) {
    const config = { width: 240, height: 208, pixelRatio: ratio, alpha: true };
    const control = document.createElement('canvas');
    const stage = new Stage({ ...config, canvas });
    const ref = new Stage({ ...config, canvas: control, direct: false });
    const fast = new Muser([stage]),
      full = new Muser([ref]);
    fast.render();
    full.render();
    const ctx = canvas.getContext('2d')!;
    const sources = new Set<CanvasImageSource>();
    const drawImage = ctx.drawImage;
    ctx.drawImage = new Proxy(drawImage, {
      apply(fn, receiver, args) {
        sources.add(args[0]);
        return Reflect.apply(fn, receiver, args);
      },
    });
    try {
      const pixels = (surface: HTMLCanvasElement) =>
        surface.getContext('2d')!.getImageData(0, 0, surface.width, surface.height).data;
      for (let step = 1; step <= 8; step++) {
        sources.clear();
        for (const root of [stage, ref])
          for (const tile of Object.values(root.childMap)) void tile.setState({ step });
        if (fast.flush() !== 64 || full.flush() !== 0) throw Error('Unexpected direct update count');
        if (step === 1 && sources.size !== 4)
          throw Error('Expected two private first drawings and two shared bitmaps, received ' + sources.size);
        const expected = pixels(control);
        const byte = pixels(canvas).findIndex((v, i) => v !== expected[i]);
        if (byte !== -1) throw Error('Different RGBA byte ' + byte + ' at step ' + step + ', DPR ' + ratio);
        if ((stage.childMap['6'] as Tile).measured !== (ref.childMap['6'] as Tile).measured)
          throw Error('Label width changed');
        if (step === 3 && !(stage.childMap['8'] as Tile).path)
          throw Error('Current path lost after drawing a cached label');
        if (step === 1) {
          const left = stage.childMap['4'].context,
            right = stage.childMap['6'].context;
          const before = right.getImageData(0, 0, 28 * ratio, 24 * ratio).data;
          left.clearRect(0, 0, 28 * ratio, 24 * ratio);
          if (
            !before.some((v) => v !== 0) ||
            right.getImageData(0, 0, 28 * ratio, 24 * ratio).data.some((v, i) => v !== before[i])
          )
            throw Error('Exposed canvases must be private');
        }
      }
    } finally {
      ctx.drawImage = drawImage;
      fast.destroy();
      full.destroy();
    }
  }
}
