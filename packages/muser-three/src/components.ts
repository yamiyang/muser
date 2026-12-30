import { ComponentRenderer, Element, type ElementConfig } from 'muser';
import { Group, type Object3D } from 'three';

export type Resource = { dispose(): void };
type Factory<T extends Resource = Resource> = () => T;

export interface Resources {
  /** The component holds this resource until unmount. */
  own<T extends Resource>(resource: T): T;
  /** A stable factory is evaluated once while any component in this scene uses it. */
  shared<T extends Resource>(factory: Factory<T>): T;
}
export interface ObjectContext extends Resources {
  group: Group;
}

declare module 'muser' {
  interface RenderContexts {
    threeObject: ObjectContext;
  }
}

function finish<T>(items: Iterable<T>, dispose: (item: T) => void) {
  let failed = false;
  let first: unknown;
  for (const item of items) {
    try {
      dispose(item);
    } catch (error) {
      if (!failed) first = error;
      failed = true;
    }
  }
  if (failed) throw first;
}

// Sharing is scoped to one scene. Two factories may deliberately return
// the same resource. Count the actual owners of that resource only once.
class Pool {
  frame?: SceneOwner<object>[];
  changes?: Group[];
  visiting = false;
  structureChanged = false;
  readonly entries = new Map<Factory, Resource>();
  private readonly refs = new Map<Resource, { count: number; factories?: Set<Factory> }>();

  hold(value: Resource, acquire: boolean, factory?: Factory) {
    let ref = this.refs.get(value);
    if (!ref) this.refs.set(value, (ref = { count: 0 }));
    if (acquire) ref.count++;
    if (factory) (ref.factories ??= new Set()).add(factory);
  }

  release(value: Resource) {
    const ref = this.refs.get(value)!;
    if (--ref.count) return;
    this.refs.delete(value);
    if (ref.factories) for (const factory of ref.factories) this.entries.delete(factory);
    value.dispose();
  }
}

type Node = ThreeComponent<object>;
type Constructor<C extends Node> = new (config: ElementConfig) => C;

// Both the WebGL root and a nested object can own keyed descendants.
// Nothing here knows about draw order, materials or instance buffer slots.
export abstract class SceneOwner<P extends object> extends Element<P> {
  private pool?: Pool;
  private held?: Set<Resource>;
  private nodes?: Map<string, Node>;
  private next?: Map<string, Node>;
  private container?: Object3D;

  protected get hasObjects() {
    return !!this.nodes?.size;
  }

  protected resources(): Resources {
    const pool = (this.pool ??= new Pool());
    const hold = <T extends Resource>(value: T, factory?: Factory): T => {
      if (this.disposed) throw Error('Cannot acquire resources after destroy');
      const acquire = !this.held?.has(value);
      pool.hold(value, acquire, factory);
      if (acquire) {
        (this.held ??= new Set()).add(value);
      }
      return value;
    };
    return {
      own: (resource) => hold(resource),
      shared: <T extends Resource>(factory: Factory<T>) => {
        if (this.disposed) throw Error('Cannot acquire resources after destroy');
        let resource = pool.entries.get(factory) as T | undefined;
        if (!resource) {
          resource = factory();
          pool.entries.set(factory, resource);
        }
        return hold(resource, factory);
      },
    };
  }

  /** Declare one child during the synchronous update. Key identity is local to this parent. */
  protected child<C extends Node>(Component: Constructor<C>, key: string, props: C['props']): C {
    if (!this.container || this.disposed) throw Error('child() requires an active scene update');
    if (typeof key !== 'string') throw TypeError('A 3D child needs a string key');
    const next = (this.next ??= new Map());
    if (next.has(key)) throw Error('Duplicate 3D child key: ' + key);
    const previous = this.nodes?.get(key);
    if (this.childMap[key] && this.childMap[key] !== previous) throw Error('Conflicting child key: ' + key);
    let node = previous;
    if (!node || node.disposed || node.constructor !== Component) {
      node = new Component({ key, pixelRatio: this.PR, direct: false });
      node.pool = this.pool;
      node.view.bindParent(this);
      this.childMap[key] = node;
    }
    next.set(key, node);
    if (node !== previous) {
      if (this.pool!.changes) this.pool!.structureChanged = true;
      this.container.add(node.group);
    }
    this.view.compose(node, props);
    return node as C;
  }

