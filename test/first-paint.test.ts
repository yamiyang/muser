import { Element, Muser, pickAt } from '../src';

function surface(width = 80) {
  const canvas = document.createElement('canvas');
  const ctx = { clearRect() {}, save() {}, restore() {}, drawImage() {} };
  Object.defineProperty(canvas, 'getContext', { value: () => ctx });
  return { canvas, width, height: 16 };
}

beforeEach(() => {
  jest.useFakeTimers();
});
afterEach(() => {
  jest.useRealTimers();
});

test('creation and beforeRender writes reach the first painter, subsequent writes share its next frame', async () => {
  const log: string[] = [];
  let repaint!: Promise<void>;
  class Counter extends Element {
    state = { count: 0 };
    created() {
      this.state.count = 1;
      log.push('created');
    }
    beforeRender() {
      log.push('before ' + this.state.count);
      if (this.state.count === 1) void this.setState({ count: 2 });
    }
    render() {
      log.push('setup ' + this.state.count);
      return () => {
        const n = this.state.count;
        log.push('paint ' + n);
        if (n === 2) repaint = this.setState({ count: 3 });
      };
    }
    rendered() {
      log.push('ready ' + this.state.count);
      this.state.count++;
    }
    updated() {
      log.push('updated');
    }
  }
  const app = new Muser([new Counter(surface())]);
  app.render();
  expect(log).toEqual(['created', 'setup 1', 'before 1', 'paint 2', 'ready 3']);
  expect(jest.getTimerCount()).toBe(1);
  app.flush();
  await repaint;
  expect(log.slice(5)).toEqual(['before 4', 'paint 4', 'updated']);
  expect(jest.getTimerCount()).toBe(0);
  app.destroy();
});

test('a child created hook invalidates an earlier read in its mounting parent', async () => {
  const seen: string[] = [];
  let followup!: Promise<void>;
  class Badge extends Element {
    state = { value: 0 };
    created() {
      followup = this.setState({ value: 1 });
    }
    render() {
      return () => seen.push('child ' + this.state.value);
    }
  }
  class Panel extends Element {
    badge = new Badge(surface(8));
    render() {
      const { badge } = this.childs;
      return () => {
        seen.push('parent ' + this.badge.state.value);
        badge({}).paste();
      };
    }
  }
  const app = new Muser([new Panel(surface())]);
  app.render();
  expect(seen).toEqual(['parent 0', 'child 1']);
  expect(jest.getTimerCount()).toBe(1);
  app.flush();
  await followup;
  expect(seen).toEqual(['parent 0', 'child 1', 'parent 1']);
  expect(jest.getTimerCount()).toBe(0);
  app.destroy();
});

test('a repeated child retains dependencies from both layers after the second paste fails on mount', async () => {
  const paints: string[] = [];
  let fail = true;
  class Tile extends Element<{ side: 'left' | 'right' }> {
    state = { left: 1, right: 2 };
    render() {
      return () => {
        const side = this.props.side;
        const n = this.state[side];
        if (side === 'right' && fail) throw Error('right failed');
        paints.push(side + n);
      };
    }
  }
  class Panel extends Element {
    tile = new Tile(surface(8));
    render() {
      const { tile } = this.childs;
      return [
        () => {
          tile({ side: 'left' }).paste({ x: 4 });
        },
        () => {
          tile({ side: 'right' }).paste({ x: 40 });
        },
      ];
    }
  }
  const root = new Panel(surface());
  const app = new Muser([root]);
  expect(() => app.render()).toThrow('right failed');
  expect(pickAt(root, 5, 1)?.target).toBe(root);
  expect(pickAt(root, 41, 1)?.target).toBe(root);
  fail = false;
  app.render();
  expect(paints).toEqual(['left1', 'left1', 'right2']);
  expect(pickAt(root, 5, 1)?.target).toBe(root.tile);
  expect(pickAt(root, 41, 1)?.target).toBe(root.tile);
  const left = root.tile.setState({ left: 3 });
  app.flush();
  await left;
  expect(paints.slice(3)).toEqual(['left3', 'right2']);
  const right = root.tile.setState({ right: 4 });
  app.flush();
  await right;
  expect(paints.slice(5)).toEqual(['left3', 'right4']);
  app.destroy();
});

test('an update queued inside a failing first child painter retries the uncommitted tree', async () => {
  const log: string[] = [];
  let retry!: Promise<void>;
  class Leaf extends Element {
    state = { ready: false };
    created() {
      log.push('created');
    }
    render() {
      log.push('setup');
      return () => {
        if (!this.state.ready) {
          retry = this.setState({ ready: true });
          throw Error('first paint');
        }
        log.push('paint');
      };
    }
    rendered() {
      log.push('leaf ready');
    }
    updated() {
      log.push('leaf updated');
    }
  }
  class Panel extends Element {
    leaf = new Leaf(surface(8));
    render() {
      const { leaf } = this.childs;
      return () => {
        leaf({}).paste();
      };
    }
    rendered() {
      log.push('panel ready');
    }
  }
  const root = new Panel(surface());
  const app = new Muser([root]);
  expect(() => app.render()).toThrow('first paint');
  expect(log).toEqual(['created', 'setup']);
  expect(pickAt(root, 1, 1)?.target).toBe(root);
  expect(jest.getTimerCount()).toBe(1);
  jest.advanceTimersByTime(32);
  await retry;
  expect(log).toEqual(['created', 'setup', 'paint', 'leaf ready', 'panel ready']);
  expect(pickAt(root, 1, 1)?.target).toBe(root.leaf);
  expect(jest.getTimerCount()).toBe(0);
  app.destroy();
});

test.each(['parent', 'child'])(
  'destroying the %s in a first child painter cancels its completion hooks',
  async (target) => {
    const log: string[] = [];
    let pending!: Promise<void>;
    class Leaf extends Element {
      state = { n: 0 };
      render() {
        return () => {
          pending = this.setState({ n: this.state.n + 1 });
          if (target === 'parent') root.destroy();
          else this.destroy();
        };
      }
      rendered() {
        log.push('leaf ready');
      }
      updated() {
        log.push('leaf updated');
      }
      destroyed() {
        log.push('leaf destroyed');
      }
    }
    class Panel extends Element {
      leaf = new Leaf(surface(8));
      render() {
        const { leaf } = this.childs;
        return () => {
          leaf({}).paste();
        };
      }
      rendered() {
        log.push('panel ready');
      }
      destroyed() {
        log.push('panel destroyed');
      }
    }
    const root = new Panel(surface());
    const app = new Muser([root]);
    app.render();
    expect(pickAt(root, 1, 1)?.target).toBe(target === 'parent' ? undefined : root);
    jest.advanceTimersByTime(32);
    await pending;
    app.destroy();
    expect(log).toEqual(
      target === 'parent'
        ? ['leaf destroyed', 'panel destroyed']
        : ['leaf destroyed', 'panel ready', 'panel destroyed']
    );
    expect(jest.getTimerCount()).toBe(0);
  }
);
