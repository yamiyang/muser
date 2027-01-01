import { hit, insets, invalidate, rect, windowOf, type Branch, type Live, type Plan } from './tree';
import { touchSlop } from './scroll';
import { caret, extend, point, viewport, wordAt, type Point } from './selection-navigation';
import { touchTools } from './selection-tools';

type Coordinates = { clientX: number; clientY: number };
type Span = { first: number; last: number; start: number; end: number };

function scope(node: Branch): Live | null {
  for (let p = node.parent; p; p = p.parent) if (p.live.scroll) return p.live;
  return null;
}

export class Selection {
  private from?: Point;
  private to?: Point;
  // undefined is a document-wide select-all, null is a drag outside any scroll view.
  private scope?: Live | null;
  private drag?: AbortController;
  private previous?: { nodes: Branch[]; span: Span };

  private verticalX?: number;
  private tools?: ReturnType<typeof touchTools>;
  private holding?: Coordinates & { timer: ReturnType<typeof setTimeout> };
  private touchId?: number;
  get selectingTouch() {
    return this.touchId !== undefined;
  }

  constructor(
    private plan: () => Plan | undefined,
    private paint: () => void,
    private scrolled = paint,
    private blur?: (canvas: HTMLCanvasElement) => void
  ) {}

  private ordered() {
    const a = this.from!,
      b = this.to!;
    const ai = a.live.current!.selectionIndex!,
      bi = b.live.current!.selectionIndex!;
    return ai < bi || (ai === bi && a.at <= b.at) ? [a, b] : [b, a];
  }
  refresh() {
    if (!this.tools) return;
    const doc = this.plan();
    if (!doc || !this.bounds(doc)) return;
    const [a, b] = this.ordered();
    this.tools.sync(a, b, doc.root.box.width, doc.root.box.height, !!this.drag);
  }

  private includes(node: Branch) {
    return this.scope === undefined || scope(node) === this.scope;
  }

  private index(doc: Plan, p: Point) {
    const node = p.live.current;
    const i = node?.selectionIndex;
    if (
      node &&
      i !== undefined &&
      doc.selection[i] === node &&
      node.label?.value === p.value &&
      this.includes(node)
    )
      return i;
  }

  private bounds(doc: Plan) {
    const a = this.from,
      b = this.to;
    if (!a || !b || (this.scope && !this.scope.current)) return;
    const ai = this.index(doc, a),
      bi = this.index(doc, b);
    if (ai === undefined || bi === undefined) return;
    return ai < bi || (ai === bi && a.at <= b.at)
      ? { first: ai, last: bi, start: a.at, end: b.at }
      : { first: bi, last: ai, start: b.at, end: a.at };
  }

  private apply(doc: Plan, span: Span | undefined, first: number, last: number) {
    for (let i = first; i <= last; i++) {
      const node = doc.selection[i];
      if (span && i >= span.first && i <= span.last && this.includes(node)) {
        const start = i === span.first ? span.start : 0;
        const end = i === span.last ? span.end : node.label!.value.length;
        if (node.range?.[0] === start && node.range[1] === end) continue;
        node.range = [start, end];
      } else if (node.range) node.range = undefined;
      else continue;
      invalidate(node);
    }
  }

  beforeCommit() {
    const doc = this.plan(),
      span = doc && this.bounds(doc);
    this.previous = doc && span ? { nodes: doc.selection, span } : undefined;
  }

  afterCommit() {
    const prev = this.previous;
    this.previous = undefined;
    const doc = this.plan(),
      span = doc && this.bounds(doc);
    // Surviving keyed leaves can reuse their previous pixels. Erase any old
    // highlight outside the new selection, even if the leaf lost selectable.
    if (prev) {
      for (let i = prev.span.first; i <= prev.span.last; i++) {
        const old = prev.nodes[i],
          next = old.live.current;
        if (!next || !old.range) continue;
        const index = next.selectionIndex;
        if (span && index !== undefined && index >= span.first && index <= span.last && this.includes(next))
          next.range = old.range;
        else {
          next.range = undefined;
          invalidate(next);
        }
      }
    }
    if (doc && span) this.apply(doc, span, span.first, span.last);
    else if (this.from) this.reset();
  }

  private cancelHold() {
    if (this.holding) clearTimeout(this.holding.timer);
    this.holding = undefined;
  }
  private stopDrag() {
    this.cancelHold();
    this.touchId = undefined;
    this.drag?.abort();
    this.drag = undefined;
  }

