const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Selection } = require('../../../dist/app/selection.js');

// A fixture supplies committed branches and deterministic glyph hit positions.
// Rebuilding branches while retaining live identities exercises the cache handoff.
function fixture() {
  const canvas = new EventTarget(),
    win = new EventTarget();
  canvas.ownerDocument = { defaultView: win };
  canvas.focus = () => {};
  let doc,
    mounted = new Map();
  const selection = new Selection(
    () => doc,
    () => {}
  );
  const dispose = selection.bind(canvas, (e) => e);
  function commit(rows) {
    selection.beforeCommit();
    const next = new Map(),
      entries = [];
    function build([id, content, selectable = true], parent, y = 0) {
      const live = mounted.get(id) ?? {};
      next.set(id, live);
      const node = {
        parent,
        live,
        children: [],
        style: {},
        paint: {},
        box: { x: 0, y, width: 100, height: 20 },
      };
      live.current = node;
      if (Array.isArray(content)) {
        if (parent) live.scroll = { visible: () => [0, content.length], offset: 0 };
        let top = 0;
        for (const row of content) {
          const child = build(row, node, top);
          node.children.push(child);
          top += child.box.height;
        }
        node.box.height = top;
      } else {
        node.label = { value: content, box: { hitTest: (x) => Math.min(x, content.length) } };
        if (selectable) node.selectionIndex = entries.push(node) - 1;
      }
      return node;
    }
    doc = { root: build(['root', rows]), selection: entries };
    for (const [key, live] of mounted) if (!next.has(key)) live.current = undefined;
    mounted = next;
    selection.afterCommit();
  }
  function dispatch(target, type, props) {
    const event = Object.assign(new Event(type, { cancelable: true }), props);
    target.dispatchEvent(event);
    return event;
  }
  return {
    commit,
    selection,
    dispose,
    get: (key) => mounted.get(key).current,
    down: (x, y) => dispatch(canvas, 'mousedown', { button: 0, x, y }),
    move: (x, y) => dispatch(win, 'mousemove', { x, y }),
    up: () => dispatch(win, 'mouseup'),
    blur: () => dispatch(canvas, 'blur'),
    leave: () => dispatch(win, 'blur'),
    all: () => dispatch(canvas, 'keydown', { key: 'a', ctrlKey: true }),
    copy: () => {
      let result;
      const e = dispatch(canvas, 'copy', {
        clipboardData: {
          setData: (type, data) => {
            result = [type, data];
          },
        },
      });
      assert.equal(e.defaultPrevented, !!result);
      return result;
    },
  };
}

test('drag, reversal, scoped select-all and clipboard all exclude nested scroll views', () => {
  const f = fixture();
  f.commit([
    [
      'chat',
      [
        ['first', 'alpha'],
        ['code', [['snippet', 'inner']]],
        ['last', 'omega'],
      ],
    ],
    ['outside', 'sidebar'],
  ]);
  f.down(2, 5);
  f.move(3, 25);
  assert.equal(f.selection.text(), '');
  f.move(2, 45);
  assert.deepEqual(f.copy(), ['text/plain', 'pha\nom']);
  assert.equal(f.get('snippet').range, undefined);
  f.move(0, 5);
  assert.equal(f.selection.text(), 'al');
  assert.equal(f.get('last').range, undefined);
  f.up();
  f.down(3, 45);
  f.move(1, 5);
  assert.equal(f.selection.text(), 'lpha\nome');
  assert.equal(f.all().defaultPrevented, true);
  f.move(0, 45);
  assert.equal(f.selection.text(), 'alpha\nomega');
  f.blur();
  assert.equal(f.copy(), undefined);
  assert.equal(f.all().defaultPrevented, true);
  assert.equal(f.selection.text(), 'alpha\ninner\nomega\nsidebar');
  f.dispose();
});

