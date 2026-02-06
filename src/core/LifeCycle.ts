/**
 * LifeCycle - 生命周期管理（重构版）
 */

import Element from './Element';

export default class LifeCycle {
  private element: Element;
  
  constructor(element: Element) {
    this.element = element;
  }
  
  /**
   * 启动生命周期
   */
  start(): void {
    this.callHook('created');
  }
  
  /**
   * 挂载前
   */
  beforeMount(): void {
    this.callHook('beforeMount');
  }
  
  /**
   * 已挂载
   */
  mounted(): void {
    this.callHook('mounted');
  }
  
  /**
   * 更新前
   */
  beforeUpdate(): void {
    this.callHook('beforeUpdate');
  }
  
  /**
   * 已更新
   */
  updated(): void {
    this.callHook('updated');
  }
  
  /**
   * 销毁前
   */
  beforeDestroy(): void {
    this.callHook('beforeDestroy');
  }
  
  /**
   * 已销毁
   */
  destroyed(): void {
    this.callHook('destroyed');
  }
  
  /**
   * 调用生命周期钩子
   */
  private callHook(name: string): void {
    const hook = (this.element as any)[name];
    if (typeof hook === 'function') {
      try {
        hook.call(this.element);
      } catch (error) {
        console.error(`Error in ${name} hook:`, error);
      }
    }
  }
}
