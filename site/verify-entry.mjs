import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright';

let browser, bundle;
before(async () => {
  const result = await build({
    stdin: {
      contents: "export { AutoComplete, InputOTP, InputTag, Input, Textarea } from 'motmot-ui/layers';",
      resolveDir: fileURLToPath(new URL('.', import.meta.url)),
    },
    bundle: true,
    globalName: 'UI',
    write: false,
  });
  bundle = result.outputFiles[0].text;
  browser = await chromium.launch({ args: ['--disable-accelerated-2d-canvas'] });
});
after(() => browser?.close());

async function open(t, kind, initial = {}) {
  const page = await browser.newPage({ deviceScaleFactor: 2, reducedMotion: 'reduce' });
  const errors = [];
  page.setDefaultTimeout(4000);
  page.on('pageerror', (error) => errors.push(error.message));
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, []);
  });
  await page.context().setOffline(true);
  await page.setContent('<!doctype html><body style="margin:0"><canvas></canvas>');
  await page.addScriptTag({ content: bundle });
  await page.evaluate(
    ({ kind, initial }) => {
      window.canvas = document.querySelector('canvas');
      window.field = new UI[kind]({ canvas, width: 276, height: kind === 'InputTag' ? 90 : 46 });
      window.changes = [];
      window.events = [];
      let props = {
        theme: { appearance: 'web' },
        value: kind === 'InputTag' ? [] : '',
        ...initial,
        onChange(value) {
          changes.push(value);
          update({ value });
        },
        onSelect(value) {
          events.push(['select', value]);
        },
        onComplete(value) {
          events.push(['complete', value]);
        },
        onSubmit(value) {
          events.push(['submit', value]);
        },
      };
      window.update = (next) => {
        props = { ...props, ...next };
        field.init(props);
      };
      update({});
      window.paste = (text) => {
        const clipboardData = new DataTransfer();
        clipboardData.setData('text/plain', text);
        document.activeElement.dispatchEvent(
          new ClipboardEvent('paste', { clipboardData, cancelable: true })
        );
      };
    },
    { kind, initial }
  );
  return page;
}

test('AutoComplete filters, navigates past the last visible row, and leaves free text intact on Escape', async (t) => {
  const page = await open(t, 'AutoComplete', {
    options: ['Canvas', 'WebGL', 'WebGPU', 'WebKit', 'WebXR', 'WebRTC', 'WebAssembly', 'WebGL2'],
  });
  const list = page.locator('canvas').nth(1);
  await page.mouse.click(24, 24);
  await list.waitFor();
  await page.keyboard.insertText('web');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Enter');
  assert.deepEqual(await page.evaluate(() => [events, changes, document.activeElement.value]), [
    [['select', 'WebGL2']],
    ['web', 'WebGL2'],
    'WebGL2',
  ]);
  await list.waitFor({ state: 'detached' });
  await page.keyboard.press('Backspace');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Escape');
  await list.waitFor({ state: 'detached' });
  assert.equal(await page.evaluate(() => document.activeElement.value), 'WebGL');
  await page.keyboard.press('Enter');
  assert.deepEqual(await page.evaluate(() => events.at(-1)), ['submit', 'WebGL']);
  await page.keyboard.press('ArrowDown');
  await list.waitFor();
  await page.mouse.click(460, 175);
  await list.waitFor({ state: 'detached' });
  await page.mouse.click(24, 24);
  await list.waitFor();
  await page.evaluate(() => update({ disabled: true }));
  assert.equal(await page.locator('textarea').count(), 0);
  assert.equal(await page.locator('canvas').count(), 1);
});

