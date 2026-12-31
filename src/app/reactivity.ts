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

type Reads = Map<Source, number>;
let collecting: Reads | undefined;
let readOnly = false;

class Source {
  readonly subscribers = new Set<Subscription>();
  version = 0;
  disposed = false;
  dirty = true;

  read() {
    if (collecting && !this.disposed && !collecting.has(this)) collecting.set(this, this.version);
  }

  dispose() {
    this.disposed = true;
    for (const subscription of this.subscribers) subscription.reads.delete(this);
    this.subscribers.clear();
  }
}

// Mark every derived cache first. A consumer reading both a source and its
// derived value must always see a consistent pair, regardless of read order.
function publish(source: Source) {
  source.version++;
  if (!source.subscribers.size) return;
  if (source.subscribers.size === 1) {
    const only = source.subscribers.values().next().value!;
    if (typeof only.target === 'function') return only.notify();
  }
  // Iterating a Set visits each appended entry once, including shared nodes
  // in a diamond. This queue avoids recursion for deep derived chains.
  const changed = new Set([source]);
  const affected = new Map<Subscription, Reads>();
  for (const node of changed) {
    for (const sub of node.subscribers) {
      if (sub.target instanceof Source) {
        if (changed.has(sub.target)) continue;
        sub.target.dirty = true;
        sub.target.version++;
        changed.add(sub.target);
      } else affected.set(sub, sub.reads);
    }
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
  const [smaller, larger] = reads.size < changed.size ? [reads, changed] : [changed, reads];
  for (const source of smaller.keys()) if (larger.has(source)) return true;
  return false;
}

class Subscription {
  reads: Reads = new Map();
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
    const draft: Reads = new Map();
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

  commit(draft: Reads) {
    if (this.disposed) return;
    for (const source of this.reads.keys()) {
      if (!draft.has(source)) source.subscribers.delete(this);
    }
    let stale = false;
    for (const [source, version] of draft) {
      if (source.disposed) draft.delete(source);
      else {
        if (!this.reads.has(source)) source.subscribers.add(this);
        if (source.version !== version) stale = true;
      }
    }
    this.reads = draft;
    // An input could have changed while a new declaration was being validated.
    if (stale) this.notify();
  }

  dispose() {
    this.disposed = true;
    for (const source of this.reads.keys()) source.subscribers.delete(this);
    this.reads.clear();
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

function checkWrite() {
  if (readOnly) throw Error('Cannot write state while computing, rendering or drawing');
}

export function signal<T>(initial: T): Signal<T> {
  const source = new Source();
  let value = initial;
  function write(next: T) {
    if (source.disposed || Object.is(value, next)) return;
    checkWrite();
    value = next;
    publish(source);
  }
  return {
    get value() {
      source.read();
      return value;
    },
    set value(next: T) {
      write(next);
    },
    update(fn) {
      if (source.disposed) return;
      checkWrite();
      write(fn(value));
    },
    dispose() {
      source.dispose();
    },
  };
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
