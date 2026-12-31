const { before, after, test } = require('node:test');
const assert = require('node:assert/strict');
const { chromium, fixture } = require('./browser.cjs');
let browser;
before(async () => {
  browser = await chromium.launch();
});
after(async () => browser?.close());

test('ARIA shortcuts target one current action, release on removal, respect composing, clipboard and focus', async (t) => {
  const f = await fixture(
    browser,
    `
    const app=M.createApp(canvas), events=[];
    const render=names=>app.render(M.Column({children:names.map(name=>M.Button({
      key:name,children:name,disabled:name==='locked',
      semantics:{shortcut:name==='copy'?'Control+C':'Control+Shift+K Meta+Shift+K'},
      onClick:()=>events.push(name)
    }))}));
    render(['go','locked','copy']);
    canvas.focus();
    Object.assign(window,{app,events,render});
  `
  );
  t.after(f.close);
  const p = f.page;
  await p.keyboard.press('Control+Shift+k');
  await p.keyboard.press('Control+c');
  await p.keyboard.press('Meta+Shift+k');
  await p.keyboard.press('Control+k');
  const result = await p.evaluate(() => {
    const key = (extra = {}) =>
      !document
        .querySelector('canvas')
        .dispatchEvent(
          new KeyboardEvent('keydown', {
            key: 'K',
            ctrlKey: true,
            shiftKey: true,
            cancelable: true,
            ...extra,
          })
        );
    const handled = [key({ isComposing: true }), key({ repeat: true })];
    render(['go', 'also']);
    handled.push(key());
    render(['locked']);
    handled.push(key());
    render(['next']);
    handled.push(key());
    app.unmount();
    handled.push(key());
    return { handled, events };
  });
  assert.deepEqual(result, {
    events: ['go', 'go', 'next'],
    handled: [false, false, false, false, true, false],
  });
});
