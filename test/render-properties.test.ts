import type { Element, Style } from '../src';
import { RenderDirty as D } from '../src';
import { captureStyle } from '../src/render/hidden';
import { OcclusionIndex } from '../src/render/occlusion';
import {
  brushImpact,
  brushProperty,
  fillImpact,
  labelImpact,
  placementChanges,
  placementImpact,
  runStyleChanges,
} from '../src/render/properties';
import { localPoint, rotatedBounds, type Placement } from '../src/render/renderTree';
import { Sprites, type Fill, type Label } from '../src/render/sprites';

test('the full fallback includes each individual domain, with no collisions', () => {
  const bits = Object.values(D).filter((n): n is number => typeof n === 'number' && n !== D.Full && n !== 0);
  expect(bits.every((bit) => (bit & (bit - 1)) === 0)).toBe(true);
  expect(new Set(bits).size).toBe(bits.length);
  expect(bits.reduce((mask, bit) => mask | bit, 0)).toBe(D.Full);
});

const base: Placement = {
  child: {} as Element,
  x: 1,
  y: 2,
  w: 3,
  h: 4,
  radians: 0,
  revision: 0,
  plain: true,
  nested: [],
};
test('the spatial index can reuse only stable positions and order, with fresh hit targets', () => {
  const replacements = {
    x: 10,
    y: 12,
    w: 5,
    h: 6,
    radians: 0.2,
    revision: 7,
    plain: false,
    child: {} as Element,
    nested: [base],
    footprint: { x: -7, y: -8, w: 9, h: 12 },
  };
  expect(Object.keys(replacements).sort()).toEqual(Object.keys(placementImpact).sort());
  for (const key of Object.keys(replacements) as (keyof typeof replacements)[]) {
    const next = { ...base, [key]: replacements[key] };
    const dirty = placementChanges(base, next);
    expect(dirty).toBe(placementImpact[key]);
    expect(placementChanges(next, base)).toBe(dirty);
    const index = new OcclusionIndex([base], -1);
    const token = index.generation;
    const reused = key === 'revision' || key === 'nested';
    expect(index.rebind([next], -1)).toBe(reused);
    expect(index.generation === token).toBe(!reused);
    expect(index.locate(base.child)).toBe(reused ? next : base);
  }
  const index = new OcclusionIndex([base], -1);
  expect(index.rebind([], -1)).toBe(false);
  expect(index.rebind([base], 0)).toBe(false);
  expect(placementChanges(base, { ...base })).toBe(D.None);
  expect(placementChanges(base, { ...base, radians: 1, revision: 1 })).toBe(
    D.Transform | D.Composite | D.Bounds | D.Input | D.Texture
  );
});

test('a rotated blocker enters the correct spatial buckets even across the origin', () => {
  const items = Array.from({ length: 40 }, (_, i) => ({ ...base, child: {} as Element, x: i * 5 }));
  const top: Placement = { ...base, x: 72, y: 9, w: 24, h: 8, radians: Math.PI };
  top.footprint = rotatedBounds(top.x, top.y, top.w, top.h, top.radians, 2);
  const index = new OcclusionIndex([...items, top], -1);
  expect(index.independent).toBe(false);
  for (const i of [0, 11, 15, 38]) {
    expect(index.exposed(items[i], items[i].child, items[i], true)).toBe(i !== 11);
  }
  expect(index.connected(new Set([items[11]]))?.has(top)).toBe(true);
  expect(localPoint(top, 56, 3)).not.toBeNull();
  expect(localPoint(top, 76, 11)).toBeNull();
  for (const angle of [-Math.PI / 4, Math.PI / 3, 1.7, 5.9]) {
    const { x, y, w, h } = rotatedBounds(-8, 0, 10, 40, angle, 1.25)!;
    for (const u of [0, 10])
      for (const v of [0, 40]) {
        const a = -8 + u * Math.cos(angle) - v * Math.sin(angle);
        const b = u * Math.sin(angle) + v * Math.cos(angle);
        expect(a > x && a < x + w && b > y && b < y + h).toBe(true);
      }
  }
  for (const angle of [NaN, Infinity, 1e20]) expect(rotatedBounds(0, 0, 10, 1, angle, 1)).toBeUndefined();
});

