import type { Values } from '../types';
import { getCurrentRenderElement } from '../store/global';
import type { View } from './view';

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
  private hasKey(key: PropertyKey) {
    return this.first === key || this.second === key || this.rest?.has(key);
  }
  intersects(keys: Changes) {
    if (keys === undefined) return false;
    if (keys === this.first || keys === this.second) return true;
    if (!Array.isArray(keys)) return !!this.rest?.has(keys);
    for (const key of keys) if (this.hasKey(key)) return true;
    return false;
  }
}

// Proxies remain stable even when callers destructure props/state in render().
export class Inputs extends Reads implements ProxyHandler<Values> {
  // Start with the same empty shape at every site. Clearing its prototype
  // before the first write preserves fast field storage on V8, while keeping
  // "__proto__" and inherited property names ordinary data keys.
  private readonly storage: Values = Object.setPrototypeOf({}, null);
  private recording?: Reads;
  private propCount?: number;
  declare readonly proxy: Values;
  constructor(private readonly owner?: View) {
    super();
    // The get trap is by far the hottest one. Keep a shared function in
    // an own slot so reads need no walk up the handler prototype chain.
    this.get = Inputs.prototype.get;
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
    if (!this.owner) return false;
    const exists = key in target;
    if (exists && Object.is(Reflect.get(target, key), value)) return true;
    if (!Reflect.set(target, key, value)) return false;
    this.owner.inputChanged(exists ? key : [key, shape]);
    return true;
  }
  deleteProperty(target: Values, key: PropertyKey) {
    if (!this.owner) return false;
    if (!(key in target)) return true;
    if (!Reflect.deleteProperty(target, key)) return false;
    this.owner.inputChanged([key, shape]);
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
    if (this.owner && getCurrentRenderElement()?.view !== this.owner && this.owner.observe(key)) return;
    this.recording?.add(key);
  }
  // Consume enumerable string keys exactly once, including getters. A
  // getter can perform a nested declaration before the outer one commits.
  initializeProps(values: object) {
    const entries = Object.entries(values);
    if (this.propCount !== undefined || Object.keys(this.storage).length) {
      this.propCount = entries.length;
      this.patchEntries(entries, true);
      return this.snapshot();
    }
    this.propCount = entries.length;
    for (const [key, value] of entries) this.storage[key] = value;
    return Object.freeze(Object.fromEntries(entries));
  }
  snapshot() {
    return Object.freeze({ ...this.storage });
  }
  restart() {
    this.clear();
    this.recording = this;
  }
  collect(reads?: Reads) {
    this.recording = reads;
  }
  patch(values: object, replace = false): Changes {
    if (!replace) return this.write(values as Values);
    // Materialize all entries before changing storage. A throwing getter
    // must leave the previous top-level values and pending frame intact.
    if (!this.owner && this.propCount !== undefined && this.propCount <= 2)
      return this.smallProps(values as Values);
    const entries = Object.entries(values);
    if (!this.owner) {
      // Read-only props can change only through patch(). Repeated declarations
      // with the same keys and values need no separate deletion scan.
      if (this.propCount === entries.length && this.matches(entries)) return;
      this.propCount = entries.length;
    }
    return this.patchEntries(entries, replace);
  }

  // Repeated declarations usually keep the same small prop record.
  // Capture the first two enumerable entries in registers, preserving
  // descriptor/getter order. Only compare *after* every getter has run:
  // even the last getter can synchronously replace this entire record.
  private smallProps(values: Values) {
    let a: string | undefined, b: string | undefined, x: unknown, y: unknown;
    let entries: [string, unknown][] | undefined;
    for (const key of Object.getOwnPropertyNames(values)) {
      if (!Object.prototype.propertyIsEnumerable.call(values, key)) continue;
      const value = values[key];
      if (a === undefined) {
        a = key;
        x = value;
      } else if (b === undefined) {
        b = key;
        y = value;
      } else
        (entries ??= [
          [a, x],
          [b, y],
        ]).push([key, value]);
    }
    if (!entries) {
      const store = this.storage;
      if (
        this.propCount === (a === undefined ? 0 : b === undefined ? 1 : 2) &&
        (a === undefined || (Object.is(x, store[a]) && (x !== undefined || a in store))) &&
        (b === undefined || (Object.is(y, store[b]) && (y !== undefined || b in store)))
      )
        return;
      entries =
        a === undefined
          ? []
          : b === undefined
          ? [[a, x]]
          : [
              [a, x],
              [b, y],
            ];
    }
    this.propCount = entries.length;
    return this.patchEntries(entries, true);
  }

  // The common one-key write needs no [key, value] pairs. Keep the
  // Object.entries enumeration order for proxies and throwing getters,
  // including descriptor checks interleaved with value reads.
  write(source: Values): Changes {
    const keys = Object.getOwnPropertyNames(source);
    if (!keys.length) return;
    if (keys.length === 1) {
      const key = keys[0];
      if (!Object.prototype.propertyIsEnumerable.call(source, key)) return;
      const value = source[key];
      // A later full declaration must check for keys added by a merge.
      // Invalidate only after evaluating getters, which may re-enter patch().
      if (this.propCount !== undefined) this.propCount = undefined;
      const store = this.storage;
      // A defined value proves membership. Only an undefined field needs
      // a second lookup to distinguish a missing dependency from a no-op.
      const previous = store[key];
      if (previous === undefined && !(key in store)) {
        store[key] = value;
        return [key, shape];
      }
      if (Object.is(previous, value)) return;
      store[key] = value;
      return key;
    }
    const entries: [string, unknown][] = [];
    for (const key of keys)
      if (Object.prototype.propertyIsEnumerable.call(source, key)) entries.push([key, source[key]]);
    if (this.propCount !== undefined) this.propCount = undefined;
    return this.patchEntries(entries, false);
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
