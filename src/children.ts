import type { RenderNode } from './render/node';
import { getCurrentRenderElement } from './store/global';
import { saved } from './surface';
import { rotatedBounds, type Placement } from './render/renderTree';
import type { Slot } from './render/view';
import type { ElementConfig, Offset } from './types';

export class Child<P extends object> {
  private declare slots?: Map<string, Slot>;
  private declare effects?: Slot[];
  private radians = 0;
  constructor(readonly element: RenderNode<P>, private props: P, private parent: RenderNode) {}
  process(effect: Slot) {
    (this.effects ??= []).push(effect);
    return this;
  }
  slot(draw: Slot, name = 'default') {
    (this.slots ??= new Map()).set(name, draw);
    return this;
  }
  rotate({ angle }: { angle: number }) {
    this.radians = angle;
    return this;
  }
  /** Render a child into a texture source owned by a non-2D root. */
  surface() {
    if (this.radians || this.effects) throw Error('surface() does not support 2D placement effects');
    return this.parent.view.project(this.element, this.props, this.slots);
  }
  /** Declarative hosts can supply a complete prop snapshot. Use snapToPixel
   * for stationary controls on a shared grid, not for smooth translations. */
  paste({ x = 0, y = 0, replaceProps = false, snapToPixel = false }: Offset & {
    replaceProps?: boolean;
    snapToPixel?: boolean;
  } = {}) {
    this.parent.view.checkPlacement();
    const { parent, element, radians } = this;
    const effects = this.effects;
    if (effects) this.effects = undefined;
    const plain = !effects && !this.slots?.size;
    let rotated;
    const initialWidth = element.config.width,
      initialHeight = element.config.height,
      initialRatio = parent.PR;
    if (plain && radians) rotated = rotatedBounds(x, y, initialWidth, initialHeight, radians, initialRatio);
    const hidden = rotated
      ? parent.view.clippedBounds(rotated.x, rotated.y, rotated.w, rotated.h)
      : plain &&
        !radians &&
        (parent.view.recording ||
          x < 0 ||
          y < 0 ||
          x + initialWidth > parent.config.width ||
          y + initialHeight > parent.config.height);
    element.view.render(this.props, this.slots, hidden, replaceProps);
    const scale = parent.PR;
    let { width, height } = element.config;
    if (snapToPixel && !radians && !effects && scale === element.PR) {
      // Store the actual blit bounds so picking and deferred copies agree.
      x = Math.round(x * scale) / scale;
      y = Math.round(y * scale) / scale;
      width = Math.round(width * scale) / scale;
      height = Math.round(height * scale) / scale;
    }
    const placement: Placement = {
      child: element,
      revision: element.view.revision,
      w: width,
      h: height,
      x,
      y,
      radians,
      plain,
      nested: element.view.placements,
    };
    // Hooks can resize or transform the destination. Never rely solely on
    // the pre-paint hint when deciding whether to omit the actual copy.
    if (rotated && (width !== initialWidth || height !== initialHeight || scale !== initialRatio))
      rotated = rotatedBounds(x, y, width, height, radians, scale);
    if (
      hidden &&
      (radians
        ? rotated && parent.view.outside(rotated.x, rotated.y, rotated.w, rotated.h)
        : parent.view.outside(x, y, width, height))
    ) {
      if (rotated) placement.footprint = rotated;
      parent.view.skipCopy(placement);
      return this;
    }
    if (parent.view.deferCopy(placement)) {
      parent.view.place(placement);
      return this;
    }
    const ctx = parent.view.ctx;
    if (rotated && parent.view.plainSurface(ctx)) placement.footprint = rotated;
    if (!radians && !effects) {
      if (width && height) {
        element.view.blit(ctx, x * scale, y * scale, width * scale, height * scale);
      }
    } else
      saved(ctx, () => {
        ctx.translate(x * scale, y * scale);
        if (radians) ctx.rotate(radians);
        if (width && height) element.view.blit(ctx, 0, 0, width * scale, height * scale);
        if (effects) {
          for (const draw of effects) draw(parent);
          placement.nested = element.view.placements;
          placement.w = element.config.width;
          placement.h = element.config.height;
        }
      });
    parent.view.place(placement);
    return this;
  }
}

export type Factory<P extends object> = (props: P, config?: ElementConfig) => Child<P>;

export function useRenderNode<P extends object>(
  Component: new (config: ElementConfig) => RenderNode<P>,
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
  const child = (parent.childMap[key] ??= new Component({
    pixelRatio: parent.PR,
    ...config,
  })) as RenderNode<P>;
  if (previous !== child && config.pixelRatio === undefined) child.view.inheritsRatio = true;
  if (previous === child && (config.width !== undefined || config.height !== undefined))
    child.resize(config.width ?? child.config.width, config.height ?? child.config.height);
  return factory(parent, child);
}

export function factory<P extends object>(parent: RenderNode, child: RenderNode<P>): Factory<P> {
  if (child.view.parent && child.view.parent !== parent) throw new Error('Child belongs to another parent');
  for (let owner: RenderNode | undefined = parent; owner; owner = owner.view.parent)
    if (owner === child) throw new Error('Circular component tree');
  if (!child.view.parent) child.view.bindParent(parent);
  return (props, config) => {
    if (config?.width !== undefined || config?.height !== undefined)
      child.resize(config.width ?? child.config.width, config.height ?? child.config.height);
    return new Child(child, props, parent);
  };
}

// Existing class components share the same keyed placement and lifetime.
export { useRenderNode as useElement };
