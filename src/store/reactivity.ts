import { transformOf } from './program';

/** A value owned by a component scope. Updates replace it atomically. */
export interface Signal<T> {
  value: T;
  update(fn: (previous: T) => T): void;
  dispose(): void;
}

export interface Computed<T> {
  readonly value: T;
  dispose(): void;
}

// Two inputs cover most transforms. Record the version of each first read,
// including when the same source is accessed again after a write.
class Reads {
  first?: Source;
  version = 0;
  second?: Source;
  secondVersion = 0;
  rest?: Map<Source, number>;
  local?: LocalOwner;
  mask = 0;

  add(source: Source) {
    if (!this.first) {
      this.first = source;
      this.version = source.version;
    } else if (this.first !== source && this.second !== source) {
      if (!this.second) {
        this.second = source;
        this.secondVersion = source.version;
      } else if (!this.rest?.has(source)) (this.rest ??= new Map()).set(source, source.version);
    }
  }

  has(source: Source) {
    return this.first === source || this.second === source || this.rest?.has(source);
  }

  delete(source: Source) {
    if (this.first === source) this.first = undefined;
    else if (this.second === source) this.second = undefined;
    else this.rest?.delete(source);
  }

  detach(sub: Subscription, keep?: Reads) {
    if (this.first && !keep?.has(this.first)) this.first.remove(sub);
    if (this.second && !keep?.has(this.second)) this.second.remove(sub);
    if (this.rest) for (const source of this.rest.keys()) if (!keep?.has(source)) source.remove(sub);
  }
}

const emptyReads = new Reads();
// Only synchronous, unchanged collections may return an unpublished draft.
// Claim it before running user code so nested observers get their own draft.
let spare: Reads | undefined;
function recycle(draft: Reads) {
  spare = draft;
}
let collecting: Reads | undefined;
let readOnly = false;

/** Run nested setup or cleanup without subscribing the enclosing render.
 * Keep read-only guards active even when dependency collection is paused. */
export function untracked<T>(fn: () => T): T {
  if (!collecting) return fn();
  const previous = collecting;
  collecting = undefined;
  try {
    return fn();
  } finally {
    collecting = previous;
  }
}

class Source {
  single?: Subscription;
  many?: Set<Subscription>;
  version = 0;
  disposed = false;
  dirty = true;

  read() {
    if (collecting && !this.disposed) collecting.add(this);
  }

  subscribe(sub: Subscription) {
    if (this.many) this.many.add(sub);
    else if (this.single) {
      this.many = new Set([this.single, sub]);
      this.single = undefined;
    } else this.single = sub;
  }

  remove(sub: Subscription) {
    if (this.single === sub) this.single = undefined;
    else if (this.many?.delete(sub) && this.many.size === 1) {
      this.single = this.many.values().next().value;
      this.many = undefined;
    }
  }

  dispose() {
    this.disposed = true;
    this.single?.reads.delete(this);
    if (this.many) for (const subscription of this.many) subscription.reads.delete(this);
    this.single = this.many = undefined;
  }
}

// Mark every derived cache first. A consumer reading both a source and its
// derived value must always see a consistent pair, regardless of read order.
function publish(source: Source) {
  source.version++;
  if (typeof source.single?.target === 'function') return source.single.notify();
  if (!source.single && !source.many) return;
  publishGraph(source);
}

function publishGraph(source: Source, local?: Subscription) {
  // Iterating a Set visits each appended entry once, including shared nodes
  // in a diamond. This queue avoids recursion for deep derived chains.
  const changed = new Set([source]);
  // Re-tracking an unchanged pair can keep its Reads object. A commit,
  // including one with identical sources, invalidates an older notification.
  const affected = new Map<Subscription, number>();
  function visit(sub: Subscription) {
    if (sub.target instanceof Source) {
      if (changed.has(sub.target)) return;
      sub.target.dirty = true;
      sub.target.version++;
      changed.add(sub.target);
    } else affected.set(sub, sub.revision);
  }
  if (local) visit(local);
  for (const node of changed) {
    if (node.single) visit(node.single);
    else node.many?.forEach(visit);
  }
  let failure: { error: unknown } | undefined;
  for (const [sub, revision] of affected) {
    if (source.disposed) break;
    // An earlier callback can dispose a derived input or re-track its consumer.
    if (sub.disposed || revision !== sub.revision || (sub !== local && !intersects(sub.reads, changed)))
      continue;
    try {
      sub.notify();
    } catch (error) {
      failure ??= { error };
    }
  }
  if (failure) throw failure.error;
}

