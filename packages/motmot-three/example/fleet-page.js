import { Mot } from 'motmot/core';
import { Raycaster, Vector2 } from 'three';
import { Fleet, COLORS, COUNT } from './fleet.js';

const $ = (id) => document.getElementById(id);
const viewport = $('stage');
const canvas = viewport.appendChild(document.createElement('canvas'));
const buttons = document.querySelectorAll('button');
const format = new Intl.NumberFormat('en-US').format;
const initial = { yaw: 0, pitch: 0.9, zoom: 1 };
const close = { yaw: 0, pitch: 0.56, zoom: 45 };
const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));

function size() {
  const { clientWidth: width, clientHeight: height } = viewport;
  const pixelRatio = Math.min(devicePixelRatio || 1, 3, Math.sqrt(4e6 / (width * height)));
  return { width, height, pixelRatio };
}

const stage = Fleet({ canvas, ...size() });
const app = new Mot([stage]);
let busy = false;
let available = true;
let shown = 0;
const interactive = () => available && !busy && !stage.disposed;
const car = () => stage.api.car(stage.api.view.value.focus);
const wheel = () => stage.api.wheel(stage.api.view.value.focus, 'FL');
const paint = () => stage.api.color(stage.api.view.value.focus);
const overview = () => stage.api.view.value.zoom <= 1;
const pointers = new Map();

function report() {
  if (!interactive() || shown === stage.framesRendered) return;
  shown = stage.framesRendered;
  const { calls, triangles, instances, batches, updatedInstances } = stage.stats;
  $('plain').setAttribute('aria-pressed', String(!stage.batching));
  $('batch').setAttribute('aria-pressed', String(stage.batching));
  $('calls').textContent = format(calls);
  $('frame').textContent = format(shown);
  $('triangles').textContent = format(triangles);
  $('instances').textContent = format(instances);
  $('batches').textContent = format(batches);
  $('changed').textContent = format(updatedInstances);
  $('car').textContent = '#' + String(stage.api.view.value.focus).padStart(4, '0');
  $('focus').textContent = overview() ? '单车特写' : '返回全景';
  $('color').style.backgroundColor = '#' + COLORS[paint()].toString(16).padStart(6, '0');
  $('wheel').setAttribute('aria-pressed', String(wheel().steer.value !== 0));
}

function controls() {
  for (const button of buttons) button.disabled = !interactive();
}

function problem(message) {
  available = false;
  pointers.clear();
  controls();
  $('notice').textContent = message;
  $('notice').hidden = false;
}

function failed(error) {
  if (!available || stage.disposed) return;
  console.error(error);
  problem('画面暂时不可用，请重新载入。');
}

function commit(promise) {
  promise.then(report).catch(failed);
}
function resize() {
  if (!interactive()) return;
  const { width, height, pixelRatio } = size();
  if (!width || !height) return;
  stage.resize(width, height, pixelRatio);
  report();
}
canvas.addEventListener('webglcontextlost', () => problem('WebGL 正在恢复…'));
canvas.addEventListener('webglcontextrestored', () => {
  available = true;
  controls();
  $('notice').hidden = true;
  resize();
  commit(stage.invalidate());
});
try {
  app.render();
  report();
  $('notice').hidden = true;
} catch (error) {
  problem('此演示需要 WebGL 2。请用支持硬件加速的现代浏览器打开。');
  throw error;
}
const observer = new ResizeObserver(resize);
observer.observe(viewport);
window.addEventListener('resize', resize);
window.addEventListener('pagehide', (event) => {
  if (event.persisted) return;
  observer.disconnect();
  window.removeEventListener('resize', resize);
  app.destroy();
});

function toggle(batching) {
  if (stage.batching === batching) return;
  stage.batching = batching;
  commit(stage.invalidate());
}
$('batch').onclick = () => toggle(true);
$('plain').onclick = () => toggle(false);

// Use one canvas and one scene for both samples. Both modes reuse the
// same camera, component states and resources. Switching and warming the
// mode, waiting for the next frame and updating the UI are outside the timer.
async function compare() {
  const original = stage.batching;
  const samples = [];
  busy = true;
  controls();
  pointers.clear();
  $('results').hidden = true;
  try {
    // Finish in the user's selected mode. Allow a paint between each sample.
    for (const mode of [!original, original]) {
      stage.batching = mode;
      $('run').textContent = mode ? '测量合批…' : '测量逐个…';
      await stage.invalidate();
      const times = [];
      for (let i = 0; i < 5; i++) {
        await nextFrame();
        if (!available || stage.disposed) return;
        const start = performance.now();
        const done = stage.invalidate();
        try {
          app.flush();
        } finally {
          times.push(performance.now() - start);
          await done;
        }
      }
      samples.push({
        name: mode ? 'batch' : 'single',
        calls: stage.stats.calls,
        time: times.sort((a, b) => a - b)[2],
      });
    }
    for (const sample of samples) {
      $(sample.name + 'Calls').textContent = format(sample.calls) + ' 次';
      $(sample.name + 'Time').textContent = sample.time.toFixed(2) + ' ms';
    }
    $('heading').textContent = '上次同视角实测';
    $('results').hidden = false;
  } finally {
    busy = false;
    stage.batching = original;
    $('run').textContent = $('results').hidden ? '开始实测' : '再测一次';
    controls();
    resize();
    report();
  }
}
$('compare').onclick = () => compare().catch(failed);

