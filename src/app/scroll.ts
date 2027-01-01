export interface ScrollRow {
  key: string | number;
  y: number;
  height: number;
}

export interface ScrollOptions {
  /** Preserve the first surviving visible row's screen position after relayout. */
  maintainVisibleContentPosition?: boolean;
  /** Start at the end, and follow new content while within this many logical pixels. */
  followEnd?: boolean | number;
}

export class ScrollState {
  private rows: ScrollRow[] = [];
  private ordered = true;
  // Prefix sums of measured changes. No estimated row heights and no
  // rewriting every following layout box on each streamed line.
  private shifts?: Float64Array;
  rowY(i: number) {
    let y = this.rows[i].y;
    if (this.shifts) for (let j = i; j > 0; j -= j & -j) y += this.shifts[j];
    return y;
  }
  resizeRow(i: number, delta: number, options: ScrollOptions) {
    const tolerance = options.followEnd === true ? 1 : options.followEnd;
    const follow = typeof tolerance === 'number' && this.max - this.top <= tolerance;
    const preserve = options.maintainVisibleContentPosition && this.visible()[0] > i;
    const sums = (this.shifts ??= new Float64Array(this.rows.length + 1));
    this.rows[i].height += delta;
    for (let j = i + 1; j < sums.length; j += j & -j) sums[j] += delta;
    this.content += delta;
    this.scrollTo(follow ? this.max : this.top + (preserve ? delta : 0));
  }
  private overlaps(i: number, start: number, end: number) {
    const y = this.rowY(i),
      height = this.rows[i].height;
    return height > 0 && y < end && y + height > start;
  }
  private top = 0;
  private viewport = 0;
  private content = 0;

  get offset() {
    return this.top;
  }
  set offset(y: number) {
    this.scrollTo(y);
  }
  get max() {
    return Math.max(0, this.content - this.viewport);
  }
  get contentHeight() {
    return this.content;
  }
  get viewportHeight() {
    return this.viewport;
  }

  update(
    rows: readonly ScrollRow[],
    viewportHeight: number,
    contentHeight: number,
    options: ScrollOptions = {}
  ) {
    if (
      !Number.isFinite(viewportHeight) ||
      !Number.isFinite(contentHeight) ||
      viewportHeight < 0 ||
      contentHeight < 0
    )
      throw new RangeError('Invalid scroll dimensions');

    const threshold = options.followEnd === true ? 1 : options.followEnd;
    const follow = typeof threshold === 'number' && this.max - this.top <= threshold;
    // Streaming updates usually keep the anchor at the same index. Only
    // index visible keys when a structural change moved or removed it.
    let anchor = Infinity;
    let target = this.top;
    let anchors: Map<ScrollRow['key'], number> | undefined;
    if (!follow && options.maintainVisibleContentPosition) {
      const [first, past] = this.visible();
      if (first < past && rows[first]?.key === this.rows[first].key) {
        target += rows[first].y - this.rowY(first);
      } else if (first < past) {
        anchors = new Map();
        for (let i = first; i < past; i++) {
          const row = this.rows[i];
          if (this.overlaps(i, this.top, this.top + this.viewport)) anchors.set(row.key, i);
        }
      }
    }

    let ordered = true;
    let next = rows.length === this.rows.length ? this.rows : this.rows.slice(0, rows.length);
    for (let i = 0; i < rows.length; i++) {
      const { key, y, height } = rows[i];
      if (!Number.isFinite(y) || !Number.isFinite(height) || height < 0)
        throw new RangeError('Invalid scroll row');
      const previous = next[i - 1];
      if (previous && (previous.y > y || previous.y + previous.height > y + height)) ordered = false;
      // Layout records can be reused by their owner. Keep our own copy, but
      // don't allocate one object per historical message on every append.
      const old = this.rows[i];
      if (!old || old.key !== key || old.y !== y || old.height !== height) {
        if (next === this.rows) next = this.rows.slice();
        next[i] = { key, y, height };
      }
      const index = anchors?.get(key);
      if (index !== undefined && index < anchor) {
        anchor = index;
        target = this.top + (y - this.rowY(index));
      }
    }
    this.shifts = undefined;
    this.rows = next;
    this.ordered = ordered;
    this.viewport = viewportHeight;
    this.content = contentHeight;
    this.scrollTo(follow ? this.max : target);
  }

  scrollTo(y: number) {
    if (Number.isNaN(y)) return false;
    const next = Math.max(0, Math.min(this.max, y));
    if (this.top === next) return false;
    this.top = next;
    return true;
  }

  /** Return the unconsumed delta for the next enclosing scroll container. */
  scrollBy(dy: number) {
    if (!Number.isFinite(dy)) return 0;
    const consumed = Math.max(-this.top, Math.min(this.max - this.top, dy));
    this.scrollTo(this.top + consumed);
    return dy - consumed;
  }

  /** Half-open index range covering rows intersecting [start, end) in content coordinates. */
  visible(start = this.top, end = this.top + this.viewport): [number, number] {
    const rows = this.rows;
    if (!(start < end)) return [0, 0];
    let first = 0;
    let past = rows.length;
    // An absolute or overlapping child can invalidate either binary search. In
    // that case retain the span in original paint order, including any holes.
    if (this.ordered) {
      while (first < past) {
        const mid = Math.floor((first + past) / 2);
        const row = rows[mid];
        if (this.rowY(mid) + row.height <= start) first = mid + 1;
        else past = mid;
      }
      let low = first;
      past = rows.length;
      while (low < past) {
        const mid = Math.floor((low + past) / 2);
        if (this.rowY(mid) < end) low = mid + 1;
        else past = mid;
      }
    }
    while (first < past && !this.overlaps(first, start, end)) first++;
    while (past > first && !this.overlaps(past - 1, start, end)) past--;
    return [first, past];
  }
}

