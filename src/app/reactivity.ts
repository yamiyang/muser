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

// Most painters read one signal. Keep the first edge and its original
// version inline. Every collection still gets a distinct draft, including
// re-reads of the same source, so rollback and in-flight dispatch stay isolated.
class Reads {
  first?: Source;
  version = 0;
  rest?: Map<Source, number>;

  add(source: Source) {
    if (!this.first) {
      this.first = source;
      this.version = source.version;
    } else if (this.first !== source && !this.rest?.has(source)) {
      (this.rest ??= new Map()).set(source, source.version);
    }
  }

  has(source: Source) {
    return this.first === source || this.rest?.has(source);
  }

  delete(source: Source) {
    if (this.first === source) this.first = undefined;
    else this.rest?.delete(source);
  }

  detach(sub: Subscription, keep?: Reads) {
    if (this.first && !keep?.has(this.first)) this.first.remove(sub);
    if (this.rest) for (const source of this.rest.keys()) if (!keep?.has(source)) source.remove(sub);
  }
}

const emptyReads = new Reads();
let collecting: Reads | undefined;
let readOnly = false;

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

function publishGraph(source: Source) {
  // Iterating a Set visits each appended entry once, including shared nodes
  // in a diamond. This queue avoids recursion for deep derived chains.
  const changed = new Set([source]);
  const affected = new Map<Subscription, Reads>();
  function visit(sub: Subscription) {
    if (sub.target instanceof Source) {
      if (changed.has(sub.target)) return;
      sub.target.dirty = true;
      sub.target.version++;
      changed.add(sub.target);
    } else affected.set(sub, sub.reads);
  }
  for (const node of changed) {
    if (node.single) visit(node.single);
    else node.many?.forEach(visit);
  }
  let failure: { error: unknown } | undefined;
  for (const [sub, reads] of affected) {
    if (source.disposed) break;
    // An earlier callback can dispose a derived input or re-track its consumer.
    if (sub.disposed || reads !== sub.reads || !intersects(reads, changed)) continue;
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
  const rest = reads.rest;
  if (!rest) return false;
  const [smaller, larger] = rest.size < changed.size ? [rest, changed] : [changed, rest];
  for (const source of smaller.keys()) if (larger.has(source)) return true;
  return false;
}

class Subscription {
  reads = emptyReads;
  disposed = false;
  private tracking = false;
  private notifying = false;

  constructor(readonly target: Source | (() => void), private readonly pure = target instanceof Source) {}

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

  collect<T>(fn: () => T) {
    if (this.disposed) throw Error('Cannot track after disposal');
    if (this.tracking) throw Error('Cyclic reactive read');
    const previous = collecting,
      previousReadOnly = readOnly;
    const draft = new Reads();
    this.tracking = true;
    collecting = draft;
    readOnly ||= this.pure;
    try {
      return { value: fn(), draft };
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

  commit(draft: Reads) {
    if (this.disposed) return;
    if (this.reads !== emptyReads) this.reads.detach(this, draft);
    let stale = draft.first && this.attach(draft, draft.first, draft.version);
    if (draft.rest)
      for (const [source, version] of draft.rest) if (this.attach(draft, source, version)) stale = true;
    this.reads = draft;
    // An input could have changed while a new declaration was being validated.
    if (stale) this.notify();
  }

  dispose() {
    this.disposed = true;
    if (this.reads === emptyReads) return;
    this.reads.detach(this);
    // A retained stage may still reference this draft after committing.
    this.reads.first = this.reads.rest = undefined;
    this.reads = emptyReads;
  }
}

/** Collect reads synchronously. The owner chooses how and when to render. */
export class Observer {
  private readonly subscription: Subscription;
  private generation = 0;
  constructor(invalidate: () => void, options?: { readOnly?: boolean }) {
    this.subscription = new Subscription(invalidate, options?.readOnly);
  }
  /** Only the latest successful draft can commit. Rollback leaves live reads intact. */
  stage<T>(fn: () => T) {
    const { value, draft } = this.subscription.collect(fn);
    const generation = ++this.generation;
    let open = true;
    return {
      value,
      commit: () => {
        if (!open || generation !== this.generation) return;
        open = false;
        this.subscription.commit(draft);
      },
      rollback: () => {
        open = false;
      },
    };
  }
  track<T>(fn: () => T): T {
    const { value, draft } = this.subscription.collect(fn);
    this.generation++;
    this.subscription.commit(draft);
    return value;
  }
  dispose() {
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

// Share the value descriptor across instances. The source is still local
// to the owner, including when update/dispose are passed as callbacks.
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
        const result = subscription.collect(read);
        subscription.commit(result.draft);
        value = result.value;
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
