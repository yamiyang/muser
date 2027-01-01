import {
  Matrix4,
  Vector4,
  type InstancedMesh,
  type Mesh,
  type PerspectiveCamera,
  type WebGLRenderer,
} from 'three';

// Only a rendering hint. No slots, offsets or old resources are attached to
// components. Hash collisions reject the optimization, never alias instances.
function key(x: number, y: number, z: number) {
  return x + Math.SQRT2 * y + Math.PI * z;
}

// An eligible batch already has regular, positive-determinant transforms.
// Bound the actual position data about the local origin, not a possibly
// stale or user-supplied bounding sphere. Rotation is then unrestricted.
function radiusSquared(mesh: Mesh) {
  const { geometry, material } = mesh;
  if (
    Array.isArray(material) ||
    ('wireframe' in material && material.wireframe) ||
    ('displacementMap' in material && material.displacementMap) ||
    geometry.morphAttributes.position
  )
    return Infinity;
  const attribute = geometry.attributes.position;
  if (
    !attribute ||
    attribute.itemSize !== 3 ||
    attribute.normalized ||
    'isInterleavedBufferAttribute' in attribute ||
    !(attribute.array instanceof Float32Array) ||
    attribute.count > 4096
  )
    return Infinity;
  const v = attribute.array;
  let r = 0;
  for (let i = 0; i < v.length; i += 3)
    r = Math.max(r, v[i] * v[i] + v[i + 1] * v[i + 1] + v[i + 2] * v[i + 2]);
  return r;
}

// A keyed edit can retire objects anywhere in the list and append their
// replacements. Keep the stable positions in GPU order only when no two
// instances can cover a common sample. Never reorder the actual scene.
export class DisjointSlots {
  // -1 = unoccupied in this pass, -2 = unchanged, otherwise source index.
  // The map stores only physical slots, never component or object references.
  readonly order: Int32Array;
  private readonly slots = new Map<number, number>();
  private readonly projection = new Matrix4();
  private readonly view = new Matrix4();
  private readonly viewport = new Vector4();
  private near = 0;
  private radius = 0;

  constructor(mesh: InstancedMesh) {
    const data = mesh.instanceMatrix.array;
    this.order = new Int32Array(mesh.count);
    for (let i = 0; i < mesh.count; i++) {
      const k = i * 16 + 12;
      this.slots.set(key(data[k], data[k + 1], data[k + 2]), i);
    }
  }

  match(
    sources: { matrixWorld: Matrix4 }[],
    mesh: InstancedMesh,
    camera: PerspectiveCamera,
    projection: Matrix4,
    renderer: WebGLRenderer
  ) {
    const { order, slots } = this;
    const n = sources.length;
    if (n !== order.length || slots.size !== n) return false;
    // Keep the gap between projections larger than rasterizer rounding.
    if (!renderer.getCurrentViewport) return false;
    const view = renderer.getCurrentViewport(this.viewport);
    if (view.z < 256 || view.w < 256) return false;
    const r2 = radiusSquared(mesh);
    if (!(r2 > 0 && Number.isFinite(r2))) return false;
    const data = mesh.instanceMatrix.array;
    order.fill(-1);
    let slot = 0,
      scale2 = 0,
      moved = false;
    for (let i = 0; i < n; i++) {
      const e = sources[i].matrixWorld.elements;
      const x = Math.fround(e[12]),
        y = Math.fround(e[13]),
        z = Math.fround(e[14]);
      // Removing or inserting items usually preserves long runs. Predict
      // the successor and probe the map only at a discontinuity. Always
      // check the actual packed translation, even after a successful probe.
      let k = slot * 16;
      if (data[k + 12] !== x || data[k + 13] !== y || data[k + 14] !== z) {
        const hit = slots.get(key(x, y, z));
        if (hit === undefined) return false;
        slot = hit;
        k = slot * 16;
        if (data[k + 12] !== x || data[k + 13] !== y || data[k + 14] !== z) return false;
      }
      if (order[slot] !== -1 || e[3] !== 0 || e[7] !== 0 || e[11] !== 0 || e[15] !== 1) return false;
      if (slot !== i) moved = true;
      const ax = e[0],
        ay = e[1],
        az = e[2];
      const bx = e[4],
        by = e[5],
        bz = e[6];
      const cx = e[8],
        cy = e[9],
        cz = e[10];
      scale2 = Math.max(
        scale2,
        ax * ax + ay * ay + az * az,
        bx * bx + by * by + bz * bz,
        cx * cx + cy * cy + cz * cz
      );
      // Compare while the matrix is hot. No writes to the real buffer
      // before validation of every source and the spatial proof succeeds.
      order[slot] =
        data[k] === Math.fround(ax) &&
        data[k + 1] === Math.fround(ay) &&
        data[k + 2] === Math.fround(az) &&
        data[k + 3] === 0 &&
        data[k + 4] === Math.fround(bx) &&
        data[k + 5] === Math.fround(by) &&
        data[k + 6] === Math.fround(bz) &&
        data[k + 7] === 0 &&
        data[k + 8] === Math.fround(cx) &&
        data[k + 9] === Math.fround(cy) &&
        data[k + 10] === Math.fround(cz) &&
        data[k + 11] === 0 &&
        data[k + 15] === 1
          ? -2
          : i;
      if (++slot === n) slot = 0;
    }
    if (!moved || !(scale2 < 1e24)) return false;
    const radius = Math.sqrt(scale2 * r2);
    // WebGL rounds the view and projection uniforms separately. Compare
    // both inputs even if the high-precision product happens to be equal.
    if (
      radius * 1.0001 <= this.radius &&
      camera.near === this.near &&
      this.projection.equals(camera.projectionMatrix) &&
      this.view.equals(camera.matrixWorldInverse)
    )
      return true;
    // Leave slack for packed floats and repeated rotations. Rebuild the
    // certificate only when the projection or the enclosing radius changes.
    const limit = radius * 1.001;
    if (!disjoint(mesh, camera, projection, limit)) return false;
    this.projection.copy(camera.projectionMatrix);
    this.view.copy(camera.matrixWorldInverse);
    this.near = camera.near;
    this.radius = limit;
    return true;
  }
}