  private reset() {
    this.stopDrag();
    this.from = this.to = this.scope = this.previous = undefined;
    this.verticalX = undefined;
    const tools = this.tools;
    this.tools = undefined;
    tools?.destroy();
  }

  clear(repaint = true) {
    const doc = this.plan(),
      span = doc && this.bounds(doc);
    if (doc && span) this.apply(doc, undefined, span.first, span.last);
    this.reset();
    if (span && repaint) this.paint();
  }

  text() {
    const doc = this.plan(),
      span = doc && this.bounds(doc);
    if (!doc || !span) return '';
    const result: string[] = [];
    for (let i = span.first; i <= span.last; i++) {
      const node = doc.selection[i];
      if (node.range && this.includes(node)) result.push(node.label!.value.slice(...node.range));
    }
    return result.join('\n');
  }

  all() {
    const doc = this.plan();
    if (!doc) return false;
    const nodes = doc.selection;
    const first = nodes.findIndex((node) => this.includes(node));
    if (first < 0) return false;
    let last = nodes.length - 1;
    while (!this.includes(nodes[last])) last--;
    this.stopDrag();
    this.verticalX = undefined;
    this.from = point(nodes[first], 0);
    this.to = point(nodes[last], nodes[last].label!.value.length);
    this.apply(doc, this.bounds(doc), first, last);
    this.paint();
    return true;
  }

  private move(to: Point, reveal = false, scrolling = false) {
    const doc = this.plan(),
      old = this.to;
    if (!doc || !old) return;
    const a = this.index(doc, old),
      b = this.index(doc, to);
    if (a === undefined || b === undefined) return;
    if (old.live === to.live && old.at === to.at && old.row === to.row) return;
    this.to = to;
    this.apply(doc, this.bounds(doc), Math.min(a, b), Math.max(a, b));
    let changed = false;
    if (reveal) {
      // A paragraph can exceed the entire viewport. Reveal the active line,
      // not the top of its paragraph, starting with the innermost scroller.
      for (let n = to.live.current!.parent; n; n = n.parent) {
        const s = n.live.scroll;
        if (!s) continue;
        const pos = caret(to),
          y = pos.y - rect(n).y;
        const dy = y < 0 ? y : Math.max(0, y + pos.height - s.viewportHeight);
        if (dy && s.scrollTo(s.offset + dy)) changed = true;
      }
    }
    if (changed) this.scrolled();
    else if (!scrolling) this.paint();
  }

