import Element from '../element';
import { PaintConfig, StaleStatus } from '../const/render';
import { reactiveState } from './state';
import { updateProps } from './updateCheck';
import { setCurrentRenderElement, exitCurrentRenderElement } from '../store/global';

export const canDirectUpdate = (element: Element) => {
  const { direct, alpha, backgroundColor } = element.config;
  return direct || !alpha || backgroundColor;
};

export function signUpdateChain(leaf: Element, status: StaleStatus, end?: Element) {
  const { $ } = leaf;
  if ($.stale !== StaleStatus.Updater) $.stale = status;
  if (leaf === end || !$.father) return;
  for (const placement of $.placements) {
    $.father.$.updateRenderFunctions.add(placement.painter);
  }
  signUpdateChain($.father, StaleStatus.Stale, end);
}

function paint(element: Element, index: number) {
  const { $, context } = element;
  $.currentRenderFunctionIndex = index;
  $.useElementIndex = 0;
  $.dependence.set(index, { props: new Set(), state: new Set() });
  context.save();
  try {
    const renderFunction = $.renderFunctions[index];
    renderFunction(element.brush);
  } finally {
    context.restore();
  }
}

export function updateElementTree(element: Element) {
  const { $ } = element;
  if (!$.stale) return;

  setCurrentRenderElement(element);
  try {
    if (!$.hasInit) {
      // Native subclass fields can replace the accessor installed by super().
      if (Object.getOwnPropertyDescriptor(element, 'state')?.get === undefined) reactiveState(element);
      const painters = element.render(element);
      $.renderFunctions = Array.isArray(painters) ? painters : [painters];
      $.renderFunctions.forEach((_, index) => $.updateRenderFunctions.add(index));
    }

    // A parent may redraw twice in one task, or repaint only some of its layers.
    // Replace only the placements owned by painters that are about to run.
    const dirty = $.updateRenderFunctions;
    for (const child of $.childList) {
      child.$.placements = child.$.placements.filter((p) => !dirty.has(p.painter));
    }
    for (const index of [...dirty].sort((a, b) => a - b)) paint(element, index);
    dirty.clear();
    $.stale = StaleStatus.UnStale;
    $.hasInit = true;
  } finally {
    $.currentRenderFunctionIndex = -1;
    exitCurrentRenderElement();
  }
  $.lifecycle.afterUpdate();
}

export function renderTo(element: Element, target: Element, { x = 0, y = 0 }: PaintConfig = {}) {
  const { canvas, processSet } = element.$;
  const ctx = target.context;
  ctx.save();
  try {
    ctx.translate(x * element.PR, y * element.PR);
    if (canvas) ctx.drawImage(canvas, 0, 0);
    processSet.forEach((process) => process(target));
  } finally {
    ctx.restore();
    processSet.clear();
  }
}

export function renderToFather(element: Element, style: PaintConfig = {}) {
  const { father, placements, props } = element.$;
  if (!father) throw new Error('Cannot paste an element without a parent');
  placements.push({ painter: father.$.currentRenderFunctionIndex, style: { ...style }, props });
  renderTo(element, father, style);
}

export function getTargetPosition(target: Element): { x: number; y: number }[] {
  const { father, placements } = target.$;
  if (!father) return [{ x: 0, y: 0 }];

  const positions = [];
  for (const parent of getTargetPosition(father)) {
    for (const {
      style: { x = 0, y = 0 },
    } of placements) {
      positions.push({ x: parent.x + x, y: parent.y + y });
    }
  }
  return positions;
}

export function directUpdate(element: Element, target: Element) {
  const { father, placements, updater } = element.$;
  if (!father || !placements.length) {
    updateElementTree(element);
    return;
  }

  const positions = getTargetPosition(father);
  for (const {
    props,
    style: { x = 0, y = 0 },
  } of placements) {
    updateProps(element, props);
    updateElementTree(element);
    for (const parent of positions) {
      renderTo(element, target, { x: parent.x + x, y: parent.y + y });
    }
  }
  updater.coverElements.forEach((cover) => directUpdate(cover, target));
}

export const renderToNewCanvas = (element: Element, newCanvas: OffscreenCanvas) => {
  element.canvas = newCanvas;
};

export function renderSlot(element: Element, name = 'default') {
  const process = element.$.slotsMap.get(name);
  if (!process) return;
  const ctx = element.context;
  ctx.save();
  try {
    process(element);
  } finally {
    ctx.restore();
  }
}

export function collectDirectRender(root: Element) {
  const pending = [root];
  const rendered: Element[] = [];
  while (pending.length) {
    const element = pending.pop()!;
    const { updater, childList } = element.$;
    if (updater.needDirectRender) {
      directUpdate(element, root);
      updater.needDirectRender = false;
      rendered.push(element);
    }
    for (const child of childList) pending.push(child);
  }
  for (const element of rendered) signUpdateChain(element, StaleStatus.Stale);
}