test('AutoComplete suspends suggestions during native IME and picks a filtered row by pointer', async (t) => {
  const page = await open(t, 'AutoComplete', { options: ['桂林', '杭州', '桂阳'] });
  const list = page.locator('canvas').nth(1);
  await page.mouse.click(24, 24);
  await list.waitFor();
  const session = await page.context().newCDPSession(page);
  await session.send('Input.imeSetComposition', { text: 'gui', selectionStart: 3, selectionEnd: 3 });
  await list.waitFor({ state: 'detached' });
  await session.send('Input.insertText', { text: '桂' });
  await list.click({ position: { x: 40, y: 55 } });
  assert.deepEqual(await page.evaluate(() => [events, changes.at(-1)]), [[['select', '桂阳']], '桂阳']);
  await page.evaluate(() => update({ value: '新' }));
  await page.keyboard.press('ArrowDown');
  assert.equal(await page.locator('canvas').count(), 1);
  await page.evaluate(() => update({ options: ['新乡'] }));
  await list.waitFor();
  await page.evaluate(() => field.destroy());
  assert.equal(await page.locator('textarea').count(), 0);
  assert.equal(await page.locator('canvas').count(), 1);
});

test('AutoComplete can reverse a closing popup and destroy the animated surface', async (t) => {
  const page = await open(t, 'AutoComplete', { options: ['Canvas', 'WebGL'] });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.mouse.click(24, 24);
  await page.waitForFunction(() => document.querySelectorAll('canvas')[1]?.style.clipPath === '');
  assert.deepEqual(
    await page.evaluate(() => {
      const old = document.querySelectorAll('canvas')[1];
      const press = (key) => document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key }));
      press('Escape');
      const closing = old.isConnected && old.style.pointerEvents === 'none';
      press('ArrowDown');
      const reopened = !old.isConnected && document.querySelectorAll('canvas').length === 2;
      press('Enter');
      field.destroy();
      return [closing, reopened, changes, document.querySelectorAll('canvas').length];
    }),
    [true, true, ['Canvas'], 1]
  );
});

test('InputOTP filters typed text, accepts a complete pasted code and edits the selected cell', async (t) => {
  const page = await open(t, 'InputOTP');
  await page.mouse.click(23, 22);
  assert.deepEqual(
    await page.evaluate(() => [document.activeElement.inputMode, document.activeElement.autocomplete]),
    ['numeric', 'one-time-code']
  );
  await page.keyboard.insertText('１２-abc34');
  await page.keyboard.press('Backspace');
  await page.evaluate(() => paste('05 67-89'));
  await page.mouse.click(69, 22);
  await page.keyboard.press('9');
  assert.deepEqual(await page.evaluate(() => [changes, events]), [
    ['1234', '123', '056789', '096789'],
    [
      ['complete', '056789'],
      ['complete', '096789'],
    ],
  ]);
  await page.evaluate(() => update({ length: 4, value: '5432', readOnly: true }));
  await page.keyboard.press('Backspace');
  assert.equal(await page.evaluate(() => document.activeElement.value), '5432');
  await page.evaluate(() => {
    const stale = document.activeElement;
    update({ disabled: true });
    stale.value = '0000';
    stale.dispatchEvent(new Event('input'));
  });
  assert.equal(await page.locator('input').count(), 0);
  assert.equal(await page.evaluate(() => changes.length), 4);
});

test('InputOTP renders separate cells at 2x and pastes partial codes at the caret', async (t) => {
  const page = await open(t, 'InputOTP', { value: '00', length: 4 });
  assert.deepEqual(
    await page.evaluate(() => {
      const alpha = (x) => canvas.getContext('2d').getImageData(x * 2, 16, 1, 1).data[3];
      return [canvas.width, canvas.height, alpha(34), alpha(69), alpha(103)];
    }),
    [552, 92, 255, 0, 255]
  );
  await page.mouse.click(240, 23);
  // The caret appears in the first empty cell, then disappears on blur.
  await page.waitForFunction(() => canvas.getContext('2d').getImageData(345, 46, 1, 1).data[0] < 100);
  await page.mouse.click(450, 130);
  await page.waitForFunction(() => canvas.getContext('2d').getImageData(345, 46, 1, 1).data[0] === 255);
  await page.mouse.click(240, 23);
  await page.evaluate(() => paste('１ '));
  await page.keyboard.press('2');
  await page.mouse.click(34, 23);
  await page.keyboard.press('a');
  assert.deepEqual(await page.evaluate(() => [changes, events]), [['001', '0012'], [['complete', '0012']]]);
  await page.evaluate(() => field.destroy());
  assert.equal(await page.locator('input').count(), 0);
});

