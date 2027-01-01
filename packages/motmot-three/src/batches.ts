import {
  Box3,
  BufferGeometry,
  DynamicDrawUsage,
  Frustum,
  Group,
  InstancedMesh,
  LessEqualDepth,
  Material,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  MeshNormalMaterial,
  MeshPhongMaterial,
  MeshStandardMaterial,
  NormalBlending,
  Object3D,
  PerspectiveCamera,
  Scene,
  Sphere,
  Vector3,
  WebGLRenderer,
} from 'three';
import { RenderDirty as D } from 'motmot/core';
import { CameraTransforms } from './camera';
import { cameraImpact, geometryImpact, materialImpact, meshImpact, objectImpact } from './properties';
import { type IndexedGroup, location } from './groups';
import { deferred, materialize, InstanceGroup, DeferredMesh } from './instance';
import { DisjointSlots } from './slots';

export interface DrawStats {
  readonly calls: number;
  readonly triangles: number;
  readonly batches: number;
  readonly instances: number;
  readonly updatedInstances: number;
  /** A retained draw list was patched without rebuilding the scene. */
  readonly incremental: boolean;
  /** Groups and leaf objects inspected during collection or patching. */
  readonly visitedNodes: number;
  /** Number validated by a fixed leaf address, including compiled runs. */
  readonly directInstances?: number;
  /** Number validated by a compiled instance run on this frame. */
  readonly compiledInstances?: number;
  /** Group/identity-mesh pairs updated by one world matrix product. */
  readonly fusedInstances?: number;
  /** Live component updates executed by the dense signal program. */
  readonly programInstances?: number;
  /** Subset using shared transform code emitted at build time. */
  readonly transformInstances?: number;
  /** Subset using columns of live signal references. */
  readonly packedInstances?: number;
  /** Subset executed inside a single dense transform loop. */
  readonly loopInstances?: number;
  /** Live keyed owners executed using shared CPU instance templates. */
  readonly cpuInstances?: number;
  /** Number of leaf meshes represented by their owner on this submit. */
  readonly virtualInstances?: number;
}

// Below this size a retained per-source address is cheaper than compiling a run.
const minRun = 32;
// Keep the original method identities: an application may patch a
// prototype after mounting, including while a compiled run is active.
const nativeUpdateMatrixWorld = Object3D.prototype.updateMatrixWorld,
  nativeUpdateMatrix = Object3D.prototype.updateMatrix,
  nativeCompose = Matrix4.prototype.compose,
  nativeMultiply = Matrix4.prototype.multiplyMatrices,
  nativeEquals = Matrix4.prototype.equals,
  nativeCopy = Matrix4.prototype.copy,
  nativeIdentity = Matrix4.prototype.identity,
  nativeSet = Matrix4.prototype.set,
  meshIntersectsFrustum = Mesh.prototype.intersectsFrustum,
  meshOnBeforeRender = Mesh.prototype.onBeforeRender,
  meshOnAfterRender = Mesh.prototype.onAfterRender,
  nativeUpdateWorldMatrix = Object3D.prototype.updateWorldMatrix,
  sceneOnBeforeRender = Scene.prototype.onBeforeRender,
  sceneOnAfterRender = Scene.prototype.onAfterRender,
  materialOnBeforeCompile = Material.prototype.onBeforeCompile,
  materialOnBeforeRender = Material.prototype.onBeforeRender,
  materialCustomProgramCacheKey = Material.prototype.customProgramCacheKey;
const identity = new Matrix4();

const supported = new Set<Function>([
  MeshBasicMaterial,
  MeshLambertMaterial,
  MeshNormalMaterial,
  MeshPhongMaterial,
  MeshStandardMaterial,
]);

// Instanced normals cannot represent shear. A mirrored winding would also
// require a different cull mode. Test the final transform, including parents.
function regular(matrix: Matrix4) {
  const e = matrix.elements;
  const ax = e[0],
    ay = e[1],
    az = e[2],
    bx = e[4],
    by = e[5],
    bz = e[6],
    cx = e[8],
    cy = e[9],
    cz = e[10];
  const x = ax * ax + ay * ay + az * az,
    y = bx * bx + by * by + bz * bz,
    z = cx * cx + cy * cy + cz * cz;
  const xy = ax * bx + ay * by + az * bz,
    yz = bx * cx + by * cy + bz * cz,
    zx = cx * ax + cy * ay + cz * az;
  return (
    ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx) > 0 &&
    xy * xy <= 1e-16 * x * y &&
    yz * yz <= 1e-16 * y * z &&
    zx * zx <= 1e-16 * z * x
  );
}

// The first incompatible property is enough to reject a retained batch.
// Return a mask even for a rejected write, without allocating change records.
function materialBarrier(material: Material, transparent = false): D {
  if (!material.visible) return materialImpact.visible;
  if (!supported.has(material.constructor)) return D.Full;
  if (material.transparent !== transparent) return materialImpact.transparent;
  if (!transparent && material.opacity !== 1) return materialImpact.opacity;
  if (material.alphaHash) return materialImpact.alphaHash;
  if (material.alphaTest) return materialImpact.alphaTest;
  if (material.blending !== NormalBlending) return materialImpact.blending;
  if (!transparent && !material.depthWrite) return materialImpact.depthWrite;
  if (!material.depthTest) return materialImpact.depthTest;
  if (material.depthFunc !== LessEqualDepth) return materialImpact.depthFunc;
  if (!material.colorWrite) return materialImpact.colorWrite;
  if (material.stencilWrite) return materialImpact.stencilWrite;
  if (material.polygonOffset) return materialImpact.polygonOffset;
  if (material.clippingPlanes) return materialImpact.clippingPlanes;
  if (material.onBeforeCompile !== materialOnBeforeCompile) return materialImpact.onBeforeCompile;
  if (material.onBeforeRender !== materialOnBeforeRender) return materialImpact.onBeforeRender;
  if (material.customProgramCacheKey !== materialCustomProgramCacheKey)
    return materialImpact.customProgramCacheKey;
  return D.None;
}

// Every failure here takes the same full collection path. Keep the guard
// boolean in the per-instance loop, without loading masks for every mesh.
function ordinary(mesh: Mesh) {
  return (
    !mesh.renderOrder &&
    !mesh.children.length &&
    !mesh.castShadow &&
    !mesh.receiveShadow &&
    !mesh.morphTargetInfluences &&
    !('isInstancedBufferGeometry' in mesh.geometry) &&
    mesh.onBeforeRender === meshOnBeforeRender &&
    mesh.onAfterRender === meshOnAfterRender &&
    mesh.intersectsFrustum === meshIntersectsFrustum
  );
}

function compatible(mesh: Mesh) {
  return ordinary(mesh) && regular(mesh.matrixWorld);
}

