import type { Dispose, Values } from '../types';

type Waiter = { resolve: () => void; reject: (reason: unknown) => void };

export class Frames {
  private pending?: Waiter;
  private result?: Promise<void>;
  private handle?: number;
  constructor(private paint: () => void) {}

  request(): Promise<void> {
    // All writes collected for one frame share its completion and its error.
    if (this.result) return this.result;
    this.result = new Promise((resolve, reject) => {
      this.pending = { resolve, reject };
    });
    this.handle = requestAnimationFrame(() => this.commit(false));
    return this.result;
  }

  private commit(sync: boolean) {
    const batch = this.pending;
    this.pending = this.result = this.handle = undefined;
    if (!batch) return;
    try {
      this.paint();
      batch.resolve();
    } catch (error) {
      batch.reject(error);
      if (sync) throw error;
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
      void this.update(patch);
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
