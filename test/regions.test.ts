import { Element, regions } from '../src';

interface Row {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  fill?: string;
}

function rows(ids: string): Row[] {
  return Array.from(ids, (id, i) => ({ id, x: 4, y: 5 + 12 * i, w: 80, h: 12, fill: '#fff' }));
}

class List extends Element<{ rows: Row[] }> {
  token = jest.fn((row: Row) => row.id);
  render() {
    return regions(
      () => this.props.rows,
      (ctx, row) => ctx.fillText(row.id, 2, 8),
      this.token
    );
  }
}

function surface() {
  const canvas = document.createElement('canvas');
  const ctx = {
    canvas,
    save: jest.fn(),
    restore: jest.fn(),
    clearRect: jest.fn(),
    fillRect: jest.fn(),
    fillText: jest.fn(),
    drawImage: jest.fn(),
    beginPath: jest.fn(),
    rect: jest.fn(),
    clip: jest.fn(),
    translate: jest.fn(),
    scale: jest.fn(),
    getTransform: jest.fn(() => ({ isIdentity: true })),
    setTransform: jest.fn(),
    resetTransform: jest.fn(),
  };
  Object.defineProperty(canvas, 'getContext', { value: () => ctx });
  return { canvas, ctx };
}

function mount(pixelRatio = 1, cache = true, height = 80) {
  const { canvas, ctx } = surface();
  const root = new List({ canvas, width: 100, height, pixelRatio, cache });
  const painted = () => ctx.fillText.mock.calls.map(([id]) => id).join('');
  function frame(items: Row[]) {
    ctx.fillText.mockClear();
    ctx.drawImage.mockClear();
    ctx.clearRect.mockClear();
    root.init({ rows: items });
    return painted();
  }
  return { canvas, ctx, root, painted, frame };
}

test.each([true, false])(
  'only intersecting regions reach token and paint in input order (cache %s)',
  (cache) => {
    const { frame, root, ctx } = mount(1, cache);
    const row = (id: string, x: number, y: number, w = 10, h = 10) => ({ id, x, y, w, h });
    const items = [
      row('a', -10, 0),
      row('b', -9.9, 0),
      row('c', 0, -10),
      row('d', 0, -9.9),
      row('e', 100, 0),
      row('f', 99.9, 0),
      row('g', 0, 80),
      row('h', 0, 79.9),
      row('i', 110, 40, -10),
      row('j', 109, 40, -10),
      row('k', 8, 90, 10, -10),
      row('l', 8, 89, 10, -10),
      row('m', 10, 10, 0),
      row('n', 10, 10, 10, 0),
    ];
    expect(frame(items)).toBe('bdfhjl');
    expect(root.token.mock.calls.map(([item]) => item.id).join('')).toBe('bdfhjl');
    expect(ctx.clip).toHaveBeenCalledTimes(6);
  }
);

test('fractional DPR uses the rounded surface without rounding individual edges', () => {
  const { canvas, frame, root, painted, ctx } = mount(1.125);
  expect(canvas.width).toBe(113);
  const items = rows('abc').map((p, i) => ({ ...p, x: [100, 100.4, 100.5][i] }));
  expect(frame(items)).toBe('ab');
  ctx.fillText.mockClear();
  root.resize(100, 80, 1);
  expect(painted()).toBe('');
  ctx.fillText.mockClear();
  root.resize(101, 80, 1);
  expect(painted()).toBe('abc');
});

test('unverified transforms and non-finite coordinates fall back to normal canvas clipping', () => {
  const { ctx, frame } = mount();
  const items = rows('ab').map((p) => ({ ...p, x: 120 }));
  expect(frame(items)).toBe('');
  ctx.getTransform.mockReturnValueOnce({ isIdentity: false });
  expect(frame([...items])).toBe('ab');
  expect(frame([...items])).toBe('');
  expect(ctx.clearRect).toHaveBeenCalled();
  expect(
    frame([
      { ...items[0], x: Infinity },
      { ...items[1], y: NaN },
    ])
  ).toBe('ab');
});

test('scrolling a long source list retains only visible cells and copies the overlapping band', () => {
  const { frame, root, canvas, ctx } = mount(2, true, 48);
  const windowAt = (top: number) =>
    Array.from({ length: 10000 }, (_, i) => ({
      id: String(i),
      x: 4,
      y: (i - top) * 12,
      w: 80,
      h: 12,
      fill: '#fff',
    }));
  expect(frame(windowAt(6000))).toBe('6000600160026003');
  expect(root.token).toHaveBeenCalledTimes(4);
  expect(frame(windowAt(6001))).toBe('6004');
  expect(ctx.drawImage).toHaveBeenCalledWith(canvas, 8, 24, 160, 72, 8, 0, 160, 72);
  const edited = windowAt(6001);
  edited[6003].id = 'changed';
  expect(frame(edited)).toBe('changed');
  expect(frame(windowAt(12000))).toBe('');
  expect(ctx.clearRect).toHaveBeenCalledWith(0, 0, 200, 96);
  expect(frame(windowAt(0))).toBe('0123');
});

