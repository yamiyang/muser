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
  WebGLRenderer,
} from 'three';

export interface DrawStats {
  readonly calls: number;
  readonly triangles: number;
  readonly batches: number;
  readonly instances: number;
  readonly updatedInstances: number;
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

  prepare() {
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
      start = -1;
    for (let i = 0; i < n; i++) {
      const matrix = this.sources[i].matrixWorld.elements;
      const offset = i * 16;
      let dirty = fresh || i >= mesh.count;
      for (let j = 0; !dirty && j < 16; j++) dirty = data[offset + j] !== Math.fround(matrix[j]);
      if (dirty) {
        data.set(matrix, offset);
        changed++;
        if (start === -1) start = offset;
      } else if (start !== -1) {
        attr.addUpdateRange(start, offset - start);
        start = -1;
      }
    }
    mesh.count = n;
    if (changed && !fresh) {
      if (start !== -1) attr.addUpdateRange(start, n * 16 - start);
      attr.needsUpdate = true;
    }
    return changed;
  }
}

// Key by actual assets, not a material name, colour or shader signature.
// Uniforms, texture state and geometry edits then stay live in both paths.
export class Batches {
  stats: DrawStats = { calls: 0, triangles: 0, instances: 0, batches: 0, updatedInstances: 0 };
  private readonly buckets = new Map<BufferGeometry, Map<Material, Batch>>();
  private readonly frustum = new Frustum();
  private readonly projection = new Matrix4();
  private readonly list: Object3D[] = [];

  private readonly materials = new Map<Material, boolean>();

  private supported(material: Material) {
    let eligible = this.materials.get(material);
    if (eligible === undefined) this.materials.set(material, (eligible = compatibleMaterial(material)));
    return eligible;
  }

  private collect(node: Object3D, camera: PerspectiveCamera, force: boolean) {
    const kind: Function = node.constructor;
    // Fuse the normal world-matrix traversal and the visibility walk. Keep
    // custom transforms and hidden subtrees on Three's own traversal.
    if (
      kind === Group &&
      node.visible &&
      !node.renderOrder &&
      node.updateMatrixWorld === Group.prototype.updateMatrixWorld &&
      node.updateWorldMatrix === Group.prototype.updateWorldMatrix
    ) {
      const changed = node.updateWorldMatrix(false, false, force);
      const children = node.children;
      for (let i = 0; i < children.length; i++) this.collect(children[i], camera, changed);
      return;
    }
    node.updateMatrixWorld(force);
    if (!node.visible) return;
    if (kind === Mesh) {
      const mesh = node as Mesh;
      const material = mesh.material;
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
        batch.sources.push(mesh);
        return;
      }
    }
    // Preserve custom meshes, LOD trees, ordered groups, lights, etc.
    this.list.push(node);
  }

  render(renderer: WebGLRenderer, scene: Scene, camera: PerspectiveCamera, enabled: boolean) {
    let batches = 0,
      instances = 0,
      updatedInstances = 0;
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
      const force = scene.updateWorldMatrix(false, false);
      if (!camera.parent && camera.matrixWorldAutoUpdate) camera.updateMatrixWorld();
      this.projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      this.frustum.setFromProjectionMatrix(this.projection, camera.coordinateSystem, camera.reversedDepth);
      try {
        for (const child of children) this.collect(child, camera, force);
        for (const [geometry, byMaterial] of this.buckets) {
          for (const [material, batch] of byMaterial) {
            const n = batch.sources.length;
            if (n < 2) {
              if (n) this.list.push(batch.sources[0]);
              batch.mesh?.dispose();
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
        // A temporary draw list only. No reparenting, visibility mutations
        // or added/removed events, even when the renderer throws.
        scene.children = this.list;
        scene.matrixWorldAutoUpdate = false;
        renderer.render(scene, camera);
      } finally {
        scene.children = children;
        scene.matrixWorldAutoUpdate = true;
        this.list.length = 0;
        this.materials.clear();
        for (const group of this.buckets.values())
          for (const batch of group.values()) batch.sources.length = 0;
      }
    }
    const { calls, triangles } = renderer.info.render;
    this.stats = { calls, triangles, instances, batches, updatedInstances };
  }

  dispose() {
    for (const group of this.buckets.values()) for (const batch of group.values()) batch.mesh?.dispose();
    this.buckets.clear();
  }
}
