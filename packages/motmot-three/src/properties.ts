import { RenderDirty as D } from 'motmot/core';
import type { BufferGeometry, Material, Mesh, Object3D, PerspectiveCamera } from 'three';

// Only Three's native properties enter these tables. A component prop with
// the same spelling has no effect here. Matrix inputs share one validation
// point: the final world matrix, including manual edits and parent motion.
const pose = D.Transform | D.Bounds | D.Visibility | D.Input;
const projection = D.Camera | D.Clip;
const culling = D.Visibility | D.Clip;
const shape = D.Geometry | D.Bounds | D.Visibility | D.Input;
const blending = D.Material | D.Composite | D.Order;
type Properties<T> = Partial<Record<keyof T, D>>;

export const objectImpact = {
  position: pose,
  rotation: pose,
  quaternion: pose,
  scale: pose,
  pivot: pose,
  matrix: pose,
  matrixWorld: pose,
  matrixAutoUpdate: pose,
  matrixWorldAutoUpdate: pose,
  matrixWorldNeedsUpdate: pose,
  visible: D.Visibility | D.Input,
  layers: D.Visibility | D.Input,
  frustumCulled: culling,
  renderOrder: D.Order,
  castShadow: D.Lighting,
  receiveShadow: D.Lighting,
  parent: D.Structure | pose,
  children: D.Structure | D.Order,
  updateMatrix: D.Full,
  updateWorldMatrix: D.Full,
  updateMatrixWorld: D.Full,
  onBeforeRender: D.Full,
  onAfterRender: D.Full,
  intersectsFrustum: D.Full,
} satisfies Properties<Object3D>;

export const meshImpact = {
  geometry: shape | D.Structure,
  material: D.Material | D.Structure,
  morphTargetInfluences: shape,
} satisfies Properties<Mesh>;

export const geometryImpact = {
  boundingSphere: D.Bounds | D.Visibility | D.Input,
} satisfies Properties<BufferGeometry>;

// Color, maps, uniforms and texture versions remain live on the original
// material. Only these batch-safety properties need a CPU-side gate.
export const materialImpact = {
  visible: D.Material | D.Visibility,
  transparent: blending,
  opacity: blending,
  alphaHash: blending,
  alphaTest: blending,
  blending,
  depthWrite: blending,
  depthTest: blending,
  depthFunc: blending,
  colorWrite: blending,
  stencilWrite: blending,
  polygonOffset: blending,
  clippingPlanes: D.Material | D.Clip,
  onBeforeCompile: D.Full,
  onBeforeRender: D.Full,
  customProgramCacheKey: D.Full,
} satisfies Properties<Material>;

// The effective view-projection matrix is authoritative. For example,
// camera.fov alone does not change Three's projection until it is updated.
export const cameraImpact = {
  projectionMatrix: projection,
  matrixWorldInverse: projection,
  coordinateSystem: projection | D.Visibility,
  reversedDepth: projection | D.Visibility,
  layers: D.Camera | D.Visibility,
} satisfies Properties<PerspectiveCamera>;