// Many components attach a mesh without a local transform. In that
// case its world matrix is the group matrix. Keep both public matrices
// current even when returning from an earlier non-identity pose.
function identityLeaf(mesh: Mesh) {
  const p = mesh.position,
    q = mesh.quaternion,
    s = mesh.scale;
  return (
    mesh.matrixAutoUpdate &&
    mesh.matrixWorldAutoUpdate === true &&
    mesh.matrix.compose === nativeCompose &&
    mesh.matrixWorld.multiplyMatrices === nativeMultiply &&
    !mesh.pivot &&
    p.x === 0 &&
    p.y === 0 &&
    p.z === 0 &&
    s.x === 1 &&
    s.y === 1 &&
    s.z === 1 &&
    q.x === 0 &&
    q.y === 0 &&
    q.z === 0 &&
    q.w === 1
  );
}

function updateLeaf(mesh: Mesh, force: boolean) {
  if (mesh.parent && identityLeaf(mesh)) {
    mesh.matrix.identity();
    mesh.matrixWorld.copy(mesh.parent.matrixWorld);
    mesh.matrixWorldNeedsUpdate = false;
  } else mesh.updateMatrixWorld(force);
}

// Bind the two public destinations when compiling a dense run. Do not
// substitute a shared Matrix4 or change either array's identity. A changed
// destination, alias, custom operation or manual transform deoptimizes only
// this pair. All source values are still taken from the current frame.
type Elements = Matrix4['elements'];

// equals() treats -0 as +0. A direct copy also needs exact signs and
// finite inputs to match the product when a coefficient is zero.
function exactIdentity(matrix: Matrix4) {
  for (let i = 0; i < 16; i++) if (!Object.is(matrix.elements[i], identity.elements[i])) return false;
  return true;
}
function finiteTransform(a: Elements) {
  for (let i = 0; i < 16; i++) if (!Number.isFinite(a[i])) return false;
  return true;
}
function updatePair(
  group: Group,
  parent: Object3D,
  mesh: Mesh,
  outputs: Elements[],
  index: number,
  unit: boolean
) {
  const world = outputs[index],
    leaf = outputs[index + 1],
    base = parent.matrixWorld.elements,
    local = group.matrix.elements;
  if (
    group.matrixAutoUpdate &&
    group.matrixWorldAutoUpdate === true &&
    group.matrix.compose === nativeCompose &&
    group.matrixWorld.multiplyMatrices === nativeMultiply &&
    group.pivot === null &&
    world === group.matrixWorld.elements &&
    leaf === mesh.matrixWorld.elements &&
    Array.isArray(world) &&
    Array.isArray(leaf) &&
    local !== base &&
    world !== base &&
    world !== local &&
    world !== leaf &&
    leaf !== base &&
    leaf !== local &&
    mesh.matrix.elements !== base &&
    mesh.matrix.elements !== world &&
    mesh.matrix.elements !== leaf &&
    mesh.matrix.identity === nativeIdentity &&
    mesh.matrix.set === nativeSet &&
    mesh.matrixWorld.copy === nativeCopy &&
    identityLeaf(mesh)
  ) {
    group.updateMatrix();
    if (unit && finiteTransform(local)) {
      // The last term in each affine column adds a positive zero (or
      // one for the homogeneous corner). Preserve that signed-zero result.
      for (let i = 0; i < 16; i++) world[i] = leaf[i] = local[i] + 0;
    } else {
      // Hold the parent coefficients in registers across all four columns.
      // A write to either public output must not force reloading the parent.
      // Keep the homogeneous terms even for affine transforms: the result
      // must retain native signed zeros and support projective parents.
      const ax = base[0],
        ay = base[1],
        az = base[2],
        aw = base[3],
        bx = base[4],
        by = base[5],
        bz = base[6],
        bw = base[7],
        cx = base[8],
        cy = base[9],
        cz = base[10],
        cw = base[11],
        dx = base[12],
        dy = base[13],
        dz = base[14],
        dw = base[15];
      for (let i = 0; i < 16; i += 4) {
        const x = local[i],
          y = local[i + 1],
          z = local[i + 2],
          w = local[i + 3];
        leaf[i] = world[i] = ax * x + bx * y + cx * z + dx * w;
        leaf[i + 1] = world[i + 1] = ay * x + by * y + cy * z + dy * w;
        leaf[i + 2] = world[i + 2] = az * x + bz * y + cz * z + dz * w;
        leaf[i + 3] = world[i + 3] = aw * x + bw * y + cw * z + dw * w;
      }
    }
    group.matrixWorldNeedsUpdate = false;
    mesh.matrix.identity();
    mesh.matrixWorldNeedsUpdate = false;
    return true;
  }
  group.updateWorldMatrix(false, false, true);
  updateLeaf(mesh, true);
  outputs[index] = group.matrixWorld.elements;
  outputs[index + 1] = mesh.matrixWorld.elements;
  return false;
}

// A slot belongs to the renderer, never to the component. Compare the final
// packed float values so a static matrix does not turn dirty every frame.
class Batch {
  readonly sources: (Mesh | DeferredMesh)[] = [];
  mesh?: InstancedMesh;

  private shadow?: Float32Array;
  private changed?: Uint8Array;
  readonly edits: number[] = [];
  // Pack while the source is hot. Delay mutation of the actual buffer
  // until every subtree, including the last, has passed validation.
  stage(slot: number, matrix: Matrix4) {
    const data = this.mesh!.instanceMatrix.array;
    const offset = slot * 16,
      e = matrix.elements;
    for (let i = 0; i < 16; i++) {
      if (data[offset + i] === Math.fround(e[i])) continue;
      const shadow = (this.shadow ??= new Float32Array(data.length));
      for (let j = 0; j < 16; j++) shadow[offset + j] = e[j];
      return true;
    }
    return false;
  }

  stageSparse(slot: number, matrix: Matrix4) {
    if (!this.stage(slot, matrix)) return false;
    const offset = slot * 16,
      spans = this.edits,
      end = spans.length - 1;
    if (end >= 0 && spans[end] === offset) spans[end] += 16;
    else if (end >= 0 && spans[end - 1] === offset + 16) spans[end - 1] = offset;
    else spans.push(offset, offset + 16);
    return true;
  }

