import {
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
  WebGLRenderer,
} from 'three';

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
}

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

function compatibleMaterial(material: Material) {
  return (
    material.visible &&
    supported.has(material.constructor) &&
    !material.transparent &&
    material.opacity === 1 &&
    !material.alphaHash &&
    !material.alphaTest &&
    material.blending === NormalBlending &&
    material.depthWrite &&
    material.depthTest &&
    material.depthFunc === LessEqualDepth &&
    material.colorWrite &&
    !material.stencilWrite &&
    !material.polygonOffset &&
    !material.clippingPlanes &&
    material.onBeforeCompile === Material.prototype.onBeforeCompile &&
    material.onBeforeRender === Material.prototype.onBeforeRender &&
    material.customProgramCacheKey === Material.prototype.customProgramCacheKey
  );
}

function compatible(mesh: Mesh) {
  return (
    !mesh.renderOrder &&
    !mesh.children.length &&
    !mesh.castShadow &&
    !mesh.receiveShadow &&
    !mesh.morphTargetInfluences &&
    !('isInstancedBufferGeometry' in mesh.geometry) &&
    mesh.onBeforeRender === Mesh.prototype.onBeforeRender &&
    mesh.onAfterRender === Mesh.prototype.onAfterRender &&
    mesh.intersectsFrustum === Mesh.prototype.intersectsFrustum &&
    regular(mesh.matrixWorld)
  );
}

// A slot belongs to the renderer, never to the component. Compare the final
// packed float values so a static matrix does not turn dirty every frame.
class Batch {
  readonly sources: Mesh[] = [];
  mesh?: InstancedMesh;

  readonly edits: number[] = [];

