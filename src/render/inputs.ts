import type { Values } from '../types';

export type Reads = Set<string>;
const allKeys = Symbol('keys');

// Proxies remain stable even when callers destructure props/state in render().
export class Inputs {
  private storage: Values = Object.create(null);
  private recording?: Reads;
  readonly proxy: Values;
  constructor(private readonly prefix: string, writable: boolean) {
    this.proxy = new Proxy(this.storage, {
      get: (target, key) => {
        this.track(key);
        return Reflect.get(target, key);
      },
      has: (target, key) => {
        this.track(key);
        return Reflect.has(target, key);
      },
      ownKeys: (target) => {
        this.track(allKeys);
        return Reflect.ownKeys(target);
      },
      set: (target, key, value) => writable && Reflect.set(target, key, value),
      deleteProperty: (target, key) => writable && Reflect.deleteProperty(target, key),
    });
  }

  private track(key: PropertyKey) {
    if (this.recording) this.recording.add(this.prefix + String(key));
  }
  collect(reads?: Reads) {
    this.recording = reads;
  }
  patch(values: object) {
    const changed: string[] = [];
    for (const [key, value] of Object.entries(values)) {
      if (!(key in this.storage)) changed.push(this.prefix + String(allKeys));
      else if (Object.is(this.storage[key], value)) continue;
      this.storage[key] = value;
      changed.push(this.prefix + key);
    }
    return changed;
  }
}
