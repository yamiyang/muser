# Muser App

Native components and Canvas painters share one layout tree. Write plain TypeScript, JSX or both. The native entry and JSX runtimes have no React dependency.

**原生应用层预览版** · [纯 TS 会话](example/main.ts) · [JSX 曲线编辑器](example/curves/main.tsx) · [纯 TS 曲线画笔](example/curves/curve.ts)

## 运行示例

在包含子模块的 Muser 根目录运行以下命令。建议使用 Node 22 和 npm 10。

```sh
npm run setup
npm run example:app
```

浏览器直接打开 `packages/muser-app/example/dist/curves.html` 即可拖动控制点。打开同目录的 `index.html` 可以编辑和发送本地消息，加载历史并选择文字。

本版本从源码构建。假设项目和已构建的 Muser 仓库在同一目录，可在应用项目里安装本地包。

```sh
npm install ../Muser ../Muser/packages/muser-layout ../Muser/packages/muser-text ../Muser/packages/muser-ui ../Muser/packages/muser-app
```

使用 JSX 时，在应用的 tsconfig.json 加入以下选项。也可以在 TSX 文件顶部单独设置 `/** @jsxImportSource muser-app */`。纯 TS 不需要 JSX 配置。

```json
{
  "compilerOptions": {
    "target": "ES2020",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "jsx": "react-jsx",
    "jsxImportSource": "muser-app",
    "strict": true
  }
}
```

## 用 TS 画曲线，用 JSX 组合界面

在 `curve.ts` 定义画笔。画笔按本地逻辑像素绘制。运行时处理像素比、图层合成和屏外裁剪。

```ts
import { painter, type Computed } from 'muser-app'

export const Curve = painter<{ bend: Computed<number> }>(
  () => ({ ctx, width, height, props }) => {
    ctx.beginPath()
    ctx.moveTo(0, height / 2)
    ctx.quadraticCurveTo(width / 2, props.bend.value * height, width, height / 2)
    ctx.strokeStyle = '#2448dc'
    ctx.lineWidth = 3
    ctx.stroke()
  }
)
```

在 `main.tsx` 组合组件。页面只需一个 `<canvas></canvas>`。这里用 JSX 声明容器和按钮，用 TS 调用画笔。

```tsx
import { createApp, component, Column, Button } from 'muser-app'
import { Curve } from './curve'

const Editor = component(({ state }) => {
  const bend = state(0.2)
  const flip = () => bend.update(v => 1 - v)

  return () => (
    <Column flex={1} padding={16} gap={12}>
      {Curve({ bend, height: 140 })}
      <Button onClick={flip}>翻转曲线</Button>
    </Column>
  )
})

const app = createApp(document.querySelector('canvas')!, { width: 360, height: 240 })
app.render(Editor())
```

同一个画笔可以写成 `<Curve bend={bend} height={140} />`。同一个编辑器也能写成 `app.render(<Editor />)`。要用纯 TS，保留上面的 setup 和挂载代码，把返回函数写成下面这样。

```ts
return () => Column({
  flex: 1, padding: 16, gap: 12,
  children: [
    Curve({ bend, height: 140 }),
    Button({ onClick: flip, children: '翻转曲线' })
  ]
})
```

## 更新与生命周期

- **组件**　`component(setup)` 的 setup 为每个实例运行一次，返回的 render 接收最新 props 和 children。把工厂定义在模块作用域。列表使用稳定的业务 key，父节点下相同类型、相同 key 的实例在重排时保留状态。无 key 时按位置匹配。
- **画笔**　`painter(setup)` 返回的 draw 接收 ctx、width、height、pixelRatio 和 props。给画笔指定尺寸或 flex。一次性绘制可以使用 `paint({height: 40, draw})` 或 `<Paint height={40} draw={draw} />`。指针事件提供局部坐标和原始 event。保持 draw 同步，并在每次调用时画出这个图层的完整内容。
- **依赖**　读取 `.value` 的位置决定更新范围。上例只有画笔读取 bend，连续写入会合并。需要文字或布局也跟随时，在对应的 render 中读取。使用 `.update(fn)` 或替换 `.value`，修改对象或数组时返回新引用。计算、渲染和绘制期间禁止写状态。
- **资源**　setup 提供 state、computed、ref、onMount 和 onCleanup。初次提交且节点引用就绪后调用 onMount，可以返回清理函数。onCleanup 在卸载和未提交的 setup 回滚时都执行。清理按注册逆序执行，组件持有的状态随后释放。模块级共享 state 和 computed 由创建者释放。
- **引用**　把 `ref()` 的返回值传给原生节点的 ref。挂载后可用 `ref.current?.focus()`、`measure()` 或 `scrollToEnd()`。组件 onMount 收到的 handle 会跟随根节点变化。滚出视口不会卸载逻辑组件。
- **布局**　固定尺寸下的普通画笔参数、定高文本和受控输入可局部更新。涉及内容测量、选区、尺寸或结构变化时，运行时会重新验证布局。选用 ScrollView 让长列表只绘制可见行。逻辑组件仍占用内存。
- **错误**　组件声明或布局失败时保留已提交的树，撤销新建实例及未提交的订阅。外部状态写入不会回滚。绘制回调抛错时像素可能已经改变，因此运行时会卸载该应用并释放画布。同步调用可用 try/catch，异步更新可通过 `createApp(canvas, {onError})` 观察错误。
- **边界**　当前原生应用入口在浏览器主线程管理 HTMLCanvasElement，使用 Canvas 2D 绘制。旧的 Element 可以经 Control 接入。React 适配器在可选的 `muser-app/react` 入口中。

## 验证

在仓库根目录运行 `npm test --prefix packages/muser-app` 和 `npm run bench:app`。测试中可以用 `await app.flush()` 等待已排队的状态更新与绘制任务，再查询 `app.stats()` 或读取像素。flush 不等待显示器呈现。退出页面时调用 `app.unmount()`。

[原生组件测试](test/native.test.cjs) 覆盖重排、动态依赖、失败恢复、跨画笔拖动、卸载与像素。 [局部更新基准](test/native-bench.cjs) 同时检查执行次数和耗时，以便在不同机器上复现。
