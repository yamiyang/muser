import {
  signal,
  computed,
  untracked,
  registerTarget,
  renderTarget,
  type MotTargets,
  type ElementConfig,
} from 'motmot/core';
import { ThreeStage, type SceneContext } from './index';
import { ThreeComponent, type ObjectContext, instanceDefault } from './components';
import type { InstanceOptions } from './instance';

type Cleanup = () => void;
type Mount = () => void | Cleanup;
type Factory<P extends object, A extends object> = new (config: ElementConfig) => ThreeComponent<P> & {
  readonly api: A;
};
type Render<P> = (props: Readonly<P>) => void;

interface Hooks<A extends object> {
  signal: typeof signal;
  computed: typeof computed;
  onMount(start: Mount): void;
  onCleanup(stop: Cleanup): void;
  expose(api: A): void;
  find<T extends ThreeComponent>(type: new (config: ElementConfig) => T, key: string): T | undefined;
  child<T extends ThreeComponent>(
    type: new (config: ElementConfig) => T,
    key: string,
    props: T['props'],
    options?: InstanceOptions
  ): T;
}

export type ObjectSetup<P extends object, A extends object> = (scope: ObjectContext & Hooks<A>) => Render<P>;
export type SceneSetup<A extends object> = (
  scope: SceneContext & Hooks<A> & { config: Readonly<ElementConfig> }
) => () => void;
export type SignalStage<A extends object> = ThreeStage & { readonly api: A; whenRendered(): Promise<void> };

declare module 'motmot/core' {
  interface MotTargets {
    <P extends object = {}, A extends object = {}>(
      target: 'three',
      setup: ObjectSetup<P, A>,
      options?: InstanceOptions
    ): Factory<P, A>;
    <A extends object = {}>(target: 'scene', setup: SceneSetup<A>): (config: ElementConfig) => SignalStage<A>;
  }
}

// One observer per mounted key. The shared Reactivity implementation owns
// dynamic dependencies, computed ordering and publication on successful reads.
class Scope {
  private mounts?: Mount[];
  private cleanups?: Cleanup[];
  private owned?: { dispose(): void }[];
  private ready = false;
  private dead = false;
  private observer?: ReturnType<ThreeComponent['view']['signalEffect' | 'signalObserver']>;
  execute?: () => void;
  constructor(private host: ThreeComponent | ThreeStage) {
    this.observer = host.view.signalEffect?.() ?? host.view.signalObserver();
  }
  private check() {
    if (this.ready || this.dead || this.host.disposed)
      throw Error('Register signals and lifecycle hooks during setup');
  }
  private keep<T extends { dispose(): void }>(item: T) {
    (this.owned ??= []).push(item);
    return item;
  }
  start<C extends ObjectContext | SceneContext, A extends object>(
    context: C,
    child: Hooks<A>['child'],
    expose: (api: A) => void,
    after: (fn: Cleanup) => void,
    defer: (publish: Cleanup | { publish(): void }) => void,
    setup: (scope: C & Hooks<A>) => Render<object>
  ) {
    // Extend the per-instance context in place. Setup may retain the
    // destructured functions, so each captures its own lifetime.
    const api = context as C & Hooks<A>;
    api.signal = (initial) => {
      this.check();
      return this.keep(this.observer!.localSignal(initial));
    };
    api.computed = (read) => {
      this.check();
      return this.keep(computed(read));
    };
    api.onCleanup = (fn) => {
      this.check();
      (this.cleanups ??= []).push(fn);
    };
    api.onMount = (fn) => {
      this.check();
      (this.mounts ??= []).push(fn);
    };
    api.expose = (value) => {
      this.check();
      expose(value);
    };
    api.find = (type, key) => {
      const part = this.host.childMap[key];
      return part && !part.disposed && part.constructor === type
        ? (part as InstanceType<typeof type>)
        : undefined;
    };
    api.child = child;
    let render;
    try {
      render = untracked(() => setup(api));
      if (typeof render !== 'function') throw TypeError('Setup must return a render function');
    } catch (error) {
      this.dispose();
      throw error;
    } finally {
      this.ready = true;
    }
    if (this.mounts && !this.dead) after(() => this.mount());
    const view = this.host.view;
    const observer = this.observer;
    if (!observer) return () => {};
    if (!('bind' in observer)) {
      // A pre-compiler core still owns subscription and retry semantics.
      const update = () => {
        const result: unknown = render(view.signalProps!);
        if (result && typeof (result as Promise<unknown>).then === 'function')
          throw TypeError('3D updates must be synchronous');
      };
      return () => observer.track(update, defer);
    }
    observer.bind(render, defer);
    return (this.execute = () => observer.run(view.signalProps!));
  }

  private mount() {
    const mounts = this.mounts;
    this.mounts = undefined;
    if (!mounts || this.dead) return;
    let failed: { error: unknown } | undefined;
    for (const fn of mounts) {
      if (this.dead) break;
      try {
        const stop = fn();
        if (typeof stop === 'function') {
          if (this.dead) stop();
          else (this.cleanups ??= []).push(stop);
        }
      } catch (error) {
        failed ??= { error };
      }
    }
    if (failed) throw failed.error;
  }
  dispose() {
    if (this.dead) return;
    this.dead = true;
    this.observer!.dispose();
    this.observer = this.execute = undefined;
    let failed: { error: unknown } | undefined;
    if (this.cleanups)
      for (let i = this.cleanups.length - 1; i >= 0; i--) {
        try {
          untracked(this.cleanups[i]);
        } catch (error) {
          failed ??= { error };
        }
      }
    if (this.owned) for (const value of this.owned) value.dispose();
    this.owned = this.cleanups = this.mounts = undefined;
    if (failed) throw failed.error;
  }
}

const empty = Object.freeze({});
// Component identity is the returned definition, scoped to the declaring parent.
// Reuse the retained renderer's keys, transactional children and resource pool.
registerTarget(
  'three',
  (setup, options) =>
    class extends ThreeComponent {
      static readonly [instanceDefault] = (options as InstanceOptions | undefined)?.instance;
      api: object = empty;
      constructor(config: ElementConfig, instanced = false) {
        super(config, instanced);
        this.state = this.view.state.proxy;
        this.view.signalProps = empty;
      }
      render(context: ObjectContext) {
        return (this.renderScope = new Scope(this)).start(
          context,
          this.child.bind(this),
          (api) => (this.api = api),
          this.afterSubmit.bind(this),
          this.deferSubscription,
          setup as ObjectSetup<object, object>
        );
      }
    }
);
registerTarget('scene', (setup) => {
  class Stage extends ThreeStage {
    api: object = empty;
    whenRendered() {
      return this.view.frames.completion ?? Promise.resolve();
    }
    render(context: SceneContext) {
      this.view.signalProps = empty;
      return (this.renderScope = new Scope(this)).start(
        Object.assign(context, { config: this.config }),
        this.child.bind(this),
        (api) => (this.api = api),
        this.afterSubmit.bind(this),
        this.deferSubscription,
        setup as SceneSetup<object>
      );
    }
  }
  return (config: ElementConfig) => new Stage(config);
});

// Importing the renderer also registers these targets for component() from @kinyo/ui.
export const component = renderTarget as MotTargets;
/** @deprecated Use component() for new code. */
export const mot = component;