  // Signal order is observable. Leave callback execution untouched and
  // consolidate only the staged writes, after every guard has succeeded.
  // Many out-of-order edits would otherwise require one allocation and
  // one typed-array copy per source and a subsequent sort inside Three.
  private compact() {
    const spans = this.edits;
    // One CPU byte per instance, allocated only for fragmented edits.
    // Do not scan the entire buffer for just a few distant changes.
    const length = this.mesh!.instanceMatrix.count;
    if (length > spans.length * 32) return;
    const dirty = (this.changed ??= new Uint8Array(length));
    let lo = length,
      hi = 0;
    for (let i = 0; i < spans.length; i += 2) {
      const start = spans[i] / 16,
        end = spans[i + 1] / 16;
      lo = Math.min(lo, start);
      hi = Math.max(hi, end);
      if (end === start + 1) dirty[start] = 1;
      else dirty.fill(1, start, end);
    }
    spans.length = 0;
    for (let i = lo; i < hi; ) {
      if (!dirty[i]) {
        i++;
        continue;
      }
      const first = i;
      while (i < hi && dirty[i]) dirty[i++] = 0;
      spans.push(first * 16, i * 16);
    }
  }

  commit(ordered: boolean) {
    if (!ordered && this.edits.length > 2) this.compact();
    const attr = this.mesh!.instanceMatrix;
    let changed = 0;
    for (let i = 0; i < this.edits.length; i += 2) {
      const start = this.edits[i],
        end = this.edits[i + 1];
      attr.array.set(this.shadow!.subarray(start, end), start);
      attr.addUpdateRange(start, end - start);
      changed += end - start;
    }
    attr.needsUpdate = true;
    return changed / 16;
  }

  private middle = -1;
  layout?: DisjointSlots;

  prepare(camera?: PerspectiveCamera, projection?: Matrix4, renderer?: WebGLRenderer) {
    const n = this.sources.length;
    let mesh = this.mesh;
    let fresh = false;
    if (!mesh || mesh.instanceMatrix.count < n) {
      mesh?.dispose();
      const { geometry, material } = this.sources[0];
      mesh = this.mesh = new InstancedMesh(geometry, material, 2 ** Math.ceil(Math.log2(n)));
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      // Per-source clipping has already run. A cached aggregate sphere
      // would be wrong after motion, partial updates or compaction.
      mesh.frustumCulled = false;
      this.shadow = undefined;
      this.changed = undefined;
      fresh = true;
    }
    // A changed middle source is a cheap hint that a list edit shifted a
    // substantial suffix. No map or spatial test for ordinary animation.
    const middle = this.sources[n >> 1].id;
    if (
      !fresh &&
      n >= 32 &&
      n === mesh.count &&
      camera &&
      projection &&
      renderer &&
      (this.layout || this.middle !== middle)
    ) {
      const layout = this.layout ?? new DisjointSlots(mesh);
      this.layout = layout.match(this.sources, mesh, camera, projection, renderer) ? layout : undefined;
    } else this.layout = undefined;
    this.middle = middle;
    const order = this.layout?.order;
    const attr = mesh.instanceMatrix;
    const data = attr.array;
    let changed = 0,
      start = -1,
      end = 0;
    // A verified layout has already compared the packed matrices and
    // marked unchanged slots. Unordered draws still compare in place.
    for (let i = 0; i < n; i++) {
      const source = order ? order[i] : i;
      if (source < 0) continue;
      const matrix = this.sources[source].matrixWorld.elements;
      const offset = i * 16;
      let dirty = fresh || !!order || i >= mesh.count;
      for (let j = 0; !dirty && j < 16; j++) dirty = data[offset + j] !== Math.fround(matrix[j]);
      if (dirty) {
        for (let j = 0; j < 16; j++) data[offset + j] = matrix[j];
        changed++;
        if (start !== -1 && offset !== end) {
          attr.addUpdateRange(start, end - start);
          start = -1;
        }
        if (start === -1) start = offset;
        end = offset + 16;
      }
    }
    mesh.count = n;
    if (changed && !fresh) {
      attr.addUpdateRange(start, end - start);
      attr.needsUpdate = true;
    }
    return changed;
  }
}

// This is an index of a successful traversal, not ownership of an object.
// Detached nodes must never be retained by the lookup table.
interface Slot {
  virtual?: DeferredMesh;
  node: Object3D;
  parent: number;
  index: number;
  children: number;
  batch?: Batch;
  geometry?: BufferGeometry;
  instance: number;
  direct?: Material;
  leaf?: Slot;
  candidate?: Batch;
  sphere?: Sphere;
  cull?: boolean;
}

function sameOrder(expected: Group[], groups: Group[]) {
  if (expected.length !== groups.length) return false;
  for (let i = 0; i < groups.length; i++) if (expected[i] !== groups[i]) return false;
  return true;
}

function plainGroup(node: Object3D) {
  const kind: Function = node.constructor;
  return (
    (kind === Group || kind === InstanceGroup) &&
    node.visible &&
    !node.renderOrder &&
    node.updateMatrix === nativeUpdateMatrix &&
    node.updateMatrixWorld === nativeUpdateMatrixWorld &&
    node.updateWorldMatrix === nativeUpdateWorldMatrix
  );
}

// A rejected root scan must not execute an overridden matrix method twice.
// Leave those objects to the regular collector before invoking user code.
function nativeMatrices(node: Object3D) {
  return (
    node.matrix.compose === nativeCompose &&
    node.matrix.identity === nativeIdentity &&
    node.matrix.set === nativeSet &&
    node.matrixWorld.multiplyMatrices === nativeMultiply &&
    node.matrixWorld.copy === nativeCopy
  );
}

// Key by actual assets. A changed material or geometry identity requires
// regrouping, even when the new asset currently has the same parameters.
export class Batches {
  stats: DrawStats = {
    calls: 0,
    triangles: 0,
    instances: 0,
    batches: 0,
    updatedInstances: 0,
    incremental: false,
    visitedNodes: 0,
    directInstances: 0,
    compiledInstances: 0,
    fusedInstances: 0,
  };
  private readonly buckets = new Map<BufferGeometry, Map<Material, Batch>>();
  private readonly frustum = new Frustum();
  private readonly projection = new Matrix4();
  private readonly previous = new Matrix4();
  private readonly rootWorld = new Matrix4();
  private readonly scratch = new Matrix4();
  // Reuse a world-space proof across a run of camera or object updates.
  // Any sphere whose *current* center is inside this box also intersects
  // the view when all six planes contain the entire box.
  private readonly centers = new Box3();
  private readonly point = new Vector3();
  private covered = false;
  private clipped = false;

  private coversCenters() {
    const { min, max } = this.centers;
    if (this.centers.isEmpty()) return false;
    for (const plane of this.frustum.planes) {
      const n = plane.normal;
      this.point.set(n.x >= 0 ? min.x : max.x, n.y >= 0 ? min.y : max.y, n.z >= 0 ? min.z : max.z);
      if (!(plane.distanceToPoint(this.point) >= 0)) return false;
    }
    return true;
  }

