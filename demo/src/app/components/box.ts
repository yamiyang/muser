import { Element } from '@/motmot/index'

class Dot extends Element {
  render({ context: ctx, props }: Element) {
    return () => {
      const { color } = props as { color: string };
  
      ctx.fillStyle = color as string || 'white';
      ctx.fillRect(0, 0, 8, 8);
    }
  }
}

export default class Box extends Element {
  dot = new Dot({ width: 8, height: 8 });

  constructor(config) {
    super(config);
    this.state = {
      boxColor: 'red',
    };
  }

  created() {
    setTimeout(() => {
      this.setState({
        boxColor: 'pink',
      });
    }, 500);
  }

  render({ context: ctx, props, data, childs }: Element) {
    return () => {
      const { color } = props as  { color: string, count: number };
      const { dot } = childs;
      const { boxColor } = data;
  
      ctx.fillStyle = color as string || 'green';
      ctx.fillRect(0, 0, 90, 90);
  
      const dotContext = dot({ color: boxColor });
      for (let x = 0; x < 9; x += 1) {
        for (let y = 0; y < 9; y += 1) {
          dotContext.paste({
            x: 1 + 10 * x,
            y: 1 + 10 * y,
          });
        }
      }
  
      this.slot();
    }
  }
}
