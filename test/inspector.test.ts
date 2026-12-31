import { Element, Mot } from '../src';
import { inspectorPlugin, installInspector } from '../src/inspector';
import { snapshot, pick, properties } from '../src/inspector/tree';
import { PaintMonitor } from '../src/inspector/paints';

class Scene extends Element<{ a?: number; b?: number }> {
  render() {
    return [() => void this.props.a, () => void this.props.b];
  }
}

function scene() {
  const canvas = document.createElement('canvas');
  const ctx = { canvas, save() {}, restore() {}, clearRect() {}, drawImage() {} };
  Object.defineProperty(canvas, 'getContext', { value: () => ctx });
  return new Scene({ canvas, width: 120, height: 80, pixelRatio: 2 });
}

test('pick follows committed copies, rotations, clipping and foreground marks', () => {
  const root = scene(),
    child = scene();
  const copy = { child, w: 30, h: 20, x: 25, y: 15, plain: true, radians: 0, nested: [] };
  root.view.placements = [copy, { ...copy, radians: Math.PI / 2 }];
  const [tree] = snapshot([root], (node) =>
    node === root
      ? [
          {
            name: 'Scroll',
            x: 50,
            y: 20,
            width: 40,
            height: 40,
            children: [{ name: 'Row', x: 0, y: -8, width: 40, height: 16 }],
          },
        ]
      : []
  );
  expect(pick(tree, 10, 18)).toBe(tree.children[1]);
  expect(pick(tree, 25, 15)).toBe(tree.children[1]);
  expect(pick(tree, 51, 18)).toBe(tree.children[0]);
  expect(pick(tree, 51, 20)?.name).toBe('Row');
  expect(pick(tree, 51, 28)?.name).toBe('Scroll');
  expect(pick(tree, 120, 10)).toBeUndefined();
});

test('property previews skip getters, cycles and credentials, including password control values', () => {
  const get = jest.fn(() => 'private');
  const input: Record<string, unknown> = {
    color: 'navy',
    password: 'private',
    accessToken: 'private',
    nested: { api_key: 'private' },
    label: 'https://example.org/?token=private',
    header: 'Bearer private',
  };
  input.self = input;
  Object.defineProperty(input, 'computed', { enumerable: true, get });
  const text = JSON.stringify(properties(input));
  expect(text).toContain('navy');
  expect(text).not.toContain('private');
  expect(get).not.toHaveBeenCalled();
  expect(JSON.stringify(properties({ type: 'password', value: 'private' }))).not.toContain('private');
});

test('only real dirty layers count; closing releases instance instrumentation', () => {
  const root = scene();
  const monitor = new PaintMonitor();
  const original = root.view['drawLayer'];
  const stats = monitor.watch(root);
  root.init({ a: 1, b: 1 });
  root.init({ a: 1, b: 2 });
  root.init({ a: 1, b: 2 });
  expect(stats.count).toBe(2);
  expect(stats.layers.map((layer) => layer.count)).toEqual([1, 2]);
  expect(stats.rate(performance.now())).toBe(2);
  expect(stats.rate(performance.now() + 1001)).toBe(0);
  monitor.clear();
  expect(root.view['drawLayer']).toBe(original);
  expect(Object.hasOwnProperty.call(root.view, 'drawLayer')).toBe(false);
});

test('plugin and standalone installations only intercept the configured shortcut until disposal', () => {
  const root = scene();
  const press = (key: string) =>
    window.dispatchEvent(
      new KeyboardEvent('keydown', { key, ctrlKey: true, shiftKey: true, cancelable: true })
    );
  const app = new Mot([root]).use(inspectorPlugin());
  expect(press('F7')).toBe(true);
  expect(press('F8')).toBe(false);
  expect(document.querySelector('[data-motmot-inspector]')).not.toBeNull();
  app.destroy();
  expect(document.querySelector('[data-motmot-inspector]')).toBeNull();
  expect(press('F8')).toBe(true);
  const inspector = installInspector(scene(), { shortcut: false });
  expect(press('F8')).toBe(true);
  inspector.destroy();
  inspector.open();
  expect(document.querySelector('[data-motmot-inspector]')).toBeNull();
});