  private contains(mesh: Mesh) {
    const sphere = mesh.geometry.boundingSphere;
    if (this.covered && sphere && sphere.radius >= 0 && !('boundingSphere' in mesh)) {
      // Project the actual sphere center directly into the box test. Keep
      // Three's operation order and perspective divide for manual matrices.
      const { x, y, z } = sphere.center;
      const e = mesh.matrixWorld.elements;
      const { min, max } = this.centers;
      const w = 1 / (e[3] * x + e[7] * y + e[11] * z + e[15]);
      const a = (e[0] * x + e[4] * y + e[8] * z + e[12]) * w;
      const b = (e[1] * x + e[5] * y + e[9] * z + e[13]) * w;
      const c = (e[2] * x + e[6] * y + e[10] * z + e[14]) * w;
      if (a >= min.x && a <= max.x && b >= min.y && b <= max.y && c >= min.z && c <= max.z) return true;
    }
    return mesh.intersectsFrustum(this.frustum);
  }
  private readonly list: Object3D[] = [];
  private readonly materials = new Map<Material, boolean>();
  private readonly bounds = new Map<BufferGeometry, Sphere | null>();
  // A subtree forms a contiguous run in preorder. Only its entry point
  // needs an offset. The plan is rebuilt on topology changes.
  private readonly plan: Slot[] = [];
  private readonly edits: Batch[] = [];

  // The run targets the retained draw list. Repacking or rebuilding the
  // list invalidates it along with all saved parent and child indices.
  private run?: {
    groups: Group[];
    routes: Int32Array;
    outputs: Elements[];
    batch: Batch;
    start: number;
  };
  private transforms?: CameraTransforms;
  private readonly cameraMeshes: Slot[] = [];
  private stationary = false;
  private repacked = false;
  private reusable = false;
  private identityRoot = false;
  private mask = 0;
  private coordinates?: PerspectiveCamera['coordinateSystem'];
  private reversedDepth?: boolean;
  private rootCount = 0;
  private visited = 0;
  private virtualCount = 0;
  private readonly sphere = new Sphere();
  private compiled = 0;
  private fused = 0;
  private addressed = 0;

  private supported(material: Material) {
    let eligible = this.materials.get(material);
    if (eligible === undefined) this.materials.set(material, (eligible = !materialBarrier(material)));
    return eligible;
  }

  private remember(node: Object3D, index: number, parent: number, virtual?: DeferredMesh) {
    const offset = this.visited++;
    let slot = this.plan[offset];
    if (!slot) {
      if (location in node) (node as IndexedGroup)[location] = offset;
      slot = this.plan[offset] = {
        node,
        index,
        parent,
        children: virtual ? 0 : node.children.length,
        batch: undefined,
        geometry: undefined,
        instance: 0,
        leaf: undefined,
      };
    } else {
      if (slot.node !== node) {
        if (location in node) (node as IndexedGroup)[location] = offset;
        slot.node = node;
      }
      slot.parent = parent;
      slot.index = index;
      slot.children = virtual ? 0 : node.children.length;
      slot.batch = slot.leaf = undefined;
      if (slot.candidate) slot.candidate = undefined;
      if (slot.direct) slot.direct = undefined;
      slot.geometry = undefined;
    }
    slot.virtual = virtual;
    return offset;
  }

  // Deferred identity children consume the owning Group's matrix and a
  // single traversal slot. Native meshes and virtual sources share the same
  // geometry/material buckets, culling, draw order and upload transaction.
  private nativeMeshMethods() {
    return (
      Mesh.prototype.onBeforeRender === meshOnBeforeRender &&
      Mesh.prototype.onAfterRender === meshOnAfterRender &&
      Mesh.prototype.updateMatrixWorld === nativeUpdateMatrixWorld &&
      Mesh.prototype.updateMatrix === nativeUpdateMatrix &&
      Mesh.prototype.intersectsFrustum === meshIntersectsFrustum
    );
  }

  private admit(entry: DeferredMesh, slot: Slot, camera: PerspectiveCamera) {
    const { geometry, material, matrixWorld } = entry;
    if (
      !this.supported(material) ||
      !regular(matrixWorld) ||
      Object.keys(geometry.morphAttributes).length ||
      'isInstancedBufferGeometry' in geometry ||
      !this.nativeMeshMethods()
    )
      return false;
    this.virtualCount++;
    slot.geometry = geometry;
    if (!this.bounds.has(geometry)) this.bounds.set(geometry, null);
    if (!geometry.boundingSphere) geometry.computeBoundingSphere();
    if (!(camera.layers.mask & 1) || !this.inFrustum(entry)) {
      this.clipped = true;
      return true;
    }
    let byMaterial = this.buckets.get(geometry);
    if (!byMaterial) this.buckets.set(geometry, (byMaterial = new Map()));
    let batch = byMaterial.get(material);
    if (!batch) byMaterial.set(material, (batch = new Batch()));
    if (!this.clipped)
      this.centers.expandByPoint(this.point.copy(geometry.boundingSphere!.center).applyMatrix4(matrixWorld));
    slot.batch = batch;
    slot.instance = batch.sources.length;
    batch.sources.push(entry);
    return true;
  }

  private inFrustum(entry: DeferredMesh) {
    return this.frustum.intersectsSphere(
      this.sphere.copy(entry.geometry.boundingSphere!).applyMatrix4(entry.matrixWorld)
    );
  }

  private updateVirtual(node: Object3D, slot: Slot, camera: PerspectiveCamera, force: boolean) {
    const entry = slot.virtual!;
    if (deferred(node) !== entry || !plainGroup(node)) return false;
    node.updateWorldMatrix(false, false, force);
    if (deferred(node) !== entry || !regular(node.matrixWorld)) return false;
    const visible = !!(camera.layers.mask & 1) && this.inFrustum(entry);
    if (!visible) return !slot.batch;
    const batch = slot.batch;
    if (!batch?.mesh || batch.sources[slot.instance] !== entry) return false;
    const first = !batch.edits.length;
    if (batch.stageSparse(slot.instance, node.matrixWorld) && first) this.edits.push(batch);
    return true;
  }

