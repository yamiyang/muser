import { ExtrudeGeometry, MeshStandardMaterial, Shape, type ColorRepresentation } from 'three';

const blue = 0x244bff;
export const plastic = (color: ColorRepresentation) => new MeshStandardMaterial({ color, roughness: 0.49 });
export const white = () => plastic(0xfafbf8);
export const dark = () => plastic(0x1b2230);
export const accent = () => plastic(blue);
export const motion = () => !globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
export const unit = (n: number) => (Number.isFinite(n) ? Math.max(0, Math.min(n, 1)) : 0);

// Front faces point along +Z. Geometry factories stay stable across controls
// so the scene can pool them and batch repeated parts without sharing state.
export function cap(width: number, height: number, radius: number, depth: number) {
  const x = width / 2 - radius,
    y = height / 2 - radius;
  const profile = new Shape();
  for (let i = 0; i < 4; i++) {
    profile.absarc(
      i === 0 || i === 3 ? x : -x,
      i < 2 ? y : -y,
      radius,
      (i * Math.PI) / 2,
      ((i + 1) * Math.PI) / 2,
      false
    );
  }
  return new ExtrudeGeometry(profile, {
    depth,
    curveSegments: 6,
    bevelThickness: 0.018,
    bevelSize: 0.018,
    bevelSegments: 3,
  });
}
