import { Element, Mot, pickAt, useElement, type Brush } from '../../../src';

const colors = ['#376ca5', '#d45323', '#259260'];
class Badge extends Element {
  state = { color: 0 };
  render() {
    return (b: Brush) => b.rect([0, 0, 16, 16], { fillStyle: colors[this.state.color] });
  }
}
class Card extends Element<{ selected: boolean }> {
  state = { offset: 4 };
  render() {
    const badge = useElement(Badge, { key: 'badge', width: 16, height: 16, alpha: true });
    return (b: Brush) => {
      b.rect([0, 0, 40, 24], { fillStyle: this.props.selected ? '#ffe3bc' : '#dbecfa' });
      badge({}).paste({ x: this.state.offset, y: 4 });
    };
  }
}
type Layout = { x: number; y: number; selected: boolean; mode: 'one' | 'repeat' | 'turn' | 'translate' };
const initial: Layout = { x: 96, y: 0, selected: false, mode: 'one' };
class Viewport extends Element {
  state = { ...initial };
  render() {
    const card = useElement(Card, { key: 'card', width: 40, height: 24, alpha: true });
    return (b: Brush) => {
      const { x, y, selected, mode } = this.state;
      if (mode === 'translate') b.ctx.translate(-96 * this.PR, 0);
      const placement = card({ selected });
      if (mode === 'turn') placement.rotate({ angle: Math.PI });
      placement.paste({ x, y });
      if (mode === 'repeat') card({ selected: !selected }).paste({ x: 48, y: 32 });
    };
  }
}

// Repaint every native layer independently, even when it is entirely hidden.
// Clip at both surface boundaries, retaining fractional destination sampling.
function reference(dpr: number) {
  const root = document.createElement('canvas');
  root.width = 96 * dpr;
  root.height = 64 * dpr;
  const ctx = root.getContext('2d')!;
  const layer = (w: number, h: number) =>
    new OffscreenCanvas(w * dpr, h * dpr).getContext('2d') as OffscreenCanvasRenderingContext2D;
  const card = layer(40, 24),
    badge = layer(16, 16);
  return ({ x, y, selected, mode }: Layout, offset: number, color: number) => {
    ctx.clearRect(0, 0, root.width, root.height);
    badge.fillStyle = colors[color];
    badge.fillRect(0, 0, 16 * dpr, 16 * dpr);
    function draw(active: boolean, left: number, top: number) {
      card.fillStyle = active ? '#ffe3bc' : '#dbecfa';
      card.fillRect(0, 0, 40 * dpr, 24 * dpr);
      card.drawImage(badge.canvas, offset * dpr, 4 * dpr);
      ctx.drawImage(card.canvas, left * dpr, top * dpr);
    }
    ctx.save();
    if (mode === 'turn') {
      ctx.translate(x * dpr, y * dpr);
      ctx.rotate(Math.PI);
      draw(selected, 0, 0);
    } else {
      if (mode === 'translate') ctx.translate(-96 * dpr, 0);
      draw(selected, x, y);
      if (mode === 'repeat') draw(!selected, 48, 32);
    }
    ctx.restore();
    return ctx.getImageData(0, 0, root.width, root.height).data;
  };
}

export async function clipping() {
  await scrollingContainer();
  const canvas = document.createElement('canvas');
  document.body.append(canvas);
  const root = new Viewport({ canvas, width: 96, height: 64, alpha: true, pixelRatio: 1 });
  const app = new Mot([root]);
  const layout = { ...initial };
  let offset = 4,
    color = 0,
    frame = 0;
  let expected = reference(1);
  function check() {
    const ref = expected(layout, offset, color);
    const actual = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
    const byte = actual.findIndex((v, i) => v !== ref[i]);
    if (ref.length !== actual.length || byte >= 0)
      throw Error('Clipping mismatch at DPR ' + root.PR + ', frame ' + frame + ', byte ' + byte);
    frame++;
  }
  try {
    app.render();
    check();
    // The first occurrence is outside the root. Observe descendants only
    // after the card has entered the viewport for the first time.
    layout.x = 4;
    const first = root.setState({ x: layout.x });
    app.flush();
    await first;
    check();
    const card = root.childMap.card,
      badge = card.childMap.badge;
    let hit = '';
    badge.addEventListener('click', ({ x, y }) => {
      hit = x + '/' + y;
    });
    async function update(patch: Partial<Layout>, left = offset, tint = color) {
      const pending = [];
      Object.assign(layout, patch);
      if (Object.keys(patch).length) pending.push(root.setState(patch));
      if (left !== offset) pending.push(card.setState({ offset: left }));
      if (tint !== color) pending.push(badge.setState({ color: tint }));
      offset = left;
      color = tint;
      app.flush();
      await Promise.all(pending);
      check();
    }
    for (const dpr of [1, 1.25, 2.625, 3]) {
      // Resize while hidden, then update descendants without moving the root.
      await update({ x: -40, y: 0, mode: 'one' });
      root.resize(96, 64, dpr);
      expected = reference(dpr);
      check();
      await update({}, offset, 1);
      await update({ x: 8 });
      await update({ x: -40 });
      await update({}, 24, 1);
      await update({ selected: true }, 28, 2);
      await update({ x: -39 });
      await update({ x: 0, y: 64 });
      await update({ y: 63 }, 4, 1);
      await update({ y: -24 });
      await update({ y: -23 });
      await update({ x: 96, y: 8 });
      await update({ x: 95 });
      await update({ x: 4 }, 40);
      await update({}, 40, 2);
      await update({}, 39);
      await update({}, -16);
      await update({}, -15, 0);
      await update({ x: -4, selected: false }, 4);
      const bounds = canvas.getBoundingClientRect();
      hit = '';
      canvas.dispatchEvent(new MouseEvent('click', { clientX: bounds.left + 2, clientY: bounds.top + 15 }));
      if (hit !== '2/3') throw Error('Stale clipped hit at DPR ' + dpr + ': ' + hit);
      await update({ mode: 'repeat', x: 96 });
      await update({}, 8, 1);
      await update({ x: 4 });
      await update({ x: -40 }, 12, 2);
      await update({ mode: 'turn', x: 180, y: 36 });
      await update({}, 16, 1);
      if (pickAt(root, 88, 28)?.target !== root) throw Error('Stale hit outside rotated card');
      // The nominal placement is outside, but transformed pixels are visible.
      await update({ x: 108 });
      if (pickAt(root, 88, 28)?.target !== badge) throw Error('Missing hit inside rotated card');
      await update({ mode: 'translate', x: 104, y: 4 });
      await update({}, 16, 0);
    }
  } finally {
    app.destroy();
    canvas.remove();
  }
}

