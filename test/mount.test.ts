import { Element, Mot, useElement } from '../src';
import { Inputs } from '../src/render/inputs';

function surface() {
  const canvas = document.createElement('canvas');
  const ctx = { clearRect() {}, save() {}, restore() {}, drawImage() {} };
  Object.defineProperty(canvas, 'getContext', { value: () => ctx });
  return { canvas, width: 100, height: 40 };
}

test('manual sizing still controls CSS and resolution by default', () => {
  class Panel extends Element {
    render() {
      return () => {};
    }
  }
  const config = surface();
  const root = new Panel(config);
  root.resize(80, 45, 2);
  window.dispatchEvent(new Event('resize'));
  expect([config.canvas.style.width, config.canvas.style.height]).toEqual(['80px', '45px']);
  expect([config.canvas.width, config.canvas.height]).toEqual([160, 90]);
  root.destroy();
});

test('CSS-sized roots follow layout without pinning inline dimensions and stop on destroy', () => {
  const { canvas } = surface();
  canvas.style.width = '100%';
  let width = 240;
  Object.defineProperty(canvas, 'getBoundingClientRect', { value: () => ({ width, height: 120 }) });
  const paints: number[] = [];
  class Panel extends Element {
    render() {
      return () => paints.push(this.config.width);
    }
  }
  const root = new Panel({ canvas, autoResize: true });
  root.init({});
  width = 320;
  window.dispatchEvent(new Event('resize'));
  expect(paints).toEqual([240, 320]);
  expect(canvas.style.width).toBe('100%');
  expect(canvas.style.height).toBe('');
  expect(canvas.width).toBe(Math.round(320 * window.devicePixelRatio));
  expect(canvas.height).toBe(Math.round(120 * window.devicePixelRatio));
  root.destroy();
  width = 460;
  window.dispatchEvent(new Event('resize'));
  expect(root.config.width).toBe(320);
});

test('a one-key prop getter can mount the root before the outer merge finishes', () => {
  const log: string[] = [];
  class Label extends Element<{ name?: string; extra?: number }> {
    created() {
      log.push('created');
    }
    render() {
      const props = this.props;
      log.push('setup');
      return () => log.push(props.name + '/' + Object.keys(props).join(','));
    }
    rendered() {
      log.push('rendered');
    }
    updated() {
      log.push('updated');
    }
  }
  const root = new Label(surface());
  root.init({
    get name() {
      root.init({ name: 'inner' });
      return 'outer';
    },
  });
  root.init({ name: 'outer' });
  root.init({ extra: undefined });
  expect(log).toEqual([
    'created',
    'setup',
    'inner/name',
    'rendered',
    'outer/name',
    'updated',
    'outer/name,extra',
    'updated',
  ]);
  root.destroy();
});

test('a props merge cannot hide new keys from the next complete declaration', () => {
  const props = new Inputs();
  props.patch({ keep: 1 }, true);
  props.patch({
    get extra() {
      props.patch({ keep: 2 }, true);
      return undefined;
    },
  });
  expect('extra' in props.proxy).toBe(true);
  props.patch({ keep: 2 }, true);
  expect('extra' in props.proxy).toBe(false);
  props.patch({ ['__proto__']: 'safe', extra: 0 });
  expect(Object.getPrototypeOf(props.proxy)).toBeNull();
  expect(props.proxy['__proto__']).toBe('safe');
  expect(Reflect.set(props.proxy, 'keep', 0)).toBe(false);
  props.patch({ keep: 2 }, true);
  expect(Object.keys(props.proxy)).toEqual(['keep']);
});

test('a merge enumerates string keys once and evaluates all getters before committing', () => {
  const props = new Inputs();
  props.patch({ keep: 1 });
  const log: string[] = [];
  const values = new Proxy(
    { keep: 2, [Symbol('ignored')]: 3 },
    {
      ownKeys(target) {
        log.push('keys');
        return Reflect.ownKeys(target);
      },
      getOwnPropertyDescriptor(target, key) {
        log.push('descriptor ' + String(key));
        return Reflect.getOwnPropertyDescriptor(target, key);
      },
      get(target, key) {
        log.push('read ' + String(key));
        return Reflect.get(target, key);
      },
    }
  );
  props.patch(values);
  expect(log).toEqual(['keys', 'descriptor keep', 'read keep']);
  props.patch(
    Object.defineProperty({}, 'keep', {
      get() {
        throw Error('not enumerable');
      },
    })
  );
  expect(() =>
    props.patch({
      keep: 3,
      get other() {
        throw Error('getter failed');
      },
    })
  ).toThrow('getter failed');
  expect(Object.entries(props.proxy)).toEqual([['keep', 2]]);
});

test('failed single painters never publish staged placements or duplicate child hooks on retry', async () => {
  const log: string[] = [];
  class Leaf extends Element {
    state = { count: 0 };
    created() {
      log.push('created');
    }
    render() {
      return () => log.push('paint ' + this.state.count);
    }
    rendered() {
      log.push('rendered');
    }
    updated() {
      log.push('updated');
    }
    destroyed() {
      log.push('destroyed');
    }
  }
  let fail = true;
  const config = { ...surface(), width: 8, key: 'leaf' };
  class Panel extends Element<{ x: number }> {
    render() {
      return () => {
        useElement(Leaf, config)({}).paste({ x: this.props.x });
        if (fail) throw Error('parent failed');
      };
    }
  }
  const root = new Panel(surface());
  const app = new Mot([root]);
  const initial = root.view.placements;
  expect(() => app.render({ x: 3 })).toThrow('parent failed');
  expect(initial).toHaveLength(0);
  expect(root.view.placements).toBe(initial);
  const leaf = root.childMap.leaf;
  fail = false;
  app.render({ x: 3 });
  const committed = root.view.placements;
  expect(committed.map((p) => p.x)).toEqual([3]);
  fail = true;
  expect(() => app.render({ x: 9 })).toThrow('parent failed');
  expect(root.view.placements).toBe(committed);
  fail = false;
  app.render({ x: 9 });
  expect(committed.map((p) => p.x)).toEqual([3]);
  expect(root.view.placements.map((p) => p.x)).toEqual([9]);
  expect(root.childMap.leaf).toBe(leaf);
  const pending = leaf.setState({ count: 1 });
  app.flush();
  await pending;
  app.destroy();
  app.destroy();
  expect(log).toEqual(['created', 'paint 0', 'rendered', 'paint 1', 'updated', 'destroyed']);
});
