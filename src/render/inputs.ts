import type { Values } from '../types';

// Keep props and state in separate read sets. A key can be used directly
// without allocating a prefixed string, even when both inputs use that key.
const shape = Symbol('enumerable keys');
export type Changes = PropertyKey | PropertyKey[] | undefined;

// Most layers read just a field or two from each input. Keep those slots
// across frames and only allocate a Set for larger dependency lists.
export class Reads {
  private first?: PropertyKey;
  private second?: PropertyKey;
  private declare rest?: Set<PropertyKey>;

  add(key: PropertyKey) {
    if (this.first === key || this.second === key) return;
    if (this.first === undefined) this.first = key;
    else if (this.second === undefined) this.second = key;
    else (this.rest ??= new Set()).add(key);
  }
  clear() {
    this.first = this.second = undefined;
    this.rest?.clear();
  }
  private has(key: PropertyKey) {
    return this.first === key || this.second === key || this.rest?.has(key);
  }
  intersects(keys: Changes) {
    if (keys === undefined) return false;
    if (!Array.isArray(keys)) return !!this.has(keys);
    for (const key of keys) if (this.has(key)) return true;
    return false;
  }
}

// Proxies remain stable even when callers destructure props/state in render().
export class Inputs implements ProxyHandler<Values> {
  private storage: Values = Object.create(null);
  private declare recording?: Reads;
  private declare propCount?: number;
  declare readonly proxy: Values;
  constructor(
    private readonly onWrite?: (keys: Changes) => void,
    private readonly observedElsewhere?: (key: PropertyKey) => boolean
  ) {
    // Share the traps across components instead of allocating a closure
    // for every operation on both proxies at mount time.
    this.proxy = new Proxy(this.storage, this);
  }

  get(target: Values, key: PropertyKey) {
    this.track(key);
    return target[key as string];
  }
  has(target: Values, key: PropertyKey) {
    this.track(key);
    return Reflect.has(target, key);
  }
  ownKeys(target: Values) {
    this.track(shape);
    return Reflect.ownKeys(target);
  }
  getOwnPropertyDescriptor(target: Values, key: PropertyKey) {
    this.track(key);
    return Reflect.getOwnPropertyDescriptor(target, key);
  }
  set(target: Values, key: PropertyKey, value: unknown) {
    if (!this.onWrite) return false;
    const exists = key in target;
    if (exists && Object.is(Reflect.get(target, key), value)) return true;
    if (!Reflect.set(target, key, value)) return false;
    this.onWrite(exists ? key : [key, shape]);
    return true;
  }
  deleteProperty(target: Values, key: PropertyKey) {
    if (!this.onWrite) return false;
    if (!(key in target)) return true;
    if (!Reflect.deleteProperty(target, key)) return false;
    this.onWrite([key, shape]);
    return true;
  }
  // Inputs are plain records. Do not allow bypassing change tracking.
  defineProperty() {
    return false;
  }
  setPrototypeOf() {
    return false;
  }
  preventExtensions() {
    return false;
  }

  private track(key: PropertyKey) {
    if (!this.observedElsewhere?.(key)) this.recording?.add(key);
  }
  collect(reads?: Reads) {
    this.recording = reads;
  }
  patch(values: object, replace = false): Changes {
    // Materialize all entries before changing storage. A throwing getter
    // must leave the previous top-level values and pending frame intact.
    const entries = Object.entries(values);
    if (!this.onWrite) {
      // Read-only props can change only through patch(). Repeated declarations
      // with the same keys and values need no separate deletion scan.
      if (replace && this.propCount === entries.length && this.matches(entries)) return;
      this.propCount = replace ? entries.length : undefined;
    }
    if (!replace && entries.length === 1) {
      const key = entries[0][0],
        value = entries[0][1];
      const exists = key in this.storage;
      if (exists && Object.is(this.storage[key], value)) return;
      this.storage[key] = value;
      return exists ? key : [key, shape];
    }
    return this.patchEntries(entries, replace);
  }

  private matches(entries: [string, unknown][]) {
    for (const [key, value] of entries) {
      if (!Object.is(this.storage[key], value) || (value === undefined && !(key in this.storage)))
        return false;
    }
    return true;
  }

  private patchEntries(entries: [string, unknown][], replace: boolean): Changes {
    let changed: PropertyKey[] | undefined;
    if (replace) {
      // A new declaration supplies the full props, unlike a setState patch.
      for (const key in this.storage) {
        if (!entries.some(([field]) => field === key)) {
          delete this.storage[key];
          (changed ??= []).push(shape, key);
        }
      }
    }
    for (const [key, value] of entries) {
      if (!(key in this.storage)) (changed ??= []).push(shape);
      else if (Object.is(this.storage[key], value)) continue;
      this.storage[key] = value;
      (changed ??= []).push(key);
    }
    return changed;
  }
}
