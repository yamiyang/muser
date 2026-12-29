import Element from '../element';
import { OuterConfig } from '../const/element';
import { getCurrentRenderElement } from '../store/global';
import { childPainter } from '../render/child';

export function useElement<T extends Object>(
  ElementClass: new (config: OuterConfig) => Element<T>,
  config: OuterConfig
) {
  const parent = getCurrentRenderElement();
  if (!parent) throw new Error('useElement() requires a rendering parent');
  const index = parent.$.useElementIndex++;
  if (!config.key) {
    console.warn('[Muser] Supply a stable key when using useElement() in a loop or condition.');
  }
  const key = config.key || `__private_child_${parent.$.currentRenderFunctionIndex}_${index}__`;
  return childPainter(parent, key, () => new ElementClass(config));
}
