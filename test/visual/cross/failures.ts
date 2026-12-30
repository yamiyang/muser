import { Element, Muser, useElement, type Brush } from '../../../src';

class Color extends Element {
  state = { green: false };
  render() {
    return (b: Brush) => b.rect([0, 0, 8, 8], { fillStyle: this.state.green ? '#00ff00' : '#ff0000' });
  }
}
class Panel extends Element {
  state = { green: false };
  rawFailure = false;
  render() {
    const pair = [0, 1].map((i) => useElement(Color, { key: String(i), width: 8, height: 8 }));
    return (b: Brush) => {
      pair.forEach((draw, i) => draw({}).paste({ x: i * 8 }));
      if (this.state.green) {
        const ctx = b.ctx;
        ctx.fillStyle = '#00ff00';
        ctx.fillRect(0, 0, 8, 8);
        if (this.rawFailure) throw Error('raw fault');
        ctx.fillRect(8, 0, 8, 8);
      }
    };
  }
}

// Raw commands and failed device copies can expose partial pixels. A failed
// batch must reject, then an identical retry must rebuild the whole image.
export async function failures() {
  for (const mode of ['raw', 'copy']) {
    const canvas = document.createElement('canvas');
    const panel = new Panel({ canvas, width: 16, height: 8, pixelRatio: 1 });
    const app = new Muser([panel]);
    app.render();
    const context = canvas.getContext('2d')!;
    const draw = context.drawImage;
    let copies = 0;
    if (mode === 'copy')
      context.drawImage = new Proxy(draw, {
        apply(fn, target, args) {
          if (++copies === 2) throw Error('copy fault');
          return Reflect.apply(fn, target, args);
        },
      });
    else panel.rawFailure = true;
    const update = () =>
      mode === 'copy'
        ? Object.values(panel.childMap).map((tile) => tile.setState({ green: true }))
        : [panel.setState({ green: true })];
    const failed = Promise.allSettled(update());
    let fault: unknown;
    try {
      app.flush();
    } catch (error) {
      fault = error;
    }
    if (
      !(fault instanceof Error) ||
      fault.message !== mode + ' fault' ||
      (await failed).some((r) => r.status !== 'rejected' || r.reason !== fault)
    )
      throw Error(mode + ' failure unreported');
    panel.rawFailure = false;
    context.drawImage = draw;
    const retry = update();
    app.flush();
    await Promise.all(retry);
    const data = context.getImageData(0, 0, 16, 8).data;
    if (data.some((v, i) => v !== (i % 2 ? 255 : 0))) throw Error(mode + ' retry left partial pixels');
    app.destroy();
  }
}
