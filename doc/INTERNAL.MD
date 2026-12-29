# Muser 运行时指南

[English](../DOC_EN.md) · [快速开始](../README_CN.md) · [像素测试](../test/visual/README_CN.md)

## 同一组件，两个位置

子组件绘制一个圆点，父组件把它放在两个位置。两次贴图共用同一实例和状态。若希望每个点独立变化，请分别创建具有不同 key 的子组件。

```ts
import { Element, useElement, type Brush } from 'muser';

class Dot extends Element<{ color: string }> {
  render() {
    return (b: Brush) => {
      b.circle([8, 8, 7], { fillStyle: this.props.color });
    };
  }
}

class Pair extends Element {
  render() {
    const dot = useElement(Dot, { key: 'pin', width: 16, height: 16, alpha: true });
    return () => {
      dot({ color: '#ef581e' }).paste({ x: 8, y: 8 }).paste({ x: 40, y: 8 });
    };
  }
}

new Pair({ canvas: document.querySelector('canvas')!, width: 64, height: 32 }).init({});
```

在父组件的渲染过程中调用 `useElement`，用稳定的 key 保留子组件。`paste` 同时记录合成和命中测试所需的位置。贴图前调用 `rotate({ angle })` 可绕左上角旋转，单位为弧度。用 `slot(draw, name)` 提供内容，在子组件里用 `this.slot(name)` 绘制。`process(effect)` 用于贴图后的处理。

## 一次修改如何变成一帧

1. `init(props)` 按顶层键合并属性，显式传 `undefined` 可清除旧值。`setState(patch)` 写入状态并返回 Promise。更新嵌套数据时，请替换外层对象引用。
2. 运行时记录每个绘制函数读取的顶层键。在 `render` 返回的函数里读取 `this.props` 和 `this.state`。在外部提前解构基本类型会丢失依赖。没有绘制函数读取的值发生变化时，可能无需请求新帧。
3. 同一根组件会合并待绘制的帧请求。`render` 返回多个函数时，每个函数负责一张完整的透明图层。更新时只重画受影响的层，再按声明顺序合成。用传入的 `Brush` 绘制到当前缓冲区。
4. 事件系统使用已记录的贴图位置，把命中点换算成局部坐标。`addEventListener` 返回取消监听函数。用 `in` 和 `out` 跟踪悬停，调用 `event.stopPropagation()` 停止冒泡。

## 尺寸与成本

| 配置 | 行为 |
| --- | --- |
| `width`、`height` | 逻辑尺寸。宿主大小变化后调用 `resize(width, height)`。 |
| `pixelRatio` | 默认使用设备像素比。`14pr` 字号随像素比缩放，原生上下文使用物理像素。 |
| `alpha` | 保留画布透明度。 |
| `cache: false` | 每次贴图都重绘。 |
| `direct: true` | 适用于上方无笔刷遮挡的顶层不透明子组件。单层根组件中只贴一次，位于最后、物理像素对齐且没有旋转、插槽或后处理时才尝试直接更新。其他情况沿父链重新合成。 |

单张 RGBA 图层的像素缓冲区约占 `宽 × 高 × 像素比² × 4` 字节，还需考虑浏览器本身的开销。拆层时要权衡内存和节省的重绘成本。

## 生命周期与动画

`created` 在子类字段初始化后、首次绘制前执行一次。绘制前后可使用 `beforeRender` 和 `rendered`，后续更新可使用 `updated`。`smoothState(target, ms)` 在指定时间内对数值插值，`infiniteState(steps)` 按帧累加。两者都返回停止函数。

使用 `app.use(plugin)` 注册插件，插件可返回清理函数。`app.destroy()` 逆序执行插件清理并销毁根组件。自己创建的定时器和外部监听器在 `destroyed` 里清理。

## Worker

在画布获取上下文前调用 `new WorkerBridge(url, { tile: canvas })`。在 Worker 内创建配置为 `canvas: 'tile'` 的根组件，交给 `new Muser([root])`。主线程调用 `bridge.render(props)`，只传可结构化克隆的数据。DOM 事件需要单独转发。结束时调用 `bridge.destroy()`。可参阅[浏览器往返测试](../lab/verify.mjs)。

## 从旧版迁移

改用 [src/index.ts](../src/index.ts) 中的公开导出。`Muse` 和 `Muser` 指向同一个应用类。替换私有 `$` 字段和深层路径导入，把状态读取移入绘制函数，每次绘制还原整层内容。使用 npm 锁文件，先构建依赖包再运行示例。需要核对旧行为时可以查阅[重写前的版本](https://github.com/yamiyang/muser/tree/367e48b)。
