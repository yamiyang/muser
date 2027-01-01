import { Element, Mot, useElement, type Brush } from '@kinyo/ui/core';

function count(id: string) {
  const output = document.getElementById(id);
  if (output) output.textContent = String(Number(output.textContent) + 1);
}

class Block extends Element<{ color: string }> {
  render() {
    return ({ circleRect }: Brush) => {
      count('block');
      for (const x of [0, 32]) {
        for (const y of [0, 32]) {
          circleRect([x, y, 28, 28, 6], { fillStyle: this.props.color });
        }
      }
    };
  }
}

class Container extends Element {
  state = { x: 0, y: 0, blue: false };

  render() {
    const block = useElement(Block, { key: 'tile', width: 60, height: 60, alpha: true });
    return ({ rect, circleRect }: Brush) => {
      count('container');
      rect([0, 0, 320, 240], { fillStyle: '#f3f2ee' });
      for (let x = 0; x < 320; x += 80) {
        for (let y = 0; y < 240; y += 80) {
          circleRect([x + 3, y + 3, 74, 74, 10], { fillStyle: '#ffffff' });
        }
      }
      const { x, y, blue } = this.state;
      block({ color: blue ? '#3268dc' : '#ef581e' }).paste({ x: x + 10, y: y + 10 });
    };
  }
}

const canvas = document.querySelector('canvas')!;
const board = new Container({ canvas, width: 320, height: 240 });
const app = new Mot([board]);
app.render();

board.addEventListener('click', ({ x, y, type }) => {
  if (type === 'bubble') {
    void board.setState({ blue: !board.state.blue });
  } else {
    void board.setState({ x: Math.floor(x / 80) * 80, y: Math.floor(y / 80) * 80 });
  }
});
