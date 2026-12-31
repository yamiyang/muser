const { test } = require('node:test');
const assert = require('node:assert/strict');
const { ScrollState, bindScrolling } = require('../../../dist/app/scroll.js');

const row = (key, y, height = 40) => ({ key, y, height });
function scroller(content = 400, viewport = 80) {
  const state = new ScrollState();
  state.update([], viewport, content);
  return state;
}

test('keyed anchor survives prepending, late height changes and deletion of the first visible row', () => {
  const state = new ScrollState();
  const options = { maintainVisibleContentPosition: true };
  const rows = [row('A', 0), row('B', 40), row('C', 80), row('D', 120, 200)];
  state.update(rows, 80, 320, options);
  state.scrollTo(50.5);
  assert.deepEqual(state.visible(), [1, 4]);
  // Mutate the original layout records to check that old coordinates were snapshotted.
  for (const r of rows) r.y += 90;
  rows.unshift(row('older', 0, 90));
  state.update(rows, 80, 410, options);
  assert.equal(state.offset, 140.5);
  rows[1].height += 20;
  for (const r of rows.slice(2)) r.y += 20;
  state.update(rows, 80, 430, options);
  assert.equal(state.offset, 160.5);
  const oldY = rows[3].y - state.offset;
  rows.splice(2, 1);
  for (const r of rows.slice(2)) r.y -= 40;
  state.update(rows, 80, 390, options);
  assert.equal(rows[2].y - state.offset, oldY);
  state.update([], 80, 0, options);
  assert.equal(state.offset, 0);
  assert.deepEqual(state.visible(), [0, 0]);
});

test('followEnd only owns the viewport at the trailing edge and hands back control on upward scroll', () => {
  const state = new ScrollState();
  const options = { followEnd: 18, maintainVisibleContentPosition: true };
  state.update([], 120, 0, options);
  state.update([row(1, 0, 400)], 120, 400, options);
  assert.equal(state.offset, 280);
  state.scrollBy(-18);
  state.update([row(1, 0, 440)], 100, 440, options);
  assert.equal(state.offset, 340);
  state.scrollBy(-60);
  state.update([row(0, 0, 80), row(1, 80, 480)], 100, 560, options);
  assert.equal(state.offset, 360);
  state.scrollTo(Infinity);
  state.update([], 80, 700, { followEnd: true });
  assert.equal(state.offset, 620);
  state.update([], 80, 850, { followEnd: false });
  assert.equal(state.offset, 620);
  state.update([], 80, 120, { followEnd: false });
  assert.equal(state.offset, 40);
  state.update([], 200, 120);
  assert.equal(state.max, 0);
  assert.equal(state.offset, 0);
});

test('viewport edges are half-open and large ordered lists only return visible rows', () => {
  const state = new ScrollState();
  const rows = Array.from({ length: 100000 }, (_, i) => row(i, i * 32, 30));
  state.update(rows, 96, 3200000);
  state.scrollTo(32000);
  assert.deepEqual(state.visible(), [1000, 1003]);
  assert.deepEqual(state.visible(32030, 32032), [1001, 1001]);
  assert.deepEqual(state.visible(32029.5, 32032.5), [1000, 1002]);
  state.scrollTo(Infinity);
  assert.deepEqual(state.visible(), [99997, 100000]);
  assert.equal(state.scrollBy(30), 30);
  assert.equal(state.scrollBy(-3200000), -96);
  assert.equal(state.offset, 0);
  assert.equal(state.scrollTo(NaN), false);
  assert.throws(() => state.update([row('bad', NaN)], 10, 10), RangeError);
  assert.equal(state.viewportHeight, 96);
  assert.equal(state.contentHeight, 3200000);
});

test('overlaps, absolute children and zero-height rows match a linear paint-order reference', () => {
  const state = new ScrollState();
  for (const rows of [
    [row(0, -10, 130), row(1, 0, 20), row(2, 20, 0), row(3, 70, 12)],
    [row(0, 100, 40), row(1, 0), row(2, 50), row(3, 8, 25)],
    [row(0, 0), row(1, 12, 45), row(2, 37), row(3, 78, 0), row(4, 100)],
  ]) {
    state.update(rows, 15, 140);
    for (let y = 0; y < 140; y++) {
      const [first, past] = state.visible(y, y + 15);
      const expected = rows.flatMap((r, i) =>
        r.height > 0 && r.y < y + 15 && r.y + r.height > y ? [i] : []
      );
      if (expected.length) assert.deepEqual([first, past], [expected[0], expected.at(-1) + 1]);
      else assert.equal(first, past);
    }
  }
});

