import { Matrix4, Object3D } from 'three';

export class CameraTransforms {
  private data = new Float64Array(0);
  private readonly root = new Matrix4();

  begin(world: Matrix4, count: number) {
    this.root.copy(world);
    const size = count * 16;
    if (this.data.length < size || this.data.length > size * 2) this.data = new Float64Array(size);
  }

  matches(world: Matrix4) {
    return this.root.equals(world);
  }

  save(node: Object3D, slot: number) {
    this.data.set(node.matrixWorld.elements, slot * 16);
  }

  same(node: Object3D, slot: number) {
    const b = this.data,
      i = slot * 16,
      a = node.matrixWorld.elements;
    // A single failed column invalidates this camera-only frame. Keep the
    // full precision and test every element, including the homogeneous row.
    for (let j = 0; j < 16; j += 4) {
      const k = i + j;
      if (a[j] !== b[k] || a[j + 1] !== b[k + 1] || a[j + 2] !== b[k + 2] || a[j + 3] !== b[k + 3])
        return false;
    }
    return true;
  }
}
