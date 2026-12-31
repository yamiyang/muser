import { strips } from './strips';
import { mount } from './mount';
import { groups, changedSources, aliasedSurfaces } from './groups';
import { lazy } from './lazy';
import { failures } from './failures';
import { clipping } from './clipping';
import { Element, Muser, useElement, type Brush } from '../../../src';
import ordered from '../scenes/ordered';
import recovery from '../scenes/recovery';

const palette = ['#283f9aba', '#d8453bad', '#149379bc', '#508cee73'];
const paper = () => document.createElement('canvas');

class Tile extends Element {
  state = { color: 0 };
  render() {
    return (b: Brush) => {
      const color = this.state.color;
      b.rect([color * 4, 0, 8, 16], { fillStyle: palette[color] });
    };
  }
}
class Group extends Element {
  state = { left: 4 };
  render() {
    const tile = useElement(Tile, { key: 'tile', width: 20, height: 16, alpha: true });
    return () => tile({}).paste({ x: this.state.left, y: 4 });
  }
}
class Cover extends Element {
  render() {
    return (b: Brush) => b.rect([0, 0, 20, 20], { fillStyle: '#ffb847' });
  }
}
class Stage extends Element {
  state = { x: 4, cover: 12 };
  render() {
    const group = useElement(Group, { key: 'group', width: 48, height: 32, alpha: true });
    const cover = useElement(Cover, { key: 'cover', width: 20, height: 20, alpha: true });
    return () => {
      group({}).paste({ x: this.state.x, y: 4 });
      if (this.state.cover >= 0) cover({}).paste({ x: this.state.cover, y: 8 });
    };
  }
}

// Same-engine native composition, completely independent of the component tree.
// Blit at each level so fractional translations get the same sampling passes.
function reference(dpr: number) {
  const root = paper();
  root.width = 88 * dpr;
  root.height = 40 * dpr;
  const layer = (w: number, h: number) =>
    new OffscreenCanvas(w * dpr, h * dpr).getContext('2d') as OffscreenCanvasRenderingContext2D;
  const ctx = root.getContext('2d')!;
  const group = layer(48, 32),
    tile = layer(20, 16),
    cover = layer(20, 20);
  cover.fillStyle = '#ffb847';
  cover.fillRect(0, 0, 20 * dpr, 20 * dpr);
  return (x: number, left: number, color: number, overlay: number) => {
    tile.clearRect(0, 0, 20 * dpr, 16 * dpr);
    tile.fillStyle = palette[color];
    tile.fillRect(4 * color * dpr, 0, 8 * dpr, 16 * dpr);
    group.clearRect(0, 0, 48 * dpr, 32 * dpr);
    group.drawImage(tile.canvas, left * dpr, 4 * dpr);
    ctx.clearRect(0, 0, root.width, root.height);
    ctx.drawImage(group.canvas, x * dpr, 4 * dpr);
    if (overlay >= 0) ctx.drawImage(cover.canvas, overlay * dpr, 8 * dpr);
    return ctx.getImageData(0, 0, root.width, root.height).data;
  };
}

async function composition(pixelRatio: number) {
  const canvas = paper();
  document.body.append(canvas);
  const stage = new Stage({ canvas, width: 88, height: 40, alpha: true, pixelRatio });
  const app = new Muser([stage]);
  app.render();
  const group = stage.childMap.group;
  const tile = group.childMap.tile;
  const expected = reference(pixelRatio);
  const actual = canvas.getContext('2d')!;
  // Also exercise CSS scaling independently of the backing pixel ratio.
  canvas.style.width = '176px';
  canvas.style.height = '80px';
  const bounds = canvas.getBoundingClientRect();
  let hit = '';
  for (const [name, node] of Object.entries({ tile, group, stage, cover: stage.childMap.cover }))
    node.addEventListener('click', ({ event, x, y }) => {
      hit += [name, x, y].join('/');
      event.stopPropagation();
    });

  let x = 4,
    left = 4,
    overlay = 12,
    direct = 0,
    blocked = 0,
    probes = 0;
  const frames = 512;
  let exposed: HTMLCanvasElement | OffscreenCanvas | undefined;
  for (let step = 1; step <= frames; step++) {
    const where = 'DPR ' + pixelRatio + ', frame ' + step;
    const color = step % 4;
    const writes = [tile.setState({ color })];
    if (step % 4 === 0) {
      const cycle = step / 4;
      x = [4, 6, 12, 16, 9, 8][cycle % 6];
      overlay = [-1, 12, 60, 28, 5][cycle % 5];
      writes.push(stage.setState({ x, cover: overlay }));
    } else if (step % 4 === 2) {
      left = [4, 12, 7, 16][Math.floor(step / 4) % 4];
      writes.push(group.setState({ left }));
    }
    // Let every 64th batch finish on the browser's own animation frame.
    const copies = step % 64 ? app.flush() : 0;
    await Promise.all(writes);
    const start = x + left;
    if (step % 2) {
      const covered = overlay >= 0 && overlay < start + 20 && start < overlay + 20;
      const aligned = Number.isInteger(x * pixelRatio) && Number.isInteger(left * pixelRatio);
      if (copies !== (aligned && !covered && !exposed ? 1 : 0))
        throw Error(where + ': unsafe or missed direct path');
      if (copies) direct++;
      else blocked++;
    }
    if (step === 480) exposed = group.canvas;
    if (exposed) {
      // The caller may retain a reference without going through the getter again.
      const ctx = exposed.getContext('2d') as CanvasRenderingContext2D;
      const sample = ctx.getImageData(
        Math.floor((left + color * 4 + 2) * pixelRatio),
        8 * pixelRatio,
        1,
        1
      ).data;
      if (!sample[3]) throw Error(where + ': stale external surface');
    }
    const before = expected(x, left, color, overlay);
    const after = actual.getImageData(0, 0, canvas.width, canvas.height).data;
    const byte = after.findIndex((v, i) => v !== before[i]);
    if (byte >= 0)
      throw Error(where + ': RGBA byte ' + byte + ' expected ' + before[byte] + ', got ' + after[byte]);

    // Stop at the topmost hit. Test both sides of the tile's half-open bounds.
    for (const px of [start, start + 19, start + 20, overlay < 0 ? 84 : overlay + 1]) {
      const target =
        overlay >= 0 && px >= overlay && px < overlay + 20
          ? ['cover', px - overlay, 4]
          : px >= start && px < start + 20
          ? ['tile', px - start, 4]
          : px >= x && px < x + 48
          ? ['group', px - x, 8]
          : ['stage', px, 12];
      hit = '';
      canvas.dispatchEvent(
        new MouseEvent('click', { clientX: bounds.left + px * 2, clientY: bounds.top + 24 })
      );
      if (hit !== target.join('/')) throw Error(where + ': expected ' + target.join('/') + ', got ' + hit);
      probes++;
    }
  }
  if (!direct || !blocked) throw Error('Missing direct or fallback coverage');
  app.destroy();
  canvas.remove();
  return { pixelRatio, frames, direct, blocked, probes };
}

