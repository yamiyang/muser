import {
  BufferGeometry,
  Group,
  Material,
  Mesh,
  Object3D,
  Sphere,
  type Raycaster,
  type Intersection,
} from 'three';

export interface InstanceOptions {
  /** Allow eligible mesh leaves in this subtree to render from their owner's transform. */
  instance?: boolean;
}

export type Attach = (
  add: Group['add'],
  Type: typeof Mesh,
  geometry: BufferGeometry,
  material: Material
) => void;

const nativeAdd = Object3D.prototype.add;
const nativeClear = Object3D.prototype.clear;
const nativeDispatch = Object3D.prototype.dispatchEvent;
const nativeMorph = Mesh.prototype.updateMorphTargets;
const meshRaycast = Mesh.prototype.raycast;
const bounds = new Sphere();
const pending = Symbol('deferred mesh');
const nativeChildren = Symbol('native children');
const observed = Symbol('observed children');

// Three assigns children inside Object3D's constructor. Intercept that
// initial assignment only on opted-in anchors. All anchors retain the
// original array even when user code observes it before setup.
export class InstanceGroup extends Group {
  declare [nativeChildren]: Object3D[];
  declare [observed]?: boolean;
  declare [pending]?: DeferredMesh;

  // Raycaster stops recursive traversal when a raycast returns false. A
  // miss must not turn a whole instanced scene into resident native meshes.
  raycast(ray: Raycaster, hits: Intersection[]) {
    const propagate: unknown = super.raycast(ray, hits);
    if (propagate === false) return false;
    const entry = this[pending];
    if (!entry || Mesh.prototype.raycast !== meshRaycast) return;
    if (!(ray.layers.mask & 1)) return false;
    const sphere = entry.geometry.boundingSphere;
    if (
      sphere &&
      ray.near >= 0 &&
      !ray.ray.intersectsSphere(bounds.copy(sphere).applyMatrix4(this.matrixWorld))
    )
      return false;
  }
}
Object.defineProperty(InstanceGroup.prototype, 'children', {
  configurable: true,
  get(this: InstanceGroup) {
    this[observed] = true;
    if (this[pending]) materialize(this);
    return this[nativeChildren];
  },
  set(this: InstanceGroup, children: Object3D[]) {
    if (this[nativeChildren]) {
      this[observed] = true;
      if (this[pending]) materialize(this);
    }
    this[nativeChildren] = children;
  },
});

// Keep an ordinary Group as the transform and event owner, so an opaque
// pose helper can retain it, install listeners or read it during a render.
// Until Three traversal or application access, the identity child needs
// only its asset references. It never appears as a fake Object3D.
export class DeferredMesh {
  constructor(
    readonly group: InstanceGroup,
    readonly geometry: BufferGeometry,
    readonly material: Material,
    readonly invalidate: () => void
  ) {}
  get matrixWorld() {
    return this.group.matrixWorld;
  }
  get id() {
    return this.group.id;
  }
}

export function deferred(node: Object3D): DeferredMesh | undefined {
  return (node as InstanceGroup)[pending];
}

export function materialize(group: Group) {
  const entry = deferred(group);
  if (!entry) return;
  const mesh = new Mesh(entry.geometry, entry.material);
  mesh.matrixWorld.copy(group.matrixWorld);
  // The logical attachment already happened at setup. Do not replay an
  // "added" event to listeners installed after that point.
  mesh.parent = group;
  entry.group[pending] = undefined;
  entry.group[nativeChildren].push(mesh);
  entry.invalidate();
  return mesh;
}

export function attach(group: Group, invalidate: () => void): Attach {
  return (add, Type, geometry, material) => {
    if (
      add === nativeAdd &&
      Type === Mesh &&
      Mesh.prototype.updateMorphTargets === nativeMorph &&
      geometry instanceof BufferGeometry &&
      !('isInstancedBufferGeometry' in geometry) &&
      !Object.keys(geometry.morphAttributes).length &&
      material instanceof Material &&
      !material.transparent &&
      group.matrixAutoUpdate &&
      group.matrixWorldAutoUpdate &&
      group.dispatchEvent === nativeDispatch &&
      !('_listeners' in group) &&
      group instanceof InstanceGroup &&
      group[nativeChildren] &&
      !group[observed] &&
      !Object.prototype.hasOwnProperty.call(group, 'children') &&
      !deferred(group)
    ) {
      group[pending] = new DeferredMesh(group, geometry, material, invalidate);
    } else add.call(group, new Type(geometry, material));
  };
}

export function discard(group: Group) {
  if (!deferred(group)) return;
  // Disposal must preserve native childremoved and custom clear callbacks,
  // even when listeners were installed through a parent after mounting.
  if ('_listeners' in group || group.clear !== nativeClear || group.dispatchEvent !== nativeDispatch)
    materialize(group);
  else (group as InstanceGroup)[pending] = undefined;
}
