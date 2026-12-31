import { type Entry, pick } from './tree';

// Avoid Element.canvas: exposing the drawing surface disables retained fast paths.
function canvasOf(entry: Entry) {
  const canvas = entry.element.view['mounted'];
  return canvas instanceof HTMLCanvasElement ? canvas : undefined;
}

function bounds(canvas: HTMLCanvasElement) {
  const rect = canvas.getBoundingClientRect();
  const css = getComputedStyle(canvas);
  const x = rect.width / canvas.offsetWidth,
    y = rect.height / canvas.offsetHeight;
  const left = parseFloat(css.paddingLeft) || 0,
    top = parseFloat(css.paddingTop) || 0;
  return {
    x: rect.left + (canvas.clientLeft + left) * x,
    y: rect.top + (canvas.clientTop + top) * y,
    width: (canvas.clientWidth - left - (parseFloat(css.paddingRight) || 0)) * x,
    height: (canvas.clientHeight - top - (parseFloat(css.paddingBottom) || 0)) * y,
  };
}

export function hit(roots: Entry[], event: MouseEvent | TouchEvent) {
  const point = 'changedTouches' in event ? event.changedTouches[0] : event;
  if (!point) return;
  const path = event.composedPath();
  for (const root of roots) {
    const canvas = canvasOf(root);
    if (!canvas || !path.includes(canvas)) continue;
    const rect = bounds(canvas);
    return pick(
      root,
      ((point.clientX - rect.x) * root.width) / rect.width,
      ((point.clientY - rect.y) * root.height) / rect.height
    );
  }
}

function box(parent: HTMLElement, x: number, y: number, width: number, height: number) {
  const node = document.createElement('div');
  node.className = 'box';
  Object.assign(node.style, { left: `${x}px`, top: `${y}px`, width: `${width}px`, height: `${height}px` });
  parent.append(node);
  return node;
}

// Mirror the nested paste transforms and each ancestor's clipping rectangle.
// Share a single hierarchy for highlights, including simultaneous paint flashes.
export function highlight(parent: HTMLElement, selected?: Entry, flashes: Entry[] = []) {
  parent.replaceChildren();
  const boxes = new Map<Entry, HTMLElement>();
  function outline(entry: Entry): HTMLElement | undefined {
    if (boxes.has(entry)) return boxes.get(entry);
    let node: HTMLElement;
    if (entry.parent) {
      const ancestor = outline(entry.parent);
      if (!ancestor) return;
      node = box(ancestor, entry.x, entry.y, entry.width, entry.height);
      if (entry.placement?.radians) node.style.transform = `rotate(${entry.placement.radians}rad)`;
    } else {
      const canvas = canvasOf(entry);
      if (!canvas?.isConnected || !entry.width || !entry.height) return;
      const rect = bounds(canvas);
      if (!rect.width || !rect.height) return;
      let left = 0,
        top = 0,
        right = innerWidth,
        bottom = innerHeight;
      for (let el = canvas.parentElement; el; el = el.parentElement) {
        const css = getComputedStyle(el);
        const clip = el.getBoundingClientRect();
        if (css.overflowX !== 'visible') {
          left = Math.max(left, clip.left + el.clientLeft);
          right = Math.min(right, clip.left + el.clientLeft + el.clientWidth);
        }
        if (css.overflowY !== 'visible') {
          top = Math.max(top, clip.top + el.clientTop);
          bottom = Math.min(bottom, clip.top + el.clientTop + el.clientHeight);
        }
      }
      if (right <= left || bottom <= top) return;
      const viewport = box(parent, left, top, right - left, bottom - top);
      node = box(viewport, rect.x - left, rect.y - top, entry.width, entry.height);
      node.style.transform = `scale(${rect.width / entry.width},${rect.height / entry.height})`;
    }
    boxes.set(entry, node);
    return node;
  }
  for (const entry of flashes) outline(entry)?.classList.add('flash');
  if (!selected) return;
  const target = outline(selected);
  if (!target) return;
  target.classList.add('highlight');
  const rect = target.getBoundingClientRect();
  let left = rect.left,
    top = rect.top,
    right = rect.right,
    bottom = rect.bottom;
  for (let el = target.parentElement; el && el !== parent; el = el.parentElement) {
    const clip = el.getBoundingClientRect();
    left = Math.max(left, clip.left);
    top = Math.max(top, clip.top);
    right = Math.min(right, clip.right);
    bottom = Math.min(bottom, clip.bottom);
  }
  if (right <= left || bottom <= top) return;
  const label = document.createElement('div');
  label.className = 'tag';
  label.textContent = `${selected.name}  ·  ${Math.round(selected.width)} × ${Math.round(selected.height)}`;
  parent.append(label);
  label.style.left = `${Math.max(0, Math.min(left, innerWidth - label.offsetWidth))}px`;
  label.style.top = `${top >= 29 ? top - 29 : Math.min(bottom + 3, innerHeight - 26)}px`;
}
