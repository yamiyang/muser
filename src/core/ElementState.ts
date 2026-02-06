/**
 * ElementState - 组件内部状态管理（重构版）
 * 将原来的 $ 对象拆分为更清晰的模块
 */

import { CanvasElement, Data, RenderFunction } from '../const/common';
import { PaintConfig, StaleStatus } from '../const/render';
import Element from '../element';

/**
 * 渲染状态
 */
export class RenderState {
  stale: StaleStatus = StaleStatus.Stale;
  hasInit: boolean = false;
  renderFunctions: RenderFunction[] = [];
  updateRenderFunctions: Set<number> = new Set();
  currentRenderFunctionIndex: number = -1;
  fatherRenderFunctionIndex: number = 0;
  
  // 依赖追踪
  isAnalyzingDependency: boolean = false;
  dependencyMap: Map<number, { stateSet: Set<string>; propSet: Set<string> }> = new Map();
}

/**
 * 组件树状态
 */
export class TreeState {
  father: Element | null = null;
  root: Element | null = null;
  childList: Element[] = [];
  childMap: { [name: string]: Element } = {};
  isCollectingChilds: boolean = false;
  floor: number = 0;
}

/**
 * Canvas 渲染状态
 */
export class CanvasState {
  canvas: CanvasElement | null = null;
  canvasName: string | null = null;
  
  // 快照用于直接渲染
  snapFlag: boolean = false;
  positionSnapshots: PaintConfig[] = [];
  propsSnapshots: Object[] = [];
  currentPosition: [number[], number[]] = [[], []];
  
  // 后处理和插槽
  processSet: Set<(element: Element) => void> = new Set();
  slotsMap: Map<string, (element: Element) => void> = new Map();
}

/**
 * Hooks 状态
 */
export class HooksState {
  useElementIndex: number = 0;
  elPainterMap: { [name: string]: Function } = {};
}

/**
 * 事件状态
 */
export class EventState {
  eventMap: Map<string, Set<Function>> = new Map();
  mouseIn: boolean = false;
}

/**
 * 完整的元素内部状态（重构版）
 */
export class ElementInternalState<T = any> {
  props: T = {} as T;
  state: Data = {};
  
  render: RenderState = new RenderState();
  tree: TreeState = new TreeState();
  canvas: CanvasState = new CanvasState();
  hooks: HooksState = new HooksState();
  events: EventState = new EventState();
  
  // 状态响应式开关
  stateReactive: boolean = false;
  
  constructor() {
    // 使其不可枚举，避免污染组件实例
    Object.defineProperty(this, 'render', { enumerable: false });
    Object.defineProperty(this, 'tree', { enumerable: false });
    Object.defineProperty(this, 'canvas', { enumerable: false });
    Object.defineProperty(this, 'hooks', { enumerable: false });
    Object.defineProperty(this, 'events', { enumerable: false });
  }
}

/**
 * 创建元素内部状态
 */
export function createElementState<T>(element: Element<T>): ElementInternalState<T> {
  return new ElementInternalState<T>();
}