  private collect(node: Object3D, index: number, camera: PerspectiveCamera, force: boolean, parent: number) {
    const entry = deferred(node);
    const offset = this.remember(node, index, parent, entry);
    if (plainGroup(node)) {
      const changed = node.updateWorldMatrix(false, false, force);
      if (entry) {
        const slot = this.plan[offset];
        if (entry === deferred(node) && this.admit(entry, slot, camera)) return;
        materialize(entry.group);
        slot.virtual = undefined;
        slot.children = node.children.length;
      }
      const children = node.children;
      for (let i = 0; i < children.length; i++) this.collect(children[i], i, camera, changed, offset);
      return;
    }
    // A plain terminal mesh has no children to recurse into. Respect
    // overridden methods, including instrumentation on individual meshes.
    if (
      (node.constructor as Function) === Mesh &&
      !node.children.length &&
      node.updateMatrixWorld === nativeUpdateMatrixWorld &&
      node.updateMatrix === nativeUpdateMatrix
    )
      updateLeaf(node as Mesh, force);
    else node.updateMatrixWorld(force);
    if (node.visible && node.constructor === Mesh) {
      const mesh = node as Mesh;
      const material = mesh.material;
      const slot = this.plan[offset];
      slot.geometry = mesh.geometry;
      // A shared bounding sphere can change visibility outside the dirty
      // subtree. Capture one snapshot per asset after culling has run.
      if (!this.bounds.has(mesh.geometry)) this.bounds.set(mesh.geometry, null);
      if (mesh.updateMatrixWorld !== nativeUpdateMatrixWorld || mesh.updateMatrix !== nativeUpdateMatrix)
        this.reusable = false;
      if (
        !mesh.children.length &&
        !mesh.castShadow &&
        mesh.intersectsFrustum === meshIntersectsFrustum &&
        (!mesh.layers.test(camera.layers) || (mesh.frustumCulled && !mesh.intersectsFrustum(this.frustum)))
      ) {
        this.clipped = true;
        return;
      }
      if (
        !Array.isArray(material) &&
        material.transparent &&
        !materialBarrier(material, true) &&
        ordinary(mesh)
      ) {
        // Three still receives the original meshes, including their current
        // matrixWorld values. It alone sorts and draws transparent surfaces.
        slot.direct = material;
        this.materials.set(material, false);
        this.list.push(mesh);
        return;
      }
      if (!Array.isArray(material) && this.supported(material) && compatible(mesh)) {
        const geometry = mesh.geometry;
        let byMaterial = this.buckets.get(geometry);
        if (!byMaterial) this.buckets.set(geometry, (byMaterial = new Map()));
        let batch = byMaterial.get(material);
        if (!batch) byMaterial.set(material, (batch = new Batch()));
        if (!this.clipped && geometry.boundingSphere)
          this.centers.expandByPoint(
            this.point.copy(geometry.boundingSphere.center).applyMatrix4(mesh.matrixWorld)
          );
        slot.batch = batch;
        slot.instance = batch.sources.length;
        // An address belongs to this draw plan, never to the component.
        // Keep the slot itself so camera compaction can change its index.
        if (parent >= 0 && this.plan[parent].children === 1) this.plan[parent].leaf = slot;
        batch.sources.push(mesh);
        return;
      }
    }
    // Unknown callbacks, hidden branches, lights and ordered subtrees may
    // have renderer-side effects. Always traverse those scenes normally.
    this.reusable = false;
    if (node.visible) this.list.push(node);
  }

  // Only stage candidate slots. If any later check fails, no buffer has
  // been changed and the normal traversal can safely rebuild every batch.
  private patch(
    node: Object3D,
    offset: number,
    camera: PerspectiveCamera,
    force: boolean,
    parent?: Object3D
  ): number {
    this.visited++;
    const slot = this.plan[offset++];
    if (!slot || slot.node !== node) return -1;
    if (slot.virtual) {
      if (parent && (node.parent !== parent || !nativeMatrices(node))) return -1;
      return this.updateVirtual(node, slot, camera, force) ? offset : -1;
    }
    if (slot.children !== node.children.length) return -1;
    if (parent && (node.parent !== parent || !nativeMatrices(node))) return -1;
    if (plainGroup(node)) {
      const changed = node.updateWorldMatrix(false, false, force);
      const children = node.children;
      if (children.length === 1) {
        const child = this.plan[offset];
        if (child?.batch && !child.virtual && child.node === children[0]) {
          this.visited++;
          if (parent && (child.node.parent !== node || !nativeMatrices(child.node))) return -1;
          return this.leaf(child.node, child, camera, changed) ? offset + 1 : -1;
        }
      }
      for (let i = 0; i < children.length; i++) {
        offset = this.patch(children[i], offset, camera, changed, parent && node);
        if (offset < 0) return -1;
      }
      return offset;
    }
    return this.leaf(node, slot, camera, force) ? offset : -1;
  }

  private leaf(node: Object3D, slot: Slot, camera: PerspectiveCamera, force: boolean) {
    if (!node.visible || node.children.length || node.constructor !== Mesh) return false;
    const mesh = node as Mesh;
    if (mesh.updateMatrixWorld !== nativeUpdateMatrixWorld || mesh.updateMatrix !== nativeUpdateMatrix)
      return false;
    updateLeaf(mesh, force);
    const batch = slot.batch;
    const material = slot.direct ?? batch?.mesh?.material;
    if (!ordinary(mesh)) return false;
    let dirty = D.None;
    if (slot.geometry !== mesh.geometry) dirty |= meshImpact.geometry;
    if (material && material !== mesh.material) dirty |= meshImpact.material;
    if (dirty) return false;
    if (!slot.direct && !regular(mesh.matrixWorld)) return false;
    if (!mesh.layers.test(camera.layers)) dirty |= objectImpact.layers;
    else if (
      mesh.frustumCulled &&
      !(slot.direct ? mesh.intersectsFrustum(this.frustum) : this.contains(mesh))
    )
      dirty |= objectImpact.frustumCulled;
    if (dirty & D.Visibility) return !batch && !slot.direct;
    if (slot.direct) return true;
    if (!batch?.mesh || batch.mesh.geometry !== mesh.geometry) return false;
    const first = !batch.edits.length;
    if (batch.stageSparse(slot.instance, mesh.matrixWorld) && first) this.edits.push(batch);
    return true;
  }

  private stableParent(offset: number, scene: Scene): boolean {
    if (offset < 0) return true;
    const slot = this.plan[offset],
      parent = slot.node;
    const owner = slot.parent < 0 ? scene : this.plan[slot.parent].node;
    if (
      !plainGroup(parent) ||
      parent.parent !== owner ||
      owner.children[slot.index] !== parent ||
      slot.children !== parent.children.length ||
      !this.stableParent(slot.parent, scene)
    )
      return false;
    // With no scene transform, a direct parent's freshly composed local
    // matrix is also its expected world matrix. Compare the live matrices
    // before touching the old world value, avoiding a copy and a 4x4 product
    // per stationary parent. Preserve externally controlled matrix methods.
    if (
      owner === scene &&
      this.identityRoot &&
      parent.matrixAutoUpdate &&
      parent.matrixWorldAutoUpdate === true &&
      parent.matrix.compose === nativeCompose &&
      parent.matrixWorld.multiplyMatrices === nativeMultiply &&
      parent.matrixWorld.equals === nativeEquals &&
      parent.matrix.elements !== parent.matrixWorld.elements
    ) {
      parent.updateMatrix();
      if (parent.matrixWorld.equals(parent.matrix)) {
        parent.matrixWorldNeedsUpdate = false;
        return true;
      }
    }
    this.scratch.copy(parent.matrixWorld);
    parent.updateWorldMatrix(false, false);
    return this.scratch.equals(parent.matrixWorld);
  }