const rowColors = [
  '#526fbb',
  '#c37630',
  '#9b4268',
  '#326241',
  '#3d547a',
  '#487060',
  '#638bcb',
  '#e37255',
  '#683292',
  '#cf9755',
];
class Row extends Element<{ index: number }> {
  state = { color: '' };
  render() {
    return (b: Brush) =>
      b.rect([0, 0, 96, 32], { fillStyle: this.state.color || rowColors[this.props.index] });
  }
}
class Sheet extends Element {
  render() {
    return () => {
      for (let index = 0; index < rowColors.length; index++) {
        const row = useElement(Row, { key: String(index), width: 96, height: 32 });
        row({ index }).paste({ y: index * 32 });
      }
    };
  }
}
class Scroller extends Element {
  state = { x: 0, y: 0 };
  render() {
    const sheet = useElement(Sheet, { key: 'sheet', width: 96, height: 320 });
    return () => sheet({}).paste({ x: this.state.x, y: this.state.y });
  }
}

// Only the sheet moves. Its children have fixed local bounds and unchanged props.
async function scrollingContainer() {
  const canvas = document.createElement('canvas');
  const root = new Scroller({ canvas, width: 96, height: 64, alpha: true, pixelRatio: 1 });
  const app = new Mot([root]);
  const fills = rowColors.slice();
  const full = new OffscreenCanvas(96, 320).getContext('2d') as OffscreenCanvasRenderingContext2D;
  const viewport = new OffscreenCanvas(96, 64).getContext('2d') as OffscreenCanvasRenderingContext2D;
  let x = 0,
    y = 0,
    frame = 0,
    allocated = 0;
  let exposed: HTMLCanvasElement | OffscreenCanvas | undefined;
  function compare(
    actual: HTMLCanvasElement | OffscreenCanvas,
    reference: OffscreenCanvasRenderingContext2D
  ) {
    const { width, height } = reference.canvas;
    const expected = reference.getImageData(0, 0, width, height).data;
    const ctx = actual.getContext('2d') as CanvasRenderingContext2D;
    const pixels = ctx.getImageData(0, 0, width, height).data;
    const byte = pixels.findIndex((v, i) => v !== expected[i]);
    if (actual.width !== width || actual.height !== height || byte !== -1)
      throw Error('Sheet mismatch at height ' + height + ', frame ' + frame + ', byte ' + byte);
  }
  function check() {
    // Repaint all ten rows on the native canvas, then crop the full bitmap.
    for (const [index, fill] of fills.entries()) {
      full.fillStyle = fill;
      full.fillRect(0, index * 32, 96, 32);
    }
    viewport.clearRect(0, 0, 96, 64);
    viewport.drawImage(full.canvas, x, y);
    compare(canvas, viewport);
    if (exposed) compare(exposed, full);
    frame++;
  }
  try {
    const native = globalThis.OffscreenCanvas;
    globalThis.OffscreenCanvas = new Proxy(native, {
      construct(target, args, receiver) {
        const surface = Reflect.construct(target, args, receiver);
        if (surface.width === 96 && surface.height === 32) allocated++;
        return surface;
      },
    });
    try {
      app.render();
    } finally {
      globalThis.OffscreenCanvas = native;
    }
    check();
    const sheet = root.childMap.sheet;
    async function commit(pending: Promise<void>) {
      app.flush();
      await pending;
      check();
    }
    function move(left: number, top: number) {
      x = left;
      y = top;
      return commit(root.setState({ x, y }));
    }
    function tint(index: number, color: string) {
      fills[index] = color;
      return commit(sheet.childMap[index].setState({ color }));
    }
    await move(0, -1);
    await move(0, -32);
    await tint(0, '#0e6d61');
    await tint(9, '#303bcc');
    await move(0, -256);
    await move(-95, -319);
    await move(96, 0);
    await tint(1, '#bc4028');
    await move(0, 0);
    await move(8, -65);
    await move(0, 0);
    // Rows 5–7 have never been visible. Public reads still need all their pixels.
    await tint(6, '#e34542');
    exposed = sheet.canvas;
    check();
    await tint(5, '#e2ac12');
    await move(0, -160);
    if (allocated > 2)
      throw Error('Expected at most two visible row canvases on mount, allocated ' + allocated);
  } finally {
    app.destroy();
  }
}
