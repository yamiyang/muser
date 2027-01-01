import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright';

let browser, bundle;
before(async () => {
  const result = await build({
    stdin: {
      contents: `export { Typography, Icon, Button, ButtonGroup, Grid, Stack, Splitter, Message, Container } from 'motmot-ui/layers';
                 export { useElement, pickAt } from 'motmot/core';`,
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

async function mount(t, name, width, height) {
  const page = await browser.newPage({ deviceScaleFactor: 2, reducedMotion: 'reduce', hasTouch: true });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, []);
  });
  await page.context().setOffline(true);
  await page.setContent('<!doctype html><body style="margin:0"><canvas></canvas>');
  await page.addScriptTag({ content: bundle });
  await page.evaluate(
    ({ name, width, height }) => {
      window.canvas = document.querySelector('canvas');
      window.view = new UI[name]({ canvas, width, height });
      window.log = [];
      window.pixel = (x, y) => [...canvas.getContext('2d').getImageData(view.PR * x, view.PR * y, 1, 1).data];
      window.clear = () =>
        canvas
          .getContext('2d')
          .getImageData(0, 0, canvas.width, canvas.height)
          .data.every((v) => v === 0);
    },
    { name, width, height }
  );
  return page;
}
const actions = (page) => page.evaluate(() => log);

test('Typography respects line limits and grapheme boundaries through alignment and DPR changes', async (t) => {
  const page = await mount(t, 'Typography', 128, 48);
  const actual = await page.evaluate(() => {
    const c = canvas.getContext('2d'),
      draw = c.fillText,
      labels = [];
    c.fillText = function (text, x, y, ...args) {
      labels.push([text, x, y, this.textAlign, this.fillStyle, this.measureText(text).width]);
      return draw.call(this, text, x, y, ...args);
    };
    view.init({
      text: 'First\nSecond\nThird',
      maxLines: 2,
      lineHeight: 20,
      align: 'center',
      color: '#aabbcc',
    });
    const two = labels.splice(0);
    view.resize(96, 48, 1.5);
    labels.length = 0;
    view.init({ text: '👩‍💻'.repeat(24), maxLines: 1, align: 'right', font: '500 14pr system-ui' });
    const one = labels.splice(0);
    view.init({ maxLines: 0 });
    return { two, one, blank: clear() };
  });
  assert.deepEqual(
    actual.two.map((r) => r.slice(0, 5)),
    [
      ['First', 128, 20, 'center', '#aabbcc'],
      ['Second…', 128, 60, 'center', '#aabbcc'],
    ]
  );
  assert.equal(actual.one.length, 1);
  const [[text, x, y, align, , width]] = actual.one;
  assert.match(text, /^(?:👩‍💻)+…$/u);
  assert.deepEqual([x, y, align], [144, 15, 'right']);
  assert.ok(width <= 144);
  assert.equal(actual.blank, true);
});

test('Icon centers a 24-unit path in either orientation and clears the previous drawing', async (t) => {
  const page = await mount(t, 'Icon', 96, 48);
  const result = await page.evaluate(() => {
    const glyphs = new Set();
    for (const name of ['compass', 'check', 'search', 'close', 'download', 'plus']) {
      view.init({ name, theme: { accent: '#3366ee' }, strokeWidth: 2 });
      if (!clear()) glyphs.add(canvas.toDataURL());
    }
    const plus = [pixel(48, 24), pixel(48, 10), pixel(31, 24), pixel(12, 24), pixel(30, 6)];
    view.resize(48, 96, 1.5);
    view.init({ path: 'M3 5H21', color: '#ee6633', strokeWidth: 3 });
    return { count: glyphs.size, plus, path: [pixel(24, 34), pixel(24, 48), pixel(24, 10)] };
  });
  const blue = [51, 102, 238, 255],
    blank = [0, 0, 0, 0];
  assert.deepEqual(result, {
    count: 6,
    plus: [blue, blue, blue, blank, blank],
    path: [[238, 102, 51, 255], blank, blank],
  });
});

test('ButtonGroup dispatches through child buttons, skips disabled items and reuses keys after reordering', async (t) => {
  const page = await mount(t, 'ButtonGroup', 320, 46);
  await page.evaluate(() => {
    view.init({
      options: ['A', { value: 'B', label: 'Blocked', disabled: true }, 'C'],
      theme: { appearance: 'web' },
      onAction: (v) => log.push(v),
    });
    window.first = UI.pickAt(view, 50, 22).target;
    window.last = UI.pickAt(view, 260, 22).target;
  });
  await page.mouse.click(160, 22);
  await page.mouse.click(50, 22);
  await page.keyboard.press('Tab');
  await page.keyboard.press('Space');
  assert.deepEqual(await actions(page), ['A', 'C']);
  assert.equal(
    await page.evaluate(() => {
      view.init({ options: [{ value: 'C', label: 'Changed' }, 'A'], onAction: (v) => log.push('new-' + v) });
      return (
        first instanceof UI.Button &&
        first === UI.pickAt(view, 260, 22).target &&
        last === UI.pickAt(view, 50, 22).target &&
        last.props.text === 'Changed'
      );
    }),
    true
  );
  await page.keyboard.press('Enter');
  await page.touchscreen.tap(270, 22);
  await page.evaluate(() => view.init({ disabled: true }));
  await page.keyboard.press('Enter');
  await page.mouse.click(50, 22);
  assert.deepEqual(await actions(page), ['A', 'C', 'new-C', 'new-A']);
});

test('ButtonGroup cancels a focused action when the option disappears, including a held Space', async (t) => {
  const page = await mount(t, 'ButtonGroup', 320, 46);
  await page.evaluate(() => {
    view.init({ options: ['A', 'B', 'C'], theme: { appearance: 'web' }, onAction: (v) => log.push(v) });
    window.removed = UI.pickAt(view, 260, 22).target;
  });
  await page.mouse.click(260, 22);
  await page.evaluate(() => view.init({ options: ['A', 'B'] }));
  await page.keyboard.press('Enter');
  await page.mouse.click(60, 22);
  await page.keyboard.down('Space');
  await page.evaluate(() => view.init({ options: [] }));
  await page.keyboard.up('Space');
  await page.keyboard.press('Enter');
  assert.deepEqual(await actions(page), ['C', 'A']);
  assert.equal(
    await page.evaluate(() => removed.disposed && !Object.keys(view.childMap).length && clear()),
    true
  );
});

test('Grid and Stack compose actual buttons with weighted rows, reflow and hit testing after resize', async (t) => {
  const page = await mount(t, 'Grid', 320, 128);
  const initial = await page.evaluate(() => {
    window.direction = 'row';
    view.init({
      items: ['A', 'B', 'C', 'D'],
      columns: 2,
      gap: 8,
      renderItem(item, box) {
        const stack = UI.useElement(UI.Stack, { key: item, width: box.width, height: box.height });
        stack({
          items: ['1', '2'],
          direction,
          weights: [1, 2],
          gap: 6,
          renderItem(index, bounds) {
            const button = UI.useElement(UI.Button, {
              key: index,
              width: bounds.width,
              height: bounds.height,
            });
            button({ text: item + index, action: () => log.push(item + index) }).paste(bounds);
          },
        }).paste(box);
      },
    });
    window.button = UI.pickAt(view, 298, 98).target;
    return [
      button instanceof UI.Button,
      button.config.width,
      button.config.height,
      button.PR,
      UI.pickAt(view, 160, 26).target === view,
      UI.pickAt(view, 52, 26).target instanceof UI.Stack,
    ];
  });
  assert.deepEqual(initial, [true, 100, 60, 2, true, true]);
  await page.mouse.click(34, 26);
  await page.mouse.click(160, 26);
  await page.mouse.click(52, 26);
  await page.mouse.click(298, 98);
  const resized = await page.evaluate(() => {
    direction = 'column';
    view.resize(416, 188, 1.5);
    return [
      button === UI.pickAt(view, 398, 170).target,
      button.config.width,
      button.config.height,
      button.PR,
      canvas.width,
      canvas.height,
    ];
  });
  assert.deepEqual(resized, [true, 204, 56, 1.5, 624, 282]);
  await page.mouse.click(398, 170);
  await page.mouse.click(398, 110);
  await page.mouse.click(398, 129);
  await page.mouse.click(398, 31);
  await page.evaluate(() => view.init({ items: ['D', 'C', 'B', 'A'], columns: 1 }));
  await page.mouse.click(350, 22);
  assert.deepEqual(await actions(page), ['A1', 'D2', 'D2', 'D1', 'D2']);
  assert.equal(
    await page.evaluate(() => {
      view.destroy();
      return button.disposed;
    }),
    true
  );
});

for (const layout of ['Grid', 'Stack']) {
  test(layout + ' rejects Enter and held Space after a focused branch leaves the layout', async (t) => {
    const page = await mount(t, layout, 320, 48);
    await page.evaluate(() => {
      view.init({
        items: ['A', 'B'],
        columns: 2,
        renderItem(item, box) {
          // Keep a real intermediate container. Its button is still a valid
          // child of the cached branch even when the branch itself is hidden.
          const stack = UI.useElement(UI.Stack, { key: item, width: box.width, height: box.height });
          stack({
            items: [item],
            renderItem(label, bounds) {
              const button = UI.useElement(UI.Button, {
                key: 'action',
                width: bounds.width,
                height: bounds.height,
              });
              button({ text: label, theme: { appearance: 'web' }, action: () => log.push(label) }).paste(
                bounds
              );
            },
          }).paste(box);
        },
      });
    });
    await page.mouse.click(260, 22);
    await page.evaluate(() => view.init({ items: [] }));
    await page.keyboard.press('Enter');
    assert.deepEqual(await actions(page), ['B']);
    await page.evaluate(() => view.init({ items: ['A', 'B'] }));
    await page.mouse.click(55, 22);
    await page.keyboard.down('Space');
    await page.evaluate(() => view.init({ items: ['B'] }));
    await page.keyboard.up('Space');
    assert.deepEqual(await actions(page), ['B', 'A']);
    await page.mouse.click(55, 22);
    await page.keyboard.press('Enter');
    assert.deepEqual(await actions(page), ['B', 'A', 'B', 'B']);
  });

  test(layout + ' paints a transparent gap, bounds invalid sizing and clears empty lists', async (t) => {
    const page = await mount(t, layout, 216, 44);
    const result = await page.evaluate(() => {
      view.init({ items: ['A', 'B'], columns: 2, gap: 16, theme: { soft: '#224488' } });
      const pixels = [pixel(20, 15), pixel(108, 15), pixel(177, 15)];
      view.init({ gap: 1000 });
      const collapsed = clear();
      const boxes = [];
      view.init({
        gap: -1,
        weights: [NaN, 0],
        renderItem: (_, b) => boxes.push([b.x, b.y, b.width, b.height]),
      });
      view.init({ items: [], renderItem: undefined });
      return { pixels, boxes, collapsed, blank: clear() };
    });
    assert.deepEqual(result, {
      pixels: [
        [34, 68, 136, 255],
        [0, 0, 0, 0],
        [34, 68, 136, 255],
      ],
      boxes: [
        [0, 0, 108, 44],
        [108, 0, 108, 44],
      ],
      collapsed: true,
      blank: true,
    });
  });
}

async function splitter(t) {
  const page = await mount(t, 'Splitter', 320, 64);
  await page.evaluate(() => {
    view.init({
      items: ['Left', 'Right'],
      value: 50,
      min: 20,
      max: 80,
      theme: { accent: '#2266ee', border: '#556677' },
      onChange(value) {
        log.push(value);
        view.init({ value });
      },
    });
  });
  return page;
}

test('Splitter drags only on the handle, clamps captured moves and respects disabled keyboard input', async (t) => {
  const page = await splitter(t);
  assert.deepEqual(await page.evaluate(() => pixel(160, 32)), [85, 102, 119, 255]);
  await page.mouse.move(50, 32);
  await page.mouse.down();
  await page.mouse.move(90, 32);
  await page.mouse.up();
  await page.keyboard.press('ArrowRight');
  assert.deepEqual(await actions(page), []);
  await page.mouse.move(160, 32);
  await page.mouse.down();
  await page.mouse.move(205, 32);
  assert.deepEqual(await page.evaluate(() => pixel(205, 32)), [34, 102, 238, 255]);
  await page.mouse.move(350, 80);
  await page.mouse.up();
  await page.mouse.move(50, 32);
  assert.deepEqual(await actions(page), [65, 80]);
  for (const key of ['ArrowRight', 'ArrowLeft', 'Home', 'ArrowLeft', 'ArrowRight', 'End'])
    await page.keyboard.press(key);
  await page.evaluate(() => view.init({ disabled: true }));
  await page.keyboard.press('Home');
  await page.mouse.move(250, 32);
  await page.mouse.down();
  await page.mouse.move(130, 32);
  await page.mouse.up();
  assert.deepEqual(await actions(page), [65, 80, 79, 20, 21, 80]);
});

test('Splitter reflows nested buttons without dispatching a click on drag release', async (t) => {
  const page = await splitter(t);
  await page.evaluate(() => {
    view.init({
      renderItem(item, box) {
        const button = UI.useElement(UI.Button, { key: item, width: box.width, height: box.height });
        button({ text: item, action: () => log.push(item) }).paste(box);
      },
    });
    window.leftButton = UI.pickAt(view, 50, 32).target;
  });
  await page.mouse.click(50, 32);
  await page.mouse.move(160, 32);
  await page.mouse.down();
  await page.mouse.move(310, 32);
  await page.mouse.up();
  assert.deepEqual(await actions(page), ['Left', 80]);
  const pane = await page.evaluate(() => [
    leftButton === UI.pickAt(view, 194, 32).target,
    leftButton.config.width,
    UI.pickAt(view, 290, 32).target.config.width,
  ]);
  assert.deepEqual(pane, [true, 240, 60]);
  await page.mouse.click(290, 32);
  await page.keyboard.press('Enter');
  assert.deepEqual(await actions(page), ['Left', 80, 'Right', 'Right']);
});

test('Splitter consumes only its release click, even when another press precedes the next timer', async (t) => {
  const page = await splitter(t);
  const log = await page.evaluate(() => {
    view.init({
      renderItem(item, box) {
        UI.useElement(UI.Button, { key: item, width: box.width, height: box.height })({
          text: item,
          action: () => window.log.push(item),
        }).paste(box);
      },
    });
    function send(type, x) {
      canvas.dispatchEvent(new MouseEvent(type, { clientX: x, clientY: 32, detail: 1, bubbles: true }));
    }
    for (const releaseClick of [true, false]) {
      send('mousedown', 160);
      send('mousemove', 310);
      send('mouseup', 310);
      if (releaseClick) send('click', 310);
      // The next gesture is distinct, even within the same event loop turn.
      send('mousedown', 290);
      send('mouseup', 290);
      send('click', 290);
      view.init({ value: 50 });
    }
    return window.log;
  });
  assert.deepEqual(log, [80, 'Right', 80, 'Right']);
});

test('Splitter maps scaled touches, ignores other fingers and releases capture on cancel and destroy', async (t) => {
  const page = await splitter(t);
  const actual = await page.evaluate(() => {
    canvas.style.width = '640px';
    canvas.style.marginLeft = '20px';
    window.send = (type, x, identifier = 1) => {
      const point = new Touch({ identifier, target: canvas, clientX: 20 + 2 * x, clientY: 32 });
      const event = new TouchEvent(type, {
        touches: [point],
        changedTouches: [point],
        cancelable: true,
        bubbles: true,
      });
      canvas.dispatchEvent(event);
      return event.defaultPrevented;
    };
    const outside = send('touchstart', 80);
    const grabbed = send('touchstart', 160);
    send('touchmove', 100, 2);
    send('touchmove', 130);
    send('touchcancel', 130);
    send('touchmove', 190);
    send('touchstart', 130);
    view.destroy();
    send('touchmove', 160);
    return { outside, grabbed, log };
  });
  assert.deepEqual(actual, { outside: false, grabbed: true, log: [40] });
});

test('Container centers keyed children, shrinks with its parent and skips empty bounds', async (t) => {
  const p = await mount(t, 'Container', 280, 90);
  const actual = await p.evaluate(() => {
    window.props = {
      padding: 12,
      maxWidth: 150,
      renderContent: (rect) => {
        const { x, y, width, height } = rect;
        window.rect = rect;
        UI.useElement(UI.Button, { key: 'left', width, height })({
          text: 'Play',
          action: () => log.push('click'),
        }).paste({ x, y });
      },
    };
    view.init(props);
    window.first = view.childMap.left;
    return [
      rect,
      UI.pickAt(view, 20, 45).target === view,
      UI.pickAt(view, 130, 45).target === first,
      pixel(50, 30)[3],
    ];
  });
  assert.deepEqual(actual, [{ x: 65, y: 12, width: 150, height: 66 }, true, true, 0]);
  await p.mouse.click(120, 35);
  assert.deepEqual(await actions(p), ['click']);
  assert.deepEqual(
    await p.evaluate(() => {
      view.resize(140, 90);
      const result = [rect, first === view.childMap.left];
      view.init({ ...props, padding: 100 });
      return [...result, view.view.placements.length, clear()];
    }),
    [{ x: 12, y: 12, width: 116, height: 66 }, true, 0, true]
  );
});

test('Message supports inline drawing and dismisses an overlay once without stealing focus', async (t) => {
  const p = await mount(t, 'Message', 260, 50);
  const value = await p.evaluate(() => {
    view.init({ text: 'Saved', type: 'success' });
    const hasPixels = !clear();
    canvas.tabIndex = 0;
    canvas.focus();
    window.handle = UI.Message.show({
      text: 'Saved',
      type: 'success',
      duration: 0,
      onClose: () => log.push('saved'),
    });
    const overlay = document.querySelector('canvas[role=status]');
    return [
      hasPixels,
      overlay.getAttribute('aria-label'),
      overlay.width,
      overlay.getBoundingClientRect().width,
      document.activeElement === canvas,
    ];
  });
  assert.deepEqual(value, [true, 'Saved', 696, 348, true]);
  await p.locator('canvas[role=status]').click();
  await p.evaluate(() => handle.close());
  assert.equal(await p.locator('canvas[role=status]').count(), 0);
  assert.deepEqual(await actions(p), ['saved']);
});

test('Message stacks at most three notices, adapts to narrow screens and releases timers on pagehide', async (t) => {
  const p = await mount(t, 'Message', 140, 50);
  await p.evaluate(() => {
    for (let i = 0; i < 4; i++) UI.Message.show({ text: String(i), duration: 0, onClose: () => log.push(i) });
  });
  const notices = p.locator('canvas[role=status]');
  assert.deepEqual(await actions(p), [0]);
  assert.deepEqual(
    await notices.evaluateAll((items) => items.map((c) => c.getBoundingClientRect().top)),
    [16, 70, 124]
  );
  await p.setViewportSize({ width: 310, height: 440 });
  await p.waitForFunction(() => document.querySelector('canvas[role=status]').width === 572);
  await p.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  assert.deepEqual(await actions(p), [0, 1, 2, 3]);
  assert.equal(await notices.count(), 0);
  await p.evaluate(() => UI.Message.show({ text: 'Done', duration: 35, onClose: () => log.push(4) }));
  await p.waitForFunction(() => log.length === 5);
  assert.equal(await notices.count(), 0);
});
