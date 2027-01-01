import { RenderDirty as D } from './dirty';
import type { Style } from '../brush';
import type { Placement } from './renderTree';
import type { Fill, Label } from './sprites';

// These are renderer-owned records. Never look up application props, state
// or signal names here. A new field requires an explicit invalidation policy.
const transform = D.Transform | D.Bounds | D.Composite | D.Input;
const size = D.Geometry | D.Bounds | D.Composite | D.Input;
export const placementImpact = {
  x: transform,
  y: transform,
  radians: transform,
  w: size,
  h: size,
  plain: D.Full,
  child: D.Structure | D.Order | D.Texture | D.Input,
  revision: D.Texture | D.Composite,
  nested: D.Input,
  footprint: D.Bounds | D.Clip,
} satisfies Record<keyof Placement, D>;

// Called only when a spatial index exists. Content and nested hit targets
// can change without invalidating the parent's ordering or spatial buckets.
export function placementChanges(a: Placement, b: Placement) {
  const flags = placementImpact;
  let dirty = D.None;
  if (a.child !== b.child) dirty |= flags.child;
  if (a.plain !== b.plain) dirty |= flags.plain;
  if (a.x !== b.x) dirty |= flags.x;
  if (a.y !== b.y) dirty |= flags.y;
  if (a.w !== b.w) dirty |= flags.w;
  if (a.h !== b.h) dirty |= flags.h;
  if (a.radians !== b.radians) dirty |= flags.radians;
  if (a.revision !== b.revision) dirty |= flags.revision;
  if (a.nested !== b.nested) dirty |= flags.nested;
  const prior = a.footprint,
    next = b.footprint;
  if (
    prior !== next &&
    (!prior || !next || prior.x !== next.x || prior.y !== next.y || prior.w !== next.w || prior.h !== next.h)
  )
    dirty |= flags.footprint;
  return dirty;
}

const stroke = D.Geometry | D.Bounds;
const shadow = D.Material | D.Bounds | D.Composite;
const typography = D.Text | D.Bounds;
export const brushImpact = {
  font: typography,
  textAlign: typography,
  textBaseline: typography,
  fillStyle: D.Material,
  strokeStyle: D.Material | stroke,
  lineWidth: stroke,
  lineJoin: stroke,
  lineCap: stroke,
  lineDashOffset: stroke,
  miterLimit: stroke,
  globalAlpha: D.Composite,
  globalCompositeOperation: D.Composite | D.Bounds,
  imageSmoothingEnabled: D.Texture,
  imageSmoothingQuality: D.Texture,
  shadowColor: shadow,
  shadowOffsetX: shadow,
  shadowOffsetY: shadow,
  shadowBlur: shadow,
} satisfies Record<keyof Style, D>;

export function brushProperty(key: string) {
  return Object.prototype.hasOwnProperty.call(brushImpact, key) ? brushImpact[key as keyof Style] : D.Full;
}

export const fillImpact = {
  width: D.Geometry | D.Bounds,
  height: D.Geometry | D.Bounds,
  radius: D.Geometry,
  scale: D.Geometry | D.Texture,
  color: D.Material,
} satisfies Record<keyof Fill, D>;

export const labelImpact = {
  value: typography,
  font: typography,
  epoch: typography,
  align: typography,
  baseline: typography,
  x: D.Transform | D.Bounds,
  y: D.Transform | D.Bounds,
  color: D.Material,
} satisfies Record<keyof Label, D>;

// value and background color are already the two map keys in Pictures.
// Compare the remaining fields without enumerating objects or allocating.
export function runStyleChanges(box: Fill, next: Fill, a: Label, b: Label) {
  let dirty = D.None;
  if (box.width !== next.width) dirty |= fillImpact.width;
  if (box.height !== next.height) dirty |= fillImpact.height;
  if (box.scale !== next.scale) dirty |= fillImpact.scale;
  if (box.radius !== next.radius) dirty |= fillImpact.radius;
  if (a.x !== b.x) dirty |= labelImpact.x;
  if (a.y !== b.y) dirty |= labelImpact.y;
  if (a.color !== b.color) dirty |= labelImpact.color;
  if (a.align !== b.align) dirty |= labelImpact.align;
  if (a.baseline !== b.baseline) dirty |= labelImpact.baseline;
  if ((a.epoch ?? 0) !== (b.epoch ?? 0)) dirty |= labelImpact.epoch;
  if (a.font !== b.font) dirty |= labelImpact.font;
  return dirty;
}