  // Build the visibility index lazily, after a successful camera pass. It is
  // safe only for ordinary opaque draws with standard, stable world bounds.
  private snapshotCamera(scene: Scene, camera: PerspectiveCamera) {
    if (this.virtualCount) return false;
    const snapshot = (this.transforms ??= new CameraTransforms());
    this.cameraMeshes.length = 0;
    snapshot.begin(scene.matrixWorld, this.plan.length);
    this.centers.makeEmpty();
    for (let i = 0; i < this.plan.length; i++) {
      const slot = this.plan[i],
        node = slot.node;
      if (!node.matrixWorldAutoUpdate || !node.matrixAutoUpdate) return false;
      if (!slot.geometry) continue;
      if (slot.direct) return false;
      snapshot.save(node, this.cameraMeshes.length);
      this.cameraMeshes.push(slot);
      const mesh = node as Mesh;
      const batch = slot.batch ?? this.buckets.get(mesh.geometry)?.get(mesh.material as Material);
      if (!batch?.mesh || !mesh.layers.test(camera.layers) || 'boundingSphere' in mesh || !compatible(mesh))
        return false;
      slot.candidate = batch;
      slot.cull = mesh.frustumCulled;
      if (!mesh.frustumCulled) continue;
      const bound = mesh.geometry.boundingSphere;
      if (!bound || !(bound.radius >= 0)) return false;
      if (this.clipped) {
        const sphere = (slot.sphere ??= new Sphere()).copy(bound).applyMatrix4(mesh.matrixWorld);
        this.centers.expandByPoint(sphere.center);
      } else {
        this.centers.expandByPoint(this.point.copy(bound.center).applyMatrix4(mesh.matrixWorld));
      }
    }
    return true;
  }

  // Preserve direct Three edits, including writes through retained aliases.
  // No instance buffer or slot changes until every guard has succeeded.
  private stableCamera(scene: Scene, camera: PerspectiveCamera) {
    const snap = this.transforms!;
    if (!snap.matches(scene.matrixWorld)) return false;
    // Work in source order. A parent matrix is still hot when a leaf
    // consumes it, and a failed validation has no staged instance writes.
    const plan = this.plan;
    let index = 0;
    for (let i = 0; i < plan.length; i++) {
      const slot = plan[i],
        node = slot.node;
      const parent = slot.parent < 0 ? scene : plan[slot.parent].node;
      if (
        node.parent !== parent ||
        parent.children[slot.index] !== node ||
        slot.children !== node.children.length ||
        !node.matrixAutoUpdate ||
        !node.matrixWorldAutoUpdate
      )
        return false;
      if (!slot.geometry) {
        if (!plainGroup(node)) return false;
        node.updateWorldMatrix(false, false);
      } else {
        const mesh = node as Mesh;
        if (
          !mesh.visible ||
          mesh.constructor !== Mesh ||
          mesh.geometry !== slot.geometry ||
          mesh.material !== slot.candidate!.mesh!.material ||
          mesh.frustumCulled !== slot.cull ||
          !mesh.layers.test(camera.layers) ||
          'boundingSphere' in mesh ||
          mesh.updateMatrixWorld !== nativeUpdateMatrixWorld ||
          mesh.updateMatrix !== nativeUpdateMatrix ||
          !ordinary(mesh)
        )
          return false;
        updateLeaf(mesh, true);
        if (!snap.same(mesh, index++)) return false;
      }
    }
    this.visited = this.plan.length;
    if (!this.clipped) return this.covered;
    // Repack only visible instances in the original source order. A bucket
    // becoming a singleton changes draw semantics, so let collect handle it.
    for (const group of this.buckets.values()) for (const batch of group.values()) batch.sources.length = 0;
    let clipped = false;
    for (const slot of this.cameraMeshes) {
      if (slot.cull && !this.frustum.intersectsSphere(slot.sphere!)) {
        slot.batch = undefined;
        clipped = true;
      } else {
        const batch = (slot.batch = slot.candidate!);
        slot.instance = batch.sources.length;
        batch.sources.push(slot.node as Mesh);
      }
    }
    for (const group of this.buckets.values())
      for (const batch of group.values()) {
        if (batch.sources.length < 2 || batch.sources.length > batch.mesh!.instanceMatrix.count) return false;
      }
    this.clipped = clipped;
    this.repacked = true;
    return true;
  }

  // Detect a contiguous range of instances owned by independent, one-mesh
  // groups. The range can cross any number of different component parents.
  private compileRun(groups: Group[]) {
    const firstOffset = (groups[0] as IndexedGroup)[location];
    const first = this.plan[firstOffset]?.virtual ? this.plan[firstOffset] : this.plan[firstOffset + 1];
    const batch = first?.batch;
    if (!batch?.mesh || first.instance + groups.length > batch.sources.length) return;
    const start = first.instance;
    const lastOffset = (groups[groups.length - 1] as IndexedGroup)[location];
    const last = this.plan[lastOffset]?.virtual ? this.plan[lastOffset] : this.plan[lastOffset + 1];
    if (last?.batch !== batch || last.instance !== start + groups.length - 1) return;
    const routes = new Int32Array(2 * groups.length);
    const outputs = new Array<Elements>(routes.length);
    for (let i = 0; i < groups.length; i++) {
      const offset = (groups[i] as IndexedGroup)[location];
      const slot = this.plan[offset],
        child = slot?.virtual ? slot : this.plan[offset + 1];
      if (
        slot?.node !== groups[i] ||
        (!slot.virtual && (slot.children !== 1 || child?.virtual || child?.parent !== offset)) ||
        child?.batch !== batch ||
        child.instance !== start + i
      )
        return;
      routes[2 * i] = slot.parent;
      routes[2 * i + 1] = slot.index;
      outputs[2 * i] = groups[i].matrixWorld.elements;
      outputs[2 * i + 1] = child.node.matrixWorld.elements;
    }
    return { groups: groups.slice(), routes, outputs, batch, start };
  }

