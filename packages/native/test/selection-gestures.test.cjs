const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { layoutText, graphemes } = require('motmot-text');
const { point, wordAt, extend } = require('../../../dist/app/selection-navigation.js');
const { fixture, chromium } = require('./browser.cjs');

function paragraph(value, width = 100) {
  const label = {
    value,
    lineHeight: 20,
    box: layoutText(value, { width, lineHeight: 20, measure: (s) => graphemes(s).length }),
  };
  const node = { label, live: {}, box: { x: 0, y: 0, width, height: label.box.height }, style: {} };
  node.live.current = node;
  return node;
}

test('text navigation keeps emoji, marks and CRLF intact and honors soft breaks', () => {
  const text = '👨‍👩‍👧‍👦e\u0301\r\n🇨🇳';
  const node = paragraph(text);
  let p = point(node, 0);
  for (const part of graphemes(text)) {
    const old = p;
    p = extend(p, 'ArrowRight', () => undefined);
    assert.equal(p.at - old.at, part.length);
    assert.equal(extend(p, 'ArrowLeft', () => undefined).at, old.at);
  }
  assert.equal(p.at, text.length);
  const wrapped = paragraph('123456789', 3);
  const here = point(wrapped, 1);
  const end = extend(here, 'End');
  assert.equal(end.at, 3);
  assert.equal(extend(end, 'Home').at, 0);
  assert.equal(extend(point(wrapped, 3, 1), 'Home').at, 3);
  assert.equal(extend(here, 'ArrowDown').at, 4);
  assert.equal(extend(point(wrapped, 4), 'ArrowUp').at, 1);
  const [a, b] = wordAt(point(paragraph('Hello world'), 11));
  assert.deepEqual([a.at, b.at], [6, 11]);
});

let browser;
before(async () => {
  browser = await chromium.launch();
});
after(async () => browser?.close());
async function open(t, touch = false) {
  const f = await fixture(
    browser,
    `
    const app=M.createApp(canvas);
    const rows=Array.from({length:40},(_,i)=>i===0?'Hello world':i===1?'A👨‍👩‍👧‍👦B':'Message '+i);
    const build=(arr=rows)=> M.column({style:{height:320}},
      M.scrollView({testId:'list',style:{height:144},maintainVisibleContentPosition:true},
        ...arr.map((s,key)=>M.text(s,{key,selectable:true,style:{lineHeight:24,height:24,fontFamily:'monospace'}}))),
      M.textarea({testId:'editor',label:'message',value:'你好',onChange(){},style:{height:60}}));
    app.render(build());
    Object.assign(window,{app,build,rows,list:app.find('list')});
    document.documentElement.lang='zh-CN';
    Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>window.copied=text}});
  `,
    false,
    2
  );
  t.after(f.close);
  const page = f.page;
  page.setDefaultTimeout(2600);
  const data = {
    page,
    selected: () => page.evaluate(() => app.selectedText()),
    offset: () => page.evaluate(() => list.scrollMetrics().scrollTop),
  };
  if (touch) {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 2 });
    data.touch = (type, x, y) =>
      cdp.send('Input.dispatchTouchEvent', { type, touchPoints: x == null ? [] : [{ x, y, id: 1 }] });
    data.hold = async (x, y) => {
      await data.touch('touchStart', x, y);
      await page.waitForSelector('[data-motmot-selection="toolbar"]');
    };
  }
  return data;
}