  private keyboard(e: KeyboardEvent) {
    const doc = this.plan(),
      old = this.to;
    if (!doc || !old || !this.bounds(doc) || !e.shiftKey || e.altKey) return false;
    const key = e.key;
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(key)) return false;
    const adjacent = (step: number, edge = false) => {
      const nodes = doc.selection;
      const base = edge ? (step === 1 ? -1 : nodes.length) : old.live.current!.selectionIndex!;
      for (let i = base + step; i >= 0 && i < nodes.length; i += step)
        if (this.includes(nodes[i])) return nodes[i];
    };
    const boundary = e.metaKey || e.ctrlKey;
    if (boundary && key !== 'Home' && key !== 'End') return false;
    this.stopDrag();
    let next: Point;
    if (boundary) {
      const first = key === 'Home',
        node = adjacent(first ? 1 : -1, true)!;
      next = point(node, first ? 0 : node.label!.value.length);
      this.verticalX = undefined;
    } else {
      if (key === 'ArrowUp' || key === 'ArrowDown') this.verticalX ??= caret(old).x;
      else this.verticalX = undefined;
      next = extend(old, key, adjacent, this.verticalX);
    }
    this.move(next, true);
    return true;
  }

  bind(canvas: HTMLCanvasElement, position: (e: Coordinates) => { x: number; y: number }) {
    const binding = new AbortController();
    const options = { signal: binding.signal };
    const win = canvas.ownerDocument.defaultView!;
    // Chat bubbles may alternate between the left and right edges. While
    // dragging over a blank margin, clamp to the nearest text on this line.
    // Inspect only the visible window, never enter a nested scrolling scope.
    const inMargin = (list: Branch, x: number, y: number) => {
      let closest: Branch | undefined,
        distance = Infinity;
      const visit = (n: Branch) => {
        const r = rect(n);
        if (y < r.y || y >= r.y + r.height || n.live.scroll) return;
        if (n.selectionIndex !== undefined) {
          const d = Math.max(0, r.x - x, x - r.x - r.width);
          if (d < distance) {
            distance = d;
            closest = n;
          }
        } else n.children.forEach(visit);
      };
      const [first, past] = windowOf(list);
      for (let i = first; i < past; i++) visit(list.children[i]);
      return closest;
    };
    const find = ({ x, y }: { x: number; y: number }, drag = false) => {
      const doc = this.plan();
      if (!doc) return;
      let n = hit(doc.root, x, y);
      if (drag && n === this.scope?.current) n = inMargin(n, x, y) ?? n;
      if (n.selectionIndex === undefined) return;
      const r = rect(n),
        p = insets(n.style);
      const box = n.label!.box;
      const py = y - r.y - p.top;
      const row = box.rowAt?.(py);
      return point(
        n,
        box.hitTest(x - r.x - p.left - (n.label!.align ? n.label!.lineOffset(row) : 0), py),
        row
      );
    };
    const begin = () => {
      this.stopDrag();
      this.verticalX = undefined;
      this.drag = new AbortController();
      const { signal } = this.drag;
      let frame: number | undefined;
      let last: number | undefined;
      let client: Coordinates;
      const cancel = () => {
        if (frame !== undefined) win.cancelAnimationFrame(frame);
        frame = last = undefined;
      };
      signal.addEventListener('abort', cancel, { once: true });
      const finish = () => {
        this.stopDrag();
        this.refresh();
      };
      win.addEventListener('blur', finish, { signal, once: true });
      const update = (now?: number) => {
        if (signal.aborted) return;
        const pos = position(client);
        const node = this.scope?.current,
          s = node?.live.scroll;
        let shifted = false;
        if (node && s && win.requestAnimationFrame) {
          const bounds = viewport(node);
          const edge = Math.min(24, (bounds.bottom - bounds.top) / 4);
          if (edge <= 0) return cancel();
          const distance = Math.max(
            -edge,
            Math.min(edge, Math.min(0, pos.y - bounds.top - edge) + Math.max(0, pos.y - bounds.bottom + edge))
          );
          if ((distance < 0 && s.offset > 0) || (distance > 0 && s.offset < s.max)) {
            if (now !== undefined) {
              const dy = (distance / edge) * Math.min(40, now - (last ?? now - 16)) * 0.65;
              last = now;
              shifted = s.scrollTo(s.offset + dy);
            }
            if (frame === undefined)
              frame = win.requestAnimationFrame((t) => {
                frame = undefined;
                update(t);
              });
          } else cancel();
          pos.y = Math.max(bounds.top, Math.min(bounds.bottom - 0.5, pos.y));
          pos.x = Math.max(bounds.left, Math.min(bounds.right - 0.5, pos.x));
        }
        const next = find(pos, true);
        // Combine edge scrolling and the endpoint update in one paint.
        if (next) this.move(next, false, shifted);
        if (shifted) this.scrolled();
      };
      return {
        signal,
        finish,
        update: (next: Coordinates) => {
          client = next;
          update();
        },
      };
    };
    const handles = () =>
      touchTools(
        canvas,
        () => this.text(),
        (side, event, origin) => {
          const [a, b] = this.ordered();
          this.from = side === 'start' ? b : a;
          this.to = side === 'start' ? a : b;
          const { finish, signal, update } = begin();
          const dx = origin.x - event.clientX,
            dy = origin.y - event.clientY;
          const move = (e: PointerEvent) => {
            if (e.pointerId === event.pointerId) update({ clientX: e.clientX + dx, clientY: e.clientY + dy });
          };
          const end = (e: PointerEvent) => {
            if (e.pointerId === event.pointerId) finish();
          };
          win.addEventListener('pointermove', move, { signal });
          win.addEventListener('pointerup', end, { signal });
          win.addEventListener('pointercancel', end, { signal });
          win.addEventListener('lostpointercapture', end, { signal });
          this.refresh();
        },
        () => this.clear(),
        () => this.refresh()
      );
    const focus = (from: Point) => {
      canvas.focus({ preventScroll: true });
      const doc = this.plan();
      if (binding.signal.aborted || !doc || this.index(doc, from) === undefined) return false;
      this.scope = scope(from.live.current!);
      this.from = this.to = from;
      return true;
    };
    // The press owns its click even when a commit deletes the selection
    // before mouseup. Programmatic selection has no such ownership.
    let pressedText: (Coordinates & { live: Live; value: string }) | undefined;
    canvas.addEventListener(
      'mousedown',
      (e) => {
        if (e.button !== 0 || this.selectingTouch) return;
        pressedText = undefined;
        this.clear();
        const from = find(position(e));
        if (!from) return;
        pressedText = { clientX: e.clientX, clientY: e.clientY, live: from.live, value: from.value };
        e.preventDefault();
        if (!focus(from)) return;
        const { signal, finish, update } = begin();
        win.addEventListener('mousemove', update, { signal });
        win.addEventListener('mouseup', finish, { signal, once: true });
      },
      options
    );
    // A canvas is one browser target. Releasing a text drag over a different
    // logical control must not activate it via the synthesized click.
    canvas.addEventListener(
      'click',
      (e) => {
        if (e.detail && pressedText) {
          const start = pressedText;
          pressedText = undefined;
          // Plain taps on a stable label may activate an inline link or a
          // containing row. A drag never transfers to the item under release.
          const end = find(position(e));
          if (
            end?.live === start.live &&
            end.value === start.value &&
            Math.hypot(e.clientX - start.clientX, e.clientY - start.clientY) < touchSlop &&
            !this.text()
          )
            return;
          e.preventDefault();
          e.stopImmediatePropagation();
        }
      },
      { ...options, capture: true }
    );
    canvas.addEventListener(
      'touchstart',
      (e) => {
        if (e.defaultPrevented || e.touches.length !== 1) {
          this.stopDrag();
          this.refresh();
          return;
        }
        this.clear();
        const { identifier, clientX, clientY } = e.touches[0];
        const start = { clientX, clientY };
        const from = find(position(start));
        if (!from || !from.value) return;
        const timer = setTimeout(() => {
          this.holding = undefined;
          const observed = position(start);
          const current = find(observed);
          if (
            !current ||
            current.live !== from.live ||
            current.value !== from.value ||
            current.at !== from.at
          )
            return;
          this.blur?.(canvas);
          if (!focus(current)) return;
          const [a, b] = wordAt(current, observed.x);
          this.from = this.to = a;
          const { signal, finish, update } = begin();
          this.touchId = identifier;
          this.tools = handles();
          this.move(b);
          const move = (ev: TouchEvent) => {
            const touch = ev.touches[0];
            if (ev.touches.length !== 1 || touch.identifier !== identifier) return finish();
            if (ev.cancelable) ev.preventDefault();
            update(touch);
          };
          const end = (ev: TouchEvent) => {
            if (ev.cancelable) ev.preventDefault();
            finish();
          };
          canvas.addEventListener('touchmove', move, { signal, passive: false, capture: true });
          canvas.addEventListener('touchend', end, { signal, passive: false, capture: true });
          canvas.addEventListener('touchcancel', finish, { signal, capture: true });
        }, 450);
        this.holding = { timer, clientX, clientY };
      },
      { ...options, passive: true }
    );
    canvas.addEventListener(
      'touchmove',
      (e) => {
        const start = this.holding;
        if (!start) return;
        const t = e.touches[0];
        if (
          e.touches.length !== 1 ||
          Math.max(Math.abs(t.clientX - start.clientX), Math.abs(t.clientY - start.clientY)) >= touchSlop
        )
          this.cancelHold();
      },
      { ...options, passive: true }
    );
    canvas.addEventListener('touchend', () => this.cancelHold(), options);
    canvas.addEventListener('touchcancel', () => this.cancelHold(), options);
    canvas.addEventListener(
      'contextmenu',
      (e) => {
        if (this.holding !== undefined || this.tools) e.preventDefault();
      },
      options
    );
    canvas.addEventListener(
      'blur',
      (e) => {
        if (!this.tools?.contains(e.relatedTarget)) this.clear();
      },
      options
    );
    win.addEventListener('blur', () => this.cancelHold(), options);
    canvas.addEventListener(
      'keydown',
      (e) => {
        if (e.defaultPrevented || e.isComposing || e.keyCode === 229 || e.target !== canvas || e.altKey)
          return;
        if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === 'a' && this.all())
          e.preventDefault();
        else if (e.key === 'Escape' || e.key === 'Tab') this.clear();
        else if (this.keyboard(e)) e.preventDefault();
      },
      options
    );
    canvas.addEventListener(
      'copy',
      (e) => {
        const text = this.text();
        if (text && e.clipboardData) {
          e.clipboardData.setData('text/plain', text);
          e.preventDefault();
        }
      },
      options
    );
    return () => {
      binding.abort();
      this.clear(false);
    };
  }
}
