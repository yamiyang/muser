import { Brush, Element, useElement } from '../../../src';

class Tile extends Element {
  state = { color: '#13745a' };
  render() {
    return (b: Brush) => {
      b.rect([0, 0, 52, 52], { fillStyle: this.state.color });
      this.slot();
    };
  }
}
class Board extends Element {
  paints = 0;
  render() {
    const base = useElement(Tile, { width: 52, height: 52, key: 'base' });
    const top = useElement(Tile, { width: 52, height: 52, key: 'top', direct: true });
    return (b: Brush) => {
      this.paints++;
      b.rect([0, 0, '100%', '100%'], { fillStyle: '#f0f3ee' });
      base({})
        .slot((node) => node.brush.rect([8, 8, 36, 36], { fillStyle: '#a1e2c2' }))
        .paste({ x: 12, y: 12 });
      top({}).paste({ x: 76, y: 12 });
    };
  }
}
export default async function draw(canvas: HTMLCanvasElement) {
  const board = new Board({ canvas, width: 140, height: 76, pixelRatio: 2 });
  board.init({});
  await board.childMap.top.setState({ color: '#e97443' });
  if (board.paints !== 1) throw Error('Expected direct repaint');
  const pixel = (x: number) => board.context.getImageData(x * 2, 76, 1, 1).data.join(',');
  if (pixel(38) !== '161,226,194,255' || pixel(102) !== '233,116,67,255')
    throw Error('Slot or direct paint failed');
}
