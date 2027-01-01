import { ComponentRenderer, Element, type ElementConfig } from 'motmot/core';
import { Group, Object3D } from 'three';
import { componentGroup } from './groups';
import { attach, discard, materialize, type Attach, type InstanceOptions } from './instance';

export const instanceDefault = Symbol('instance default');
const anchor = Symbol('group');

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

declare module 'motmot/core' {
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
type Publication = (() => void) | { publish(): void };
class Pool {
  mounts?: (() => void)[];
  subscriptions?: Publication[];
  readonly defer = (publish: Publication) => {
    (this.subscriptions ??= []).push(publish);
  };
  frame?: SceneOwner<object>[];
  policies?: ((commit: boolean) => void)[];
  changes?: Group[];
  visiting = false;
  active?: Element;
  finishActive?: () => void;
  structureChanged = false;
  readonly materialized = () => {
    this.structureChanged = true;
  };
  readonly entries = new Map<Factory, Resource>();
  private readonly refs = new Map<Resource, { count: number; factories?: Set<Factory> }>();
  private readonly released = new WeakSet<Resource>();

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
    this.released.add(value);
    value.dispose();
  }

  // A factory can synchronously tear down the scene before returning.
  // Only a fresh, unowned result needs cleanup in that case.
  discard(value: Resource) {
    if (this.refs.has(value) || this.released.has(value)) return;
    this.released.add(value);
    value.dispose();
  }
}

type Node = ThreeComponent<object>;
type Constructor<C extends Node> = new (config: ElementConfig) => C;

const removeObject = Object3D.prototype.remove;
const removeFromParent = Object3D.prototype.removeFromParent;
const dispatch = Object3D.prototype.dispatchEvent;

// Ordered lists commonly expire a prefix. Shift one object at a time
// *after* its disposal hooks, so each retiring sibling observes exactly
// the same hierarchy. Leave every observable removal to Three itself.
function detach(group: Group) {
  const parent = group.parent;
  if (
    parent &&
    parent.children.length > 32 &&
    parent.children[0] === group &&
    group.removeFromParent === removeFromParent &&
    parent.remove === removeObject &&
    group.dispatchEvent === dispatch &&
    parent.dispatchEvent === dispatch &&
    // EventDispatcher in the supported Three version creates this property
    // on first registration. A listener on either end needs native removal.
    !('_listeners' in group) &&
    !('_listeners' in parent) &&
    parent.children.shift === Array.prototype.shift &&
    parent.children.splice === Array.prototype.splice &&
    parent.children.indexOf === Array.prototype.indexOf
  ) {
    group.parent = null;
    parent.children.shift();
  } else group.removeFromParent();
}

// Associate only component boundaries. A mesh may move between groups, and
// its draw slot may change without changing its logical owner.
const owners = new WeakMap<Object3D, Node>();

/** @internal */
export function componentOf(object: Object3D) {
  for (let node: Object3D | null = object; node; node = node.parent) {
    const component = owners.get(node);
    if (component) return component;
  }
}

// Both the WebGL root and a nested object can own keyed descendants.
// Nothing here knows about draw order, materials or instance buffer slots.
export abstract class SceneOwner<P extends object> extends Element<P> {
  private pool?: Pool;
  private instanceOverride?: boolean;
  private instanced = false;

  // A policy change never replaces a key or re-runs its setup. Once a
  // native alias exists it remains authoritative for that owner's lifetime.
  private mode(inherited: boolean, override?: boolean) {
    const value = override ?? inherited;
    const prior = this.instanceOverride;
    const was = this.instanced;
    if (was === value && prior === override) return;
    // Wait for the outer declaration to succeed before publishing a policy
    // change. A later sibling can abort the frame after an entire subtree.
    if (this.pool?.frame && (this.renderScope || this.nodes)) {
      (this.pool.policies ??= []).push((commit) => {
        if (!commit) {
          this.instanceOverride = prior;
          this.instanced = was;
        } else if (!this.disposed && !this.instanced && this instanceof ThreeComponent) {
          materialize(this[anchor]);
        }
      });
    }
    this.instanceOverride = override;
    if (was === value) return;
    this.instanced = value;
    if (this.nodes) for (const node of this.nodes.values()) node.mode(value, node.instanceOverride);
  }
  protected attachment(group: Group): Attach | undefined {
    if (this.instanced && this.pool) return attach(group, this.pool.materialized);
  }

