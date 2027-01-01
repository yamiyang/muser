# Kinyo 运行时指南

[English](../DOC_EN.md) · [快速开始](../packages/native/README_CN.md) · [基础渲染属性](../docs/render-properties.md) · [像素测试](../test/visual/README_CN.md)

开发应用请先看 [component 和 painter 互动教程](https://yamiyang.github.io/kinyo/?lang=zh#/docs/start)。本篇讲解底层 Element 的渲染与放置方式。

## 同一组件，两个位置

子组件绘制一个圆点，父组件把它放在两个位置。两次贴图共用同一实例和状态。若希望每个点独立变化，请分别创建具有不同 key 的子组件。

```ts
import { Element, useElement, type Brush } from 'motmot/core';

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

### 更新完成的含义

`setState` 立即合并顶层字段，用 `Object.is` 比较值。同一根组件上，尚未提交的帧会合并多次写入，包括重复值。等待返回的 Promise 可以确认这一批绘制命令已经执行。浏览器显示像素的时间由浏览器决定。没有订阅者且没有待提交的帧时，写入可以立即完成。

```ts
const update = row.setState({ order: { ...row.state.order, status: 'shipped' } });
await update;
```

- 在绘制函数中读取状态。已绑定到同一棵组件树的其他组件也可以订阅顶层状态。一个实例贴在多个位置时，运行时保留各次绘制读取的字段。跨根共享数据请显式传入各根组件。
- 保留运行时提供的 `state` 对象。顶层赋值、删除也会触发依赖检查，业务代码需要等待完成或捕获错误时请用 `setState`。直接改嵌套对象或数组不会产生可观察的新引用。
- 在绘制过程中修改已经读取的字段会再安排一帧。避免在画笔内持续写入。使用 `regions` 时，内容标识必须覆盖影响结果的全部数据。
- 帧失败时，这一批 Promise 会拒绝，手动 `app.flush()` 也会同步抛错。最新状态保留。排除故障后可以原值重试。运行时不会自动回滚业务数据或外部副作用。
- 直绘会先完成各子组件绘制，再提交到根画布。普通父组件仅拼接私有画布时也可延迟提交。原生上下文、提前读取像素、混合画笔和底层复制错误可能留下局部画面。各根独立提交。某个根失败时，`app.render()` 和 `app.flush()` 仍会处理其余根，最后抛出首个错误。成功提交的根保留结果。
- `destroy()` 会取消尚未绘制的帧并结束等待，取消时没有新画面。某个释放函数失败时，运行时仍会尝试其余清理，最后抛出首个错误。

可运行 `npm run check`。其中[状态测试](../test/runtime.test.ts)验证提交时序，[故障恢复](../test/visual/scenes/recovery.ts)和[长列表](../test/visual/scenes/ordered.ts)用原生 Canvas 逐帧核对像素。

上述检查还会在 Chromium 中验证 Worker 异常。完成像素测试环境安装后，用 `./test/visual/node_modules/.bin/playwright install firefox webkit` 安装另外两个浏览器，再运行 `npm run test:cross`。[跨浏览器用例](../test/visual/cross/scene.ts)在非整数像素比下核对像素和命中目标。[局部合成用例](../test/visual/cross/groups.ts)覆盖连续遮挡、绘制中断和跨帧保留的画布引用。

## 尺寸与成本

| 配置 | 行为 |
| --- | --- |
| `width`、`height` | 逻辑尺寸。宿主大小变化后调用 `resize(width, height)`。 |
| `autoResize` | 默认关闭。DOM 画布的宽高都由 CSS 指定时（例如在尺寸已确定的容器中设置 `width: 100%; height: 100%`），开启后会跟随内容区大小和设备像素比调整画布分辨率，保留原有 CSS。换绑画布或销毁时停止监听原画布。 |
| `pixelRatio` | 创建时默认使用设备像素比。宿主可以调用 `root.resize(width, height, devicePixelRatio)` 同步屏幕变化。由 `useElement` 继承分辨率的子树会一起更新，显式指定比例的子层保持原值。`14pr` 字号随像素比缩放，原生上下文使用物理像素。 |
| `passiveWheel: true` | 允许浏览器直接滚动页面。需要在 Kinyo 滚轮事件中调用 `preventDefault()` 时保留默认值。 |
| `alpha` | 保留画布透明度。 |
| `cache: false` | 每次贴图都重绘。 |
| `direct: true` | 默认开启。内核检查整条父链上的遮挡、透明度、坐标与绘制顺序。判定不安全时沿父链重新合成。设为 `false` 可以禁用直绘。 |

开启 `autoResize` 后，用 `config.width` 和 `config.height` 布局，二者可能带小数。内核优先采用浏览器测得的内容区物理像素数；浏览器不支持时，按 CSS 尺寸乘设备像素比后四舍五入。边框、内边距和变换请放在外层容器上。自定义 DOM 事件处理函数可用 `clientPoint(root, event)` 将坐标换算到与命中测试相同的网格。

对于静止的文字控件，可用 `paste({ x, y, snapToPixel: true })` 将贴图和命中区域对齐到父组件的物理像素。请在未经变换的上下文中使用。旋转、贴图后处理或父子像素比不同时，仍按原坐标放置。需要平滑移动时保留默认值。

内核按需创建私有离屏画布。透明叶子上的简单重复标签从首帧起就可以复用有容量上限的位图缓存。读取子组件的 `canvas` 会让内核准备独立像素，后续也可能无法使用直绘。只想获取尺寸时，尽量避免读取画布。

同一批更新只有部分被遮挡时，内核可以按原顺序重绘相互遮挡的子组件，其余独立更新直接贴到根上。前提是根只有一个稳定的合成层，子组件按整物理像素对齐并且只做普通贴图。变换、自定义绘制或跨画布读取都可能触发常规合成。绘制过程中发现新依赖可能需要重画，请避免在绘制函数里处理业务副作用。

单张 RGBA 图层的像素缓冲区约占 `宽 × 高 × 像素比² × 4` 字节，还需考虑浏览器本身的开销。拆层时要权衡内存和节省的重绘成本。

## 生命周期与动画

`created` 在子类字段初始化后、首次绘制前执行一次。绘制前后可使用 `beforeRender` 和 `rendered`，后续更新可使用 `updated`。`smoothState(target, ms)` 在指定时间内对数值插值，`infiniteState(steps)` 按帧累加。两者都返回停止函数。

使用 `app.use(plugin)` 注册插件，插件可返回清理函数。`app.destroy()` 逆序执行插件清理并销毁根组件。自己创建的定时器和外部监听器在 `destroyed` 里清理。

## Worker

通过 `bridge.onerror` 和 `bridge.onmessageerror` 监听原生错误和消息反序列化失败。`bridge.on.error` 仅接收同名业务消息。`bridge.render()` 只发送请求。如需确认完成，请在 Worker 成功绘制后发送回执。Worker 故障后不会自动重启。

在画布获取上下文前调用 `new WorkerBridge(url, { tile: canvas })`。在 Worker 内创建配置为 `canvas: 'tile'` 的根组件，交给 `new Mot([root])`。主线程调用 `bridge.render(props)`，只传可结构化克隆的数据。DOM 事件需要单独转发。结束时调用 `bridge.destroy()`。可参阅[浏览器往返测试](../lab/verify.mjs)。

## 从旧版迁移

改用 [src/index.ts](../src/index.ts) 中的公开导出。底层应用类为 `Mot`。替换私有 `$` 字段和深层路径导入，把状态读取移入绘制函数，每次绘制还原整层内容。使用 npm 锁文件，先构建依赖包再运行示例。需要核对旧行为时可以查阅[重写前的版本](https://github.com/yamiyang/kinyo/tree/367e48b)。
