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
    if (!Array.isArray(keys)) return !!this.hasKey(keys);
    for (const key of keys) if (this.hasKey(key)) return true;
    return false;
  }
}

// Proxies remain stable even when callers destructure props/state in render().
export class Inputs extends Reads implements ProxyHandler<Values> {
  // Keep null-prototype semantics (including "__proto__" as a normal key)
  // and allow records with the same fields to share a fast property layout.
  private readonly storage: Values = Object.setPrototypeOf({}, null);
  private recording?: Reads;
  private propCount?: number;
  declare readonly proxy: Values;
  constructor(private readonly owner?: View) {
    super();
    // Share the traps across components instead of allocating a closure
    // for every operation on both proxies at mount time.
    this.proxy = new Proxy(this.storage, this);
  }

  readonly get = Inputs.read;
  private static read(this: Inputs, target: Values, key: PropertyKey) {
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
  collect(reads?: Reads) {
    this.recording = reads;
  }
  patch(values: object, replace = false): Changes {
    if (!replace) return this.write(values as Values);
    // Materialize all entries before changing storage. A throwing getter
    // must leave the previous top-level values and pending frame intact.
    const entries = Object.entries(values);
    if (!this.owner) {
      // Read-only props can change only through patch(). Repeated declarations
      // with the same keys and values need no separate deletion scan.
      if (this.propCount === entries.length && this.matches(entries)) return;
      this.propCount = entries.length;
    }
    return this.patchEntries(entries, replace);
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
      if (!this.owner) this.propCount = undefined;
      const store = this.storage;
      if (key in store) {
        if (Object.is(store[key], value)) return;
        store[key] = value;
        return key;
      }
      store[key] = value;
      return [key, shape];
    }
    const entries: [string, unknown][] = [];
    for (const key of keys)
      if (Object.prototype.propertyIsEnumerable.call(source, key)) entries.push([key, source[key]]);
    if (!this.owner) this.propCount = undefined;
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
