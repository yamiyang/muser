import type { Element } from './element';
import { getCurrentRenderElement } from './store/global';
import { saved } from './surface';
import type { Slot } from './render/view';
import type { ElementConfig, Offset } from './types';

export class Child<P extends object> {
  private slots = new Map<string, Slot>();
  private effects: Slot[] = [];
  private radians = 0;
  constructor(readonly element: Element<P>, private props: P, private parent: Element) {}
  process(effect: Slot) {
    this.effects.push(effect);
    return this;
  }
  slot(draw: Slot, name = 'default') {
    this.slots.set(name, draw);
    return this;
  }
  rotate({ angle }: { angle: number }) {
    this.radians = angle;
    return this;
  }
  paste({ x = 0, y = 0 }: Offset = {}) {
    const { parent, element, radians } = this;
    const effects = this.effects.splice(0);
    element.view.render(this.props, this.slots);
    const ctx = parent.view.ctx;
    const scale = parent.PR;
    saved(ctx, () => {
      ctx.translate(x * scale, y * scale);
      if (radians) ctx.rotate(radians);
      const { width, height } = element.config;
      if (width && height) ctx.drawImage(element.view.canvas, 0, 0, width * scale, height * scale);
      effects.forEach((draw) => draw(parent));
    });
    parent.view.place({
      child: element,
      w: element.config.width,
      h: element.config.height,
      x,
      y,
      radians,
      plain: !effects.length && !this.slots.size,
      nested: element.view.placements,
    });
    return this;
  }
}

export type Factory<P extends object> = (props: P, config?: ElementConfig) => Child<P>;

export function useElement<P extends object>(
  Component: new (config: ElementConfig) => Element<P>,
  config: ElementConfig = {}
): Factory<P> {
  const parent = getCurrentRenderElement();
  if (!parent) throw new Error('useElement() requires a rendering parent');
  const key = config.key ?? parent.view.nextKey();
  const previous = parent.childMap[key];
  if (previous && previous.constructor !== Component) {
    previous.destroy();
    delete parent.childMap[key];
  }
  const child = (parent.childMap[key] ??= new Component({ pixelRatio: parent.PR, ...config })) as Element<P>;
  if (previous === child && (config.width !== undefined || config.height !== undefined))
    child.resize(config.width ?? child.config.width, config.height ?? child.config.height);
  return factory(parent, child);
}

export function factory<P extends object>(parent: Element, child: Element<P>): Factory<P> {
  if (child.view.parent && child.view.parent !== parent) throw new Error('Child belongs to another parent');
  for (let owner: Element | undefined = parent; owner; owner = owner.view.parent)
    if (owner === child) throw new Error('Circular component tree');
  child.view.parent = parent;
  return (props, config) => {
    if (config?.width !== undefined || config?.height !== undefined)
      child.resize(config.width ?? child.config.width, config.height ?? child.config.height);
    return new Child(child, props, parent);
  };
}
