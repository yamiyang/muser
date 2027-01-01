/**
 * Invalidation domains shared by the retained renderers. A mask describes
 * the work a change can require, never permission to skip validation.
 * Full is the conservative union (including for unrecognised extensions).
 */
export enum RenderDirty {
  None = 0,
  Transform = 1 << 0,
  Bounds = 1 << 1,
  Layout = 1 << 2,
  Geometry = 1 << 3,
  Material = 1 << 4,
  Text = 1 << 5,
  Composite = 1 << 6,
  Visibility = 1 << 7,
  Order = 1 << 8,
  Texture = 1 << 9,
  Camera = 1 << 10,
  Lighting = 1 << 11,
  Clip = 1 << 12,
  Input = 1 << 13,
  Structure = 1 << 14,
  Full = (1 << 15) - 1,
}