test('InputTag accepts unique tags by Enter and paste, and supports keyboard and pointer removal', async (t) => {
  const page = await open(t, 'InputTag', { maxTags: 3 });
  await page.mouse.click(30, 70);
  await page.keyboard.insertText('UI');
  await page.keyboard.press('Enter');
  await page.keyboard.insertText('UI');
  await page.keyboard.press('Enter');
  await page.evaluate(() => paste('画布，Canvas\nWebGL'));
  assert.equal(await page.evaluate(() => document.activeElement.readOnly), true);
  await page.keyboard.press('Backspace');
  await page.mouse.click(35, 20);
  assert.deepEqual(await page.evaluate(() => changes), [
    ['UI'],
    ['UI', '画布', 'Canvas'],
    ['UI', '画布'],
    ['画布'],
  ]);
  await page.mouse.click(30, 70);
  await page.evaluate(() => update({ disabled: true }));
  assert.equal(await page.locator('textarea').count(), 0);
  await page.mouse.click(45, 20);
  assert.equal(await page.evaluate(() => changes.length), 4);
  await page.evaluate(() => update({ disabled: false, readOnly: true }));
  await page.mouse.click(30, 70);
  await page.keyboard.press('Backspace');
  assert.equal(await page.evaluate(() => changes.length), 4);
  await page.evaluate(() => field.destroy());
  assert.equal(await page.locator('textarea').count(), 0);
});

test('InputTag cycles overflow and keeps the original tag index for removal', async (t) => {
  const tags = ['This first tag is much longer than the field itself', 'UI'];
  const page = await open(t, 'InputTag', { value: tags });
  await page.mouse.click(250, 20);
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  );
  await page.mouse.click(35, 20);
  assert.deepEqual(await page.evaluate(() => changes), [[tags[0]]]);
});

for (const kind of ['Input', 'Textarea', 'AutoComplete', 'InputTag']) {
  test(kind + ' ignores stale input, composition and blur events from a prior focus', async (t) => {
    const page = await open(t, kind, { options: ['Canvas'] });
    const y = kind === 'InputTag' ? 70 : 24;
    await page.mouse.click(32, y);
    await page.evaluate(() => {
      window.stale = document.activeElement;
    });
    await page.mouse.click(450, 150);
    await page.mouse.click(32, y);
    const result = await page.evaluate(() => {
      const current = document.activeElement;
      stale.value = 'obsolete';
      stale.dispatchEvent(new CompositionEvent('compositionstart'));
      stale.dispatchEvent(new InputEvent('input'));
      stale.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
      stale.dispatchEvent(new FocusEvent('blur'));
      return [current === document.activeElement, stale.isConnected, changes, events];
    });
    assert.deepEqual(result, [true, false, [], []]);
    if (kind === 'AutoComplete') assert.equal(await page.locator('canvas').count(), 2);
    await page.keyboard.insertText('A');
    await page.keyboard.press('Enter');
    if (kind === 'InputTag') assert.deepEqual(await page.evaluate(() => changes), [['A']]);
    else if (kind === 'Textarea') assert.equal(await page.evaluate(() => changes.at(-1)), 'A\n');
    else assert.deepEqual(await page.evaluate(() => events), [['submit', 'A']]);
    await page.evaluate(() => field.destroy());
    assert.equal(await page.locator('textarea').count(), 0);
  });
}
