import { renderTarget, type MotTargets } from 'motmot/core';
import { layer, type LayerComponent, type LayerSetup, type LayerOptions } from './layer';
import type { Child, Node, Base, Handle, ContainerProps } from './nodes';
import { withStyle, type Props, type Children } from './primitives';
import { signal, computed, Observer, type Signal, type Computed } from './reactivity';
import type { Branch, Live, Statistics } from './tree';

export type Release = () => void;
export type Mount = (handle: Handle) => void | Release;
export interface Ref<T> {
  current: T | null;
  (value: T | null): void;
}
export interface Setup {
  signal<T>(initial: T): Signal<T>;
  computed<T>(read: () => T): Computed<T>;
  ref<T = Handle>(): Ref<T>;
  onMount(callback: Mount): void;
  /** Also runs when setup is discarded before its first commit. */
  onCleanup(callback: Release): void;
}
export interface LocalPointer {
  x: number;
  y: number;
  width: number;
  height: number;
  pointerId: number;
  buttons: number;
  event: PointerEvent;
  pointerType: string;
  stopPropagation(): void;
  preventDefault(): void;
}
export interface PaintOptions extends Props, ContainerProps {
  onPointerDown?: (event: LocalPointer) => void;
  onPointerMove?: (event: LocalPointer) => void;
  onPointerUp?: (event: LocalPointer) => void;
  onPointerCancel?: (event: LocalPointer) => void;
  onClick?: (event: LocalPointer) => void;
}
export interface Drawing<P extends object> {
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
  width: number;
  height: number;
  pixelRatio: number;
  props: Readonly<P & PaintOptions>;
}
type Factory<P extends object> = {} extends P ? (props?: P) => Node : (props: P) => Node;
type ComponentProps<P extends object> = P &
  Pick<Base, 'key'> &
  ('children' extends keyof P ? {} : { children?: Children });
// Both kinds of component set up once and return one render function.
// The target decides what render receives and where its output goes.
type Render<Input, Output> = (input: Input) => Output;
type Definition = (setup: Setup) => Render<any, unknown>;
interface NativeNode extends Node {
  definition: Definition;
}

function declare(type: 'painter' | 'component', setup: Definition) {
  // Identity belongs to the factory, even if two declarations share setup code.
  const definition: Definition = (api) => setup(api);
  return (props: Base = {}): NativeNode => ({
    type,
    definition,
    props: type === 'painter' ? withStyle(props) : props,
    children: [],
  });
}

type InlineRender = Render<Drawing<{}>, void>;
type InlineProps =
  | { render: InlineRender; draw?: never }
  | {
      /** @deprecated Use render for both JSX and TypeScript. */
      draw: InlineRender;
      render?: never;
    };

export const Paint = declare(
  'painter',
  () =>
    function render(frame: Drawing<InlineProps>) {
      const props = frame.props;
      if (props.render) props.render(frame);
      else props.draw(frame);
    }
) as Factory<InlineProps & PaintOptions>;

/** Define a native component. Canvas renderers run after layout, using the same
 * scope and subscriptions. The explicit target avoids calling render to probe it. */
function nativeComponent<P extends object = {}>(
  setup: (scope: Setup) => Render<Readonly<ComponentProps<P>>, Child>
): Factory<ComponentProps<P>>;
function nativeComponent<P extends object = {}>(
  target: 'canvas',
  setup: (scope: Setup) => Render<Drawing<P>, void>
): Factory<P & PaintOptions>;
function nativeComponent<P extends object>(
  target: 'layer',
  setup: LayerSetup<P>,
  options?: LayerOptions<P>
): LayerComponent<P>;
function nativeComponent(props: PaintOptions & { render: InlineRender }): Node;
function nativeComponent(
  first: Definition | 'canvas' | 'layer' | (PaintOptions & { render: InlineRender }),
  setup?: Definition | LayerSetup<any>,
  options?: LayerOptions<any>
): unknown {
  if (typeof first === 'function') return declare('component', first);
  if (first === 'layer') {
    if (typeof setup !== 'function') throw TypeError('Layers require setup');
    return layer(setup as LayerSetup<any>, options ?? {}, (render) => declare('component', () => render));
  }
  if (first === 'canvas') {
    if (typeof setup !== 'function') throw TypeError('Canvas components require setup');
    return declare('painter', setup as Definition);
  }
  if (typeof first === 'string') return renderTarget(first, setup, options);
  if (typeof first?.render !== 'function')
    throw TypeError('Expected a setup function or canvas render options');
  return Paint(first);
}

