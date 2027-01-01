import * as THREE from 'three';
import { Mot } from 'motmot/core';
import { component } from '../src/index.ts';
import { mixed } from '../bench/compare/mixed.js';

const en = new URLSearchParams(location.search).get('lang') === 'en';
const text = (zh, english) => en ? english : zh;
document.documentElement.lang = en ? 'en' : 'zh-CN';
document.title = text('Kinyo · 风电小镇', 'Kinyo · Wind Farm Town');
document.querySelector('h1').textContent = text('风电小镇', 'Wind Farm Town');
document.querySelector('p').textContent = text(
  '48 台风机、96 栋房屋、192 棵树和 24 艘船。风机偏航和叶片旋转各自更新，船只沿河双向行驶。',
  '48 turbines, 96 houses, 192 trees and 24 boats. Turbines yaw and spin independently while boats travel in both directions.'
);
const back = document.querySelector('#back');
back.href = new URL('../../?lang=' + (en ? 'en' : 'zh') + '#/experiments', location.href);
back.textContent = text('← 返回实验', '← Back to Labs');
document.querySelector('#source').textContent = text('场景源码 ↗', 'Scene source ↗');
const canvas = document.querySelector('canvas');
canvas.setAttribute('aria-label', document.title);
const toggle = document.querySelector('button');
const stats = document.querySelector('output');
const motion = matchMedia('(prefers-reduced-motion: reduce)');
let playing = !motion.matches;
let scene;
try {
  scene = mixed(THREE).mountMot(canvas, { Mot, mot: component });
  canvas.style.width = '100%';
  canvas.style.height = 'auto';
} catch (error) {
  console.error(error);
  stats.textContent = text('无法启动 3D 场景。请确认浏览器支持 WebGL 2。', 'Unable to open the scene. Check WebGL 2 support.');
}
if (scene) {
  let frame = 0, last, tick = 0;
  function showStats() {
    const { calls, triangles } = scene.stats;
    const format = new Intl.NumberFormat(en ? 'en' : 'zh-CN');
    stats.textContent = text(
      format.format(calls) + ' 次绘制 · ' + format.format(triangles) + ' 个三角形',
      format.format(calls) + ' draws · ' + format.format(triangles) + ' triangles'
    );
  }
  function animate(now) {
    if (last !== undefined) tick += Math.min(40, now - last) * 0.06;
    last = now;
    scene.step('mixed', tick);
    frame = requestAnimationFrame(animate);
  }
  function sync() {
    cancelAnimationFrame(frame);
    last = undefined;
    toggle.textContent = playing ? text('暂停', 'Pause') : text('播放', 'Play');
    if (playing && !document.hidden) frame = requestAnimationFrame(animate);
  }
  toggle.hidden = false;
  toggle.addEventListener('click', () => { playing = !playing; sync(); });
  motion.addEventListener('change', () => { playing = !motion.matches; sync(); });
  document.addEventListener('visibilitychange', sync);
  addEventListener('pagehide', (event) => {
    cancelAnimationFrame(frame);
    if (!event.persisted) scene.destroy();
  });
  addEventListener('pageshow', sync);
  showStats();
  sync();
}