// A small drift should not turn a stationary long press into a fling.
export const touchSlop = 6;

type HitScroll = (clientX: number, clientY: number) => ScrollState[];

interface Gesture {
  id: number;
  startX: number;
  startY: number;
  y: number;
  time: number;
  speed: number;
  moved: boolean;
  chain: ScrollState[];
}

/** Bind one canvas. Hit testing returns scroll containers from inner to outer. */
export function bindScrolling(
  canvas: HTMLCanvasElement,
  hit: HitScroll,
  changed: () => void,
  logicalHeight: () => number = () => canvas.clientHeight,
  selecting: () => boolean = () => false
) {
  let gesture: Gesture | undefined;
  let frame: number | undefined;
  const scale = () => {
    const height = canvas.getBoundingClientRect().height;
    return height ? logicalHeight() / height : 1;
  };
  const cancel = () => {
    gesture = undefined;
    if (frame !== undefined) cancelAnimationFrame(frame);
    frame = undefined;
  };
  function move(chain: ScrollState[], delta: number, event?: Event) {
    if (!delta || !Number.isFinite(delta)) return false;
    let remaining = delta;
    for (const state of chain) {
      remaining = state.scrollBy(remaining);
      if (!remaining) break;
    }
    if (remaining === delta) return false;
    if (event?.cancelable) event.preventDefault();
    event?.stopPropagation();
    changed();
    return true;
  }
  function wheel(event: WheelEvent) {
    if (event.defaultPrevented || event.ctrlKey || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
    cancel();
    const chain = hit(event.clientX, event.clientY);
    if (!chain.length) return;
    const mode = event.deltaMode;
    const unit = mode === 2 ? chain[0].viewportHeight : (mode === 1 ? 16 : 1) * scale();
    move(chain, event.deltaY * unit, event);
  }
  function start(event: TouchEvent) {
    cancel();
    if (event.defaultPrevented || event.touches.length !== 1) return;
    const { identifier, clientX, clientY } = event.touches[0];
    const chain = hit(clientX, clientY);
    if (chain.length)
      gesture = {
        id: identifier,
        startX: clientX,
        startY: clientY,
        y: clientY,
        time: event.timeStamp,
        speed: 0,
        moved: false,
        chain,
      };
  }
  function current(g: Gesture) {
    // A concurrent commit might replace the scroller. Never transfer the
    // previous gesture to a newly mounted view under the same coordinates.
    const live = hit(g.startX, g.startY);
    return g.chain.filter((state) => live.includes(state));
  }
  function drag(event: TouchEvent) {
    const g = gesture;
    if (!g) return;
    if (
      selecting() ||
      event.defaultPrevented ||
      event.touches.length !== 1 ||
      event.touches[0].identifier !== g.id
    )
      return cancel();
    const { clientX, clientY } = event.touches[0];
    const distance = g.y - clientY;
    if (!g.moved) {
      const dx = Math.abs(clientX - g.startX);
      if (Math.max(dx, Math.abs(distance)) < touchSlop) return;
      if (dx > Math.abs(distance)) return cancel();
    }
    const delta = distance * scale();
    const elapsed = Math.max(8, event.timeStamp - g.time);
    g.time = event.timeStamp;
    g.y = clientY;
    if (move(current(g), delta, event)) {
      g.moved = true;
      g.speed = Math.max(-3, Math.min(3, delta / elapsed));
    } else {
      g.speed = 0;
    }
  }
  function end(event: TouchEvent) {
    const g = gesture;
    if (
      !g ||
      event.defaultPrevented ||
      !g.moved ||
      event.touches.length ||
      event.timeStamp - g.time > 90 ||
      typeof requestAnimationFrame !== 'function' ||
      globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    )
      return cancel();
    g.time = event.timeStamp;
    const coast = (now: number) => {
      if (gesture !== g) return;
      frame = undefined;
      const dt = Math.max(1, now - g.time);
      if (dt > 120 || Math.abs(g.speed) < 0.02) return cancel();
      g.time = now;
      // Integrate exponential decay over the frame at any display refresh rate.
      const decay = Math.exp(-dt / 220);
      const delta = g.speed * 220 * (1 - decay);
      g.speed *= decay;
      if (!move(current(g), delta)) return cancel();
      if (gesture === g) frame = requestAnimationFrame(coast);
    };
    frame = requestAnimationFrame(coast);
  }
  canvas.addEventListener('wheel', wheel, { passive: false });
  canvas.addEventListener('touchstart', start, { passive: true });
  canvas.addEventListener('touchmove', drag, { passive: false });
  canvas.addEventListener('touchend', end, { passive: true });
  canvas.addEventListener('touchcancel', cancel, { passive: true });
  return () => {
    cancel();
    canvas.removeEventListener('wheel', wheel);
    canvas.removeEventListener('touchstart', start);
    canvas.removeEventListener('touchmove', drag);
    canvas.removeEventListener('touchend', end);
    canvas.removeEventListener('touchcancel', cancel);
  };
}