  // The scope belongs to exactly one key. It cannot be shared like a GPU
  // resource and does not need a reference-count or factory entry.
  protected declare renderScope?: Resource & { execute?: () => void };
  // The usual mesh holds a geometry and a material. Keep those two
  // references inline, preserving acquisition order during disposal.
  private firstResource?: Resource;
  private secondResource?: Resource;
  private held?: Set<Resource>;
  private nodes?: Map<string, Node>;
  private next?: Map<string, Node>;
  private container?: Object3D;
  private cursor?: IterableIterator<string>;
  private matched = 0;
  private prefix() {
    const next = new Map<string, Node>();
    if (this.matched && this.nodes) {
      for (const [key, node] of this.nodes) {
        next.set(key, node);
        if (next.size === this.matched) break;
      }
    }
    return next;
  }

  protected get hasObjects() {
    return !!this.nodes?.size;
  }

  protected resources(): Resources {
    const pool = (this.pool ??= new Pool());
    const hold = <T extends Resource>(value: T, factory?: Factory): T => {
      if (this.disposed) {
        pool.discard(value);
        throw Error('Cannot acquire resources after destroy');
      }
      const acquire = value !== this.firstResource && value !== this.secondResource && !this.held?.has(value);
      if (acquire || factory) pool.hold(value, acquire, factory);
      if (acquire) {
        if (!this.firstResource) this.firstResource = value;
        else if (!this.secondResource) this.secondResource = value;
        else (this.held ??= new Set()).add(value);
      }
      return value;
    };
    return {
      own: (resource) => hold(resource),
      shared: <T extends Resource>(factory: Factory<T>) => {
        if (this.disposed) throw Error('Cannot acquire resources after destroy');
        let resource = pool.entries.get(factory) as T | undefined;
        if (!resource) {
          resource = hold(factory(), factory);
          pool.entries.set(factory, resource);
          return resource;
        }
        return hold(resource);
      },
    };
  }

  /** Declare one child during the synchronous update. Key identity is local to this parent. */
  protected child<C extends Node>(
    Component: Constructor<C>,
    key: string,
    props: C['props'],
    options?: InstanceOptions
  ): C {
    const override =
      options?.instance ?? (Component as typeof Component & { [instanceDefault]?: boolean })[instanceDefault];
    const pool = this.pool;
    let container = this.container;
    if (!container && pool?.active === this && this instanceof ThreeComponent) {
      // A formerly stable leaf declared a child this frame. Stage the
      // parent only after all tentative children, including on failure.
      container = this.group;
      pool.finishActive ??= () => {
        if (this.next || this.nodes) pool.frame!.push(this);
      };
    }
    if (!container || this.disposed) throw Error('child() requires an active scene update');
    if (typeof key !== 'string') throw TypeError('A 3D child needs a string key');
    // Most repeated declarations have an identical key prefix. Only
    // materialize a second map when a key changes, moves or disappears.
    if (!this.next && this.nodes && (this.cursor ??= this.nodes.keys()).next().value === key) {
      const node = this.childMap[key];
      if (node && node.constructor === Component && !node.disposed && this.nodes.get(key) === node) {
        this.matched++;
        (node as Node).mode(this.instanced, override);
        this.view.compose(node, props);
        return node as C;
      }
    }
    const next = (this.next ??= this.prefix());
    if (next.has(key)) throw Error('Duplicate 3D child key: ' + key);
    const previous = this.nodes?.get(key);
    if (this.childMap[key] && this.childMap[key] !== previous) throw Error('Conflicting child key: ' + key);
    let node = previous;
    if (!node || node.disposed || node.constructor !== Component) {
      const config = { key, pixelRatio: this.PR, direct: false };
      node =
        instanceDefault in Component && (override ?? this.instanced)
          ? new (Component as new (config: ElementConfig, instanced: boolean) => C)(config, true)
          : new Component(config);
      node.pool = this.pool;
      node.view.bindParent(this);
      this.childMap[key] = node;
    }
    node.mode(this.instanced, override);
    next.set(key, node);
    if (node !== previous) {
      if (this.pool!.changes) this.pool!.structureChanged = true;
      container.add(node[anchor]);
    }
    this.view.compose(node, props);
    return node as C;
  }

