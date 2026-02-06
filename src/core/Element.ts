/**
 * Element 基类（重构版）
 * 简化架构，提升可维护性
 */

import { Data, CanvasElement, RenderFunction } from '../const/common';
import { ElementConfig, ElementConfigExtend } from '../const/element';
import { Default } from '../const/default';
import { ElementInternalState, createElementState } from './ElementState';
import { Brush } from '../canvas-api';
import LifeCycle from './LifeCycle';
import Updater from './Updater';

export default abstract class Element<T extends Object = Object> {
  /**
   * 内部状态（私有，使用 _ 前缀）
   */
  private _state: ElementInternalState<T>;
  
  /**
   * 生命周期管理
   */
  private _lifecycle: LifeCycle;
  
  /**
   * 更新调度器
   */
  private _updater: Updater;
  
  /**
   * 组件配置
   */
  public config: ElementConfig;
  
  /**
   * 外部传入的属性（响应式）
   */
  public props: T;
  
  /**
   * 组件内部状态（响应式）
   */
  public state: Data = {};
  
  /**
   * 非响应式数据存储
   */
  public data: Data = {};
  
  /**
   * Canvas 实例
   */
  public canvas: CanvasElement;
  
  /**
   * 子组件映射
   */
  public childs: { [name: string]: Function } = {};
  
  /**
   * 子组件实例映射
   */
  public childMap: { [name: string]: Element } = {};
  
  /**
   * Canvas API 包装器
   */
  public brush: Brush;
  
  // ===== 抽象方法 =====
  
  /**
   * 渲染方法（必须实现）
   */
  abstract render(element: this): RenderFunction | RenderFunction[];
  
  // ===== 生命周期钩子 =====
  
  created?(): void;
  beforeMount?(): void;
  mounted?(): void;
  beforeUpdate?(): void;
  updated?(): void;
  beforeDestroy?(): void;
  destroyed?(): void;
  
  // ===== 状态管理 =====
  
  /**
   * 更新状态（响应式）
   */
  public setState(newState: Data): void {
    Object.assign(this.state, newState);
    this._markDirty();
  }
  
  /**
   * 平滑过渡状态
   */
  public smoothState(newState: Data, duration: number): Promise<void> {
    return new Promise((resolve) => {
      const startState = { ...this.state };
      const startTime = Date.now();
      
      const animate = () => {
        const elapsed = Date.now() - startTime;
        const progress = Math.min(elapsed / duration, 1);
        
        const currentState: Data = {};
        for (const key in newState) {
          if (typeof startState[key] === 'number' && typeof newState[key] === 'number') {
            currentState[key] = startState[key] + (newState[key] - startState[key]) * progress;
          }
        }
        
        this.setState(currentState);
        
        if (progress < 1) {
          requestAnimationFrame(animate);
        } else {
          resolve();
        }
      };
      
      animate();
    });
  }
  
  /**
   * 无限递增状态
   */
  public infiniteState(step: Data): () => void {
    const interval = setInterval(() => {
      const newState: Data = {};
      for (const key in step) {
        if (typeof this.state[key] === 'number' && typeof step[key] === 'number') {
          newState[key] = this.state[key] + step[key];
        }
      }
      this.setState(newState);
    }, 16); // ~60fps
    
    return () => clearInterval(interval);
  }
  
  // ===== 事件系统 =====
  
  /**
   * 添加事件监听
   */
  public addEventListener(eventName: string, callback: Function): void {
    const eventSet = this._state.events.eventMap.get(eventName) || new Set();
    eventSet.add(callback);
    this._state.events.eventMap.set(eventName, eventSet);
  }
  
  /**
   * 移除事件监听
   */
  public removeEventListener(eventName: string, callback: Function): void {
    const eventSet = this._state.events.eventMap.get(eventName);
    if (eventSet) {
      eventSet.delete(callback);
    }
  }
  
  /**
   * 触发事件
   */
  public emit(eventName: string, ...args: any[]): void {
    const eventSet = this._state.events.eventMap.get(eventName);
    if (eventSet) {
      eventSet.forEach(callback => callback(...args));
    }
  }
  
  // ===== 工具方法 =====
  
