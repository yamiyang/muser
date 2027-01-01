import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright';

let browser, bundle;
before(async () => {
  const result = await build({
    stdin: {
      contents: "export { Image, Video } from 'motmot-ui/layers';",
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

async function open(t, hasTouch = false) {
  const page = await browser.newPage({ deviceScaleFactor: 2, reducedMotion: 'reduce', hasTouch });
  const errors = [];
  page.setDefaultTimeout(6000);
  page.on('pageerror', (error) => errors.push(error.message));
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, []);
  });
  await page.context().setOffline(true);
  await page.setContent('<!doctype html><body style="margin:0"><canvas></canvas>');
  await page.addScriptTag({ content: bundle });
  await page.evaluate(() => {
    window.canvas = document.querySelector('canvas');
    window.pixel = (x, y) => [...canvas.getContext('2d').getImageData(x * 2, y * 2, 1, 1).data];
    window.pattern = document.createElement('canvas');
    pattern.width = 40;
    pattern.height = 20;
    const c = pattern.getContext('2d');
    for (const [i, color] of ['#f00', '#0f0', '#0f0', '#00f'].entries()) {
      c.fillStyle = color;
      c.fillRect(i * 10, 0, 10, 20);
    }
  });
  return page;
}

test('Image centers and clips all four fit modes at 2x', async (t) => {
  const page = await open(t);
  const actual = await page.evaluate(() => {
    const image = new UI.Image({ canvas, width: 80, height: 80, alpha: true });
    const results = {};
    for (const fit of ['cover', 'contain', 'fill', 'none']) {
      image.init({ src: pattern, fit, radius: 16, background: '#ffffff' });
      results[fit] = [pixel(0, 0), pixel(5, 40), pixel(40, 5), pixel(40, 40), pixel(75, 40)];
    }
    results.size = [canvas.width, canvas.height, pattern.width, pattern.height];
    image.destroy();
    return results;
  });
  const clear = [0, 0, 0, 0],
    white = [255, 255, 255, 255],
    red = [255, 0, 0, 255];
  const green = [0, 255, 0, 255],
    blue = [0, 0, 255, 255];
  assert.deepEqual(actual, {
    cover: [clear, green, green, green, green],
    contain: [clear, red, white, green, blue],
    fill: [clear, red, green, green, blue],
    none: [clear, white, white, green, white],
    size: [160, 160, 40, 20],
  });
});

test('Image handles bad URLs, reuses the decoded image and ignores obsolete loads', async (t) => {
  const page = await open(t);
  await page.evaluate(() => {
    window.image = new UI.Image({ canvas, width: 80, height: 80 });
    window.log = [];
    window.bad = 'data:image/png;base64,AQID';
    window.props = {
      src: pattern.toDataURL(),
      onLoad: (w, h) => log.push([w, h]),
      onError: (e) => log.push(e instanceof Error ? 'error' : 'invalid'),
    };
    image.init({ ...props, src: bad });
  });
  await page.waitForFunction(() => log.length === 1);
  await page.evaluate(() => {
    image.init({ ...props, src: bad + 'AAAA' });
    image.init(props);
  });
  await page.waitForFunction(() => pixel(40, 40)[1] === 255 && log.length >= 2);
  await page.evaluate(() => image.init({ ...props, fit: 'contain', background: '#000000' }));
  await page.waitForFunction(() => pixel(40, 5).join() === '0,0,0,255');
  await page.evaluate(() => {
    image.init({ ...props, src: bad });
    image.destroy();
    image.destroy();
  });
  await page.waitForTimeout(100);
  assert.deepEqual(await page.evaluate(() => log), ['error', [40, 20]]);
  assert.equal(await page.locator('img').count(), 0);
});

test('Image decodes a URL inside a worker and paints an OffscreenCanvas', async (t) => {
  const page = await open(t);
  await page.evaluate((source) => {
    const load = ({ data: src }) => {
      const canvas = new OffscreenCanvas(80, 40);
      const image = new UI.Image({ canvas, pixelRatio: 2 });
      image.init({
        src,
        onLoad(w, h) {
          const color = canvas.getContext('2d').getImageData(40, 20, 1, 1).data;
          image.destroy();
          postMessage([w, h, ...color]);
        },
        onError: (e) => postMessage(e.message),
      });
    };
    const blob = new Blob([source, '\nself.onmessage = ', load.toString()], { type: 'text/javascript' });
    const url = URL.createObjectURL(blob);
    const worker = new Worker(url);
    worker.onmessage = ({ data }) => {
      window.result = data;
      worker.terminate();
      URL.revokeObjectURL(url);
    };
    worker.postMessage(pattern.toDataURL());
  }, bundle);
  await page.waitForFunction(() => window.result);
  assert.deepEqual(await page.evaluate(() => window.result), [40, 20, 0, 255, 0, 255]);
});

async function player(t, controls, hasTouch = false) {
  const page = await open(t, hasTouch);
  const bytes = await readFile(new URL('./media/river.webm', import.meta.url));
  await page.evaluate(
    ({ data, controls }) => {
      // Use a local, seekable resource and observe native decoder lifecycle.
      const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
      const src = URL.createObjectURL(new Blob([bytes], { type: 'video/webm' }));
      const create = document.createElement.bind(document);
      window.decoders = [];
      window.loads = 0;
      document.createElement = (...args) => {
        const node = create(...args);
        if (node instanceof HTMLVideoElement) {
          decoders.push(node);
          node.addEventListener('loadstart', () => loads++);
        }
        return node;
      };
      window.video = new UI.Video({ canvas, width: 280, height: 120 });
      window.log = [];
      window.times = [];
      window.props = {
        src,
        controls,
        muted: true,
        fit: 'fill',
        radius: 0,
        onError: (e) => log.push(e instanceof Error ? 'error' : 'invalid'),
        onTimeUpdate: (seconds, duration) => times.push([seconds, duration]),
        onPlay: () => log.push('play'),
        onPause: () => log.push('pause'),
        onEnded: () => log.push('ended'),
      };
      video.init(props);
    },
    { controls, data: bytes.toString('base64') }
  );
  await page.waitForFunction(() => video.duration > 0);
  assert.equal(await page.locator('video').count(), 0);
  return page;
}

test('Video clips a poster and ignores taps when the controls are hidden', async (t) => {
  const page = await player(t, false, true);
  await page.evaluate(() => video.init({ ...props, poster: pattern.toDataURL(), radius: 20 }));
  await page.waitForFunction(() => pixel(140, 50).join() === '0,255,0,255');
  assert.deepEqual(await page.evaluate(() => pixel(0, 0)), [0, 0, 0, 0]);
  await page.touchscreen.tap(140, 50);
  assert.ok(await page.evaluate(() => video.paused));
  await page.evaluate(() => video.seek(video.duration / 2));
  await page.waitForFunction(() => !decoders[0].seeking && pixel(140, 50)[1] !== 255);
  assert.deepEqual(await page.evaluate(() => log), []);
  await page.evaluate(() => video.destroy());
});

test('Video paints decoded frames, seeks while paused and does no idle rendering', async (t) => {
  const page = await player(t, false);
  await page.evaluate(() => video.play());
  await page.waitForFunction(() => video.currentTime > 0.05);
  await page.evaluate(() => {
    window.live = canvas.toDataURL();
    window.earliest = video.currentTime + 0.15;
  });
  await page.waitForFunction(() => video.currentTime > earliest && canvas.toDataURL() !== live);
  await page.evaluate(() => video.pause());
  await page.waitForFunction(() => video.paused && log.includes('pause'));
  await page.evaluate(() => {
    window.start = canvas.toDataURL();
    video.init({ ...props, loop: true });
    video.seek(video.duration * 0.75);
  });
  await page.waitForFunction(() => !decoders[0].seeking && decoders[0].readyState >= 2);
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  );
  assert.ok(await page.evaluate(() => canvas.toDataURL() !== start));
  const stats = await page.evaluate(() => {
    // Compare the settled canvas with an independent draw of the paused frame.
    const ref = new OffscreenCanvas(canvas.width, canvas.height);
    const c = ref.getContext('2d');
    c.drawImage(decoders[0], 0, 0, ref.width, ref.height);
    const a = c.getImageData(0, 0, ref.width, ref.height).data;
    const b = canvas.getContext('2d').getImageData(0, 0, ref.width, ref.height).data;
    let delta = 0;
    for (let i = 0; i < a.length; i++) delta += Math.abs(a[i] - b[i]);
    return { delta: delta / a.length, fraction: video.currentTime / video.duration, loads, log };
  });
  assert.ok(stats.delta < 1, JSON.stringify(stats));
  assert.ok(Math.abs(stats.fraction - 0.75) < 0.01);
  assert.equal(stats.loads, 1);
  assert.deepEqual(stats.log, ['play', 'pause']);
  await page.waitForFunction(() => times.some(([time, duration]) => Math.abs(time / duration - 0.75) < 0.01));
  await page.waitForTimeout(100);
  const revision = await page.evaluate(() => video.view.revision);
  await page.waitForTimeout(160);
  assert.equal(await page.evaluate(() => video.view.revision), revision);
  await page.evaluate(() => video.destroy());
});

test('Mouse and touch scrubbing stay captured outside the track without a second activation', async (t) => {
  const page = await player(t, true, true);
  // At 280 × 120 the track runs from 43 to 143 at y=99.
  const at = (fraction) =>
    page.waitForFunction((target) => Math.abs(video.currentTime / video.duration - target) < 0.02, fraction);
  await page.mouse.move(53, 99);
  await page.mouse.down();
  await at(0.1);
  await page.mouse.move(123, 30, { steps: 3 });
  await page.mouse.up();
  await at(0.8);
  const cdp = await page.context().newCDPSession(page);
  const touch = (type, ...touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  await touch('touchStart', { x: 103, y: 99 });
  await at(0.6);
  await touch('touchMove', { x: 73, y: 30 });
  await touch('touchEnd');
  await at(0.3);
  await page.touchscreen.tap(259, 99);
  await page.waitForFunction(() => !video.muted);
  assert.ok(await page.evaluate(() => video.paused));
  assert.deepEqual(await page.evaluate(() => log), []);
  await page.touchscreen.tap(140, 30);
  await page.waitForFunction(() => !video.paused);
  await page.touchscreen.tap(140, 30);
  await page.waitForFunction(() => log.includes('pause'));
  assert.deepEqual(await page.evaluate(() => log), ['play', 'pause']);
  await page.evaluate(() => video.destroy());
});

test('Video handles canvas clicks and keyboard controls and reports completion', async (t) => {
  const page = await player(t, true);
  await page.mouse.click(140, 32);
  await page.waitForFunction(() => !video.paused && video.currentTime > 0);
  await page.keyboard.press('Space');
  await page.waitForFunction(() => video.paused);
  const from = await page.evaluate(() => video.currentTime);
  await page.keyboard.press('ArrowRight');
  await page.waitForFunction((from) => video.currentTime > from, from);
  await page.keyboard.press('ArrowLeft');
  await page.waitForFunction((from) => video.currentTime <= from + 0.01, from);
  await page.evaluate(async () => {
    video.seek(video.duration - 0.2);
    await video.play();
  });
  await page.waitForFunction(() => log.includes('ended'));
  const log = await page.evaluate(() => window.log);
  assert.deepEqual(log.slice(0, 3), ['play', 'pause', 'play']);
  assert.equal(log.filter((e) => e === 'ended').length, 1);
  await page.evaluate(() => video.destroy());
});

test('Video releases replaced and destroyed decoders without stale callbacks', async (t) => {
  const page = await player(t, true);
  await page.evaluate(async () => {
    await video.play();
    video.init({ ...props, src: 'data:video/webm;base64,AQID' });
  });
  await page.waitForFunction(() => log.includes('error'));
  await page.evaluate(() => video.init(props));
  await page.waitForFunction(() => video.duration > 0);
  await page.evaluate(async () => {
    await video.play();
    video.destroy();
    video.destroy();
    log.length = 0;
  });
  await page.waitForTimeout(150);
  assert.deepEqual(await page.evaluate(() => log), []);
  assert.ok(
    await page.evaluate(() =>
      decoders.every((node) => node.paused && !node.getAttribute('src') && !node.isConnected)
    )
  );
});

async function gallery(t, url, pages = false) {
  const page = await browser.newPage({ viewport: { width: 1360, height: 900 }, reducedMotion: 'reduce' });
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, []);
  });
  await page.addInitScript(() => {
    const create = document.createElement.bind(document);
    window.videos = [];
    window.images = [];
    document.createElement = (...args) => {
      const node = create(...args);
      if (node instanceof HTMLVideoElement) videos.push(node);
      if (node instanceof HTMLImageElement) images.push(node);
      return node;
    };
    window.labels = new Map();
    const fill = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (s, ...args) {
      if (this.canvas.id === 'site') labels.set(s, args.slice(0, 2));
      return fill.call(this, s, ...args);
    };
  });
  if (pages) {
    await page.route('https://pages.test/motmot/**', (route) => {
      const path = new URL(route.request().url()).pathname.slice('/motmot/'.length) || 'index.html';
      return route.fulfill({ path: fileURLToPath(new URL('./dist/' + path, import.meta.url)) });
    });
  } else if (url.protocol === 'file:') await page.context().setOffline(true);
  url.searchParams.set('lang', 'zh');
  url.hash = '/components';
  await page.goto(url.href);
  await page.waitForFunction(() => labels.has('媒体'));
  assert.equal(await page.evaluate(() => videos.length), 0);
  await page.mouse.click(...(await page.evaluate(() => labels.get('媒体'))));
  await page.waitForURL(/#\/components\/media$/);
  await page.waitForFunction(
    () => videos[0]?.duration > 0 && images.filter((img) => img.naturalWidth).length >= 2
  );
  assert.equal(await page.locator('img,video').count(), 0);
  const photo = await page.screenshot({ clip: { x: 120, y: 370, width: 35, height: 50 } });
  await page.mouse.click(448, 611);
  await page.waitForFunction(() => {
    const c = document.querySelector('#site').getContext('2d');
    const [r, g, b] = c.getImageData(135, 398, 1, 1).data;
    return Math.min(r, g, b) > 225;
  });
  assert.notDeepEqual(await page.screenshot({ clip: { x: 120, y: 370, width: 35, height: 50 } }), photo);
  await page.mouse.click(950, 425);
  await page.waitForFunction(() => videos[0].currentTime > 0);
  await page.mouse.click(1210, 611);
  await page.waitForFunction(() => videos[0].playbackRate === 2);
  assert.deepEqual(await page.evaluate(() => [videos.length, videos[0].paused]), [1, false]);
  await page.mouse.click(...(await page.evaluate(() => labels.get('视频'))));
  await page.waitForURL(/#\/components\/Video$/);
  await page.waitForFunction(() => videos[0].paused && labels.has('复制'));
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
  await page.waitForFunction(() => [...labels.keys()].some((s) => s.includes('playbackRate={2}')));
  assert.equal(await page.evaluate(() => videos.length), 1);
}

test('Media gallery changes fit and speed and pauses on navigation', (t) =>
  gallery(t, new URL(process.env.MOTMOT_SITE_URL || new URL('./index.html', import.meta.url))));
test('Pages loads media on demand under the project subpath', (t) =>
  gallery(t, new URL('https://pages.test/motmot/'), true));