  // One dispatch function for all retained objects. The renderer owns
  // only a host and its setup result, without an extra per-instance closure.
  /** @internal */
  protected static drawObject(this: ObjectRenderer) {
    const { host, task, pool, group } = this;
    if (!pool.frame) return host.reconcile(host.group, task);
    const changes = pool.changes;
    const branch = changes && !pool.visiting && !pool.active;
    if (branch) {
      changes.push(group);
      pool.visiting = true;
    }
    host.container = group;
    try {
      const result: unknown = task();
      if (result && typeof (result as Promise<unknown>).then === 'function')
        throw TypeError('3D updates must be synchronous');
    } finally {
      if (branch) pool.visiting = false;
      host.container = undefined;
      if (host.nodes || host.next) pool.frame.push(host);
    }
  }

  protected objectRenderer(this: ThreeComponent, task: () => void) {
    // A subclass may wrap super.render() or replace the update function.
    // Only the exact setup task is equivalent to the compiled operation.
    return new ObjectRenderer(
      this,
      task,
      this.pool!,
      this[anchor],
      SceneOwner.drawObject,
      this.renderScope?.execute === task
    );
  }

  protected get deferSubscription() {
    return this.pool!.defer;
  }

  // A later sibling can invalidate even a successfully visited leaf. Its
  // props or signals may have come from an object that is now rolled back.
  private retrySignals(): boolean {
    if (this.disposed) return false;
    // Only signal subscriptions are transactional. A completed legacy
    // sibling has already delivered its update hook and must not repeat it.
    let retry = !!this.renderScope;
    if (this.nodes) for (const node of this.nodes.values()) if (node.retrySignals()) retry = true;
    if (retry) this.view.retryComposition();
    return retry;
  }

  protected afterSubmit(callback: () => void) {
    (this.pool!.mounts ??= []).push(callback);
  }

  protected didSubmit() {
    if (!this.pool) return;
    this.pool.structureChanged = false;
    const mounts = this.pool.mounts;
    if (!mounts) return;
    this.pool.mounts = undefined;
    finish(mounts.reverse(), (start) => start());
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
    const mounts = pool.mounts?.length ?? 0;
    this.container = container;
    let ok = false;
    try {
      const result: unknown = update();
      if (result && typeof (result as Promise<unknown>).then === 'function')
        throw TypeError('3D updates must be synchronous');
      ok = true;
    } finally {
      this.container = undefined;
      if (container && (this.nodes || this.next)) frame.push(this);
      if (root) {
        pool.frame = undefined;
        const policies = pool.policies;
        if (policies) {
          pool.policies = undefined;
          finish(policies.reverse(), (apply) => apply(ok));
        }
        const subscriptions = pool.subscriptions;
        pool.subscriptions = undefined;
        if (ok && subscriptions)
          finish(subscriptions, (item) => (typeof item === 'function' ? item() : item.publish()));
        if (!ok && pool.mounts) pool.mounts.length = mounts;
        try {
          // Postorder also releases tentative descendants before their parent.
          finish(frame, (parent) => parent.settle(ok));
        } finally {
          if (!ok && subscriptions) this.retrySignals();
        }
      }
    }
  }