  /**
   * 改变鼠标样式
   */
  public changeCursor(cursor: string): void {
    const root = this._state.tree.root;
    if (root && root.canvas instanceof HTMLCanvasElement) {
      root.canvas.style.cursor = cursor;
    }
  }
  
  /**
   * 插槽渲染
   */
  public slot(name: string = 'default'): void {
    const slotFn = this._state.canvas.slotsMap.get(name);
    if (slotFn) {
      this.context.save();
      slotFn(this);
      this.context.restore();
    }
  }
  
  /**
   * 标记为脏组件（需要更新）
   */
  private _markDirty(): void {
    this._state.render.stale = 1; // StaleStatus.Stale
    this._updater.scheduleUpdate();
  }
  
  /**
   * 初始化组件
   */
  public init(props: T): void {
    this.props = props;
    this._lifecycle.start();
  }
  
  /**
   * 调整 Canvas 尺寸
   */
  public resize(width: number, height: number): void {
    if (this.config.canvas instanceof HTMLCanvasElement) {
      const PR = window.devicePixelRatio || 1;
      this.config.canvas.width = width * PR;
      this.config.canvas.height = height * PR;
      this.config.canvas.style.width = `${width}px`;
      this.config.canvas.style.height = `${height}px`;
    }
  }
  
  // ===== Getter =====
  
  /**
   * Canvas 上下文
   */
  get context(): CanvasRenderingContext2D {
    const { alpha } = this.config;
    return this.canvas.getContext('2d', { alpha }) as CanvasRenderingContext2D;
  }
  
  /**
   * 设备像素比
   */
  get PR(): number {
    return window.devicePixelRatio || 1;
  }
  
  /**
   * 内部状态访问器（向后兼容）
   */
  get $(): ElementInternalState<T> {
    return this._state;
  }
  
  // ===== 构造函数 =====
  
  constructor(config: ElementConfigExtend) {
    // 合并配置
    this.config = {
      ...Default.Element.config,
      ...config,
    };
    
    // 初始化内部状态
    this._state = createElementState<T>(this);
    this._lifecycle = new LifeCycle(this);
    this._updater = new Updater(this);
    
    // 初始化 props（响应式代理）
    this.props = this._createPropsProxy();
    
    // 初始化 canvas
    this.canvas = this._initCanvas();
    
    // 初始化 brush
    this.brush = this._createBrush();
    
    // 初始化 childs
    this.childs = this._createChildsProxy();
  }
  
  /**
   * 创建 props 代理（依赖追踪）
   */
  private _createPropsProxy(): T {
    return new Proxy({} as T, {
      get: (target, key: string) => {
        // 依赖追踪逻辑
        if (this._state.render.isAnalyzingDependency) {
          const index = this._state.render.currentRenderFunctionIndex;
          const deps = this._state.render.dependencyMap.get(index);
          if (deps) {
            deps.propSet.add(key);
          }
        }
        return this._state.props[key as keyof T];
      },
      set: () => {
        console.warn('Cannot set props directly. Props are read-only.');
        return false;
      },
    });
  }
  
  /**
   * 初始化 Canvas
   */
  private _initCanvas(): CanvasElement {
    // 根据配置返回对应的 Canvas
    if (this.config.cache) {
      // 创建 OffscreenCanvas
      const { width, height } = this.config;
      const PR = this.PR;
      if (typeof OffscreenCanvas !== 'undefined') {
        return new OffscreenCanvas(width * PR, height * PR);
      } else {
        // 降级到普通 Canvas
        const canvas = document.createElement('canvas');
        canvas.width = width * PR;
        canvas.height = height * PR;
        return canvas;
      }
    } else {
      // 使用父级或配置的 Canvas
      return this.config.canvas || this._state.tree.father?.canvas || document.createElement('canvas');
    }
  }
  
  /**
   * 创建 Brush（Canvas API 包装）
   */
  private _createBrush(): Brush {
    // TODO: 实现 Brush 类
    return {} as Brush;
  }
  
  /**
   * 创建 childs 代理
   */
  private _createChildsProxy(): any {
    // TODO: 实现 childs 代理逻辑
    return {};
  }
}
