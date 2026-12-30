import { Element, useElement, type Brush } from '../../../src';

const count = 257;
const shades = ['#202c3d', '#278379', '#f2c876', '#d76136'];
class Band extends Element<{ id: number }> {
  render() {
    return (b: Brush) => {
      const id = this.props.id;
      b.rect([0, 0, 80, 2], { fillStyle: shades[id % 4] });
      b.rect([0, 0, 2 + ((id * 7) % 75), 2], { fillStyle: '#e2eaf4' });
    };
  }
}
class List extends Element<{ start: number; overlap: boolean }> {
  render() {
    return () => {
      const { start, overlap } = this.props;
      for (let i = 0; i < count; i++) {
        const id = start + i;
        const band = useElement(Band, { key: String(id % count), width: 80, height: 2 });
        band({ id }).paste({ y: 2 * i - (overlap && i === 190 ? 1 : 0) });
      }
    };
  }
}

export default function draw(canvas: HTMLCanvasElement) {
  const root = new List({ canvas, width: 80, height: 2 * count, pixelRatio: 1, backgroundColor: '#FFFFFF' });
  const reference = document.createElement('canvas');
  reference.width = canvas.width;
  reference.height = canvas.height;
  const ctx = reference.getContext('2d')!;
  const actual = canvas.getContext('2d', { alpha: false })!;
  let copies = 0;
  actual.drawImage = new Proxy(actual.drawImage, {
    apply(fn, target, args) {
      copies++;
      return Reflect.apply(fn, target, args);
    },
  });
  for (const start of [0, 1, 2, 3, 2, 1, 0]) {
    copies = 0;
    const overlap = start === 3;
    root.init({ start, overlap });
    if (start === 1 && copies !== 2) throw Error('Expected one band copy and one new row');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, 80, 2 * count);
    for (let i = 0; i < count; i++) {
      const id = i + start,
        y = overlap && i === 190 ? 379 : 2 * i;
      ctx.fillStyle = shades[id % 4];
      ctx.fillRect(0, y, 80, 2);
      ctx.fillStyle = '#e2eaf4';
      ctx.fillRect(0, y, 2 + ((id * 7) % 75), 2);
    }
    const expected = ctx.getImageData(0, 0, 80, 2 * count).data;
    const byte = actual.getImageData(0, 0, 80, 2 * count).data.findIndex((n, i) => n !== expected[i]);
    if (byte !== -1) throw Error('List mismatch at ' + start + ', byte ' + byte);
  }
  root.destroy();
}
