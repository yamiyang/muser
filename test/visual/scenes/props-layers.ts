import { Element, type Brush, useElement } from '../../../src/index';

class Tile extends Element<{ color: string }> {
  render() {
    return ({ rect }: Brush) => rect([0, 0, '100%', '100%'], { fillStyle: this.props.color });
  }
}

class Stack extends Element<{ front: string }> {
  render() {
    const tile = useElement(Tile, { key: 'tile', width: 88, height: 72 });
    return ({ rect }: Brush) => {
      rect([0, 0, '100%', '100%'], { fillStyle: '#f1f5f9' });
      tile({ color: '#1e293b' }).paste({ x: 20, y: 16 });
      tile({ color: '#14b8a6' }).paste({ x: 64, y: 36 });
      tile({ color: this.props.front }).paste({ x: 108, y: 56 });
    };
  }
}

export default function draw(canvas: HTMLCanvasElement) {
  const root = new Stack({ canvas, width: 216, height: 144 });
  root.init({ front: '#ef4444' });
  root.init({ front: '#fbbf24' });
}
