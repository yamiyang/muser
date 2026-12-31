const { before, after, test } = require('node:test');
const assert = require('node:assert/strict');
const { layout } = require('motmot-layout');
const { fixture, chromium } = require('./browser.cjs');

let browser;
before(async () => {
  browser = await chromium.launch();
});
after(async () => browser?.close());

const box = (style, ...children) => ({ style, children });
const row = (style, ...children) => box({ ...style, flexDirection: 'row' }, ...children);

// Public handles measure against the viewport. The standalone engine returns
// parent-relative coordinates and receives the same implicit root as createApp.
function expected(root) {
  const rects = {};
  function visit({ x, y, width, height, children }, id, left, top) {
    const rect = (rects[id] = { x: left + x, y: top + y, width, height });
    children.forEach((child, i) => visit(child, id + '.' + i, rect.x, rect.y));
  }
  visit(layout({ children: [root] }, 120, 100).children[0], 'root', 0, 0);
  return rects;
}

test('nested fixed boxes and flex fallbacks match motmot-layout across renders at DPR 2', async (t) => {
  const f = await fixture(browser, '', false, 2);
  t.after(f.close);
  const fixed = box(
    { height: 100, gap: 4 },
    box({ height: 16 }),
    row(
      { height: 80, gap: 2 },
      box({ width: 18 }),
      box({ width: 100, gap: 5 }, box({ height: 30 }), box({ height: 45, width: 23 }))
    )
  );
  const cases = {
    fixed,
    // The last gap pushes the row over its width. Even the first child must shrink.
    overflow: row({ height: 36, gap: 8 }, box({ width: 80 }), box({ width: 40 })),
    percent: row({ height: '70%' }, box({ width: '25%' }), box({ width: '40%', height: '50%' })),
    fractional: row({ height: 32.5, gap: 0.75 }, box({ width: 30.25 }), box({ width: 10.5 })),
    flex: row({ height: 50, padding: 2 }, box({ width: 20 }), box({ flexGrow: 1 })),
    restored: fixed,
  };
  const results = await f.page.evaluate((trees) => {
    const app = M.createApp(canvas, { width: 120, height: 100 });
    const results = [];
    for (const tree of trees) {
      const ids = [];
      function build({ style, children }, testId) {
        ids.push(testId);
        const group = style.flexDirection === 'row' ? M.row : M.column;
        return group({ style, testId }, ...children.map((child, i) => build(child, testId + '.' + i)));
      }
      app.render(build(tree, 'root'));
      const rects = Object.fromEntries(ids.map((id) => [id, app.find(id).measure()]));
      results.push({ rects, nodes: app.stats().nodes });
    }
    app.unmount();
    return results;
  }, Object.values(cases));
  Object.entries(cases).forEach(([name, tree], i) => {
    const rects = expected(tree);
    assert.deepEqual(results[i], { rects, nodes: Object.keys(rects).length }, name);
  });
});

test('a rejected layout keeps pixels and keyed refs intact until the next successful commit', async (t) => {
  const f = await fixture(browser);
  t.after(f.close);
  const result = await f.page.evaluate(() => {
    const app = M.createApp(canvas, { width: 120, height: 100 });
    const events = [];
    const ref = (id) => (h) => events.push([id, h ? h.measure().x : null]);
    const a = ref('a'),
      b = ref('b');
    function render(gap, ref, moved) {
      const tile = M.view({
        key: 'tile',
        testId: 'tile',
        style: { width: 32, backgroundColor: 'red' },
        ref,
        onMount() {
          events.push('mount');
          return () => events.push('release');
        },
      });
      const spacer = M.view({ key: 'space', style: { width: 20 } });
      app.render(M.row({ style: { height: 30, gap } }, ...(moved ? [spacer, tile] : [tile, spacer])));
    }
    render(4, a, false);
    const tile = app.find('tile'),
      pixels = canvas.toDataURL();
    try {
      render(-1, b, true);
    } catch (error) {
      events.push(error.message);
    }
    const intact = app.find('tile') === tile && tile.measure().x === 0 && canvas.toDataURL() === pixels;
    render(2.5, b, true);
    render(4, b, true);
    const moved = app.find('tile') === tile && tile.measure().x === 24;
    app.unmount();
    return { events, intact, moved, detached: !tile.mounted && tile.measure() === null };
  });
  assert.deepEqual(result, {
    intact: true,
    moved: true,
    detached: true,
    events: [['a', 0], 'mount', 'Invalid gap', ['a', null], ['b', 22.5], ['b', null], 'release'],
  });
});