  protected didSubmit() {
    if (this.pool) this.pool.structureChanged = false;
  }

  // The root only calls this for a set of independently scheduled children.
  // Publish the shallowest changed groups after the whole transaction commits.
  protected refreshObjects(refresh: () => void) {
    const pool = this.pool!;
    const changes: Group[] = [];
    pool.changes = changes;
    try {
      this.reconcile(undefined, refresh);
      return pool.structureChanged ? undefined : changes;
    } finally {
      pool.changes = undefined;
    }
  }

  protected reconcile(container: Object3D | undefined, update: () => void) {
    // Retire keys only when the outermost declaration succeeds. A later
    // sibling may throw after a nested parent already switched child types.
    const pool = this.pool!;
    const root = !pool.frame;
    const frame = (pool.frame ??= []);
    const changes = pool.changes;
    const branch = changes && !pool.visiting && container instanceof Group;
    if (branch) {
      changes.push(container);
      pool.visiting = true;
    }
    this.container = container;
    let ok = false;
    try {
      const result: unknown = update();
      if (result && typeof (result as Promise<unknown>).then === 'function')
        throw TypeError('3D updates must be synchronous');
      ok = true;
    } finally {
      if (branch) pool.visiting = false;
      this.container = undefined;
      if (container && (this.nodes || this.next)) frame.push(this);
      if (root) {
        pool.frame = undefined;
        // Postorder also releases tentative descendants before their parent.
        finish(frame, (parent) => parent.settle(ok));
      }
    }
  }

  private settle(commit: boolean) {
    const previous = this.nodes;
    const next = this.next;
    this.next = undefined;
    if (!commit) {
      this.view.retryComposition();
      if (next)
        finish(next, ([key, node]) => {
          const old = previous?.get(key);
          if (node === old) return;
          if (old) this.childMap[key] = old;
          else delete this.childMap[key];
          node.destroy();
        });
      return;
    }
    this.nodes = next;
    if (previous)
      finish(previous, ([key, node]) => {
        if (node === next?.get(key)) return;
        if (this.childMap[key] === node) delete this.childMap[key];
        node.destroy();
      });
  }

  protected releaseResources() {
    const held = this.held;
    this.held = undefined;
    if (held) finish(held, (item) => this.pool!.release(item));
  }

  destroy() {
    if (this.disposed) return;
    if (this.pool) this.pool.structureChanged = true;
    try {
      super.destroy();
    } finally {
      if (this.nodes) for (const key of this.nodes.keys()) delete this.childMap[key];
      this.nodes = undefined;
      try {
        this.releaseResources();
      } finally {
        this.pool = undefined;
      }
    }
  }
}

/** A retained 3D subtree with its own Muser lifecycle, props and state.
 * Its meshes are rendered by the closest ThreeElement or ThreeStage. */
export abstract class ThreeComponent<P extends object = object> extends SceneOwner<P> {
  readonly group = new Group();

  constructor(config: ElementConfig = {}) {
    super(config, false);
  }

  /** @deprecated Implement render(context) in new components. */
  protected createObject?(context: ObjectContext): () => void;

  render(context: ObjectContext): () => void {
    if (!this.createObject) throw TypeError('ThreeComponent requires render(context)');
    return this.createObject(context);
  }

  /** @internal */
  buildRenderer() {
    const update = this.render({ group: this.group, ...this.resources() });
    if (typeof update !== 'function') throw TypeError('render must return a synchronous update function');
    return new ComponentRenderer(() => this.reconcile(this.group, update));
  }

  destroy() {
    if (this.disposed) return;
    try {
      super.destroy();
    } finally {
      this.group.removeFromParent();
      this.group.clear();
    }
  }
}