test('keyboard selection crosses paragraphs, scrolls the active end and yields to the IME', async (t) => {
  const { page, selected, offset } = await open(t);
  const press = (key) => page.keyboard.press(key);
  await page.mouse.click(0, 12);
  await press('Shift+End');
  assert.equal(await selected(), 'Hello world');
  await press('Shift+ArrowRight');
  await press('Shift+ArrowRight');
  await press('Shift+ArrowRight');
  assert.equal(await selected(), 'Hello world\nA👨‍👩‍👧‍👦');
  await press('Shift+ArrowLeft');
  assert.equal(await selected(), 'Hello world\nA');
  await press('Shift+Home');
  assert.equal(await selected(), 'Hello world\n');
  await press('Shift+ArrowDown');
  assert.equal(await selected(), 'Hello world\nA👨‍👩‍👧‍👦B\n');
  await press('Control+Shift+End');
  assert.equal(await offset(), 40 * 24 - 144);
  assert.equal((await selected()).split('\n').length, 40);
  await press('Control+Shift+Home');
  assert.equal(await offset(), 0);
  assert.equal(await selected(), '');
  const retained = await page.evaluate(() =>
    [
      { key: 'ArrowRight', isComposing: true, shiftKey: true },
      { key: 'a', altKey: true, ctrlKey: true },
    ].map((chord) => {
      const ev = new KeyboardEvent('keydown', { ...chord, cancelable: true });
      canvas.dispatchEvent(ev);
      return [ev.defaultPrevented, app.selectedText()];
    })
  );
  assert.deepEqual(retained, [
    [false, ''],
    [false, ''],
  ]);
  await press('Shift+ArrowRight');
  assert.equal(await selected(), 'H');
  await page.evaluate(() => app.find('editor').focus());

  await press('Shift+ArrowLeft');
  assert.deepEqual(
    await page.evaluate(() => [document.activeElement.selectionStart, document.activeElement.selectionEnd]),
    [1, 2]
  );
  assert.equal(await selected(), '');
});
test('mouse drag at the edge scrolls without fresh mouse events and stops on release', async (t) => {
  const { page, selected, offset } = await open(t);
  await page.mouse.move(0, 12);
  await page.mouse.down();
  await page.mouse.move(160, 141);
  await page.waitForFunction(() => list.scrollMetrics().scrollTop > 80);

  await page.mouse.up();

  const after = await offset();
  await page.waitForTimeout(75);
  assert.equal(await offset(), after);
  assert.ok((await selected()).includes('Message 7'));
});
test('touch long press, endpoint handles and copy use the live scoped text', async (t) => {
  const { page, touch, hold, selected, offset } = await open(t, true);
  await hold(18, 12);
  assert.equal(await selected(), 'Hello');
  await touch('touchEnd');
  const button = page.getByRole('button', { name: '复制' });
  await button.waitFor();
  for (const [side, dx, dy, expected] of [
    ['end', 100, 48, 'Hello world\nA👨‍👩‍👧‍👦B\nMessage 2'],
    ['start', 0, 24, 'A👨‍👩‍👧‍👦B\nMessage 2'],
  ]) {
    const { x, y, width, height } = await page.locator('[data-motmot-selection="' + side + '"]').boundingBox();
    const cx = x + width / 2,
      cy = y + height / 2;
    await touch('touchStart', cx, cy);
    await touch('touchMove', cx + dx, cy + dy);
    await touch('touchEnd');
    assert.equal(await selected(), expected);
    assert.equal(await offset(), 0);
  }
  const value = await selected();
  await button.click();
  assert.equal(await page.evaluate(() => window.copied), value);
  assert.equal(await selected(), '');
  assert.equal(await page.locator('[data-motmot-selection]').count(), 0);
});
test('held finger owns selection until release; scrolling, removal and unmount cancel pending input', async (t) => {
  const { page, touch, hold, selected, offset } = await open(t, true);
  await hold(22, 12);
  await touch('touchMove', 160, 66);
  await touch('touchEnd');
  assert.equal(await selected(), 'Hello world\nA👨‍👩‍👧‍👦B\nMessage 2');
  assert.equal(await offset(), 0);
  await page.evaluate(() => app.render(build(rows.slice(1))));
  assert.equal(await selected(), '');
  assert.equal(await page.locator('[data-motmot-selection]').count(), 0);
  await touch('touchStart', 20, 110);
  await touch('touchMove', 20, 20);
  await touch('touchEnd');
  await page.waitForTimeout(480);
  assert.equal(await selected(), '');
  assert.ok((await offset()) > 0);
  await touch('touchStart', 20, 80);
  await page.evaluate(() => app.unmount());
  await page.waitForTimeout(480);
  await touch('touchEnd');
  assert.equal(await page.locator('[data-motmot-selection]').count(), 0);
});

test('releasing a text drag over a button does not activate it, including without a DOM mirror', async (t) => {
  const f = await fixture(
    browser,
    `
    const app=M.createApp(canvas,{semantics:false});
    app.render(M.Column({gap:8,children:[
      M.Text({children:'Hello',selectable:true,height:30}),
      M.Button({height:40,children:'Send',onClick:()=>window.clicked++})
    ]}));
    Object.assign(window,{app,clicked:0});
  `
  );
  t.after(f.close);
  const { page } = f;
  await page.mouse.move(1, 12);
  await page.mouse.down();
  await page.mouse.move(76, 15);
  await page.mouse.move(85, 48);
  await page.mouse.up();
  assert.deepEqual(await page.evaluate(() => [app.selectedText(), window.clicked]), ['Hello', 0]);
  await page.mouse.move(1, 12);
  await page.mouse.down();
  await page.mouse.move(85, 48);
  await page.evaluate(() => app.clearSelection());
  await page.mouse.up();
  assert.deepEqual(await page.evaluate(() => [app.selectedText(), window.clicked]), ['', 0]);
  await page.mouse.click(85, 48);
  assert.deepEqual(await page.evaluate(() => [app.selectedText(), window.clicked]), ['', 1]);
});

test('drag selects a right-aligned bubble across the empty side of a scroll view', async (t) => {
  const f = await fixture(
    browser,
    `
    const app=M.createApp(canvas);
    app.render(M.ScrollView({height:144,children:[
      M.Text({children:'One',selectable:true,width:100,height:24}),
      M.Text({children:'Two',selectable:true,width:100,height:24,alignSelf:'end'})
    ]}));
    window.app=app;
  `
  );
  t.after(f.close);
  const { page } = f;
  await page.mouse.move(0, 12);
  await page.mouse.down();
  await page.mouse.move(88, 32);
  assert.equal(await page.evaluate(() => app.selectedText()), 'One\n');
  await page.mouse.move(390, 32);
  assert.equal(await page.evaluate(() => app.selectedText()), 'One\nTwo');
  await page.mouse.up();
});

test('touch edge scroll stops at release and a denied clipboard write preserves selection', async (t) => {
  const { page, touch, hold, selected, offset } = await open(t, true);
  await page.evaluate(() => {
    navigator.clipboard.writeText = async () => {
      throw Error('denied');
    };
  });
  await hold(20, 12);
  await touch('touchMove', 155, 143);
  await page.waitForFunction(() => list.scrollMetrics().scrollTop > 80);
  await touch('touchEnd');
  const value = await selected();
  assert.match(value, /Message 7/);
  const after = await offset();
  await page.getByRole('button', { name: '复制' }).click();
  await page.getByRole('button', { name: '重试复制' }).waitFor();
  assert.equal(await selected(), value);
  assert.equal(await offset(), after);
  await page.evaluate(() => app.unmount());
  assert.equal(await page.locator('[data-motmot-selection]').count(), 0);
});