function intersects(reads: Reads, changed: Set<Source>) {
  if (reads.first && changed.has(reads.first)) return true;
  if (reads.second && changed.has(reads.second)) return true;
  const rest = reads.rest;
  if (!rest) return false;
  const [smaller, larger] = rest.size < changed.size ? [rest, changed] : [changed, rest];
  for (const source of smaller.keys()) if (larger.has(source)) return true;
  return false;
}

const detached = () => {};
class Subscription {
  reads = emptyReads;
  revision = 0;
  disposed = false;
  private tracking = false;
  private notifying = false;

  constructor(public target: Source | (() => void), readonly readOnly = target instanceof Source) {}

  notify() {
    if (typeof this.target !== 'function') return;
    if (this.notifying) throw Error('Cyclic reactive invalidation');
    this.notifying = true;
    const previous = collecting;
    collecting = undefined;
    try {
      this.target();
    } finally {
      collecting = previous;
      this.notifying = false;
    }
  }

  collect<T>(fn: () => T, draft: Reads) {
    if (this.disposed) throw Error('Cannot track after disposal');
    if (this.tracking) throw Error('Cyclic reactive read');
    const previous = collecting,
      previousReadOnly = readOnly;
    this.tracking = true;
    collecting = draft;
    readOnly ||= this.readOnly;
    try {
      return fn();
    } finally {
      collecting = previous;
      readOnly = previousReadOnly;
      this.tracking = false;
    }
  }

  private attach(draft: Reads, source: Source, version: number) {
    if (source.disposed) {
      draft.delete(source);
      return false;
    }
    if (!this.reads.has(source)) source.subscribe(this);
    return source.version !== version;
  }

  // Unchanged edges are already live. There is no proposed graph change
  // to publish or roll back, even inside a larger scene transaction.
  reuse(draft: Reads) {
    if (
      draft.rest ||
      this.reads.rest ||
      this.reads.first !== draft.first ||
      this.reads.second !== draft.second ||
      (draft.first && draft.first.version !== draft.version) ||
      (draft.second && draft.second.version !== draft.secondVersion)
    )
      return false;
    this.revision++;
    draft.first = draft.second = undefined;
    recycle(draft);
    return true;
  }

  commit(draft: Reads) {
    if (this.disposed) return;
    this.revision++;
    if (this.reads !== emptyReads) this.reads.detach(this, draft);
    let stale = draft.first && this.attach(draft, draft.first, draft.version);
    if (draft.second && this.attach(draft, draft.second, draft.secondVersion)) stale = true;
    if (draft.rest)
      for (const [source, version] of draft.rest) if (this.attach(draft, source, version)) stale = true;
    this.reads = draft;
    // An input could have changed while a new declaration was being validated.
    if (stale) this.notify();
  }

  dispose() {
    this.disposed = true;
    // An exposed callback may outlive its scope. Release the closure over
    // the route (and therefore its root and former children) immediately.
    if (typeof this.target === 'function') this.target = detached;
    if (this.reads === emptyReads) return;
    this.reads.detach(this);
    // A retained stage may still reference this draft after committing.
    this.reads.first = this.reads.second = this.reads.rest = undefined;
    this.reads = emptyReads;
  }
}

