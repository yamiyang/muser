import { Element, Mot, pickAt, RenderNode, useElement, useRenderNode } from '../src';

function surface() {
  const canvas = document.createElement('canvas');
  const ctx = { clearRect() {}, save() {}, restore() {}, drawImage() {} };
  Object.defineProperty(canvas, 'getContext', { value: () => ctx });
  return { canvas, width: 100, height: 40 };
}

test('a host owns tracked state from construction and never enters the class renderer', async () => {
  const log: string[] = [];
  class Host extends RenderNode {
    render(): never {
      throw Error('legacy render entered');
    }
    created() {
      log.push('created');
    }
    buildRenderer() {
      log.push('setup');
      const state = this.state;
      return () => log.push('paint ' + state.count);
    }
    rendered() {
      log.push('mounted');
    }
    updated() {
      log.push('updated');
    }
    destroyed() {
      log.push('destroyed');
    }
  }

  const host = new Host(surface());
  const app = new Mot([host]);
  expect(host).not.toBeInstanceOf(Element);
  const tracked = host.view.state.proxy;
  expect(host.state).toBe(tracked);
  await host.setState({ count: 1 });
  expect(log).toEqual([]);
  app.render();
  expect(host.state).toBe(tracked);
  const pending = host.setState({ count: 2 });
  app.flush();
  await pending;
  app.destroy();
  app.destroy();
  await host.setState({ count: 3 });
  expect(log).toEqual(['created', 'setup', 'paint 1', 'mounted', 'paint 2', 'updated', 'destroyed']);
});

test('native and class children share keyed placement, hit testing and cleanup', async () => {
  const log: string[] = [];
  class Legacy extends Element<{ label: string }> {
    state = { count: 1 };
    render(owner: this) {
      expect(owner).toBe(this);
      expect(this.state).toBe(this.view.state.proxy);
      this.addEventListener('click', ({ x }) => log.push('legacy click ' + x));
      return () => log.push(this.props.label + this.state.count);
    }
    destroyed() {
      log.push('legacy destroyed');
    }
  }
  class Native extends RenderNode<{ label: string }> {
    buildRenderer() {
      this.addEventListener('click', ({ x }) => log.push('native click ' + x));
      return () => log.push(this.props.label + this.state.count);
    }
    destroyed() {
      log.push('native destroyed');
    }
  }
  const tile = { ...surface(), key: 'tile', width: 20, height: 20 };
  class Parent extends RenderNode<{ legacy?: boolean }> {
    buildRenderer() {
      return () => {
        const make = this.props.legacy ? useElement(Legacy, tile) : useRenderNode(Native, tile);
        make({ label: this.props.legacy ? 'legacy ' : 'native ' }).paste({
          x: 8,
        });
      };
    }
  }

  const root = new Parent(surface());
  const app = new Mot([root]);
  app.render({ legacy: true });
  const first = root.childMap.tile;
  expect(first).toBeInstanceOf(Element);
  expect(first).toBeInstanceOf(RenderNode);
  const pending = first.setState({ count: 2 });
  app.flush();
  await pending;
  const hit = pickAt(root, 11, 5);
  expect(hit?.target).toBe(first);
  hit?.dispatch(new Event('click'));
  app.render({ legacy: false });
  expect(first.disposed).toBe(true);
  const next = root.childMap.tile;
  expect(next).toBeInstanceOf(Native);
  expect(next).not.toBeInstanceOf(Element);
  await first.setState({ count: 4 });
  const update = next.setState({ count: 3 });
  app.flush();
  await update;
  pickAt(root, 11, 5)?.dispatch(new Event('click'));
  app.destroy();
  expect(log).toEqual([
    'legacy 1',
    'legacy 2',
    'legacy click 3',
    'legacy destroyed',
    'native undefined',
    'native 3',
    'native click 3',
    'native destroyed',
  ]);
});

test('a class owner can place a native field with its existing child and slot APIs', async () => {
  class Tile extends RenderNode {
    buildRenderer() {
      return () => this.slot();
    }
  }
  const slots: Element[] = [];
  class Owner extends Element {
    tile = new Tile(surface());
    render() {
      const child = this.childs.tile;
      return () =>
        child({})
          .slot((node: Element) => slots.push(node))
          .paste();
    }
  }

  const root = new Owner(surface());
  expect(Object.getPrototypeOf(root.state)).toBe(Object.prototype);
  await root.setState({ count: 2 });
  root.init({});
  expect(root.state).toBe(root.view.state.proxy);
  expect(root.state.count).toBe(2);
  expect(slots).toHaveLength(1);
  expect(slots[0]).toBe(root.tile);
  root.destroy();
  expect(root.tile.disposed).toBe(true);
});