test('geometry remains reactive while hidden, and returning content uses the latest state', async () => {
  class Reactive extends Element {
    state = { y: 100, label: 'old' };
    render() {
      return regions(
        () => [{ x: 0, y: this.state.y, w: 24, h: 12 }],
        (ctx) => ctx.fillText(this.state.label, 2, 8),
        () => this.state.label
      );
    }
  }
  const { canvas, ctx } = surface();
  const root = new Reactive({ canvas, width: 50, height: 50 });
  root.init({});
  await root.setState({ label: 'current' });
  expect(ctx.fillText).not.toHaveBeenCalled();
  await root.setState({ y: 12 });
  await root.setState({ label: 'edited' });
  await root.setState({ y: 50 });
  await root.setState({ label: 'latest' });
  await root.setState({ y: 12 });
  expect(ctx.fillText.mock.calls.map(([label]) => label)).toEqual(['current', 'edited', 'latest']);
  root.destroy();
});

test.each([
  { direction: 'up', next: 'bcde', incoming: 'e', sy: 34, dy: 10 },
  { direction: 'down', next: 'zabc', incoming: 'z', sy: 10, dy: 34 },
])('scrolling $direction copies one contiguous band in device pixels', ({ next, incoming, sy, dy }) => {
  const { canvas, ctx, frame } = mount(2);
  expect(frame(rows('abcd'))).toBe('abcd');
  expect(ctx.drawImage).not.toHaveBeenCalled();
  expect(frame(rows(next))).toBe(incoming);
  expect(ctx.clearRect).not.toHaveBeenCalledWith(0, 0, canvas.width, canvas.height);
  expect(ctx.drawImage).toHaveBeenCalledTimes(1);
  expect(ctx.drawImage).toHaveBeenCalledWith(canvas, 8, sy, 160, 72, 8, dy, 160, 72);
});

test('fresh objects with the same content stay cached, but a changed fill repaints its row', () => {
  const { ctx, frame } = mount();
  frame(rows('abcd'));
  expect(frame(rows('abcd'))).toBe('');
  const next = rows('abcd');
  next[1].fill = '#fee';
  expect(frame(next)).toBe('b');
  expect(ctx.drawImage).not.toHaveBeenCalled();
});

test.each([
  { reason: 'overlapping rows', x: 4, spacing: 11, cache: true },
  { reason: 'fractional device coordinates', x: 4.5, spacing: 12, cache: true },
  { reason: 'disabled caching', x: 4, spacing: 12, cache: false },
])('$reason force a full repaint without copying the old surface', ({ x, spacing, cache }) => {
  const { ctx, frame } = mount(1, cache);
  const list = (ids: string) => rows(ids).map((row, i) => ({ ...row, x, y: 5 + i * spacing }));
  frame(list('abcd'));
  expect(frame(list('bcde'))).toBe('bcde');
  expect(ctx.drawImage).not.toHaveBeenCalled();
});

test('changed region dimensions and a resized backing store invalidate retained pixels', () => {
  const { root, ctx, painted, frame } = mount();
  frame(rows('abcd'));
  const next = rows('bcde');
  next[0].w = 78;
  expect(frame(next)).toBe('bcde');
  expect(ctx.drawImage).not.toHaveBeenCalled();
  ctx.fillText.mockClear();
  root.resize(120, 90);
  expect(painted()).toBe('bcde');
  expect(ctx.drawImage).not.toHaveBeenCalled();
});

test('a missing overlay backup never prevents drawing or leaves stale pixels', () => {
  const { ctx, frame } = mount();
  frame(rows('abcd'));
  const unavailable = jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  try {
    const overlay = { id: 'x', x: 40, y: 6, w: 50, h: 30 };
    expect(frame([...rows('abcd'), overlay])).toBe('x');
    expect(unavailable).toHaveBeenCalled();
    expect(frame(rows('abcd'))).toBe('abcd');
    expect(ctx.drawImage).not.toHaveBeenCalled();
  } finally {
    unavailable.mockRestore();
  }
});

test('retrying the same props after a failed scroll redraws the entire damaged surface', () => {
  const { ctx, frame } = mount();
  frame(rows('abcd'));
  const next = rows('bcde');
  ctx.fillText.mockImplementationOnce(() => {
    throw new Error('row failed');
  });
  expect(() => frame(next)).toThrow('row failed');
  expect(ctx.restore.mock.calls.length).toBe(ctx.save.mock.calls.length);
  expect(frame(next)).toBe('bcde');
  expect(ctx.drawImage).not.toHaveBeenCalled();
});

test.each([255, 256, 257, 1024])(
  'ordered regions reuse unchanged cells across the old size limit (%i)',
  (count) => {
    const { ctx, frame } = mount(1, true, count);
    const items = Array.from({ length: count }, (_, i) => ({
      id: String(i),
      x: 0,
      y: i,
      w: 80,
      h: 1,
      fill: '#fff',
    }));
    frame(items);
    expect(frame(items.map((p, i) => (i === 90 ? { ...p, id: 'changed' } : p)))).toBe('changed');
    expect(ctx.fillText).toHaveBeenCalledTimes(1);
    const overlap = items.map((p, i) => (i === 200 ? { ...p, y: 199 } : p));
    frame(overlap);
    frame([...overlap]);
    expect(ctx.fillText).toHaveBeenCalledTimes(count);
  }
);
