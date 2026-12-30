import type { Values } from '../types';

export type Reads = Set<string>;

// Proxies remain stable even when callers destructure props/state in render().
export class Inputs implements ProxyHandler<Values> {
  private storage: Values = Object.create(null);
  private declare recording?: Reads;
  declare readonly proxy: Values;
  private declare readonly shape: string;
  constructor(
    private readonly prefix: string,
    private readonly onWrite?: (keys: string[]) => void,
    private readonly observedElsewhere?: (key: string) => boolean
  ) {
    this.shape = 'keys:' + prefix;
    // Share the traps across components instead of allocating a closure
    // for every operation on both proxies at mount time.
    this.proxy = new Proxy(this.storage, this);
  }

  get(target: Values, key: PropertyKey) {
    this.track(key);
    return Reflect.get(target, key);
  }
  has(target: Values, key: PropertyKey) {
    this.track(key);
    return Reflect.has(target, key);
  }
  ownKeys(target: Values) {
    this.record(this.shape);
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
    const field = this.prefix + String(key);
    this.onWrite(exists ? [field] : [field, this.shape]);
    return true;
  }
  deleteProperty(target: Values, key: PropertyKey) {
    if (!this.onWrite) return false;
    if (!(key in target)) return true;
    if (!Reflect.deleteProperty(target, key)) return false;
    this.onWrite([this.prefix + String(key), this.shape]);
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
    if (this.recording || this.observedElsewhere) this.record(this.prefix + String(key));
  }
  private record(key: string) {
    if (!this.observedElsewhere?.(key)) this.recording?.add(key);
  }
  collect(reads?: Reads) {
    this.recording = reads;
  }
  patch(values: object, replace = false) {
    const changed: string[] = [];
    // Materialize all entries before changing storage. A throwing getter
    // must leave the previous top-level values and pending frame intact.
    const entries = Object.entries(values);
    if (replace) {
      // A new declaration supplies the full props, unlike a setState patch.
      for (const key in this.storage) {
        if (!entries.some(([field]) => field === key)) {
          delete this.storage[key];
          changed.push(this.shape, this.prefix + key);
        }
      }
    }
    for (const [key, value] of entries) {
      if (!(key in this.storage)) changed.push(this.shape);
      else if (Object.is(this.storage[key], value)) continue;
      this.storage[key] = value;
      changed.push(this.prefix + key);
    }
    return changed;
  }
}
