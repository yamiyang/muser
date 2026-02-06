/**
 * Updater - 更新调度器（重构版）
 */

import Element from './Element';

export default class Updater {
  private element: Element;
  private updateScheduled: boolean = false;
  
  constructor(element: Element) {
    this.element = element;
  }
  
  /**
   * 调度更新（批量更新）
   */
  scheduleUpdate(): void {
    if (this.updateScheduled) {
      return;
    }
    
    this.updateScheduled = true;
    
    // 使用 requestAnimationFrame 批量更新
    requestAnimationFrame(() => {
      this.performUpdate();
      this.updateScheduled = false;
    });
  }
  
  /**
   * 执行更新
   */
  private performUpdate(): void {
    // 调用生命周期
    this.element['_lifecycle'].beforeUpdate();
    
    // 执行渲染
    this.render();
    
    // 调用生命周期
    this.element['_lifecycle'].updated();
  }
  
  /**
   * 渲染逻辑
   */
  private render(): void {
    const state = this.element.$;
    
    // 如果不是脏组件，跳过渲染
    if (!state.render.stale) {
      return;
    }
    
    // 标记为正在分析依赖
    state.render.isAnalyzingDependency = true;
    
    // 获取渲染函数
    if (!state.render.hasInit) {
      const renderResult = this.element.render(this.element);
      state.render.renderFunctions = Array.isArray(renderResult) ? renderResult : [renderResult];
      state.render.hasInit = true;
    }
    
    // 清空 Canvas
    const ctx = this.element.context;
    const { width, height } = this.element.config;
    const PR = this.element.PR;
    ctx.clearRect(0, 0, width * PR, height * PR);
    
    // 执行渲染函数
    for (let i = 0; i < state.render.renderFunctions.length; i++) {
      state.render.currentRenderFunctionIndex = i;
      
      const renderFn = state.render.renderFunctions[i];
      ctx.save();
      renderFn(this.element.brush);
      ctx.restore();
    }
    
    // 渲染完成
    state.render.isAnalyzingDependency = false;
    state.render.stale = 0; // StaleStatus.UnStale
    state.render.currentRenderFunctionIndex = -1;
  }
}
