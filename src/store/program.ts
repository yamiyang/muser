import type { Signal } from './reactivity';

// Shared kernels are emitted by the optional build transform. Keep the exact
// function returned by setup as the reference implementation for a cold,
// sparse or otherwise ineligible update. Nothing here imports Three.js.
type Operation = (props: object) => unknown;
type Kernel = (target: object, props: object, signals: readonly Signal<unknown>[]) => unknown;
/** @internal Generated loops own iteration. The core owns each row's
 * transaction, including any slow path requested by enter(). */
export interface TransformBatch {
  readonly order?: Uint32Array;
  readonly length: number;
  readonly targets: readonly object[];
  readonly inputs: readonly object[];
  readonly signals: Signal<unknown>[][];
  enter(index: number): boolean;
  leave(result: unknown): void;
}
type Loop = (batch: TransformBatch) => void;
/** A compiler-generated definition. Neither the template nor its code owns
 * a component. Only a root's active instance table holds row references. */
export interface InstanceTemplate {
  readonly fields: readonly (string | null)[];
  readonly render: (
    target: object,
    inputs: ArrayLike<unknown>[],
    signals: Signal<unknown>[][],
    lane: number
  ) => unknown;
}
interface Binding {
  readonly template?: () => InstanceTemplate;
  readonly loop?: Loop;
  readonly target: object;
  readonly packed?: (target: object, props: object, values: Signal<unknown>[][], index: number) => unknown;
  readonly kernel: Kernel;
  readonly signals: readonly Signal<unknown>[];
}
const transforms = new WeakMap<Operation, Binding>();

/** @internal Build compiler ABI. Metadata follows the lifetime of the closure. */
export function compiledTransform<P extends object, T extends object, S extends readonly Signal<unknown>[]>(
  original: (props: P) => unknown,
  signals: S,
  kernel: (target: T, props: P, signals: S) => unknown,
  target: T,
  packed?: (target: T, props: P, values: Signal<unknown>[][], index: number) => unknown,
  loop?: Loop,
  template?: () => InstanceTemplate
) {
  transforms.set(original as Operation, {
    signals,
    template,
    target,
    loop,
    kernel: kernel as Kernel,
    packed: packed as Binding['packed'],
  });
  return original;
}

export function transformOf(render: Operation) {
  return transforms.get(render);
}
