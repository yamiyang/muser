import { Element, type Brush } from '../../../src/index';

class Frame extends Element {
  render() {
    return ({ rect, clearRect }: Brush) => {
      rect([16, 16, 144, 96], { fillStyle: '#334155' });
      clearRect([32, 32, 112, 64]);
      rect([80, 48, 96, 32], { fillStyle: '#00a0e0', globalAlpha: 0.5 });
    };
  }
}

export default function draw(canvas: HTMLCanvasElement) {
  new Frame({ canvas, width: 192, height: 128, alpha: true }).init({});
}