async function teardown() {
  const canvas = paper();
  const rounds = 64;
  const fault = new Error('plugin cleanup');
  // On a shared canvas, every mount must release its own listener identities.
  const listeners = new Map<string, Set<EventListenerOrEventListenerObject>>();
  for (const op of ['addEventListener', 'removeEventListener'] as const) {
    canvas[op] = new Proxy(canvas[op], {
      apply(method, receiver, args) {
        const [name, handler] = args;
        const group = listeners.get(name) ?? new Set();
        if (op === 'addEventListener') group.add(handler);
        else group.delete(handler);
        listeners.set(name, group);
        return Reflect.apply(method, receiver, args);
      },
    });
  }
  const outstanding = new Set<number>();
  const request = window.requestAnimationFrame,
    cancel = window.cancelAnimationFrame;
  window.requestAnimationFrame = (callback) => {
    const handle = request((time) => {
      outstanding.delete(handle);
      callback(time);
    });
    outstanding.add(handle);
    return handle;
  };
  window.cancelAnimationFrame = (handle) => {
    outstanding.delete(handle);
    cancel(handle);
  };
  try {
    for (let i = 0; i < rounds; i++) {
      const stage = new Stage({ canvas, width: 88, height: 40, alpha: true });
      const app = new Muser([stage]);
      app.render();
      const group = stage.childMap.group,
        tile = group.childMap.tile;
      let cleaned = 0;
      app.use(() => () => {
        cleaned++;
      });
      if (i % 2)
        app.use(() => () => {
          throw fault;
        });
      tile.infiniteState({ color: 1 });
      const pending = tile.setState({ color: 2 });
      if (listeners.get('click')?.size !== 1) throw Error('Expected one click listener');
      if (outstanding.size !== 2) throw Error('Expected one queued paint and one animation');
      let failure;
      try {
        app.destroy();
      } catch (error) {
        failure = error;
      }
      app.destroy();
      await pending;
      if (
        failure !== (i % 2 ? fault : undefined) ||
        cleaned !== 1 ||
        outstanding.size ||
        [...listeners.values()].some((group) => group.size) ||
        ![stage, group, tile, stage.childMap.cover].every((node) => node.disposed)
      )
        throw Error('Incomplete teardown at cycle ' + i);
    }
    await new Promise(request);
  } finally {
    window.requestAnimationFrame = request;
    window.cancelAnimationFrame = cancel;
  }
  return rounds;
}

async function changingResolution() {
  const canvas = paper();
  const root = new Stage({ canvas, width: 88, height: 40, alpha: true, pixelRatio: 1 });
  const app = new Muser([root]);
  app.render();
  const tile = root.childMap.group.childMap.tile;
  let color = 0;
  for (const ratio of [3, 1.25, 2, 1.5, 3]) {
    color = (color + 1) % 4;
    // Include an in-flight state change. Updating only the backing scale
    // must keep the mounted tree, the frame promise and the newest state.
    const updated = tile.setState({ color });
    root.resize(88, 40, ratio);
    app.flush();
    await updated;
    const expected = reference(ratio)(4, 4, color, 12);
    const actual = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
    if (
      tile !== root.childMap.group.childMap.tile ||
      tile.PR !== ratio ||
      expected.length !== actual.length ||
      actual.some((v, i) => v !== expected[i])
    )
      throw Error('Stale child pixels after resolution change to ' + ratio);
  }
  app.destroy();
}

export async function run() {
  await mount();
  await strips();
  await clipping();
  await changingResolution();
  await groups();
  await changedSources();
  await aliasedSurfaces();
  await failures();
  await recovery(paper());
  ordered(paper());
  const cases = [];
  for (const ratio of [1.25, 1.5]) cases.push(await composition(ratio));
  return { cases, initialSurfaces: await lazy(), teardowns: await teardown() };
}
