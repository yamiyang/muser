import { RenderNode, type ElementConfig, type Painter } from 'motmot/core';
import { computed, Observer, signal, runLifecycle } from './reactivity';
import { normalize, type Props } from './primitives';
import type { ControlProps, Node } from './nodes';
import type { Setup, Release } from './native';

/** Physical resources start on first placement and survive clipping and keyed moves. */
export interface LayerScope<P extends object> extends Pick<Setup, 'signal' | 'computed' | 'onCleanup'> {
  readonly node: RenderNode<P>;
  readonly props: Readonly<P>;
  onMount(start: () => void | Release): void;
  /** Reconcile external resources with committed props before collecting paint reads. */
  beforePaint(fn: () => void): void;
  invalidate(): Promise<void>;
}
export interface LayerOptions<P extends object>
  extends Pick<ControlProps<P>, 'measureContent' | 'resolveStyle'> {
  width?: number;
  height?: number;
  focusable?: boolean;
}
export type LayerSetup<P extends object> = (scope: LayerScope<P>) => Painter;
export interface LayerSurface<T extends RenderNode> {
  new (config?: ElementConfig): T;
  readonly focusable: boolean;
}
export interface LayerComponent<P extends object> {
  (props: P & Props & { coverPadding?: boolean }): Node;
  /** For physical composition inside another brush painter. */
  readonly surface: LayerSurface<RenderNode<P>>;
}

// Invalidation belongs to the owning canvas. Do not keep an app alive through
// a retained layer after unmount, or wait for animations in another root.
const roots = new WeakMap<RenderNode, (frame: Promise<void>) => void>();
export function trackLayerFrames(root: RenderNode, track: (frame: Promise<void>) => void) {
  roots.set(root, track);
  return () => {
    roots.delete(root);
  };
}

type LayerProps<P> = P & Props & { coverPadding?: boolean };
type Factory<P> = (props: LayerProps<P>) => Node;
export function layer<P extends object>(
  setup: LayerSetup<P>,
  options: LayerOptions<P>,
  declare: (render: Factory<P>) => Factory<P>
): LayerComponent<P> {
  const { width = 0, height = 0, measureContent, resolveStyle } = options;
  const measure = measureContent ? undefined : () => ({ width, height });
  class Surface extends RenderNode<P> {
    static readonly focusable = !!options.focusable;
    private releases: Release[] = [];
    private draw?: Painter;
    constructor(config: ElementConfig = {}) {
      super({ alpha: true, ...config });
    }
    buildRenderer(): Painter {
      if (this.draw) return this.draw;
      const prepare: Release[] = [];
      const starts: Array<() => void | Release> = [];
      let open = true;
      const check = () => {
        if (!open || this.disposed) throw Error('Register layer resources during setup');
      };
      const own = <T extends { dispose(): void }>(value: T) => {
        this.releases.push(() => value.dispose());
        return value;
      };
      // Explicit invalidation (e.g. media or gestures) and signal changes
      // participate in the same app.flush() boundary.
      const invalidate = () => {
        if (this.disposed) return Promise.resolve();
        let root: RenderNode = this;
        while (root.renderParent) root = root.renderParent;
        const frame = this.view.requestPaint();
        const track = roots.get(root);
        if (track) track(frame);
        else void frame.catch(console.error);
        return frame;
      };
      const observer = own(new Observer(invalidate, { readOnly: true }));
      try {
        const paint = setup({
          props: this.props,
          node: this,
          signal: (value) => {
            check();
            return own(signal(value));
          },
          computed: (read) => {
            check();
            return own(computed(read));
          },
          beforePaint: (fn) => {
            check();
            prepare.push(fn);
          },
          onMount: (fn) => {
            check();
            starts.push(fn);
          },
          onCleanup: (fn) => {
            check();
            this.releases.push(fn);
          },
          invalidate,
        });
        open = false;
        if (typeof paint !== 'function') throw TypeError('Layer setup must return a painter');
        for (const start of starts) {
          if (this.disposed) break;
          const release = runLifecycle(start);
          if (typeof release === 'function') {
            if (this.disposed) runLifecycle(release);
            else this.releases.push(release);
          }
        }
        return (this.draw = (brush) => {
          for (const sync of prepare) runLifecycle(sync);
          if (!this.disposed) observer.track(() => paint(brush));
        });
      } catch (error) {
        try {
          this.destroy();
        } catch (cleanup) {
          throw Object.assign(new Error('Layer setup and cleanup failed'), { error, cleanup });
        }
        throw error;
      } finally {
        open = false;
      }
    }
    destroyed() {
      const cleanup = this.releases.splice(0).reverse();
      this.draw = undefined;
      let failure: { error: unknown } | undefined;
      for (const release of cleanup) {
        try {
          runLifecycle(release);
        } catch (error) {
          failure ??= { error };
        }
      }
      if (failure) throw failure.error;
    }
  }
  const component = declare((input) => {
    const { key, ref, testId, onMount, style, semantics, className } = normalize(input);
    const props: ControlProps<P> = {
      component: Surface,
      props: input,
      key,
      ref,
      testId,
      onMount,
      style,
      semantics,
      className,
      disabled: 'disabled' in input && input.disabled === true,
      coverPadding: input.coverPadding,
      measure,
      measureContent,
      resolveStyle,
    };
    return { type: 'layer', props, children: [] };
  });
  return Object.assign(component, { surface: Surface });
}
