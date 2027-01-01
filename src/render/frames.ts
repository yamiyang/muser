import type { Dispose, Values } from '../types';

// Assignment and motion have no Promise consumer. Surface their errors once
// per frame while preserving the original rejection for any setState caller.
const reported = new WeakSet<Promise<void>>();
export function reportFailure(frame: Promise<void>) {
  if (reported.has(frame)) return;
  reported.add(frame);
  void frame.catch((error) => {
    if (typeof reportError === 'function') reportError(error);
    else console.error(error);
  });
}

type Waiter = { resolve: () => void; reject: (reason: unknown) => void };

export class Frames {
  private pending?: Waiter;
  private result?: Promise<void>;
  private committing?: Promise<void>;
  private handle?: number;
  constructor(private paint: () => void) {}

  get scheduled() {
    return !!this.result;
  }
  get completion() {
    return this.result ?? this.committing;
  }

  request(): Promise<void> {
    // All writes collected for one frame share its completion and its error.
    if (this.result) return this.result;
    // Some workers expose rAF but reject the request. Never leave a
    // promise in the queue until a callback has actually been registered.
    this.handle = requestAnimationFrame(() => this.commit(false));
    this.result = new Promise((resolve, reject) => {
      this.pending = { resolve, reject };
    });
    return this.result;
  }

  private commit(sync: boolean) {
    const batch = this.pending;
    if (!batch) return;
    const previous = this.committing;
    this.committing = this.result;
    this.pending = this.result = this.handle = undefined;
    try {
      this.paint();
      batch.resolve();
    } catch (error) {
      batch.reject(error);
      if (sync) throw error;
    } finally {
      this.committing = previous;
    }
  }

  flush() {
    if (this.handle === undefined) return false;
    cancelAnimationFrame(this.handle);
    this.commit(true);
    return true;
  }

  stop() {
    if (this.handle !== undefined) cancelAnimationFrame(this.handle);
    this.pending?.resolve();
    this.pending = this.result = this.handle = undefined;
  }
}

export class Motion {
  private active = new Set<Dispose>();
  constructor(private read: () => Values, private update: (values: Values) => Promise<void>) {}

  start(values: Values, duration?: number): Dispose {
    const tracks = Object.entries(values)
      .filter((pair): pair is [string, number] => typeof pair[1] === 'number' && Number.isFinite(pair[1]))
      .map(([key, to]) => ({ key, to, from: Number(this.read()[key]) || 0 }));
    if (!tracks.length) return () => {};
    const begin = performance.now();
    let frame: number;
    let steps = 0;
    const stop = () => {
      cancelAnimationFrame(frame);
      this.active.delete(stop);
    };
    const tick = (now: number) => {
      const ratio =
        duration === undefined ? 0 : duration <= 0 ? 1 : Math.min(1, Math.max(0, (now - begin) / duration));
      const patch: Values = {};
      steps++;
      for (const { key, from, to } of tracks)
        patch[key] =
          duration === undefined ? from + steps * to : ratio === 1 ? to : from + (to - from) * ratio;
      reportFailure(this.update(patch));
      if (ratio === 1) this.active.delete(stop);
      else frame = requestAnimationFrame(tick);
    };
    this.active.add(stop);
    frame = requestAnimationFrame(tick);
    return stop;
  }
  stop() {
    for (const cancel of this.active) cancel();
  }
}
