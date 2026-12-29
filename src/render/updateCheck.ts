import { StaleStatus } from '../const/render';
import { Data } from '../const/common';
import Element from '../element';

// A value can be read by a later conditional branch even when no painter reads it now.
// Store every changed field, but invalidate only the painters that depend on it.
export function applyPatch(element: Element, source: 'props' | 'state', patch: Object) {
  const { $, config } = element;
  const previous = $[source] as Data;
  const changed = Object.keys(patch).filter((key) => previous[key] !== (patch as Data)[key]);
  if (changed.length) $[source] = { ...previous, ...patch };

  if (!$.hasInit) return true;
  if (source === 'props' && !config.cache) {
    $.renderFunctions.forEach((_, index) => $.updateRenderFunctions.add(index));
    return true;
  }
  if (!changed.length) return false;

  let needsPaint = false;
  for (const [index, dependencies] of $.dependence) {
    if (changed.some((key) => dependencies[source].has(key))) {
      $.updateRenderFunctions.add(index);
      needsPaint = true;
    }
  }
  return needsPaint;
}

export function updateProps(element: Element, props: Object = {}) {
  if (applyPatch(element, 'props', props)) element.$.stale = StaleStatus.Updater;
}
