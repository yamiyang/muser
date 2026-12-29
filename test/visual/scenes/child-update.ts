import { Element, type Brush, useElement } from '../../../src/index';

class Indicator extends Element {
  state = { x: 0 };

  render() {
    return ({ rect }: Brush) => {
      rect([0, 0, '100%', '100%'], { fillStyle: '#cbd5e1' });
      rect([this.state.x, 0, 40, 24], { fillStyle: '#0f766e' });
    };
  }
}

class Panel extends Element {
  indicator!: Element;

  render() {
    const indicator = useElement(Indicator, { key: 'indicator', width: 160, height: 24 });
    return ({ rect }: Brush) => {
      rect([0, 0, '100%', '100%'], { fillStyle: '#1e293b' });
      const child = indicator({});
      this.indicator = child.element;
      child.paste({ x: 24, y: 24 });
      child.paste({ x: 24, y: 64 });
    };
  }
}

export default async function draw(canvas: HTMLCanvasElement) {
  const panel = new Panel({ canvas, width: 208, height: 112 });
  panel.init({});
  // Both copies must move, with no remnants at the old position.
  await panel.indicator.setState({ x: 120 });
}
