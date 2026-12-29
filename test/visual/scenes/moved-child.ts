import { Element, type Brush, useElement } from '../../../src/index';

class Marker extends Element {
  state = { color: '#f97316' };
  render() {
    return ({ rect }: Brush) => rect([0, 0, 40, 40], { fillStyle: this.state.color });
  }
}

class Track extends Element<{ x: number }> {
  marker!: Element;
  render() {
    const marker = useElement(Marker, { key: 'marker', width: 40, height: 40 });
    return ({ rect }: Brush) => {
      rect([0, 0, '100%', '100%'], { fillStyle: '#f1f5f9' });
      const child = marker({});
      this.marker = child.element;
      child.paste({ x: this.props.x, y: 12 });
    };
  }
}

export default async function draw(canvas: HTMLCanvasElement) {
  const track = new Track({ canvas, width: 192, height: 64 });
  track.init({ x: 12 });
  track.init({ x: 140 });
  await track.marker.setState({ color: '#0f766e' });
}