/** Collect reads synchronously. The owner chooses how and when to render. */
export class Observer {
  private readonly subscription: Subscription;
  private generation = 0;
  private local?: LocalOwner;
  /** @internal Owner-local edges use one bit each. An external or computed
   * read still uses the regular dependency graph, independently of this mask. */
  localSignal<T>(initial: T) {
    if (!this.subscription.readOnly) throw Error('Local signals require a read-only renderer');
    if (this.subscription.disposed) throw Error('Cannot create state after disposal');
    const owner = (this.local ??= { mask: 0, count: 0, version: 0, subscriber: this.subscription });
    if (owner.count >= 31) return signal(initial);
    return new LocalSignal<T>().init(initial, owner, 1 << owner.count++);
  }
  constructor(invalidate: () => void, options?: { readOnly?: boolean }) {
    this.subscription = new Subscription(invalidate, options?.readOnly);
  }
  /** Only the latest successful draft can commit. Rollback leaves live reads intact. */
  stage<T>(fn: () => T) {
    const draft = new Reads();
    const value = this.subscription.collect(fn, draft);
    const generation = ++this.generation;
    let open = true;
    return {
      value,
      commit: () => {
        if (!open || generation !== this.generation) return;
        open = false;
        // stage() always collected the general graph.
        if (this.local) this.local.mask = 0;
        this.subscription.commit(draft);
      },
      rollback: () => {
        open = false;
      },
    };
  }
  /** Retained renderers may defer changed subscriptions until all siblings
   * succeed. Dropping the queued publish callbacks rolls back the change. */
  track<T>(fn: () => T, defer?: (publish: () => void) => void): T {
    const draft = spare ?? new Reads();
    spare = undefined;
    const local = this.local;
    draft.local = local;
    draft.mask = 0;
    const value = this.subscription.collect(fn, draft);
    draft.local = undefined;
    const generation = ++this.generation;
    const mask = draft.mask;
    if (local && local.mask === mask && !draft.first && this.subscription.reads === emptyReads) {
      // A local-only renderer can start reading foreign inputs at any time.
      // Those reads always set first and re-enter the full graph below.
      this.subscription.revision++;
      recycle(draft);
      return value;
    }
    const same = this.subscription.reuse(draft);
    if (!same || (local && local.mask !== mask)) {
      if (defer) this.defer(defer, same ? undefined : draft, generation, mask);
      else {
        if (local) local.mask = mask;
        if (!same) this.subscription.commit(draft);
      }
    }
    return value;
  }
  private defer(
    queue: (publish: () => void) => void,
    draft: Reads | undefined,
    generation: number,
    mask: number
  ) {
    const local = this.local;
    const version = local?.version;
    queue(() => {
      if (generation !== this.generation || this.subscription.disposed) return;
      this.generation++;
      if (local) local.mask = mask;
      if (draft) this.subscription.commit(draft);
      // A later, non-reactive sibling might have changed a newly read input.
      if (local && mask && local.version !== version) this.subscription.notify();
    });
  }
  dispose() {
    if (this.local) {
      this.local.mask = 0;
      this.local.subscriber = undefined;
      this.local = undefined;
    }
    this.subscription.dispose();
  }
}

// A retained child can mount or leave while its parent is drawing. Its
// resource hooks must not subscribe the parent or inherit its write guard.
export function runLifecycle<T>(fn: () => T): T {
  const reads = collecting,
    guard = readOnly;
  collecting = undefined;
  readOnly = false;
  try {
    return fn();
  } finally {
    collecting = reads;
    readOnly = guard;
  }
}

function checkWrite() {
  if (readOnly) throw Error('Cannot write state while computing, rendering or drawing');
}

// One per mounted owner. No signal array or global slot registry survives
// disposal. The mask is published with the other reads in the transaction.
export interface LocalOwner {
  notify?(): void;
  graph?(): Subscription;
  count: number;
  mask: number;
  subscriber?: Subscription;
  version: number;
}
type Commit = (() => void) | { publish(): void };
// Each instruction binds a live owner and the dependencies of its last
// successful render. Never retain a snapshot of the signal values or props.
export interface Instruction {
  readonly render: (props: object) => void;
  readonly mask: number;
  readonly transform: ReturnType<typeof transformOf>;
}

// Claimed by exactly one synchronous dispatch. A nested flush has its own
// scratch. Drafts escaping to a transaction cannot be reused by the next row.
export class EffectPass {
  draft = new Reads();
  readonly parent = collecting;
  readonly parentReadOnly = readOnly;
  loopRows = 0;
  executed = 0;
  transforms = 0;
  packed = 0;
  constructor(
    readonly program: {
      readonly code: readonly (Instruction | undefined)[];
      readonly columns?: SignalColumns;
      readonly valid: boolean;
    }
  ) {}
}