function move(patch) {
  if (interactive()) { stage.api.move(patch); commit(stage.whenRendered()); }
}
function focus(index) {
  move({ ...close, focus: (index + COUNT) % COUNT });
}
$('home').onclick = () => move(initial);
$('focus').onclick = () => move(overview() ? close : initial);
$('next').onclick = () => focus(stage.api.view.value.focus + 1);
$('prev').onclick = () => focus(stage.api.view.value.focus - 1);
// The close-up changes visibility and compacts instance buffers. Commit that
// camera change first so the subsequent counter reflects just the one edit.
async function edit(apply) {
  if (overview()) {
    stage.api.move(close);
    await stage.whenRendered();
  }
  if (interactive()) {
    apply();
    await stage.whenRendered();
  }
}
$('wheel').onclick = () => {
  const turn = wheel().steer.value === 0;
  const part = wheel();
  commit(edit(() => {
    part.steer.value = turn ? 0.55 : 0;
    part.angle.value = turn ? 1 : 0;
  }));
};
$('paint').onclick = () => {
  const target = car().api.paint;
  const next = (paint() + 1) % COLORS.length;
  commit(edit(() => { target.value = next; }));
};

// Pick against the logical hierarchy, independent of GPU batch slot order.
const owners = new Map(Array.from({ length: COUNT }, (_, i) => [stage.api.car(i).group, i]));
const groups = [...owners.keys()];
const ray = new Raycaster();
function select(x, y) {
  const rect = canvas.getBoundingClientRect();
  const point = new Vector2(((x - rect.left) * 2) / rect.width - 1, 1 - ((y - rect.top) * 2) / rect.height);
  ray.setFromCamera(point, stage.api.camera);
  const hit = ray.intersectObjects(groups, true)[0];
  for (let node = hit?.object; node; node = node.parent) {
    if (owners.has(node)) {
      focus(owners.get(node));
      return;
    }
  }
}

function orbit(yaw, pitch) {
  move({ yaw, pitch: clamp(pitch, 0.3, 1.5) });
}
function zoom(value) {
  move({ zoom: clamp(value, 1, close.zoom) });
}
function distance() {
  const [a, b] = pointers.values();
  return Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
}
function begin(point, dragged = false) {
  return {
    ...point,
    startX: point.x,
    startY: point.y,
    yaw: stage.api.view.value.yaw,
    pitch: stage.api.view.value.pitch,
    dragged,
  };
}
let pinch;
viewport.addEventListener('pointerdown', (event) => {
  if (!interactive() || event.button !== 0 || pointers.size >= 2) return;
  viewport.setPointerCapture(event.pointerId);
  pointers.set(event.pointerId, begin({ x: event.clientX, y: event.clientY }));
  if (pointers.size === 2) pinch = { distance: distance(), zoom: stage.api.view.value.zoom };
});
viewport.addEventListener('pointermove', (event) => {
  const pointer = pointers.get(event.pointerId);
  if (!pointer) return;
  pointer.x = event.clientX;
  pointer.y = event.clientY;
  if (pointers.size === 2) {
    zoom((pinch.zoom * distance()) / pinch.distance);
    return;
  }
  const dx = pointer.x - pointer.startX,
    dy = pointer.y - pointer.startY;
  if (Math.hypot(dx, dy) > 4) pointer.dragged = true;
  if (pointer.dragged) orbit(pointer.yaw - dx * 0.006, pointer.pitch + dy * 0.004);
});
function end(event) {
  const pointer = pointers.get(event.pointerId);
  if (!pointer) return;
  pointers.delete(event.pointerId);
  if (pointers.size) {
    for (const [id, point] of pointers) pointers.set(id, begin(point, true));
  } else if (!pointer.dragged && event.type === 'pointerup') select(event.clientX, event.clientY);
}
for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) viewport.addEventListener(name, end);
viewport.addEventListener(
  'wheel',
  (event) => {
    if (!interactive() || !event.deltaY) return;
    const delta = event.deltaY * (event.deltaMode === 1 ? 16 : 1);
    const next = clamp(stage.api.view.value.zoom * Math.exp(-delta * 0.003), 1, close.zoom);
    if (next === stage.api.view.value.zoom) return;
    event.preventDefault();
    zoom(next);
  },
  { passive: false }
);
viewport.addEventListener('keydown', (event) => {
  const { yaw, pitch, zoom: scale } = stage.api.view.value;
  const actions = {
    ArrowLeft: () => orbit(yaw + 0.1, pitch),
    ArrowRight: () => orbit(yaw - 0.1, pitch),
    ArrowUp: () => orbit(yaw, pitch + 0.08),
    ArrowDown: () => orbit(yaw, pitch - 0.08),
    '+': () => zoom(scale * 1.4),
    '=': () => zoom(scale * 1.4),
    '-': () => zoom(scale / 1.4),
    Home: () => move(initial),
  };
  if (Object.hasOwn(actions, event.key)) {
    event.preventDefault();
    actions[event.key]();
  }
});

if (location.search === '?test') {
  window.fleetStatus = (index = 520) => {
    const point = stage.api.positionOf(index).setY(0.76).project(stage.api.camera);
    const rect = canvas.getBoundingClientRect();
    return {
      x: rect.left + ((point.x + 1) * rect.width) / 2,
      y: rect.top + ((1 - point.y) * rect.height) / 2,
      ...stage.stats,
      ...stage.api.view.value,
      busy,
      batching: stage.batching,
      frames: stage.framesRendered,
      paint: paint(),
      steer: wheel().steer.value,
      cars: Object.keys(stage.childMap).length,
      wheels: Object.values(stage.childMap).reduce((sum, node) => sum + Object.keys(node.childMap).length, 0),
    };
  };
}
