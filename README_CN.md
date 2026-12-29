# Muser · Canvas 组件引擎

这是本地开发版本。使用 Node.js 22，在本目录执行 `npm ci`、`npm run test:visual:setup` 和 `npm run check`。构建结果在 `dist/`。本目录的测试可独立运行。

## 第一个组件

```ts
import { Element, Muser, type Brush } from 'muser';

class Meter extends Element<{color: string}> {
  state = { value: 0.3 };
  render() {
    return ({ rect }: Brush) => {
      rect([0, 0, '100%', '100%'], {fillStyle:'#e5ede8'});
      rect([0, 0, this.state.value * this.config.width, '100%'], {fillStyle:this.props.color});
    };
  }
}

const meter = new Meter({canvas: document.querySelector('canvas')!, width: 240, height: 12});
const app = new Muser([meter]);
app.render({color:'#146953'});
await meter.setState({value: 0.7});
// 页面卸载时调用 app.destroy()
```

## 组件和重绘

- `render()` 返回绘制函数或数组。请在返回的函数内读取 `props`、`state` 或 `data`。框架追踪顶层键，更新嵌套对象时请传新引用。传入的属性按键合并，显式传入 `undefined` 可清除旧值。
- `useElement(Component, {key, width, height})` 获取工厂，调用 `factory(props).paste({x, y})` 绘制。支持连续贴图、`slot`、`process` 和 `rotate({angle})`，旋转以弧度计，原点为贴图左上角。动态集合需要稳定键。
- 每个绘制函数负责自己的完整画面。多个函数使用透明离屏图层，只重新执行依赖发生变化的函数，再按声明顺序合成。多层绘制应通过传入的 Brush 获取当前上下文。大面积图层会增加显存占用。
- `cache: false` 每次贴图都执行绘制。`direct: true` 表示调用者保证上方没有额外笔刷内容遮挡。本版只对根画布中单次出现、最后贴入、不透明、无旋转和后处理的子组件尝试直接更新，其余情况沿父链重绘。逻辑尺寸按 `pixelRatio` 映射到物理像素。字体可写 `14pr sans-serif`。
- `setState` 返回 Promise，同一根组件的多次更新合并到一帧。没有订阅该字段时只写入值。动画 `smoothState(target, ms)` 和 `infiniteState(steps)` 都返回停止函数。无限动画按帧递增数值字段。
- `addEventListener` 返回取消监听函数。用 `in`、`out` 处理悬停，点击事件的 `x` 和 `y` 是局部坐标。可调用 `event.stopPropagation()`。
- `app.use(app => cleanup)` 注册插件。同一插件只初始化一次，销毁时反序清理。Worker 通过 `new WorkerBridge(url, {tile:canvas})` 转移画布，在线程内创建 `new Muser([new Tile({canvas:'tile',width:240,height:12})])`，主线程调用 `bridge.render(props)`。DOM 事件不会跨线程自动转发。
- `created` 在首次绘制前执行，此时子类字段已初始化。随后调用 `beforeRender` 和 `rendered`，重绘后调用 `updated`。销毁时执行 `destroyed`。组件自行创建的定时器需要自行清理。

## 迁移与测试

保留 `Element`、`Muse`、`Muser`、`Brush`、`useElement` 和 `ElementConfig` 入口。原先的内部 `$` 字段、深层源码路径与跨帧累积绘制不再兼容。多次 `init` 的绘制函数应能独立还原当前画面。新的依赖锁使用 npm。旧的实验代码和设计记录可在 Git 历史中查阅。

[查看基准图、差异图和新增测试的方法](test/visual/README.md)
