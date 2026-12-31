import {
  Box3,
  BoxGeometry,
  Color,
  type ColorRepresentation,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedMesh,
  MeshStandardMaterial,
  Sphere,
} from 'three';
import { ThreeComponent, type ObjectContext } from './components';

export interface BarSeries3DProps {
  /** Replace the array when editing. Samples are clamped to [0, 1].
   * Zero and non-finite samples leave their slots empty. */
  values: readonly number[];
  /** Total span on X, maximum height on Y and bar depth on Z, in scene units. */
  width?: number;
  height?: number;
  depth?: number;
  /** Fraction of each slot left open, from 0 to 1. Defaults to 0.2. */
  gap?: number;
  color?: ColorRepresentation;
  /** Index into values. Out-of-range indices leave the series unselected. */
  highlight?: number;
  highlightColor?: ColorRepresentation;
}

// The base is at y=0, so changing a bar's height changes only the Y scale.
const box = () => new BoxGeometry().translate(0, 0.5, 0);
const finish = () => new MeshStandardMaterial({ roughness: 0.55 });
const unit = (n: number) => (Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0);
const size = (n: number) => (n > 0 && Number.isFinite(Math.fround(n)) ? Math.fround(n) : 0);

function dynamic(attribute: InstancedBufferAttribute) {
  attribute.setUsage(DynamicDrawUsage);
  // Initial buffer creation uploads the whole attribute, even if the component
  // changed before it first entered the camera frustum.
  attribute.onUpload(() => attribute.clearUpdateRanges());
}

function mark(attribute: InstancedBufferAttribute, start: number, count: number) {
  const ranges = attribute.updateRanges;
  if (!ranges.length) attribute.needsUpdate = true;
  // The renderer only consumes ranges on a visible frame. Keep pending edits
  // bounded when a hidden chart gets repeated updates or most bars change.
  if (ranges.length >= 64) {
    attribute.clearUpdateRanges();
    attribute.addUpdateRange(0, attribute.array.length);
  } else if (ranges[0]?.count !== attribute.array.length) {
    attribute.addUpdateRange(start, count);
  }
}

/** A centered, lit series. Raycast hit.instanceId is the original sample index. */
export class BarSeries3D extends ThreeComponent<BarSeries3DProps> {
  render({ group, shared, own }: ObjectContext) {
    const geometry = shared(box);
    const material = shared(finish);
    const normal = new Color();
    const selected = new Color();
    let mesh: InstancedMesh | undefined;
    own({ dispose: () => mesh?.dispose() });

    return () => {
      const {
        values,
        width = 4,
        height = 1,
        depth = 0.25,
        gap = 0.2,
        color = 0x265bff,
        highlight = -1,
        highlightColor = 0x7ad9ff,
      } = this.props;
      const n = values.length;
      if (!mesh && !n) return;
      if (!mesh || n > mesh.instanceMatrix.count) {
        const capacity = 2 ** Math.ceil(Math.log2(n));
        const next = new InstancedMesh(geometry, material, capacity);
        next.instanceColor = new InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
        dynamic(next.instanceMatrix);
        dynamic(next.instanceColor);
        next.boundingBox = new Box3();
        next.boundingSphere = new Sphere();
        mesh?.removeFromParent();
        mesh?.dispose();
        mesh = next;
        group.add(mesh);
      }
      mesh.count = n;
      const step = size(width) / (n || 1);
      const w = Math.fround(step * (1 - unit(gap)));
      const d = size(depth);
      const h = w && d ? size(height) : 0;
      normal.set(color);
      selected.set(highlightColor);
      const matrices = mesh.instanceMatrix;
      const colors = mesh.instanceColor!;
      const bounds = mesh.boundingBox!;
      bounds.makeEmpty();
      for (let i = 0; i < n; i++) {
        const x = Math.fround((i - (n - 1) / 2) * step);
        const y = Math.fround(unit(values[i]) * h);
        // Collapse missing bars to a point, keeping subsequent pick IDs stable.
        const sx = y ? w : 0;
        const sz = y ? d : 0;
        const m = matrices.array;
        const offset = i * 16;
        if (m[offset] !== sx || m[offset + 10] !== sz || m[offset + 12] !== x) {
          m[offset] = sx;
          m[offset + 5] = y;
          m[offset + 10] = sz;
          m[offset + 12] = x;
          mark(matrices, offset, 16);
        } else if (m[offset + 5] !== y) {
          m[offset + 5] = y;
          mark(matrices, offset + 5, 1);
        }
        if (y) {
          bounds.min.set(Math.min(bounds.min.x, x - w / 2), 0, -d / 2);
          bounds.max.set(x + w / 2, Math.max(bounds.max.y, y), d / 2);
        }
        const tint = i === highlight ? selected : normal;
        const r = Math.fround(tint.r),
          g = Math.fround(tint.g),
          b = Math.fround(tint.b);
        const c = i * 3;
        if (colors.array[c] !== r || colors.array[c + 1] !== g || colors.array[c + 2] !== b) {
          colors.setXYZ(i, r, g, b);
          mark(colors, c, 3);
        }
      }
      mesh.visible = !bounds.isEmpty();
      bounds.getBoundingSphere(mesh.boundingSphere!);
    };
  }
}
