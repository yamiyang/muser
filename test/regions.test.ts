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
  render() {
    return regions(
      () => this.props.rows,
      (ctx, row) => ctx.fillText(row.id, 2, 8),
      (row) => row.id
    );
  }
}

function mount(pixelRatio = 1, cache = true, height = 80) {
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
    setTransform: jest.fn(),
    resetTransform: jest.fn(),
  };
  Object.defineProperty(canvas, 'getContext', { value: () => ctx });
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