function disjoint(mesh: InstancedMesh, camera: PerspectiveCamera, projection: Matrix4, r: number) {
  const m = camera.projectionMatrix.elements;
  // Leave unusual projections or ill-conditioned coordinates in draw
  // order. The grid below reserves an additional 0.001 NDC per edge.
  const v = camera.matrixWorldInverse.elements;
  if (
    m[3] !== 0 ||
    m[7] !== 0 ||
    m[11] !== -1 ||
    m[15] !== 0 ||
    m[1] !== 0 ||
    m[4] !== 0 ||
    m[12] !== 0 ||
    m[13] !== 0 ||
    Math.abs(m[8]) > 1 ||
    Math.abs(m[9]) > 1 ||
    Math.abs(m[0]) > 4 ||
    Math.abs(m[5]) > 4 ||
    v[3] !== 0 ||
    v[7] !== 0 ||
    v[11] !== 0 ||
    v[15] !== 1
  )
    return false;
  for (let i = 0; i < 12; i++) if (Math.abs(v[i]) > 1.001) return false;
  const translation = Math.abs(v[12]) + Math.abs(v[13]) + Math.abs(v[14]);
  const e = projection.elements,
    data = mesh.instanceMatrix.array;
  const depthRadius = r * Math.hypot(e[3], e[7], e[11]);
  const n = mesh.count;
  const x = new Float64Array(n),
    y = new Float64Array(n);
  let rx = 0,
    ry = 0;
  for (let i = 0; i < n; i++) {
    const j = i * 16 + 12;
    const a = data[j],
      b = data[j + 1],
      c = data[j + 2];
    const w = e[3] * a + e[7] * b + e[11] * c + e[15];
    const near = w - depthRadius;
    if (
      !(near > Math.max(camera.near, 1e-5) && w < 1e12) ||
      Math.abs(a) + Math.abs(b) + Math.abs(c) + translation + r > near * 32
    )
      return false;
    x[i] = (e[0] * a + e[4] * b + e[8] * c + e[12]) / w;
    y[i] = (e[1] * a + e[5] * b + e[9] * c + e[13]) / w;
    // |(X+dX)/(W+dW) - X/W| <= r * ||rowX - (X/W) rowW|| / (W - depthRadius).
    rx = Math.max(rx, (r * Math.hypot(e[0] - x[i] * e[3], e[4] - x[i] * e[7], e[8] - x[i] * e[11])) / near);
    ry = Math.max(ry, (r * Math.hypot(e[1] - y[i] * e[3], e[5] - y[i] * e[7], e[9] - y[i] * e[11])) / near);
    if (!(Math.abs(x[i]) < 0.999 && Math.abs(y[i]) < 0.999)) return false;
  }

  // A padded uniform grid checks at most nine cells per center. Cap its
  // storage even for very small objects. Ambiguity falls back to scene order.
  const dx = Math.max(2 * rx + 0.002, 1 / Math.sqrt(n)),
    dy = Math.max(2 * ry + 0.002, 1 / Math.sqrt(n));
  const stride = 2 + Math.ceil(2 / dx);
  const grid = new Int32Array(stride * (2 + Math.ceil(2 / dy)));
  for (let i = 0; i < n; i++) {
    const k = Math.floor((x[i] + 1) / dx) + 1 + stride * (Math.floor((y[i] + 1) / dy) + 1);
    for (let row = k - stride; row <= k + stride; row += stride)
      for (let cell = row - 1; cell <= row + 1; cell++) {
        const j = grid[cell] - 1;
        if (j >= 0 && Math.abs(x[j] - x[i]) <= dx && Math.abs(y[j] - y[i]) <= dy) return false;
      }
    grid[k] = i + 1;
  }
  return true;
}
