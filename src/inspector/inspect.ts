import type { RenderNode } from '../render/node';
import type { InspectorOptions } from './index';
import { highlight, hit } from './overlay';
import { PaintMonitor } from './paints';
import { icon, panel, position } from './panel';
import { type Entry, inputs, snapshot } from './tree';

function text(node: HTMLElement, value: string) {
  if (node.textContent !== value) node.textContent = value;
}

export function mount(
  roots: readonly RenderNode[],
  options: InspectorOptions,
  signal: AbortSignal,
  close: () => void
) {
  const host = document.createElement('div');
  host.dataset.motmotInspector = '';
  const shadow = host.attachShadow({ mode: 'open' });
  shadow.innerHTML = panel;
  const monitor = new PaintMonitor();
  let timer = 0,
    notice = 0;
  signal.addEventListener('abort', () => {
    clearInterval(timer);
    clearTimeout(notice);
    monitor.clear();
    host.remove();
  });
  document.body.append(host);
  position(shadow, signal);
  const find = (selector: string) => shadow.querySelector<HTMLElement>(selector)!;
  const tree = find('#tree'),
    overlay = find('#overlay');
  const search = find('input') as HTMLInputElement;
  const picker = find('#pick'),
    flash = find('#flash');
  const overview = find('#overview'),
    selection = find('#selection');
  const summary = shadow.querySelector('tbody')!;
  const metrics = shadow.querySelectorAll<HTMLElement>('#metrics b');
  const collapsed = new Set<string>();
  const entries = new Map<string, Entry>();
  const rows = new Map<string, HTMLElement>();
  let forest: Entry[] = [],
    flashes: Entry[] = [];
  let selected = '',
    hovered = '',
    picking = false,
    flashing = false;
  let previousTree = '',
    previousProperties = '';

  async function copy(value: string) {
    const path = selected;
    if (!path) return;
    let message = 'Copied';
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      message = 'Clipboard unavailable';
    }
    if (signal.aborted || selected !== path) return;
    text(find('#notice'), message);
    clearTimeout(notice);
    notice = window.setTimeout(() => text(find('#notice'), ''), 1400);
  }

  function paintValues(element: RenderNode, now: number) {
    const stats = monitor.watch(element);
    return [String(stats.rate(now)), stats.count ? stats.duration.toFixed(2) : '—', String(stats.count)];
  }

  function rootPaints(now: number) {
    while (summary.rows.length > forest.length) summary.deleteRow(-1);
    forest.forEach((entry, index) => {
      const row = summary.rows[index] ?? summary.insertRow();
      const name = forest.length > 1 ? `${entry.name} [${index}]` : entry.name;
      [name, ...paintValues(entry.element, now)].forEach((value, i) =>
        text(row.cells[i] ?? row.insertCell(), value)
      );
    });
  }

  function details(entry: Entry, now: number) {
    const element = entry.element;
    text(find('#title strong'), entry.name);
    text(find('#path'), entry.path);
    const bounds = find('#bounds');
    const values = {
      X: entry.x,
      Y: entry.y,
      W: entry.width,
      H: entry.height,
      DPR: element.config.pixelRatio,
    };
    const geometry = Object.entries(values)
      .map(([key, value]) => `<div><span>${key}</span> ${+value.toFixed(2)}</div>`)
      .join('');
    if (bounds.innerHTML !== geometry) bounds.innerHTML = geometry;
    let owner = entry;
    while (owner.region && owner.parent) owner = owner.parent;
    text(find('#owner'), entry.region ? `Owner: ${owner.name}` : 'Inclusive layer time');
    paintValues(element, now).forEach((value, i) => text(metrics[i], value));
    text(
      find('#layers'),
      monitor
        .watch(element)
        .layers.map(
          (layer, i) =>
            `Layer ${i + 1}   ·   ${layer.count} paints   ·   ${layer.duration.toFixed(2)} ms last`
        )
        .join('\n')
    );
    const fields = inputs(element);
    const key = JSON.stringify(fields);
    if (key === previousProperties) return;
    previousProperties = key;
    const list = find('#properties');
    list.replaceChildren();
    for (const [title, items] of Object.entries(fields)) {
      const heading = document.createElement('div');
      heading.className = 'group';
      heading.textContent = `${title}  ·  ${items.length}`;
      list.append(heading);
      for (const field of items) {
        const row = document.createElement('div');
        row.className = 'property';
        const name = document.createElement('span'),
          value = document.createElement('span');
        name.textContent = field.key;
        value.textContent = field.value;
        row.append(name, value);
        if (field.copyable) {
          const button = document.createElement('button');
          button.title = `Copy ${field.key}`;
          button.innerHTML = icon('copy');
          button.onclick = () => copy(field.value);
          row.append(button);
        }
        list.append(row);
      }
    }
  }

  function drawOverlay() {
    highlight(overlay, entries.get(hovered || selected), flashes);
  }
  function clearSelection() {
    selected = hovered = previousProperties = '';
    setPicking(false);
    find('#details').scrollTop = 0;
    selection
      .querySelectorAll('strong, #path, #bounds, #owner, #metrics b, #layers, #properties')
      .forEach((node) => node.replaceChildren());
    text(find('#notice'), '');
  }
  function select(entry: Entry, reveal = false) {
    selected = entry.path;
    setPicking(false);
    if (reveal) search.value = '';
    for (let node = entry.parent; node; node = node.parent) collapsed.delete(node.path);
    find('#details').scrollTop = 0;
    render();
    rows.get(selected)?.scrollIntoView?.({ block: 'nearest' });
  }
  function hover(path: string) {
    if (path === hovered) return;
    hovered = path;
    drawOverlay();
  }
  function toggleBranch(path: string) {
    if (collapsed.has(path)) collapsed.delete(path);
    else collapsed.add(path);
    render();
  }
  function rowFor(entry: Entry, depth: number) {
    const { path } = entry;
    const row = document.createElement('div');
    row.setAttribute('role', 'treeitem');
    row.setAttribute('aria-level', String(depth + 1));
    row.className = entry.region ? 'row mark' : 'row';
    row.style.paddingLeft = `${9 + depth * 16}px`;
    row.innerHTML = `<button tabindex="-1" aria-label="Toggle children">${icon('expand')}</button>${icon(
      entry.region ? 'region' : 'cube'
    )}<span></span><small></small>`;
    row.querySelector('span')!.textContent = entry.name;
    row.title = path;
    row.onmouseenter = () => hover(path);
    row.onmouseleave = () => hover('');
    row.onclick = (event) => {
      if ((event.target as HTMLElement).closest('button')) toggleBranch(path);
      else select(entries.get(path)!);
    };
    row.onkeydown = (event) => {
      const current = entries.get(path)!;
      const expand = event.key === 'ArrowRight';
      let target: HTMLElement | null = null;
      if (event.key === 'ArrowUp') target = row.previousElementSibling as HTMLElement;
      else if (event.key === 'ArrowDown') target = row.nextElementSibling as HTMLElement;
      else if (expand || event.key === 'ArrowLeft') {
        if (current.children.length && collapsed.has(path) === expand) {
          toggleBranch(path);
          target = rows.get(path)!;
        } else target = rows.get((expand ? current.children[0] : current.parent)?.path ?? '') ?? null;
      } else if (event.key === 'Enter' || event.key === ' ') select(current);
      else return;
      event.preventDefault();
      target?.focus();
    };
    row.onfocus = () => hover(path);
    row.onblur = () => hover('');
    return row;
  }

  function render() {
    const visible = new Map<Entry, number>();
    const query = search.value.trim().toLowerCase();
    function visit(entry: Entry, depth: number) {
      if (entry.name.toLowerCase().includes(query)) visible.set(entry, depth);
      if (query || !collapsed.has(entry.path)) for (const child of entry.children) visit(child, depth + 1);
    }
    for (const root of forest) visit(root, 0);
    const signature = JSON.stringify([...visible.keys()].map((entry) => [entry.path, entry.region]));
    if (signature !== previousTree) {
      previousTree = signature;
      const scroll = tree.scrollTop;
      const fragment = document.createDocumentFragment();
      rows.clear();
      for (const [entry, depth] of visible) {
        const row = rowFor(entry, depth);
        rows.set(entry.path, row);
        fragment.append(row);
      }
      tree.replaceChildren(fragment);
      if (!rows.size) tree.innerHTML = '<div class="empty">No matching elements</div>';
      tree.scrollTop = scroll;
    }
    const now = performance.now();
    for (const [path, row] of rows) {
      const entry = entries.get(path)!;
      row.setAttribute('aria-selected', String(path === selected));
      row.tabIndex = path === selected || (!rows.has(selected) && tree.firstChild === row) ? 0 : -1;
      if (entry.children.length) row.setAttribute('aria-expanded', String(!collapsed.has(path)));
      else row.removeAttribute('aria-expanded');
      const rate = entry.region ? undefined : monitor.watch(entry.element).rate(now);
      const badge = row.querySelector('small')!;
      text(badge, rate === undefined ? '—' : String(rate));
      badge.classList.toggle('hot', !!rate);
    }
    const entry = entries.get(selected);
    overview.hidden = !!entry;
    selection.hidden = !entry;
    if (entry) details(entry, now);
    else rootPaints(now);
    drawOverlay();
  }

  function update() {
    forest = snapshot(roots, options.regions);
    if (!forest.length) return close();
    const selectedElement = entries.get(selected)?.element;
    entries.clear();
    flashes = [];
    const now = performance.now(),
      visible = new Set<RenderNode>();
    function collect(entry: Entry) {
      entries.set(entry.path, entry);
      if (!entry.region) {
        visible.add(entry.element);
        const stats = monitor.watch(entry.element);
        stats.rate(now);
        if (flashing && now - stats.last < 200) flashes.push(entry);
      }
      entry.children.forEach(collect);
    }
    forest.forEach(collect);
    monitor.retain(visible);
    if (selected && entries.get(selected)?.element !== selectedElement) clearSelection();
    if (!entries.has(hovered)) hovered = '';
    for (const path of collapsed) if (!entries.has(path)) collapsed.delete(path);
    render();
  }

  function setPicking(value: boolean) {
    picking = value;
    picker.setAttribute('aria-pressed', String(value));
    hover('');
  }
  picker.onclick = () => setPicking(!picking);
  flash.onclick = () => {
    flashing = !flashing;
    flash.setAttribute('aria-pressed', String(flashing));
    update();
  };
  find('#close').onclick = close;
  find('#clear').onclick = () => {
    clearSelection();
    render();
  };
  find('#copy').onclick = () => copy(selected);
  search.oninput = render;
  for (const name of [
    'keydown',
    'keyup',
    'pointerdown',
    'pointerup',
    'mousedown',
    'mouseup',
    'click',
    'touchstart',
    'touchend',
  ]) {
    shadow.addEventListener(name, (event) => event.stopPropagation());
  }
  window.addEventListener(
    'keydown',
    (event) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.repeat) return;
      if (picking) setPicking(false);
      else if (selected) {
        clearSelection();
        render();
      } else close();
    },
    { signal, capture: true }
  );
  const intercept = (event: Event) => {
    if (!picking) return;
    if (event.type === 'pointerout') {
      if (!event.composedPath().includes(host)) hover('');
      return;
    }
    if (event.composedPath().includes(host)) return;
    if (event.type === 'click') update();
    const target = hit(forest, event as MouseEvent | TouchEvent);
    if (!target) return;
    event.stopImmediatePropagation();
    if (event.type === 'click') {
      event.preventDefault();
      select(target, true);
    } else hover(target.path);
  };
  for (const name of [
    'pointerdown',
    'pointerup',
    'pointermove',
    'pointerout',
    'touchstart',
    'touchmove',
    'touchend',
    'touchcancel',
    'mousedown',
    'mouseup',
    'mousemove',
    'click',
    'dblclick',
    'contextmenu',
  ]) {
    window.addEventListener(name, intercept, { capture: true, signal });
  }
  window.addEventListener('scroll', drawOverlay, { capture: true, signal });
  timer = window.setInterval(update, 150);
  update();
}
