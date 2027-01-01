<h1 align="center">Kinyo</h1>

<p align="center">
  <strong>用可复用的 TypeScript 组件，构建交互式 Canvas 界面与 Three.js 场景。</strong>
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/@kinyo/ui?activeTab=versions"><img src="https://img.shields.io/npm/v/%40kinyo%2Fui/next?label=npm%20preview&amp;logo=npm" alt="npm preview version"></a>
  <a href="https://github.com/yamiyang/kinyo/actions/workflows/canvas.yml"><img src="https://github.com/yamiyang/kinyo/actions/workflows/canvas.yml/badge.svg?branch=master&amp;event=push" alt="Canvas CI"></a>
</p>

<p align="center">
  <a href="README.md">English</a> &nbsp;·&nbsp; <a href="https://yamiyang.github.io/kinyo/?lang=zh">在线体验</a> &nbsp;·&nbsp; <a href="https://yamiyang.github.io/kinyo/?lang=zh#/docs/setup">快速开始</a> &nbsp;·&nbsp; <a href="https://yamiyang.github.io/kinyo/?lang=zh#/components">组件库</a>
</p>

<p align="center">
  <a href="https://yamiyang.github.io/kinyo/?lang=zh"><img src="doc/kinyo-home-zh.jpg" alt="Kinyo 官网，三维电脑屏幕上运行着可交互的 Canvas 应用" width="900"></a>
</p>

## 快速开始

```sh
npm install @kinyo/ui@next
```

在 `tsconfig.json` 中将 `jsx` 设为 `react-jsx`，`jsxImportSource` 设为 `@kinyo/ui`。在 HTML 中加载下面的 TSX 入口即可。`createApp()` 会自动创建并挂载全屏画布，跟随视口和设备像素比。需要嵌入现有布局时，可用 `createApp(canvas)` 传入自己的画布。

<table>
<tr>
<th width="65%">TSX 示例</th>
<th width="35%">Canvas 渲染效果</th>
</tr>
<tr>
<td valign="top">

```tsx
import { Button, Column, Text, component, createApp } from '@kinyo/ui'

const Counter = component(({ signal }) => {
  const count = signal(0)

  return () => (
    <Column className="items-start gap-3 rounded-xl bg-slate-100 p-5">
      <Text className="font-semibold text-slate-900">画布计数器</Text>
      <Button
        className="rounded-lg bg-blue-600 px-4 py-2 text-white"
        onClick={() => count.update(n => n + 1)}
      >
        已点击 {count.value} 次
      </Button>
    </Column>
  )
})

const app = createApp()
app.render(<Counter />)
```

</td>
<td align="center" valign="middle">
<img src="doc/kinyo-counter-zh.png" width="280" alt="画布计数器显示已点击 3 次">
</td>
</tr>
</table>

示例用 Kinyo 的类 Tailwind `className` 工具类设置间距、颜色和圆角。[查看支持的工具类](packages/native/docs/utilities.md)。

<!-- renderer-benchmarks:start -->

## 性能对比

2,400 格全量更新的提交耗时中位数为 **Kinyo 2.17 ms · React DOM 7.72 ms**。React 使用生产构建和 memo。[查看实测与方法](https://yamiyang.github.io/kinyo/react/trends/?lang=zh)。

下表使用管理端和千车场景。— 表示尚未记录实测结果。

### 2D 界面

同一套平面管理端界面。React Three Fiber + UIKit 使用正交相机呈现同一布局。

| 指标 | Kinyo 2D | React DOM | R3F + UIKit |
| --- | ---: | ---: | ---: |
| 首帧可见 (ms) | — | — | — |
| 状态更新 p95 (ms) | — | — | — |
| 滚动帧间隔 p95 (ms) | — | — | — |
| 输入到画面更新 p95 (ms) | — | — | — |

### 3D 场景

同一个千车场景，使用相同模型、相机轨迹和车轮动画。

| 指标 | Kinyo 3D | Three.js | React Three Fiber |
| --- | ---: | ---: | ---: |
| 首帧可见 (ms) | — | — | — |
| 4,000 车轮更新 p95 (ms) | — | — | — |
| 相机移动帧间隔 p95 (ms) | — | — | — |
| 每帧绘制调用数 | — | — | — |

[查看官网对比](https://yamiyang.github.io/kinyo/?lang=zh#/experiments/benchmarks) · [测试口径与数据填写](benchmarks/README.md)

<!-- renderer-benchmarks:end -->

## 可以用 Kinyo 做什么

- **Canvas 界面。** 用组件搭建文本、表单和滚动布局，也可以直接绘制自定义控件。状态变化时，Kinyo 更新读取了这些数据的图层。[试用组件](https://yamiyang.github.io/kinyo/?lang=zh#/components)
- **组件化 3D。** 用可嵌套、有独立状态的组件构建 Three.js 场景。官网的三维电脑里运行着一个可操作的 Kinyo Canvas 应用。[体验 Kinyo 3D](https://yamiyang.github.io/kinyo/?lang=zh#/3d)
- **语义交互。** 开启语义 DOM 后，读屏软件和 AI 可以按名称找到并操作画布里的控件。[查看语义指南](https://yamiyang.github.io/kinyo/?lang=zh#/docs/semantics)

[下载起步项目](https://yamiyang.github.io/kinyo/kinyo-starter.zip) · [下载 Kinyo Skill](https://yamiyang.github.io/kinyo/kinyo-skill.zip) · [参与贡献](CONTRIBUTING_CN.md)