// A retained renderer has a fixed read-only operation and a transaction
// boundary. Compile each successful local read set to a bit mask. A switch
// to computed or foreign inputs promotes the *current* reads to the graph,
// without running application code a second time.
export abstract class RenderEffect implements LocalOwner {
  count = 0;
  mask = 0;
  version = 0;
  subscriber?: Subscription;
  private generation = 0;
  private reading = false;
  private operation?: (props: object) => void;
  private defer?: (publish: Commit) => void;
  private initialMask = 0;
  // The operation is bound once per mount. Cache its eligible mask with
  // the live owner to avoid walking through the instruction on each row.
  private loopMask = 0;

  abstract notify(): void;
  graph() {
    return (this.subscriber ??= new Subscription(() => this.notify(), true));
  }
  localSignal<T>(initial: T): Signal<T> {
    if (this.count >= 31) return signal(initial);
    return reserve<T>().init(initial, this, 1 << this.count++);
  }
  bind(operation: (props: object) => void, defer: (publish: Commit) => void) {
    this.loopMask = 0;
    this.operation = operation;
    this.defer = defer;
  }
  compile(): Instruction | undefined {
    const render = this.operation;
    if (!render || this.subscriber || !this.mask) return;
    const transform = transformOf(render);
    if (transform?.loop) this.loopMask = this.mask;
    return { render, mask: this.mask, transform };
  }

  // The generated loop never speculates. Open the collector before
  // reading even the first argument. A custom getter or a native callback
  // can introduce additional subscriptions on any row.
  beginRow(pass: EffectPass) {
    if (!this.loopMask || this.mask !== this.loopMask || this.subscriber || this.reading) return false;
    this.reading = true;
    const draft = pass.draft;
    draft.mask = 0;
    draft.local = this;
    collecting = draft;
    readOnly = true;
    return true;
  }

  closeRow(pass: EffectPass, success: boolean) {
    const draft = pass.draft;
    collecting = pass.parent;
    readOnly = pass.parentReadOnly;
    draft.local = undefined;
    this.reading = false;
    if (!success) return;
    pass.loopRows++;
    if (!this.subscriber && !draft.first && draft.mask === this.mask) {
      this.generation++;
      return;
    }
    pass.draft = new Reads();
    this.stage(draft);
  }

  // Regular and compiled operations share one read-only scope and one
  // publication path. Native callbacks can add foreign dependencies, mount
  // children or throw. Never speculate and then replay application code.
  run(props: object, pass?: EffectPass, index = 0, target?: object) {
    const render = this.operation;
    if (!render) throw Error('Cannot draw a retired component');
    if (this.reading) throw Error('Cyclic reactive read');
    const op = pass?.program.code[index];
    if (
      pass &&
      (!op ||
        !pass.program.valid ||
        render !== op.render ||
        this.subscriber ||
        this.mask !== op.mask ||
        (op.transform && op.transform.target !== target))
    )
      pass = undefined;
    const draft = pass ? pass.draft : spare ?? new Reads();
    if (!pass) spare = undefined;
    const previous = collecting,
      previousReadOnly = readOnly;
    this.reading = true;
    collecting = draft;
    draft.local = this;
    draft.mask = 0;
    readOnly = true;
    try {
      let result: unknown;
      if (pass) pass.executed++;
      const transform = op?.transform;
      if (pass && transform) {
        pass.transforms++;
        const columns = pass.program.columns;
        if (columns) {
          pass.packed++;
          result = columns.kernel(target!, props, columns.values, index);
        } else result = transform.kernel(target!, props, transform.signals);
      } else {
        result = render(props);
      }
      if (result && typeof (result as Promise<unknown>).then === 'function')
        throw TypeError('3D updates must be synchronous');
    } finally {
      collecting = previous;
      readOnly = previousReadOnly;
      this.reading = false;
      draft.local = undefined;
    }
    if (!this.subscriber && !draft.first && draft.mask === this.mask) {
      this.generation++;
      if (!pass) recycle(draft);
      return;
    }
    // A draft that escapes into the transaction cannot be borrowed again.
    if (pass) pass.draft = new Reads();
    if (this.generation === 0 && this.version === 0 && !this.subscriber && !draft.first && this.operation) {
      // The first local read has no previous edges to detach. Queue the
      // record itself in declaration order, without allocating one closure
      // per newly mounted component. Retrying supersedes this publication.
      this.generation++;
      this.initialMask = draft.mask;
      recycle(draft);
      this.defer!(this);
      return;
    }
    this.stage(draft);
  }
  publish() {
    if (!this.operation || this.generation !== 1) return;
    this.generation++;
    this.mask = this.initialMask;
    if (this.version) this.notify();
  }
  private stage(draft: Reads) {
    if (!this.operation) return;
    const mask = draft.mask,
      generation = ++this.generation;
    const sub = draft.first ? this.graph() : this.subscriber;
    const same = !sub || sub.reuse(draft);
    if (!sub) recycle(draft);
    if (same && mask === this.mask) return;
    const version = this.version;
    this.defer!(() => {
      if (!this.operation || this.generation !== generation) return;
      this.generation++;
      this.mask = mask;
      if (!same) sub!.commit(draft);
      if (mask && this.version !== version) this.notify();
    });
  }
  dispose() {
    this.mask = 0;
    this.loopMask = 0;
    this.operation = this.defer = undefined;
    this.subscriber?.dispose();
    this.subscriber = undefined;
  }
}

