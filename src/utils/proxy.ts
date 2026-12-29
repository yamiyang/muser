import Element from '../element';
import { childPainter } from '../render/child';
import { bindTree } from './element';
import { CanvasElement, Data } from '../const/common';
import { initCanvas } from '../utils/canvas';

export function getChildProxy(parent: Element) {
  return new Proxy(
    {},
    {
      get(_, name: string) {
        return childPainter(parent, name, () => {
          const { childMap } = parent.$;
          if (Object.prototype.hasOwnProperty.call(childMap, name)) return childMap[name];
          if (Object.prototype.hasOwnProperty.call(parent, name)) return Reflect.get(parent, name) as Element;
          throw new Error(`No element named ${name}`);
        });
      },
    }
  );
}

function trackedProxy(element: Element, source: 'props' | 'state') {
  return new Proxy(
    {},
    {
      get(_, key: string) {
        const $ = element.$;
        $.dependence.get($.currentRenderFunctionIndex)?.[source].add(key);
        const values = $[source] as Data;
        return Object.prototype.hasOwnProperty.call(values, key) ? values[key] : undefined;
      },
      set(_, key: string, value) {
        if (source === 'props') return false;
        element.$.state[key] = value;
        return true;
      },
    }
  );
}

export const getPropsProxy = <T extends Object>(element: Element<T>) => trackedProxy(element, 'props') as T;
export const getStateProxy = (element: Element) => trackedProxy(element, 'state') as Data;

export const setChildProxy = (element: Element) => {
  element.$.childs = getChildProxy(element);
  Object.defineProperty(element, 'childMap', {
    set(elementMap: { [name: string]: Element }) {
      bindTree(elementMap, element);
      element.$.childMap = elementMap;
    },
  });
  Object.defineProperty(element, 'childs', {
    get() {
      return element.$.childs;
    },
    set() {
      return false;
    },
  });
  return element.childs;
};

export const setCanvasProxy = (element: Element): CanvasElement => {
  element.$.canvas = initCanvas(element);

  Object.defineProperty(element, 'canvas', {
    // proxy of canvas, returns father's canvas if 'config.cache' is false
    set(canvas: CanvasElement) {
      element.$.canvas = canvas;
    },
    get(): CanvasElement {
      if (!element.config.cache) {
        if (element.$.father) {
          return element.$.father.canvas;
        } else {
          throw new Error('Root element must have a canvas instance');
        }
      }
      return element.$.canvas as CanvasElement;
    },
  });

  return element.canvas;
};