  // Run only after all user code and hooks have completed. Keep public
  // Three objects live. Even a write to the last source can disqualify
  // the whole run, so stage until every guard has succeeded.
  private executeRun(groups: Group[], scene: Scene, camera: PerspectiveCamera) {
    const { routes, outputs, batch, start } = this.run!;
    // Only direct scene children may use the identity program. An
    // intervening custom transform can mutate the root before the next pair.
    let unit = this.identityRoot && exactIdentity(scene.matrixWorld);
    // Dense slots are strictly increasing by construction. Emit one edit
    // per dirty span rather than extending an array entry per instance and
    // rebuilding the same spans with a bitset at commit time.
    let first = -1;
    let fused = 0;
    const target = batch.mesh!;
    let parent: Object3D = scene;
    let previous = -1;
    for (let i = 0; i < groups.length; i++) {
      const node = groups[i],
        owner = routes[2 * i];
      if (owner !== previous) {
        if (!this.stableParent(owner, scene)) return false;
        parent = owner < 0 ? scene : this.plan[owner].node;
        previous = owner;
      }
      const mesh = batch.sources[start + i];
      if (node.parent !== parent || parent.children[routes[2 * i + 1]] !== node) return false;
      if (mesh instanceof DeferredMesh) {
        if (deferred(node) !== mesh || !plainGroup(node) || !(camera.layers.mask & 1)) return false;
        node.updateWorldMatrix(false, false, true);
        if (!regular(node.matrixWorld) || !this.inFrustum(mesh)) return false;
        this.visited++;
        if (batch.stage(start + i, node.matrixWorld)) {
          if (first < 0) first = start + i;
        } else if (first >= 0) {
          batch.edits.push(first * 16, (start + i) * 16);
          first = -1;
        }
        continue;
      }
      if (
        node.children.length !== 1 ||
        node.children[0] !== mesh ||
        mesh.parent !== node ||
        !plainGroup(node) ||
        !mesh.visible ||
        mesh.constructor !== Mesh ||
        mesh.geometry !== target.geometry ||
        mesh.material !== target.material ||
        mesh.updateMatrixWorld !== nativeUpdateMatrixWorld ||
        mesh.updateMatrix !== nativeUpdateMatrix ||
        !ordinary(mesh) ||
        !mesh.layers.test(camera.layers)
      )
        return false;
      this.visited += 2;
      if (owner >= 0) unit = false;
      if (updatePair(node, parent, mesh, outputs, 2 * i, unit)) fused++;
      else unit = false;
      // Bounds need not be centered at the local origin. Transform the
      // actual sphere center and use the same frustum proof as sparse edits.
      if (!regular(mesh.matrixWorld) || (mesh.frustumCulled && !this.contains(mesh))) return false;
      const changed = batch.stage(start + i, mesh.matrixWorld);
      if (changed) {
        if (first < 0) first = start + i;
      } else if (first >= 0) {
        batch.edits.push(first * 16, (start + i) * 16);
        first = -1;
      }
    }
    if (first >= 0) batch.edits.push(first * 16, (start + groups.length) * 16);
    this.fused = fused;
    return true;
  }

  // Compare to the last usable plan. A live matrix can have been edited
  // through an alias before render() starts, including the scene matrix.
  private frameImpact(scene: Scene, camera: PerspectiveCamera) {
    if (!this.reusable) return D.Full;
    let dirty = D.None;
    if (this.rootCount !== scene.children.length) dirty |= objectImpact.children;
    if (!this.rootWorld.equals(scene.matrixWorld)) dirty |= objectImpact.matrixWorld;
    if (this.mask !== camera.layers.mask) dirty |= cameraImpact.layers;
    if (this.coordinates !== camera.coordinateSystem) dirty |= cameraImpact.coordinateSystem;
    if (this.reversedDepth !== camera.reversedDepth) dirty |= cameraImpact.reversedDepth;
    if (!this.previous.equals(this.projection))
      dirty |= cameraImpact.projectionMatrix | cameraImpact.matrixWorldInverse;
    return dirty;
  }

  private assetImpact(): D {
    if (this.virtualCount && !this.nativeMeshMethods()) return D.Full;
    // The owners of a shared asset may extend outside the updated subtree.
    for (const [material, batched] of this.materials) {
      const dirty = materialBarrier(material, !batched);
      if (dirty) return dirty;
    }
    for (const [geometry, bounds] of this.bounds) {
      if (
        this.virtualCount &&
        (Object.keys(geometry.morphAttributes).length || 'isInstancedBufferGeometry' in geometry)
      )
        return D.Full;
      const current = geometry.boundingSphere;
      if (bounds ? !current || !bounds.equals(current) : !!current) return geometryImpact.boundingSphere;
    }
    return D.None;
  }

  private retain(
    changes: Group[] | undefined,
    scene: Scene,
    camera: PerspectiveCamera,
    force: boolean,
    dirty: D
  ) {
    // A manual root can leave force=false. Speculatively visiting a group
    // would then consume matrixWorldNeedsUpdate before a later rejection,
    // so a fallback traversal could miss its manual descendants.
    if (!force) return false;
    if (changes?.length === 0 || dirty & (D.Structure | D.Visibility) || (changes && dirty & D.Camera))
      return false;
    if (this.assetImpact()) return false;
    if (!changes) {
      if (dirty & D.Camera) {
        this.previous.copy(this.projection);
        this.frustum.setFromProjectionMatrix(this.projection, camera.coordinateSystem, camera.reversedDepth);
        this.covered = this.coversCenters();
        if (this.stationary && (this.covered || this.clipped) && this.stableCamera(scene, camera))
          return true;
        this.stationary = false;
        if (this.clipped || !this.covered || this.visited) return false;
      }
      // Even a root invalidate with a stationary camera can reuse the list:
      // traverse every real object, keeping shared asset identities, slot
      // addresses and unchanged GPU ranges. Never infer a no-op from camera
      // equality. External writes and raw parent moves must still be seen.
      let offset = 0;
      for (const node of scene.children) {
        offset = this.patch(node, offset, camera, force, scene);
        if (offset < 0) return false;
      }
      return offset === this.plan.length;
    }
    this.identityRoot =
      changes.length >= minRun && identity.equals === nativeEquals && identity.equals(scene.matrixWorld);
    if (changes.length >= minRun) {
      // Compile against the existing draw list, before the first dense
      // update. The live checks below still run after all callbacks.
      let run = this.run;
      if (run && !sameOrder(run.groups, changes)) run = undefined;
      if (!run) {
        run = this.compileRun(changes);
        if (run) this.run = run;
      }
      if (run) {
        if (this.executeRun(changes, scene, camera)) {
          this.compiled = changes.length;
          if (run.batch.edits.length) this.edits.push(run.batch);
          return true;
        }
        run.batch.edits.length = 0;
        return false;
      }
    }
    let previous = -1;
    for (const node of changes) {
      const offset = (node as IndexedGroup)[location];
      const slot = this.plan[offset];
      if (!slot || slot.node !== node) return false;
      const parent = slot.parent < 0 ? scene : this.plan[slot.parent].node;
      if (
        node.parent !== parent ||
        parent.children[slot.index] !== node ||
        (slot.parent !== previous && !this.stableParent(slot.parent, scene))
      )
        return false;
      previous = slot.parent;
      // Sparse, permuted or mixed-material lists can still address an
      // existing instance directly. The plan stores source order, even
      // when different materials interleave in the component tree.
      if (slot.virtual) {
        if (!this.updateVirtual(node, slot, camera, true)) return false;
        this.visited++;
        this.addressed++;
        continue;
      }
      const child = slot.leaf;
      if (child?.batch?.mesh) {
        if (
          !plainGroup(node) ||
          node.children.length !== 1 ||
          node.children[0] !== child.node ||
          child.node.parent !== node
        )
          return false;
        node.updateWorldMatrix(false, false, true);
        this.visited += 2;
        if (!this.leaf(child.node, child, camera, true)) return false;
        this.addressed++;
      } else if (this.patch(node, offset, camera, true) < 0) return false;
    }
    return true;
  }