// A local edge needs only the value and its bit. Allocate a graph node on
// the first foreign read (including a computed in the same component).
class LocalSignal<T> implements Signal<T> {
  #value?: T;
  #owner?: LocalOwner;
  #bit!: number;
  #source?: Source;
  #numbers?: Float64Array;
  #slot = 0;

  // An address is installed only after the whole operator has matched.
  // The signal keeps its identity and still owns its public descriptor.
  // The column is the sole storage while bound, including for -0 and NaN.
  static pack(signal: Signal<unknown>, numbers: Float64Array, slot: number) {
    if (
      !signal ||
      typeof signal !== 'object' ||
      !(#owner in signal) ||
      !signal.#owner ||
      signal.#numbers ||
      typeof signal.#value !== 'number'
    )
      return;
    numbers[slot] = signal.#value;
    signal.#value = undefined;
    signal.#numbers = numbers;
    signal.#slot = slot;
  }
  static unpack(signal: Signal<unknown>, numbers: Float64Array) {
    if (signal && typeof signal === 'object' && #owner in signal && signal.#numbers === numbers)
      signal.#detach();
  }
  #detach() {
    if (this.#numbers) {
      this.#value = this.#numbers[this.#slot] as T;
      this.#numbers = undefined;
    }
  }
  init(initial: T, owner: LocalOwner, bit: number) {
    this.#value = initial;
    this.#owner = owner;
    this.#bit = bit;
    return this;
  }
  constructor() {
    Object.defineProperty(this, 'value', localAccessor);
    this.update = (fn) => {
      if (!this.#owner) return;
      checkWrite();
      this.value = fn(this.#numbers ? (this.#numbers[this.#slot] as T) : this.#value!);
    };
    this.dispose = () => {
      this.#detach();
      this.#source?.dispose();
      this.#source = this.#owner = undefined;
    };
  }
  declare readonly update: Signal<T>['update'];
  declare readonly dispose: () => void;
  get value() {
    const owner = this.#owner;
    if (collecting && owner) {
      if (collecting.local === owner) collecting.mask |= this.#bit;
      else {
        if (!this.#source) {
          owner.graph?.();
          this.#source = new Source();
        }
        this.#source.read();
      }
    }
    return this.#numbers ? (this.#numbers[this.#slot] as T) : this.#value!;
  }
  set value(next: T) {
    const owner = this.#owner;
    const numbers = this.#numbers;
    if (!owner || Object.is(numbers ? numbers[this.#slot] : this.#value, next)) return;
    checkWrite();
    if (numbers && typeof next === 'number') numbers[this.#slot] = next;
    else {
      this.#numbers = undefined;
      this.#value = next;
    }
    owner.version++;
    const local = owner.mask & this.#bit;
    const source = this.#source;
    if (source) {
      if (!local) {
        publish(source);
        return;
      }
      source.version++;
      // Invalidate derived caches before notifying either route.
      if (source.single || source.many) {
        publishGraph(source, owner.subscriber);
        return;
      }
    }
    if (local) {
      if (owner.notify) owner.notify();
      else owner.subscriber?.notify();
    }
  }
}
// Only unused slots are held. Once initialized the signal is owned
// exclusively by the component, including after its subscription changes.
const unused: LocalSignal<unknown>[] = [];
function reserve<T>() {
  if (!unused.length) for (let i = 0; i < 128; i++) unused.push(new LocalSignal());
  return unused.pop()! as LocalSignal<T>;
}
const localAccessor = {
  ...Object.getOwnPropertyDescriptor(LocalSignal.prototype, 'value'),
  enumerable: true,
};

class Mutable<T> extends Source {
  constructor(public current: T) {
    super();
  }
  write(next: T) {
    if (this.disposed || Object.is(this.current, next)) return;
    checkWrite();
    this.current = next;
    publish(this);
  }
}
const storage = Symbol('signal');
const accessor = {
  enumerable: true,
  configurable: true,
  get<T>(this: { [storage]: Mutable<T> }) {
    const source = this[storage];
    source.read();
    return source.current;
  },
  set<T>(this: { [storage]: Mutable<T> }, next: T) {
    this[storage].write(next);
  },
};

export function signal<T>(initial: T): Signal<T> {
  const source = new Mutable(initial);
  const result = Object.defineProperty({}, storage, { value: source }) as Signal<T>;
  Object.defineProperty(result, 'value', accessor);
  result.update = (fn) => {
    if (source.disposed) return;
    checkWrite();
    source.write(fn(source.current));
  };
  result.dispose = () => source.dispose();
  return result;
}

export function computed<T>(read: () => T): Computed<T> {
  const source = new Source();
  const subscription = new Subscription(source);
  let value: T;
  return {
    get value() {
      if (source.disposed) throw Error('Cannot read a disposed computed value');
      if (source.dirty) {
        const draft = new Reads();
        const next = subscription.collect(read, draft);
        subscription.commit(draft);
        value = next;
        source.dirty = false;
      }
      source.read();
      return value;
    },
    dispose() {
      subscription.dispose();
      source.dispose();
    },
  };
}

type PackedKernel = NonNullable<NonNullable<Instruction['transform']>['packed']>;

// Store addresses, never shadow values. The accessor can be redefined
// between two rows, or return an object with observable coercion. Loading
// the public signal at each generated use handles both without speculative
// reads, descriptor checks or invalidation work on the signal write path.
export class SignalColumns {
  readonly values: Signal<unknown>[][];
  private numbers?: Float64Array[];

  release() {
    if (!this.numbers) return;
    for (let i = 0; i < this.values.length; i++)
      for (const signal of this.values[i]) LocalSignal.unpack(signal, this.numbers[i]);
    this.numbers = undefined;
  }

  private constructor(
    readonly kernel: PackedKernel,
    width: number,
    readonly loop: NonNullable<Instruction['transform']>['loop']
  ) {
    this.values = Array.from({ length: width }, () => []);
  }

  static bind(code: readonly (Instruction | undefined)[]) {
    const first = code[0]?.transform;
    if (!first?.packed || !first.signals.length) return;
    const plan = new SignalColumns(first.packed, first.signals.length, first.loop);
    for (let i = 0; i < code.length; i++) {
      const binding = code[i]?.transform;
      if (
        binding?.packed !== plan.kernel ||
        binding.loop !== plan.loop ||
        binding.signals.length !== plan.values.length
      )
        return;
      for (let j = 0; j < binding.signals.length; j++) plan.values[j].push(binding.signals[j]);
    }
    if (plan.loop) {
      plan.numbers = plan.values.map((column) => {
        const numbers = new Float64Array(column.length);
        for (let i = 0; i < column.length; i++) LocalSignal.pack(column[i], numbers, i);
        return numbers;
      });
    }
    return plan;
  }
}
