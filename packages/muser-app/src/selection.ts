import { hit, insets, invalidate, rect, type Branch, type Live, type Plan } from './tree';

type Point = { live: Live; at: number; value: string };
type Span = { first: number; last: number; start: number; end: number };

function scope(node: Branch): Live | null {
  for (let p = node.parent; p; p = p.parent) if (p.live.scroll) return p.live;
  return null;
}
function point(node: Branch, at: number): Point {
  return { live: node.live, at, value: node.label!.value };
}

export class Selection {
  private from?: Point;
  private to?: Point;
  // undefined is a document-wide select-all, null is a drag outside any scroll view.
  private scope?: Live | null;
  private drag?: AbortController;
  private previous?: { nodes: Branch[]; span: Span };

  constructor(private plan: () => Plan | undefined, private paint: () => void) {}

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
    else this.reset();
  }

  private stopDrag() {
    this.drag?.abort();
    this.drag = undefined;
  }

  private reset() {
    this.stopDrag();
    this.from = this.to = this.scope = this.previous = undefined;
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
    this.from = point(nodes[first], 0);
    this.to = point(nodes[last], nodes[last].label!.value.length);
    this.apply(doc, this.bounds(doc), first, last);
    this.paint();
    return true;
  }

  bind(canvas: HTMLCanvasElement, position: (e: MouseEvent) => { x: number; y: number }) {
    const binding = new AbortController();
    const options = { signal: binding.signal };
    const win = canvas.ownerDocument.defaultView!;
    const find = (e: MouseEvent) => {
      const doc = this.plan();
      if (!doc) return;
      const { x, y } = position(e);
      const n = hit(doc.root, x, y);
      if (n.selectionIndex === undefined) return;
      const r = rect(n),
        p = insets(n.style);
      return point(n, n.label!.box.hitTest(x - r.x - p.left, y - r.y - p.top));
    };
    canvas.addEventListener(
      'mousedown',
      (e) => {
        if (e.button !== 0) return;
        this.clear();
        const from = find(e);
        if (!from) return;
        e.preventDefault();
        canvas.focus({ preventScroll: true });
        const doc = this.plan();
        if (binding.signal.aborted || !doc || this.index(doc, from) === undefined) return;
        this.scope = scope(from.live.current!);
        this.from = this.to = from;
        this.drag = new AbortController();
        const signal = this.drag.signal;
        win.addEventListener(
          'mousemove',
          (e) => {
            const doc = this.plan(),
              to = find(e),
              old = this.to;
            if (!doc || !old || !to || (to.live === old.live && to.at === old.at)) return;
            const a = this.index(doc, old),
              b = this.index(doc, to);
            if (a === undefined || b === undefined) return;
            // Only the span crossed by the moving endpoint can have changed.
            this.to = to;
            this.apply(doc, this.bounds(doc), Math.min(a, b), Math.max(a, b));
            this.paint();
          },
          { signal }
        );
        win.addEventListener('mouseup', () => this.stopDrag(), { signal, once: true });
        win.addEventListener('blur', () => this.stopDrag(), { signal, once: true });
      },
      options
    );
    canvas.addEventListener('blur', () => this.clear(), options);
    canvas.addEventListener(
      'keydown',
      (e) => {
        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'a' && this.all()) e.preventDefault();
        else if (e.key === 'Escape') this.clear();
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