test('keyed endpoints survive prepends and edits elsewhere; removed endpoints release drag and clear cached pixels', () => {
  const f = fixture();
  f.commit([
    ['a', 'hello'],
    ['b', 'world'],
    ['c', 'footer'],
  ]);
  f.down(2, 1);
  f.move(3, 21);
  assert.equal(f.selection.text(), 'llo\nwor');
  f.commit([
    ['prefix', 'older'],
    ['a', 'hello'],
    ['b', 'world'],
    ['c', 'streaming'],
  ]);
  assert.equal(f.selection.text(), 'llo\nwor');
  assert.deepEqual(f.get('a').range, [2, 5]);
  assert.ok(f.get('a').paint);
  f.commit([
    ['prefix', 'older'],
    ['a', 'hello'],
    ['c', 'streaming'],
  ]);
  assert.equal(f.selection.text(), '');
  assert.equal(f.get('a').range, undefined);
  assert.equal(f.get('a').paint, undefined);
  f.move(2, 45);
  assert.equal(f.selection.text(), '');
  f.dispose();
});

test('same-key text replacement and loss of selectable clear stale endpoints', () => {
  for (const changed of [
    ['b', 'WORLD'],
    ['b', 'world', false],
  ]) {
    const f = fixture();
    f.commit([
      ['a', 'hello'],
      ['b', 'world'],
    ]);
    f.down(1, 1);
    f.move(3, 21);
    f.up();
    f.commit([['a', 'hello'], changed]);
    assert.equal(f.selection.text(), '');
    assert.equal(f.get('a').range, undefined);
    assert.equal(f.get('b').range, undefined);
    assert.equal(f.get('a').paint, undefined);
    assert.equal(f.get('b').paint, undefined);
    f.dispose();
  }
});

test('moving one endpoint leaves settled paragraphs alone and teardown aborts all input', () => {
  const f = fixture();
  f.commit([
    ['a', 'hello'],
    ['b', 'world'],
    ['c', 'end'],
  ]);
  f.down(0, 1);
  f.move(1, 41);
  const oldRange = f.get('b').range;
  const token = (f.get('b').paint = {});
  f.move(3, 41);
  assert.equal(f.get('b').range, oldRange);
  assert.equal(f.get('b').paint, token);
  f.leave();
  f.move(1, 1);
  assert.equal(f.selection.text(), 'hello\nworld\nend');
  f.down(3, 21);
  f.dispose();
  f.move(2, 41);
  assert.equal(f.all().defaultPrevented, false);
  assert.equal(f.selection.text(), '');
});

test('DPR 2 retains highlights on rerender and clears cached groups when selection becomes invalid', async (t) => {
  const { fixture: browserFixture, chromium } = require('./browser.cjs');
  const browser = await chromium.launch();
  try {
    const f = await browserFixture(
      browser,
      `
      const app=M.createApp(canvas);
      // Each message has a cached surface, including the unchanged first endpoint.
      const msg=(key,s,selectable=true)=>M.column({key,style:{height:24}},
        M.text(s,{key:'text',selectable,style:{height:24,lineHeight:24}}));
      const build=(mode='initial')=>M.column({style:{flex:1,backgroundColor:'#fff'}},
        M.scrollView({style:{flex:1}},
          msg(1,'Alpha'),
          M.scrollView({key:'nested',style:{height:24}},msg('find','Child')),
          msg(2,mode==='replace'?'New':'Omega',mode!=='disable')),
        msg('outside','External'));
      app.render(build());
      Object.assign(window,{app,build});
    `,
      false,
      2
    );
    const { page } = f;
    const pixels = () => page.evaluate(() => canvas.toDataURL());
    const drag = async () => {
      await page.mouse.move(0, 15);
      await page.mouse.down();
      await page.mouse.move(220, 60, { steps: 6 });
      await page.mouse.up();
      assert.equal(await page.evaluate(() => app.selectedText()), 'Alpha\nOmega');
    };
    const initial = await pixels();
    await drag();
    const highlighted = await pixels();
    assert.ok(initial !== highlighted);
    await page.evaluate(() => app.render(build()));
    assert.ok((await pixels()) === highlighted);
    await page.evaluate(() => app.render(build('disable')));
    assert.equal(await page.evaluate(() => app.selectedText()), '');
    assert.ok((await pixels()) === initial);
    await page.evaluate(() => app.render(build()));
    await drag();
    await page.evaluate(() => app.render(build('replace')));
    const replaced = await pixels();
    assert.equal(await page.evaluate(() => app.selectedText()), '');
    await page.evaluate(() => {
      app.unmount();
      const other = M.createApp(canvas);
      other.render(build('replace'));
    });
    assert.ok((await pixels()) === replaced);
    await f.close();
  } finally {
    await browser.close();
  }
});
