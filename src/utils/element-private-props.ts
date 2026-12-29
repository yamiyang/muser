import { CanvasElement, Data, RenderFunction } from '../const/common';
import { ElementConfigExtend } from '../const/element';
import { PaintConfig, StaleStatus } from '../const/render';
import Element from '../element';
import Updater from '../render/updater';
import ChildProxy from '../render/child';
import LifeCycle from '../lifecycle';

export interface ElementPrivateProps<T> {
  canvas: CanvasElement | null;
  father: Element | null;
  root: Element | null;
  updater: Updater;
  props: T;
  state: Data;
  elPainterMap: { [name: string]: Function };
  childList: Element[];
  childMap: { [name: string]: Element };
  childs: { [name: string]: (props: Data, config?: ElementConfigExtend) => ChildProxy<Object> };
  stale: StaleStatus; // if component need update
  hasInit: boolean; // if the component rendered for the first time
  dependence: Map<number, { state: Set<string>; props: Set<string> }>;
  renderFunctions: RenderFunction[];
  updateRenderFunctions: Set<number>;
  currentRenderFunctionIndex: number;
  lifecycle: LifeCycle;
  placements: { painter: number; style: PaintConfig; props: Object }[];
  floor: number;
  canvasName: string | null;
  processSet: Set<(element: Element) => void>;
  slotsMap: Map<string, (element: Element) => void>;
  eventMap: Map<string, Set<Function>>;
  useElementIndex: number;
}

export const initElementPrivateProps = function <T extends Object>(element: Element<T>) {
  return {
    canvas: null,
    father: null,
    root: null,
    updater: new Updater(element),
    props: {} as T,
    state: {},
    elPainterMap: Object.create(null),
    childList: [],
    childMap: Object.create(null),
    childs: {},
    stale: StaleStatus.Stale,
    hasInit: false,
    dependence: new Map(),
    renderFunctions: [],
    updateRenderFunctions: new Set<number>(),
    currentRenderFunctionIndex: -1,
    lifecycle: new LifeCycle(element),
    placements: [],
    floor: 0,
    canvasName: null,
    processSet: new Set<(element: Element) => void>(),
    slotsMap: new Map<string, (element: Element) => void>(),
    eventMap: new Map(),
    useElementIndex: 0,
  };
};