  render(
    renderer: WebGLRenderer,
    scene: Scene,
    camera: PerspectiveCamera,
    enabled: boolean,
    changes?: Group[] & {
      programInstances?: number;
      transformInstances?: number;
      packedInstances?: number;
      loopInstances?: number;
      cpuInstances?: number;
    }
  ) {
    let batches = 0,
      instances = 0,
      updatedInstances = 0,
      incremental = false;
    this.visited = this.compiled = this.addressed = 0;
    if (
      !enabled ||
      scene.overrideMaterial ||
      camera.parent ||
      scene.updateMatrixWorld !== nativeUpdateMatrixWorld ||
      scene.updateWorldMatrix !== nativeUpdateWorldMatrix ||
      scene.onBeforeRender !== sceneOnBeforeRender ||
      scene.onAfterRender !== sceneOnAfterRender ||
      !scene.matrixWorldAutoUpdate
    ) {
      this.dispose();
      renderer.render(scene, camera);
    } else {
      const children = scene.children;
      try {
        const force = scene.updateWorldMatrix(false, false);
        if (camera.matrixWorldAutoUpdate) camera.updateMatrixWorld();
        this.projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
        this.repacked = false;
        const dirty = this.frameImpact(scene, camera);
        const moving = !changes && this.reusable && !!(dirty & D.Camera);
        if (!moving) this.stationary = false;
        incremental = this.retain(changes, scene, camera, force, dirty);
        if (incremental) {
          batches = this.stats.batches;
          if (this.repacked) {
            this.run = undefined;
            for (const group of this.buckets.values())
              for (const batch of group.values()) {
                updatedInstances += batch.prepare();
                instances += batch.sources.length;
              }
          } else instances = this.stats.instances;
          for (const batch of this.edits) updatedInstances += batch.commit(this.compiled > 0);
        } else {
          this.stationary = false;
          this.compiled = this.addressed = 0;
          this.run = undefined;
          this.cameraMeshes.length = 0;
          const attempted = this.visited;
          this.visited = this.virtualCount = 0;
          this.reusable = true;
          this.previous.copy(this.projection);
          this.rootWorld.copy(scene.matrixWorld);
          this.mask = camera.layers.mask;
          this.coordinates = camera.coordinateSystem;
          this.reversedDepth = camera.reversedDepth;
          this.rootCount = children.length;
          this.list.length = 0;
          this.clipped = false;
          this.centers.makeEmpty();
          this.materials.clear();
          this.bounds.clear();
          for (const group of this.buckets.values())
            for (const batch of group.values()) batch.sources.length = 0;
          this.frustum.setFromProjectionMatrix(
            this.projection,
            camera.coordinateSystem,
            camera.reversedDepth
          );
          for (let i = 0; i < children.length; i++) this.collect(children[i], i, camera, force, -1);
          for (const geometry of this.bounds.keys())
            this.bounds.set(geometry, geometry.boundingSphere?.clone() ?? null);
          this.covered = !this.clipped && this.coversCenters();
          this.plan.length = this.visited;
          this.visited += attempted;
          const allowLayout =
            this.reusable && !this.clipped && !renderer.xr?.isPresenting && !('isArrayCamera' in camera);
          for (const [geometry, byMaterial] of this.buckets) {
            for (const [material, batch] of byMaterial) {
              const n = batch.sources.length;
              if (n < 2) {
                if (n) {
                  const source = batch.sources[0];
                  if (source instanceof DeferredMesh) {
                    this.list.push(materialize(source.group)!);
                    this.virtualCount--;
                    this.reusable = false;
                  } else this.list.push(source);
                }
                batch.mesh?.dispose();
                batch.mesh = undefined;
                byMaterial.delete(material);
                continue;
              }
              updatedInstances += batch.prepare(allowLayout ? camera : undefined, this.projection, renderer);
              // Slot.instance still describes traversal order. A reordered
              // layout must revalidate its spatial proof before every draw.
              if (batch.layout) this.reusable = false;
              batch.mesh!.layers.mask = camera.layers.mask;
              batches++;
              instances += n;
              this.list.push(batch.mesh!);
            }
            if (!byMaterial.size) this.buckets.delete(geometry);
          }
        }
        if (moving && !this.stationary && this.reusable && (!incremental || !updatedInstances))
          this.stationary = this.snapshotCamera(scene, camera);
        // Draw without reparenting the source meshes or firing scene events.
        scene.children = this.list;
        scene.matrixWorldAutoUpdate = false;
        renderer.render(scene, camera);
      } catch (error) {
        if (this.run) this.run.batch.edits.length = 0;
        this.run = undefined;
        this.reusable = false;
        throw error;
      } finally {
        scene.children = children;
        scene.matrixWorldAutoUpdate = true;
        for (const batch of this.edits) batch.edits.length = 0;
        this.edits.length = 0;
      }
    }
    const { calls, triangles } = renderer.info.render;
    this.stats = {
      calls,
      triangles,
      instances,
      batches,
      updatedInstances,
      incremental,
      visitedNodes: this.visited,
      directInstances: this.addressed + this.compiled,
      compiledInstances: this.compiled,
      fusedInstances: this.compiled ? this.fused : 0,
      programInstances: changes?.programInstances ?? 0,
      transformInstances: changes?.transformInstances ?? 0,
      packedInstances: changes?.packedInstances ?? 0,
      loopInstances: changes?.loopInstances ?? 0,
      cpuInstances: changes?.cpuInstances ?? 0,
      virtualInstances: this.virtualCount,
    };
  }

  dispose() {
    this.virtualCount = 0;
    this.cameraMeshes.length = 0;
    this.transforms = undefined;
    this.run = undefined;
    this.stationary = false;
    this.reusable = false;
    this.plan.length = 0;
    this.bounds.clear();
    this.list.length = 0;
    this.materials.clear();
    for (const group of this.buckets.values()) for (const batch of group.values()) batch.mesh?.dispose();
    this.buckets.clear();
  }
}