// Renderers extend the target overloads when imported. The native runtime
// itself has no dependency on optional backends.
export const component = nativeComponent as typeof nativeComponent & MotTargets;

function equalProps(a: Base | undefined, b: Base) {
  if (a === b) return true;
  if (!a) return false;
  const keys = Object.keys(a);
  if (keys.length !== Object.keys(b).length) return false;
  for (const key of keys) {
    if (!Object.prototype.hasOwnProperty.call(b, key)) return false;
    const left = Reflect.get(a, key),
      right = Reflect.get(b, key);
    if (Object.is(left, right)) continue;
    if (key === 'style' && left && right && equalProps(left, right)) continue;
    return false;
  }
  return true;
}

type Attempt = (callback: Release) => void;

export class Scope {
  readonly observer: Observer;
  readonly execute: (arg: any) => unknown;
  private cleanups?: Release[];
  private mounts?: Mount[];
  private resources?: { dispose(): void }[];
  dirty = true;
  active = true;
  props?: Base;
  output?: Node;
  owner?: Live;
  readonly definition: Definition;
  readonly key?: string | number;
  readonly painter: boolean;
  constructor(spec: NativeNode, queue: (s: Scope) => void, attempt: Attempt) {
    this.definition = spec.definition;
    this.key = spec.props.key;
    this.painter = spec.type === 'painter';
    this.observer = new Observer(
      () => {
        if (!this.active) return;
        this.dirty = true;
        queue(this);
      },
      { readOnly: true }
    );
    let settingUp = true;
    const check = () => {
      if (!settingUp) throw Error('Register signals and lifecycle hooks during setup');
    };
    const own = <T extends { dispose(): void }>(item: T) => {
      (this.resources ??= []).push(item);
      return item;
    };
    try {
      this.execute = spec.definition({
        signal: (initial) => {
          check();
          return own(signal(initial));
        },
        computed: (read) => {
          check();
          return own(computed(read));
        },
        ref<T>() {
          check();
          const ref: Ref<T> = Object.assign(
            (value: T | null) => {
              ref.current = value;
            },
            { current: null }
          );
          return ref;
        },
        onMount: (fn) => {
          check();
          (this.mounts ??= []).push(fn);
        },
        onCleanup: (fn) => {
          check();
          (this.cleanups ??= []).push(fn);
        },
      });
      if (typeof this.execute !== 'function') throw TypeError('Setup must return a render function');
    } catch (error) {
      this.dispose(attempt);
      throw error;
    } finally {
      settingUp = false;
    }
  }
  matches(node: Node) {
    return this.definition === (node as NativeNode).definition && this.key === node.props.key;
  }
  sameProps(props: Base) {
    return equalProps(this.props, props);
  }
  mount(resolve: (live: Live) => Handle, attempt: Attempt) {
    if (!this.mounts) return;
    // A component can switch its root between different primitive kinds.
    // Its lifetime and handle follow the scope, not the first physical leaf.
    const current = () => this.owner && resolve(this.owner);
    const handle: Handle = {
      get mounted() {
        return !!current()?.mounted;
      },
      measure: () => current()?.measure() ?? null,
      focus: () => current()?.focus() ?? false,
      select: (start, end) => current()?.select(start, end) ?? false,
      scrollTo: (top) => current()?.scrollTo(top) ?? false,
      scrollToEnd: () => current()?.scrollToEnd() ?? false,
      scrollIntoView: () => current()?.scrollIntoView() ?? false,
      scrollMetrics: () => current()?.scrollMetrics() ?? null,
    };
    for (const start of this.mounts)
      attempt(() => {
        const release = start(handle);
        if (typeof release === 'function') (this.cleanups ??= []).push(release);
      });
    this.mounts = undefined;
  }
  dispose(attempt: Attempt) {
    if (!this.active) return;
    this.active = false;
    this.owner = undefined;
    this.observer.dispose();
    if (this.cleanups) for (let i = this.cleanups.length - 1; i >= 0; i--) attempt(this.cleanups[i]);
    if (this.resources) for (const resource of this.resources) resource.dispose();
    this.cleanups = this.mounts = this.resources = undefined;
    this.props = this.output = undefined;
  }
}

