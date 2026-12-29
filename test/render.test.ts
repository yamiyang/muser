import { Element, Muser } from '../src/index';
import { getCurrentRenderElement } from '../src/store/global';

function mount<T extends Element>(Component: new (config: object) => T) {
  const canvas = document.createElement('canvas');
  const context = { save: jest.fn(), restore: jest.fn(), translate: jest.fn(), drawImage: jest.fn() };
  Object.defineProperty(canvas, 'getContext', { value: () => context });
  const root = new Component({ canvas, width: 100, height: 100 });
  return { root, canvas, context };
}

class Conditional extends Element<{ show: boolean; label?: string }> {
  state = { value: 0 };
  paints: string[] = [];

  render() {
    return () => {
      this.paints.push(this.props.show ? this.props.label + String(this.state.value) : 'hidden');
    };
  }
}

test('unread props and state survive until their branch becomes visible', async () => {
  const { root } = mount(Conditional);
  root.init({ show: false, label: 'a' });
  root.init({ show: false, label: 'b' });
  await root.setState({ value: 7 });
  expect(root.paints).toEqual(['hidden']);
  root.init({ show: true });
  expect(root.paints).toEqual(['hidden', 'b7']);
});

test('a render function stops subscribing to dependencies after switching branches', () => {
  const { root } = mount(Conditional);
  root.init({ show: true, label: 'a' });
  root.init({ show: false });
  root.init({ show: false, label: 'b' });
  expect(root.paints).toEqual(['a0', 'hidden']);
});

test('multiple dirty painters run in declaration order, independent of patch key order', () => {
  class Layers extends Element<{ a: string; b: string }> {
    log: string[] = [];
    render() {
      return [() => this.log.push(this.props.a), () => this.log.push(this.props.b)];
    }
  }
  const { root } = mount(Layers);
  root.init({ a: 'A', b: 'B' });
  root.init({ a: 'C', b: 'D' });
  root.init({ b: 'F', a: 'E' });
  root.init({ b: 'G', a: 'E' });
  expect(root.log.join('')).toEqual('ABCDEFG');
});

test('a failed paint unwinds the context and render stack, and can be retried', () => {
  let fail = false;
  class Fallible extends Element<{ value: number }> {
    painted = 0;
    render() {
      return () => {
        if (fail) throw new Error('paint failed');
        this.painted = this.props.value;
      };
    }
  }
  const { root, context } = mount(Fallible);
  root.init({ value: 1 });
  fail = true;
  expect(() => root.init({ value: 2 })).toThrow('paint failed');
  expect(getCurrentRenderElement()).toBeNull();
  expect(context.restore).toHaveBeenCalledTimes(2);
  fail = false;
  root.init({ value: 2 });
  expect(root.painted).toBe(2);
});

test('each DOM event is delivered once even if the same root is mounted again', () => {
  const { root, canvas } = mount(Conditional);
  const onClick = jest.fn();
  root.addEventListener('click', onClick);
  root.init({ show: false });
  canvas.click();
  expect(onClick).toHaveBeenCalledTimes(1);
  new Muser([root]).render();
  new Muser([root]).render();
  canvas.click();
  expect(onClick).toHaveBeenCalledTimes(2);
});

test('state updates in the same frame share a single paint and settle both promises', async () => {
  const { root } = mount(Conditional);
  root.init({ show: true, label: 'v' });
  const callbacks: FrameRequestCallback[] = [];
  const raf = jest.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => callbacks.push(callback));
  try {
    const first = root.setState({ value: 1 });
    const second = root.setState({ value: 2 });
    expect(raf).toHaveBeenCalledTimes(1);
    expect(root.paints).toEqual(['v0']);
    callbacks[0](16);
    await Promise.all([first, second]);
    expect(root.paints).toEqual(['v0', 'v2']);
  } finally {
    raf.mockRestore();
  }
});

test('hover is isolated per canvas and old placements no longer receive clicks', () => {
  class Container extends Element<{ x: number }> {
    tile = mount(Conditional).root;
    render() {
      const { tile } = this.childs;
      return () => tile({ show: false }).paste({ x: this.props.x });
    }
  }
  const first = mount(Container);
  const second = mount(Container);
  const click = jest.fn();
  const leave = jest.fn();
  first.root.tile.addEventListener('click', click);
  first.root.tile.addEventListener('out', leave);
  first.root.init({ x: 0 });
  second.root.init({ x: 0 });
  first.canvas.dispatchEvent(new MouseEvent('mousemove', { clientX: 5 }));
  second.canvas.dispatchEvent(new MouseEvent('mousemove', { clientX: 5 }));
  expect(leave).not.toHaveBeenCalled();
  first.canvas.dispatchEvent(new MouseEvent('mouseleave'));
  expect(leave).toHaveBeenCalledTimes(1);
  first.root.init({ x: 40 });
  first.canvas.dispatchEvent(new MouseEvent('click', { clientX: 5 }));
  expect(click).not.toHaveBeenCalled();
  first.canvas.dispatchEvent(new MouseEvent('click', { clientX: 45 }));
  expect(click).toHaveBeenCalledTimes(1);
  expect(click.mock.calls[0][0].x).toBe(5);
});
