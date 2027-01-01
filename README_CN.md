# Kinyo

[English](README.md) · **简体中文**　 [官网](https://yamiyang.github.io/motmot/?lang=zh) · [互动教程](https://yamiyang.github.io/motmot/?lang=zh#/docs/start) · [文档](https://yamiyang.github.io/motmot/?lang=zh#/docs/component) · [贡献](CONTRIBUTING_CN.md) · [性能趋势](https://yamiyang.github.io/motmot/react/trends/)

## 从 npm 安装

```bash
npm install @kinyo/ui@2.0.0-dev.11
```

原生组件从 `@kinyo/ui` 导入，TSX 的 `jsxImportSource` 设为 `@kinyo/ui`。底层渲染入口为 `@kinyo/ui/core`，Canvas 控件库入口为 `@kinyo/ui/controls`。

## AI 时代的组件式 UI 框架

**Kinyo** 用同一套 TypeScript 组件模型构建 [Canvas 界面](https://yamiyang.github.io/motmot/?lang=zh#/2d)与 [3D 场景](https://yamiyang.github.io/motmot/?lang=zh#/3d)。两者可以独立运行，也可以在同一个应用中组合使用，比如[官网的复古电脑](https://yamiyang.github.io/motmot/?lang=zh)。

- **自由绘制**　让波形本身成为滑块，让色谱直接响应指尖。
- **嵌套复用**　在[千车试验场](packages/motmot-three/example/fleet.js)里，1,000 辆车复用同一个车轮组件，4,000 个车轮都能独立转向。
- **按需重画**　移动组件时可以复用画面，绘制依赖的数据变化时才更新相应图层。
- **语义交互**　开启[语义 DOM](packages/native/docs/semantics.md)，让读屏工具和 AI 按名称找到并操作画布上的控件。
- **像素验证**　用真实浏览器绘制，逐像素对比改动前后的结果。

## Kinyo 生态

| 项目 | 用途 |
| --- | --- |
| [Kinyo](packages/native/README_CN.md) | 用纯 TS 和 JSX 组合[原生组件](https://yamiyang.github.io/motmot/?lang=zh#/docs/component)与[自定义画笔](https://yamiyang.github.io/motmot/?lang=zh#/docs/painter) · [下载起步项目](https://yamiyang.github.io/motmot/kinyo-starter.zip) |
| [Kinyo Three](packages/motmot-three/README_CN.md) | 用嵌套组件搭建 Three.js 场景，自动合批绘制 · [3D 组件库](https://yamiyang.github.io/motmot/three/components/?lang=zh) · [千车试验场](https://yamiyang.github.io/motmot/three/fleet/) · [交互面板](https://yamiyang.github.io/motmot/three/) |
| [Kinyo React](packages/motmot-react) | [接入 React](https://yamiyang.github.io/motmot/?lang=zh#/docs/react)，复用图层，支持 Worker 绘制 · [三种渲染方式同屏对比](https://yamiyang.github.io/motmot/react/?compare=1&lang=zh) |
| [Kinyo Layout](packages/motmot-layout) | 弹性行列布局、文字测量与图层定位 |
| [Vite Plugin Kinyo](packages/vite-plugin-motmot) | 在[现有 React 应用](https://yamiyang.github.io/motmot/react/?lang=zh)中按需转换 JSX |
| [Kinyo Text](packages/motmot-text) | [画布文字排版](https://yamiyang.github.io/motmot/?lang=zh#/docs/text)，统一换行、省略和光标定位 |
| [Kinyo UI](packages/motmot-ui) | [66 个画布控件](https://yamiyang.github.io/motmot/?lang=zh#/components/overview)，涵盖表单、[图片与视频](https://yamiyang.github.io/motmot/?lang=zh#/components/media)和 Canvas 动效 |
| [Kinyo Table](packages/motmot-table) | [虚拟表格](https://yamiyang.github.io/motmot/?lang=zh#/examples/table)，只绘制可见行 |
| [Canvas Lab](https://yamiyang.github.io/motmot/?lang=zh&lab=bounds) | 在官网查看组件边界、放大像素、体验粒子效果 |
| [Kinyo Skill](.agents/skills/kinyo/SKILL.md) | [第一个组件](https://yamiyang.github.io/motmot/?lang=zh#/docs/quickstart) · 让 Codex 协助开发组件和测试渲染结果 |