export class Update {
  readonly scopes: Scope[] = [];
  private fresh: Scope[] = [];
  private pending: { commit(): void; rollback(): void }[] = [];
  constructor(private queue: (s: Scope) => void, private attempt: Attempt, private stats: Statistics) {}
  private prepared = new Map<Scope, Node>();
  private evaluate(scope: Scope, props: Base): Node {
    this.stats.renders++;
    const result = scope.observer.stage(() => scope.execute(props) as Child);
    const value = result.value as Child;
    if (value && (typeof value !== 'object' || !value.type)) {
      result.rollback();
      throw TypeError('Component render must return a Motmot node');
    }
    const output: Node = value || {
      type: 'view',
      props: { style: { position: 'absolute', width: 0, height: 0 } },
      children: [],
    };
    this.pending.push({
      commit() {
        scope.output = output;
        scope.props = props;
        scope.dirty = false;
        result.commit();
      },
      rollback: () => result.rollback(),
    });
    return output;
  }
  preview(scope: Scope) {
    const output = this.evaluate(scope, scope.props!);
    this.prepared.set(scope, output);
    return output;
  }
  /** Resolve components directly on the layout branch. No wrapper box, bitmap or parallel host tree. */
  expand(input: Node, previous: Branch | undefined) {
    let spec = input,
      old = previous;
    let chain: Scope[] | undefined;
    do {
      // A component returning itself has no primitive boundary. Avoid an
      // unbounded setup loop even if it allocates fresh props each time.
      const level = chain?.length ?? 0;
      if (level >= 512) throw RangeError('Component nesting limit exceeded. Check for recursive renders.');
      const decl = spec as NativeNode;
      const prior = old?.scopes?.[level];
      let scope: Scope;
      if (prior?.matches(decl)) {
        scope = prior;
      } else {
        old = undefined;
        scope = new Scope(decl, this.queue, this.attempt);
        this.fresh.push(scope);
      }
      if (chain) chain.push(scope);
      else chain = [scope];
      this.scopes.push(scope);
      const props = decl.props;
      if (scope.painter) {
        // New scopes are private to the draft. Rollback disposes them in full.
        // Only an existing, visible scope needs to defer prop changes.
        if (!old) {
          scope.props = props;
          scope.output = decl;
          break;
        }
        // Retain the exact declaration when a parent recreated equivalent options.
        if (equalProps(scope.props, props)) spec = scope.output!;
        else
          this.pending.push({
            commit() {
              scope.props = props;
              scope.output = decl;
            },
            rollback() {},
          });
        break;
      }
      if (!scope.dirty && equalProps(scope.props, props)) spec = scope.output!;
      else {
        spec = this.prepared.get(scope) ?? this.evaluate(scope, props);
      }
    } while (spec.type === 'component' || spec.type === 'painter');
    if (old && (old.scopes?.length !== chain.length || old.spec.props.key !== spec.props.key))
      old = undefined;
    return { spec, old, chain };
  }
  rollback() {
    for (const draft of this.pending) draft.rollback();
    for (let i = this.fresh.length - 1; i >= 0; i--) this.fresh[i].dispose(this.attempt);
  }
  commit(previous?: Scope[]) {
    for (const draft of this.pending) draft.commit();
    // Preserve traversal order for reverse cleanup. Initial mounts, append-only
    // updates and stable trees never need a separate membership index.
    if (!previous || previous.every((scope, i) => scope === this.scopes[i])) return;
    const retained = new Set(this.scopes);
    for (let i = previous.length - 1; i >= 0; i--) {
      if (!retained.has(previous[i])) previous[i].dispose(this.attempt);
    }
  }
  mount(handle: (l: Live) => Handle) {
    for (let i = this.fresh.length - 1; i >= 0; i--) this.fresh[i].mount(handle, this.attempt);
  }
}
