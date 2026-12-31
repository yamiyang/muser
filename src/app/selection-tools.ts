import { caret, viewport, type Point } from './selection-navigation';

type Side = 'start' | 'end';
type Position = { x: number; y: number };

// Only mounted while a touch selection is active. The highlights remain in
// the text layers; the affordances may extend beyond a clipped scroll view.
export function touchTools(
  canvas: HTMLCanvasElement,
  read: () => string,
  drag: (side: Side, event: PointerEvent, origin: Position) => void,
  clear: () => void,
  refresh: () => void
) {
  const doc = canvas.ownerDocument,
    win = doc.defaultView!;
  const binding = new AbortController();
  const { signal } = binding;
  const zh = (doc.documentElement.lang || win.navigator.language).startsWith('zh');
  const host = doc.createElement('div');
  host.dataset.motmotSelection = 'toolbar';
  host.style.cssText = 'position:fixed;inset:0;z-index:2147483646;pointer-events:none;user-select:none';
  const copy = doc.createElement('button');
  copy.type = 'button';
  copy.dataset.motmotSelection = 'copy';
  const initial = zh ? '复制' : 'Copy';
  copy.textContent = initial;
  copy.style.cssText =
    'position:absolute;pointer-events:auto;touch-action:manipulation;transform:translateX(-50%);font:500 14px system-ui;color:white;background:#172036;padding:9px 17px;border:none;border-radius:10px;box-shadow:0 3px 14px #17203633';
  host.appendChild(copy);
  copy.addEventListener('mousedown', (e) => e.preventDefault());
  copy.addEventListener('click', async () => {
    const value = read();
    if (!value || signal.aborted) return;
    canvas.focus({ preventScroll: true });
    if (signal.aborted) return;
    let ok = false;
    try {
      // Older engines can still dispatch the canvas copy event.
      if (win.navigator.clipboard?.writeText) {
        await win.navigator.clipboard.writeText(value);
        ok = true;
      } else ok = doc.execCommand('copy');
    } catch {
      /* Keep the selected text available for another user gesture. */
    }
    if (signal.aborted || read() !== value) return;
    if (ok) clear();
    else copy.textContent = zh ? '重试复制' : 'Retry copy';
  });
  copy.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      canvas.focus({ preventScroll: true });
      clear();
    }
  });
  copy.addEventListener('blur', (e) => {
    if (!signal.aborted && e.relatedTarget !== canvas) clear();
  });
  host.addEventListener('contextmenu', (e) => e.preventDefault());
  win.addEventListener('scroll', refresh, { signal, capture: true, passive: true });
  win.addEventListener('resize', refresh, { signal });
  win.visualViewport?.addEventListener('resize', refresh, { signal });
  win.visualViewport?.addEventListener('scroll', refresh, { signal });
  function handle(side: Side) {
    const target = doc.createElement('div');
    target.dataset.motmotSelection = side;
    target.setAttribute('aria-hidden', 'true');
    target.style.cssText =
      'position:absolute;width:36px;height:36px;transform:translate(-50%,-50%);cursor:grab;touch-action:none;pointer-events:auto';
    const dot = doc.createElement('div');
    dot.style.cssText =
      'position:absolute;top:11px;left:11px;width:14px;height:14px;border-radius:50%;background:#2145eb;pointer-events:none';
    const line = doc.createElement('div');
    line.style.cssText = 'position:absolute;left:17px;width:2px;background:#2145eb;pointer-events:none';
    target.append(line, dot);
    host.appendChild(target);
    let anchor: Position;
    target.addEventListener('pointerdown', (e) => {
      if (!e.isPrimary || e.button !== 0 || signal.aborted) return;
      e.preventDefault();
      if (e.isTrusted) target.setPointerCapture(e.pointerId);
      drag(side, e, anchor);
    });
    return (p: Point, sx: number, sy: number, r: DOMRect) => {
      const pos = caret(p);
      const clip = viewport(p.live.current!);
      const x = r.left + sx * pos.x,
        y = r.top + sy * pos.y,
        h = sy * pos.height;
      const down = side === 'end';
      const visible =
        pos.x >= clip.left && pos.x <= clip.right && pos.y < clip.bottom && pos.y + pos.height > clip.top;
      target.hidden = !visible;
      if (!visible) return;
      anchor = { x, y: y + h / 2 };
      const cy = Math.max(9, Math.min(win.innerHeight - 9, down ? y + h + 6 : y - 6));
      target.style.left = Math.max(9, Math.min(win.innerWidth - 9, x)) + 'px';
      target.style.top = cy + 'px';
      line.style.top = 18 + Math.min(0, y - cy) + 'px';
      line.style.height = Math.max(y + h, cy) - Math.min(y, cy) + 'px';
      return { x, y, h };
    };
  }
  const start = handle('start'),
    end = handle('end');
  doc.body.appendChild(host);
  return {
    contains: (target: EventTarget | null) => target === copy,
    destroy() {
      binding.abort();
      host.remove();
    },
    sync(first: Point, last: Point, width: number, height: number, dragging: boolean) {
      const box = canvas.getBoundingClientRect(),
        sx = box.width / width,
        sy = box.height / height;
      host.hidden = !(sx > 0 && sy > 0 && Number.isFinite(sx + sy));
      if (host.hidden) return;
      const a = start(first, sx, sy, box),
        b = end(last, sx, sy, box);
      const pin = a ?? b;
      copy.hidden = dragging || !pin || (first.live === last.live && first.at === last.at);
      if (!pin || copy.hidden) return;
      const cx = a && b ? (a.x + b.x) / 2 : pin.x;
      const cy = pin.y >= 68 ? pin.y - 62 : pin.y + pin.h + 24;
      copy.style.left = Math.max(52, Math.min(win.innerWidth - 52, cx)) + 'px';
      copy.style.top = Math.max(4, Math.min(win.innerHeight - 48, cy)) + 'px';
    },
  };
}
