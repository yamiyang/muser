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

在 `tsconfig.json` 中将 `jsx` 设为 `react-jsx`，`jsxImportSource` 设为 `@kinyo/ui`。在页面中添加 `<canvas></canvas>`，再将下面的代码作为 TSX 入口。

```tsx
import { Button, component, createApp } from '@kinyo/ui'

const Counter = component(({ signal }) => {
  const count = signal(0)
  return () => (
    <Button onClick={() => count.update(n => n + 1)}>
      已点击 {count.value} 次
    </Button>
  )
})

const app = createApp(document.querySelector('canvas')!, { width: 320, height: 56 })
app.render(<Counter />)
```

## 可以用 Kinyo 做什么

- **Canvas 界面。** 用组件搭建文本、表单和滚动布局，也可以直接绘制自定义控件。状态变化时，Kinyo 更新读取了这些数据的图层。[试用组件](https://yamiyang.github.io/kinyo/?lang=zh#/components)
- **组件化 3D。** 用可嵌套、有独立状态的组件构建 Three.js 场景。官网的三维电脑里运行着一个可操作的 Kinyo Canvas 应用。[体验 Kinyo 3D](https://yamiyang.github.io/kinyo/?lang=zh#/3d)
- **语义交互。** 开启语义 DOM 后，读屏软件和 AI 可以按名称找到并操作画布里的控件。[查看语义指南](https://yamiyang.github.io/kinyo/?lang=zh#/docs/semantics)

[下载起步项目](https://yamiyang.github.io/kinyo/kinyo-starter.zip) · [下载 Kinyo Skill](https://yamiyang.github.io/kinyo/kinyo-skill.zip) · [参与贡献](CONTRIBUTING_CN.md)