function fixture() {
  const canvas = new EventTarget();
  canvas.clientHeight = 200;
  canvas.getBoundingClientRect = () => ({ height: 100 });
  const inner = scroller(160, 80);
  const outer = scroller(1000);
  const f = { inner, outer, chain: [inner, outer], changes: 0 };
  function dispatch(name, props) {
    const event = Object.assign(new Event(name, { cancelable: true }), props);
    const { time } = props;
    if (time !== undefined) Object.defineProperty(event, 'timeStamp', { value: time });
    canvas.dispatchEvent(event);
    return event;
  }
  f.wheel = (deltaY, deltaMode = 0, extra = {}) =>
    dispatch('wheel', { clientX: 0, clientY: 0, deltaY, deltaX: 0, deltaMode, ...extra });
  f.touch = (name, time, y, x = 10) =>
    dispatch(name, { time, touches: y === undefined ? [] : [{ identifier: 1, clientY: y, clientX: x }] });
  f.dispose = bindScrolling(
    canvas,
    () => f.chain,
    () => {
      f.changes++;
      f.afterChange?.();
    }
  );
  return f;
}

test('wheel converts CSS/line/page deltas, chains unused distance and releases native scrolling at bounds', () => {
  const f = fixture();
  assert.equal(f.wheel(12, 0, { ctrlKey: true }).defaultPrevented, false);
  assert.equal(f.wheel(12, 0, { deltaX: 80 }).defaultPrevented, false);
  assert.equal(f.wheel(-8).defaultPrevented, false);
  assert.equal(f.wheel(30).defaultPrevented, true);
  assert.equal(f.inner.offset, 60);
  assert.equal(f.outer.offset, 0);
  f.wheel(1, 1);
  assert.equal(f.inner.offset, 80);
  assert.equal(f.outer.offset, 12);
  f.wheel(1, 2);
  assert.equal(f.outer.offset, 92);
  assert.equal(f.changes, 3);
  f.outer.scrollTo(Infinity);
  assert.equal(f.wheel(8).defaultPrevented, false);
  f.dispose();
  f.dispose();
  assert.equal(f.wheel(-8).defaultPrevented, false);
  assert.equal(f.changes, 3);
});

test('touch momentum chains, cancels without stale delivery, and can unmount during a frame', (t) => {
  const pending = new Map();
  let id = 0;
  const raf = global.requestAnimationFrame;
  const caf = global.cancelAnimationFrame;
  global.requestAnimationFrame = (fn) => {
    pending.set(++id, fn);
    return id;
  };
  global.cancelAnimationFrame = (key) => pending.delete(key);
  t.after(() => {
    global.requestAnimationFrame = raf;
    global.cancelAnimationFrame = caf;
  });
  function advance(time) {
    assert.equal(pending.size, 1);
    const [[key, fn]] = pending;
    pending.delete(key);
    fn(time);
  }
  const f = fixture();
  f.touch('touchstart', 0, 80);
  assert.equal(f.touch('touchmove', 10, 75, 50).defaultPrevented, false);
  f.touch('touchend', 20);
  assert.equal(pending.size, 0);
  const swipe = (time) => {
    f.touch('touchstart', time, 80);
    assert.equal(f.touch('touchmove', time + 20, 50).defaultPrevented, true);
    f.touch('touchend', time + 22);
  };
  swipe(100);
  assert.equal(f.inner.offset, 60);
  advance(138);
  assert.equal(f.inner.offset, 80);
  assert.ok(f.outer.offset > 0);
  f.touch('touchcancel', 140);
  assert.equal(pending.size, 0);
  swipe(200);
  const replacement = scroller();
  f.chain = [replacement];
  advance(238);
  assert.equal(replacement.offset, 0);
  assert.equal(pending.size, 0);
  swipe(300);
  f.wheel(-1);
  assert.equal(pending.size, 0);
  swipe(400);
  f.afterChange = f.dispose;
  advance(438);
  assert.equal(pending.size, 0);
  const last = f.changes;
  f.touch('touchstart', 500, 80);
  f.touch('touchmove', 520, 40);
  assert.equal(f.changes, last);
});
