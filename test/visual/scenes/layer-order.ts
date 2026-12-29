import { Brush, Element } from '../../../src';

class Layers extends Element {
  state = { color: '#e6643e' };
  render() {
    return [
      (b: Brush) => b.rect([0, 0, '100%', '100%'], { fillStyle: this.state.color }),
      (b: Brush) => b.rect([40, 12, 80, 56], { fillStyle: '#033d31' }),
    ];
  }
}
export default async function draw(canvas: HTMLCanvasElement) {
  const root = new Layers({ canvas, width: 160, height: 80 });
  root.init({});
  await root.setState({ color: '#d3f2b4' });
  const pixel = root.context.getImageData(80, 40, 1, 1).data;
  if (pixel.join(',') !== '3,61,49,255') throw Error('Foreground was covered by an updated lower layer');
}
