# Kinyo

[English](README.md) · **简体中文** · [在线互动教程](https://yamiyang.github.io/kinyo/?lang=zh#/docs/start)

原生 Kinyo 只有一套规则。每个实例运行一次 setup，返回一个按需执行的 render 函数。用 `component(setup)` 组合节点，用 `component('canvas', setup)` 在布局完成后绘制 Canvas 2D 图形。两者共用状态、布局和生命周期，JSX 和纯 TS 可以自由混用。

[自动合批](docs/batching.md) · [原生交互与样式速查](docs/native-ui.md) · [工具类与状态样式](docs/utilities.md) · [文字选择](docs/selection.md) · [语义 DOM 与 AI 操作](docs/semantics.md) · [首屏缓存](docs/frame-cache.md)

## 用起步项目快速体验

独立应用直接调用 `createApp()`。Kinyo 会创建并挂载一个覆盖视口的 Canvas，自动跟踪窗口尺寸和设备像素比。用 `app.canvas` 可以访问画布，`app.unmount()` 会移除它。嵌入页面时，先用 `document.querySelector<HTMLCanvasElement>('#preview')` 选中指定元素，再调用 `createApp(canvas, { width: 640, height: 360 })`。宽高是逻辑像素，绘图缓冲区默认按设备 DPR 缩放，可用 `pixelRatio` 覆盖。需要跟随容器时，用 CSS 设置宽高并开启 `autoResize: true`。固定尺寸也可用 `app.resize(800, 450)` 手动调整。卸载会保留你传入的 canvas。

从 `@kinyo/ui` 直接导入 `component`、`signal` 和 `createApp`，也可以通过命名空间 `Kinyo.component` 和 `Kinyo.signal` 访问。内联绘图可用 `component({ height: 80, render({ ctx }) { /* 在这里画图 */ } })`。底层渲染器位于 `@kinyo/ui/core`。

[下载起步项目](https://yamiyang.github.io/kinyo/kinyo-starter.zip)，解压后进入 `kinyo-starter`。用 Node.js 22 和 npm 10 执行 `npm install`、`npm run dev`，然后打开[本地页面](http://127.0.0.1:8000/)。按 Ctrl+C 停止服务，执行 `npm run dev:ts` 切到纯 TS。两种写法共用 `curve.ts`。项目自带 `@kinyo/ui` 预览包，首次安装会下载构建工具。

## 从源码运行示例

当前为 Kinyo 2.x 源码预览版。准备 Git、Node.js 22.12 以上的 22.x 版本和 npm 10。递归克隆会同时下载各个生态包。

```sh
git clone --recurse-submodules https://github.com/yamiyang/kinyo.git motmot
cd motmot
npm run setup
npm run example:app
```

`setup` 会安装依赖、构建各个包、安装浏览器测试用的 Chromium，并配置仓库的性能检查钩子。构建完成后，在浏览器中直接打开以下文件。

| `packages/native/example/dist/` 下的文件与在线预览 | 可以尝试的操作 | 源码 |
| --- | --- | --- |
| `curves.html` · [曲线](https://yamiyang.github.io/kinyo/native/curves.html?lang=zh) | 拖动控制点，再播放缓动曲线。 | [JSX 编辑器](example/curves/main.tsx) · [TS 画笔](example/curves/curve.ts) |
| `index.html` · [会话](https://yamiyang.github.io/kinyo/native/chat.html?lang=zh) | 输入和发送本地消息，阅读中途加载历史记录。 | [纯 TS 会话](example/main.ts) |

## 从零写一个应用

我们做一个可以翻转贝塞尔曲线的按钮。执行下面的命令创建 `my-app` 并安装 npm 预览版。

```sh
mkdir my-app
cd my-app
npm init -y
npm install https://yamiyang.github.io/kinyo/downloads/kinyo-ui-2.0.0-dev.13.tgz
npm install -D esbuild@0.28.2 typescript@5.9.3
```

在 `my-app` 里创建以下四个文件。

### 1. 准备一张画布

**index.html**

```html
<!doctype html>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Kinyo Curve</title>
<canvas id="app"></canvas>
<script src="./main.js"></script>
```

### 2. 指定 Kinyo 的 JSX 运行时

**tsconfig.json**

```json
{
  "compilerOptions": {
    "target": "ES2020",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "jsx": "react-jsx",
    "jsxImportSource": "@kinyo/ui",
    "strict": true
  }
}
```

`react-jsx` 让 TypeScript 自动转换 JSX。`jsxImportSource` 指定生成的代码从 `@kinyo/ui/jsx-runtime` 导入函数。标签使用 `<Column>`、`<Button>` 等原生组件。如果项目里已有其他 JSX 运行时，也可以只在目标 TSX 文件顶部写 `/** @jsxImportSource @kinyo/ui */`。

### 3. 定义曲线画笔

**curve.ts**

```ts
import { component, type Computed } from '@kinyo/ui'

export const Curve = component<{ bend: Computed<number> }>('canvas',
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

给画笔指定高度，或用 flex 分配空间。绘制坐标从画笔左上角开始，以逻辑像素为单位，Kinyo 会自动处理设备像素比。每次调用绘制回调时，同步画出这个图层的完整内容。

### 4. 让按钮控制曲线

**main.tsx**

```tsx
import { createApp, component, Column, Button } from '@kinyo/ui'
import { Curve } from './curve'

const Editor = component(({ signal, computed }) => {
  const flipped = signal(false)
  const bend = computed(() => flipped.value ? 0.9 : 0.1)
  const flip = () => flipped.update(value => !value)

  return () => (
    <Column flex={1} padding={16} gap={12}>
      {Curve({ bend, height: 140 })}
      <Button onClick={flip}>翻转曲线</Button>
    </Column>
  )
})

const canvas = document.querySelector<HTMLCanvasElement>('#app')!
const app = createApp(canvas, { width: 300, height: 224 })
app.render(Editor())
```

执行类型检查和打包命令，然后用浏览器打开 `my-app/index.html`。

```sh
npx tsc --noEmit
npx esbuild main.tsx --bundle --outfile=main.js
```

点一下「翻转曲线」。按钮更改了 `flipped`，依赖它的 `bend` 会在下次读取时重新计算。编辑器只传递 `bend`，真正读取 `bend.value` 的只有画笔，因此这次翻转可以跳过编辑器渲染和布局。如果还想显示数值，就在对应文字组件的 render 中读取 `bend.value`。

### 改用纯 TypeScript

`Curve({ bend, height: 140 })` 与 `<Curve bend={bend} height={140} />` 生成相同的节点声明，`Editor()` 和 `<Editor />` 也一样。要完全使用 TS，保留 `curve.ts`，将 `main.tsx` 替换为下面的 **main.ts**，即可省去 tsconfig.json 里的两个 JSX 选项。

```ts
import { createApp, component, Column, Button } from '@kinyo/ui'
import { Curve } from './curve'

const Editor = component(({ signal, computed }) => {
  const flipped = signal(false)
  const bend = computed(() => flipped.value ? 0.9 : 0.1)

  return () => Column({
    flex: 1, padding: 16, gap: 12,
    children: [
      Curve({ bend, height: 140 }),
      Button({
        children: '翻转曲线',
        onClick: () => flipped.update(value => !value)
      })
    ]
  })
})

const canvas = document.querySelector<HTMLCanvasElement>('#app')!
const app = createApp(canvas, { width: 300, height: 224 })
app.render(Editor())
```

```sh
npx tsc --noEmit
npx esbuild main.ts --bundle --outfile=main.js
```

## 从示例到应用

- **[组件](https://yamiyang.github.io/kinyo/?lang=zh#/docs/component)**　在模块顶层定义组件。每个实例只执行一次 setup，返回的 render 函数接收最新的 props 和 children。在同一父节点下，用稳定的业务 key 让同类型列表项在重排时保留状态。没有 key 时按位置匹配。
- **状态**　在依赖数据的地方读取 `.value`，在事件回调等位置通过 `.value = next` 或 `.update(fn)` 写入。对象和数组发生变化时替换为新引用。保持计算、渲染和绘制过程只读。同步写入会合并处理。
- **[画笔](https://yamiyang.github.io/kinyo/?lang=zh#/docs/painter)**　用 `component('canvas', setup)` 定义可复用的绘制组件。只在一处使用时可写 `<Paint render={renderCurve} height={40} />`。指针回调提供本地坐标 `x`、`y`、宽高和原始 `event`。已有的 Kinyo `Element` 可通过 `Control` 接入。
- **[生命周期](https://yamiyang.github.io/kinyo/?lang=zh#/docs/lifecycle)**　在 setup 里注册资源。引用就绪后会执行 `onMount`，可以在这里启动定时器并返回停止函数。对 setup 期间创建的资源使用 `onCleanup`，即使挂载前回滚也会执行。清理函数按注册逆序执行，随后释放实例的状态和计算值。模块级共享状态由创建者释放。
- **焦点和滚动**　把 setup 里的 `ref()` 传到 `Input`、`Textarea` 或 `ScrollView` 的 ref 上。挂载后调用 `editor.current?.focus()` 或 `list.current?.scrollToEnd()`，见[会话输入栏](example/main.ts)。滚出视口的行仍保留逻辑状态。初次布局时，可变高度的屏外行也可能需要测量。
- **画布管理**　当前原生入口在浏览器主线程上使用 Canvas 2D，一个应用独占一张画布。可用空间变化时调用 `app.resize(width, height, devicePixelRatio)`，移除界面时调用 `app.unmount()`。可选的 React 适配器使用 `@kinyo/ui/react`，需安装 `react@^19.3` 和 `react-reconciler@0.34.0`。
- **异常恢复**　渲染或布局草稿失败时，继续使用已提交的树。外部状态写入仍然生效。绘制失败可能已经改变像素，应用会释放画布，需要重新挂载。同步错误可用 try/catch 捕获，异步错误可以通过 `createApp(canvas, { onError })` 观察。

## 验证哪些部分更新了

读取像素或检查 `app.stats()` 之前先 `await app.flush()`。对比交互前后的 `renders`、`draws`、`layouts`，分别能看到组件渲染、画笔绘制和布局的执行次数。flush 会等待已排队的更新和绘制任务，显示器呈现时间需单独测量。

在 Kinyo 仓库根目录运行[行为测试](test/native.test.cjs)和[局部更新基准](test/native-bench.cjs)。

```sh
npm test --prefix packages/native
npm run bench:app
```

想了解底层 `Element` 怎样复用图层，可以继续做[积木缓存实验](https://yamiyang.github.io/kinyo/?lang=zh#/docs/blocks)。
