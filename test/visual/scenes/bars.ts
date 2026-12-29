import { Element, type Brush } from '../../../src/index';

class Chart extends Element {
  render() {
    return ({ rect, line }: Brush) => {
      rect([0, 0, '100%', '100%'], { fillStyle: '#f1f5f9' });
      for (const y of [24, 56, 88, 120]) {
        line([20, y, 236, y], { strokeStyle: '#cbd5e1', lineWidth: 2 });
      }
      [40, 72, 52, 96, 64, 80].forEach((height, index) => {
        rect([26 + index * 36, 120 - height, 24, height], {
          fillStyle: index === 3 ? '#f97316' : '#0f766e',
        });
      });
    };
  }
}

export default function draw(canvas: HTMLCanvasElement) {
  new Chart({ canvas, width: 256, height: 144 }).init({});
}
