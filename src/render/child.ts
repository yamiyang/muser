import { ElementConfigExtend } from '../const/element';
import { PaintConfig } from '../const/render';
import Element from '../element';
import { renderToFather } from '../render/render';
import { bindElements } from '../utils/element';

export default class ChildProxy<T extends Object> {
  element: Element<T>;
  constructor(element: Element<T>) {
    this.element = element;
  }

  rotate({ angle: number = 0 }) {
    return this;
  }

  updateProps(props: T, config?: ElementConfigExtend) {
    this.element.init(props);
    return this;
  }

  process(process: (element: Element) => void) {
    this.element.$.processSet.add(process);
    return this;
  }

  slot(process: (element: Element) => void, name: string = 'default') {
    this.element.$.slotsMap.set(name, process);
    return this;
  }

  paste(style: PaintConfig) {
    renderToFather(this.element, style);
    return this;
  }
}

// Both useElement() and this.childs must register with the immediate parent.
export function childPainter<T extends Object>(parent: Element, key: string, create: () => Element<T>) {
  const { elPainterMap, childMap, childList } = parent.$;
  if (!Object.prototype.hasOwnProperty.call(elPainterMap, key)) {
    const child = create();
    bindElements(parent, child);
    childMap[key] = child;
    if (!childList.includes(child)) childList.unshift(child);
    const proxy = new ChildProxy(child);
    elPainterMap[key] = proxy.updateProps.bind(proxy);
  }
  return elPainterMap[key] as (props: T) => ChildProxy<T>;
}