  prepare(partial = false) {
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
      fresh = true;
    }
    const attr = mesh.instanceMatrix;
    const data = attr.array;
    let changed = 0,
      start = -1,
      end = 0;
    const length = partial ? this.edits.length : n;
    for (let k = 0; k < length; k++) {
      const i = partial ? this.edits[k] : k;
      const matrix = this.sources[i].matrixWorld.elements;
      const offset = i * 16;
      let dirty = fresh || i >= mesh.count;
      for (let j = 0; !dirty && j < 16; j++) dirty = data[offset + j] !== Math.fround(matrix[j]);
      if (dirty) {
        for (let j = 0; j < 16; j++) data[offset + j] = matrix[j];
        changed++;
        // Independent writes arrive in application order, not necessarily
        // slot order. Only coalesce adjacent increasing spans.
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
  node: Object3D;
  parent: number;
  index: number;
  children: number;
  batch?: Batch;
  instance: number;
}

function plainGroup(node: Object3D) {
  const kind: Function = node.constructor;
  return (
    kind === Group &&
    node.visible &&
    !node.renderOrder &&
    node.updateMatrix === Group.prototype.updateMatrix &&
    node.updateMatrixWorld === Group.prototype.updateMatrixWorld &&
    node.updateWorldMatrix === Group.prototype.updateWorldMatrix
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
  };
  private readonly buckets = new Map<BufferGeometry, Map<Material, Batch>>();
  private readonly frustum = new Frustum();
  private readonly projection = new Matrix4();
  private readonly previous = new Matrix4();
  private readonly scratch = new Matrix4();
  private readonly list: Object3D[] = [];
  private readonly materials = new Map<Material, boolean>();
  private readonly bounds = new Map<BufferGeometry, Sphere | null>();
  // A subtree forms a contiguous run in preorder. Only its entry point
  // needs a lookup. The weak index contains numbers, never parent or GPU refs.
  private readonly offsets = new WeakMap<Object3D, number>();
  private readonly plan: Slot[] = [];
  private readonly edits: Batch[] = [];

  private reusable = false;
  private mask = 0;
  private rootCount = 0;
  private visited = 0;

  private supported(material: Material) {
    let eligible = this.materials.get(material);
    if (eligible === undefined) this.materials.set(material, (eligible = compatibleMaterial(material)));
    return eligible;
  }

  private remember(node: Object3D, index: number, parent: number) {
    const offset = this.visited++;
    let slot = this.plan[offset];
    if (!slot || slot.node !== node) {
      if (node.constructor === Group) this.offsets.set(node, offset);
      slot = this.plan[offset] = {
        node,
        index,
        parent,
        children: node.children.length,
        batch: undefined,
        instance: 0,
      };
    } else {
      slot.parent = parent;
      slot.index = index;
      slot.children = node.children.length;
      slot.batch = undefined;
    }
    return offset;
  }

  private collect(node: Object3D, index: number, camera: PerspectiveCamera, force: boolean, parent: number) {
    const offset = this.remember(node, index, parent);
    if (plainGroup(node)) {
      const changed = node.updateWorldMatrix(false, false, force);
      const children = node.children;
      for (let i = 0; i < children.length; i++) this.collect(children[i], i, camera, changed, offset);
      return;
    }
    node.updateMatrixWorld(force);
    if (node.visible && node.constructor === Mesh) {
      const mesh = node as Mesh;
      const material = mesh.material;
      const slot = this.plan[offset];
      // A shared bounding sphere can change visibility outside the dirty
      // subtree. Capture one snapshot per asset after culling has run.
      if (!this.bounds.has(mesh.geometry)) this.bounds.set(mesh.geometry, null);
      if (
        mesh.updateMatrixWorld !== Mesh.prototype.updateMatrixWorld ||
        mesh.updateMatrix !== Mesh.prototype.updateMatrix
      )
        this.reusable = false;
      if (
        !mesh.children.length &&
        !mesh.castShadow &&
        mesh.intersectsFrustum === Mesh.prototype.intersectsFrustum &&
        (!mesh.layers.test(camera.layers) || (mesh.frustumCulled && !mesh.intersectsFrustum(this.frustum)))
      )
        return;
      if (!Array.isArray(material) && this.supported(material) && compatible(mesh)) {
        const geometry = mesh.geometry;
        let byMaterial = this.buckets.get(geometry);
        if (!byMaterial) this.buckets.set(geometry, (byMaterial = new Map()));
        let batch = byMaterial.get(material);
        if (!batch) byMaterial.set(material, (batch = new Batch()));
        slot.batch = batch;
        slot.instance = batch.sources.length;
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
  private patch(node: Object3D, offset: number, camera: PerspectiveCamera, force: boolean): number {
    this.visited++;
    const slot = this.plan[offset++];
    if (!slot || slot.node !== node || slot.children !== node.children.length) return -1;
    if (plainGroup(node)) {
      const changed = node.updateWorldMatrix(false, false, force);
      const children = node.children;
      for (let i = 0; i < children.length; i++) {
        offset = this.patch(children[i], offset, camera, changed);
        if (offset < 0) return -1;
      }
      return offset;
    }
    if (!node.visible || node.constructor !== Mesh) return -1;
    const mesh = node as Mesh;
    if (
      mesh.updateMatrixWorld !== Mesh.prototype.updateMatrixWorld ||
      mesh.updateMatrix !== Mesh.prototype.updateMatrix
    )
      return -1;
    mesh.updateMatrixWorld(force);
    if (!compatible(mesh)) return -1;
    const visible =
      mesh.layers.test(camera.layers) && (!mesh.frustumCulled || mesh.intersectsFrustum(this.frustum));
    const batch = slot.batch;
    if (!visible) return batch ? -1 : offset;
    if (!batch?.mesh || batch.mesh.geometry !== mesh.geometry || batch.mesh.material !== mesh.material)
      return -1;
    if (!batch.edits.length) this.edits.push(batch);
    batch.edits.push(slot.instance);
    return offset;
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
    this.scratch.copy(parent.matrixWorld);
    parent.updateWorldMatrix(false, false);
    return this.scratch.equals(parent.matrixWorld);
  }

  private retain(changes: Group[], scene: Scene, camera: PerspectiveCamera) {
    if (
      !this.reusable ||
      !changes.length ||
      this.mask !== camera.layers.mask ||
      !this.previous.equals(this.projection) ||
      this.rootCount !== scene.children.length
    )
      return false;
    // Shared materials may change eligibility from a different component.
    for (const material of this.materials.keys()) if (!compatibleMaterial(material)) return false;
    for (const [geometry, bounds] of this.bounds) {
      const current = geometry.boundingSphere;
      if (bounds ? !current || !bounds.equals(current) : !!current) return false;
    }
    let previous = -1;
    for (const node of changes) {
      const offset = this.offsets.get(node);
      if (offset === undefined) return false;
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
      if (this.patch(node, offset, camera, true) < 0) return false;
    }
    return true;
  }

  render(
    renderer: WebGLRenderer,
    scene: Scene,
    camera: PerspectiveCamera,
    enabled: boolean,
    changes?: Group[]
  ) {
    let batches = 0,
      instances = 0,
      updatedInstances = 0,
      incremental = false;
    this.visited = 0;
    if (
      !enabled ||
      scene.overrideMaterial ||
      camera.parent ||
      scene.updateMatrixWorld !== Scene.prototype.updateMatrixWorld ||
      scene.updateWorldMatrix !== Scene.prototype.updateWorldMatrix ||
      scene.onBeforeRender !== Scene.prototype.onBeforeRender ||
      scene.onAfterRender !== Scene.prototype.onAfterRender ||
      !scene.matrixWorldAutoUpdate
    ) {
      this.dispose();
      renderer.render(scene, camera);
    } else {
      const children = scene.children;
      try {
        this.scratch.copy(scene.matrixWorld);
        const force = scene.updateWorldMatrix(false, false);
        if (camera.matrixWorldAutoUpdate) camera.updateMatrixWorld();
        this.projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
        incremental =
          !!changes && this.scratch.equals(scene.matrixWorld) && this.retain(changes, scene, camera);
        if (incremental) {
          batches = this.stats.batches;
          instances = this.stats.instances;
          for (const batch of this.edits) updatedInstances += batch.prepare(true);
        } else {
          const attempted = this.visited;
          this.visited = 0;
          this.reusable = true;
          this.previous.copy(this.projection);
          this.mask = camera.layers.mask;
          this.rootCount = children.length;
          this.list.length = 0;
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
          this.plan.length = this.visited;
          this.visited += attempted;
          for (const [geometry, byMaterial] of this.buckets) {
            for (const [material, batch] of byMaterial) {
              const n = batch.sources.length;
              if (n < 2) {
                if (n) this.list.push(batch.sources[0]);
                batch.mesh?.dispose();
                batch.mesh = undefined;
                byMaterial.delete(material);
                continue;
              }
              updatedInstances += batch.prepare();
              batch.mesh!.layers.mask = camera.layers.mask;
              batches++;
              instances += n;
              this.list.push(batch.mesh!);
            }
            if (!byMaterial.size) this.buckets.delete(geometry);
          }
        }
        // Draw without reparenting the source meshes or firing scene events.
        scene.children = this.list;
        scene.matrixWorldAutoUpdate = false;
        renderer.render(scene, camera);
      } catch (error) {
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
    };
  }

  dispose() {
    this.reusable = false;
    this.plan.length = 0;
    this.bounds.clear();
    this.list.length = 0;
    this.materials.clear();
    for (const group of this.buckets.values()) for (const batch of group.values()) batch.mesh?.dispose();
    this.buckets.clear();
  }
}
