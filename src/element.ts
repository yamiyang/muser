import { RenderNode, type Renderer, type RenderContexts } from './render/node';
import type { Values } from './types';

export type { RenderContexts } from './render/node';

/**
 * Compatibility adapter for class components. Existing code can initialize
 * ordinary state fields, write before binding and receive the component
 * instance in render(). Native hosts bypass this adapter altogether.
 */
export abstract class Element<P extends object = object> extends RenderNode<P> {
  state: Values = {};

  abstract render(element: this | RenderContexts[keyof RenderContexts]): Renderer;

  /** @internal Renderer packages can replace the setup argument. */
  buildRenderer(): Renderer {
    const setup = this.render;
    // JavaScript subclasses can omit an abstract method. Avoid recursing
    // through the native host's compatibility bridge in that case.
    if (setup === RenderNode.prototype.render) throw TypeError('Element requires render()');
    return setup.call(this, this);
  }
}