  private settle(commit: boolean) {
    if (this.disposed) return;
    const previous = this.nodes;
    if (commit && !this.next && this.matched && previous && this.matched !== previous.size)
      this.next = this.prefix();
    const same = !!previous && !this.next && this.matched === previous.size;
    this.cursor = undefined;
    this.matched = 0;
    const next = this.next;
    if (commit && same) return;
    if (!commit) {
      this.next = undefined;
      this.view.retryComposition();
      if (next)
        finish(next, ([key, node]) => {
          const old = previous?.get(key);
          if (node === old) return;
          if (old && !this.disposed) this.childMap[key] = old;
          else delete this.childMap[key];
          node.destroy();
        });
      return;
    }
    // A retiring child's hook may tear down this parent. Keep both maps
    // available until its remaining siblings have been visited.
    try {
      if (previous)
        finish(previous, ([key, node]) => {
          if (node === next?.get(key)) return;
          if (this.childMap[key] === node) delete this.childMap[key];
          node.destroy();
        });
    } finally {
      this.next = undefined;
      if (!this.disposed) this.nodes = next;
    }
  }

  protected releaseResources() {
    const { firstResource: first, secondResource: second, held } = this;
    this.firstResource = this.secondResource = this.held = undefined;
    if (!first) return;
    const pool = this.pool!;
    if (!second) return pool.release(first);
    finish(held ? [first, second, ...held] : [first, second], (item) => pool.release(item));
  }

  protected childrenForDisposal() {
    const children = super.childrenForDisposal();
    // A replacement already occupies childMap while its old instance is
    // still live until the enclosing scene update commits or rolls back.
    if (this.nodes)
      for (const [key, child] of this.nodes)
        if (!child.disposed && this.childMap[key] !== child) children.push(child);
    return children;
  }

  destroy() {
    if (this.disposed) return;
    if (this.pool) this.pool.structureChanged = true;
    try {
      super.destroy();
    } finally {
      if (this.nodes) for (const key of this.nodes.keys()) delete this.childMap[key];
      if (this.next) for (const key of this.next.keys()) delete this.childMap[key];
      this.cursor = undefined;
      this.nodes = this.next = undefined;
      try {
        this.renderScope?.dispose();
      } finally {
        this.renderScope = undefined;
        try {
          this.releaseResources();
        } finally {
          this.pool = undefined;
        }
      }
    }
  }
}

/** A retained 3D subtree with its own Kinyo lifecycle, props and state.
 * Its meshes are rendered by the closest ThreeElement or ThreeStage. */
export abstract class ThreeComponent<P extends object = object> extends SceneOwner<P> {
  readonly [anchor]: Group;
  get group(): Group {
    const group = this[anchor];
    materialize(group);
    return group;
  }

  constructor(config: ElementConfig = {}, instanced = false) {
    super(config, false);
    this[anchor] = componentGroup(instanced);
    owners.set(this[anchor], this);
  }

  /** @deprecated Implement render(context) in new components. */
  protected createObject?(context: ObjectContext): () => void;

  render(context: ObjectContext): () => void {
    if (!this.createObject) throw TypeError('ThreeComponent requires render(context)');
    return this.createObject(context);
  }

  /** @internal */
  buildRenderer() {
    const context = this.resources() as ObjectContext;
    context.group = this[anchor];
    (context as ObjectContext & { __motAttach?: Attach }).__motAttach = this.attachment(this[anchor]);
    const update = this.render(context);
    if (typeof update !== 'function') throw TypeError('render must return a synchronous update function');
    return this.objectRenderer(update);
  }

  destroy() {
    if (this.disposed) return;
    owners.delete(this[anchor]);
    try {
      super.destroy();
    } finally {
      const group = this[anchor];
      detach(group);
      discard(group);
      group.clear();
    }
  }
}

class ObjectRenderer extends ComponentRenderer {
  declare readonly stream?: Pool;
  readonly target: Group;
  constructor(
    readonly host: ThreeComponent,
    readonly task: () => void,
    readonly pool: Pool,
    readonly group: Group,
    draw: () => void,
    compiled: boolean
  ) {
    super(draw);
    if (compiled) this.stream = pool;
    this.target = group;
  }
}