test('all Canvas style fields are classified during capture without re-reading getters', () => {
  const style: Required<Style> = {
    font: '12px serif',
    textAlign: 'center',
    textBaseline: 'bottom',
    fillStyle: 'red',
    strokeStyle: 'green',
    lineWidth: 3,
    lineJoin: 'round',
    lineCap: 'round',
    lineDashOffset: 2,
    miterLimit: 2,
    globalAlpha: 0.5,
    globalCompositeOperation: 'copy',
    imageSmoothingEnabled: true,
    imageSmoothingQuality: 'high',
    shadowColor: 'black',
    shadowOffsetX: 8,
    shadowOffsetY: 8,
    shadowBlur: 4,
  };
  expect(Object.keys(style).sort()).toEqual(Object.keys(brushImpact).sort());
  for (const [key, value] of Object.entries(style)) {
    const get = jest.fn(() => value);
    const { immutable, impact } = captureStyle(Object.defineProperty({}, key, { enumerable: true, get }), 1);
    expect(get).toHaveBeenCalledTimes(1);
    expect(immutable).toBe(true);
    expect(impact).toBe(brushProperty(key));
    expect(impact).not.toBe(D.None);
    expect(!!(impact & D.Bounds)).toBe(
      !['fillStyle', 'globalAlpha', 'imageSmoothingEnabled', 'imageSmoothingQuality'].includes(key)
    );
  }
  expect(captureStyle({ fillStyle: {} }, 1).immutable).toBe(false);
  for (const key of ['filter', 'constructor', '__proto__', 'rotation']) {
    expect(captureStyle({ [key]: 1 }, 1)).toMatchObject({ immutable: false, impact: D.Full });
  }
});

test('each changed fill and label field invalidates the cached sprite, including font epoch', () => {
  const box: Fill = { width: 30, height: 24, radius: 4, color: '#ffffff' };
  const text: Label = {
    value: 'a',
    x: 5,
    y: 8,
    color: '#111111',
    font: '12px sans-serif',
    baseline: 'top',
    align: 'left',
  };
  const boxes: Required<Fill> = { scale: 2, width: 42, height: 32, radius: null, color: '#dddddd' };
  const labels: Required<Label> = {
    value: 'b',
    x: 12,
    y: 18,
    color: '#aabbcc',
    font: '15px serif',
    baseline: 'bottom',
    align: 'right',
    epoch: 1,
  };
  class Cache extends Sprites {
    protected create() {
      return { revision: 1, context: {}, label: text } as NonNullable<ReturnType<Sprites['get']>>;
    }
  }
  const cache = new Cache();
  const hit = cache.get(box, text, true)!;
  expect(hit).toBeDefined();
  expect(Object.keys(boxes).sort()).toEqual(Object.keys(fillImpact).sort());
  expect(Object.keys(labels).sort()).toEqual(Object.keys(labelImpact).sort());
  for (const key of Object.keys(boxes) as (keyof Fill)[]) {
    const other = { ...box, [key]: boxes[key] };
    expect(runStyleChanges(box, other, text, text)).toBe(key === 'color' ? D.None : fillImpact[key]);
    expect(cache.peek(other, text, false)).toBeUndefined();
  }
  for (const key of Object.keys(labels) as (keyof Label)[]) {
    const other = { ...text, [key]: labels[key] };
    expect(runStyleChanges(box, box, text, other)).toBe(key === 'value' ? D.None : labelImpact[key]);
    expect(cache.peek(box, other, false)).toBeUndefined();
  }
  expect(cache.peek(box, { ...text, epoch: 0 }, false)).toBe(hit);
});
