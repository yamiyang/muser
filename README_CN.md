[![Muser](site/preview-zh.png)](https://yamiyang.github.io/muser/?lang=zh)

[English](README.md) · **简体中文**　 [官网](https://yamiyang.github.io/muser/?lang=zh) · [互动教程](https://yamiyang.github.io/muser/?lang=zh#/docs/start) · [文档](https://yamiyang.github.io/muser/?lang=zh#/docs/component) · [贡献](CONTRIBUTING_CN.md) · [性能趋势](https://yamiyang.github.io/muser/react/trends/)

## 现代组件式 WebGL 框架

**Muser** 用同一套 TypeScript 组件模型构建 [Canvas 界面](https://yamiyang.github.io/muser/?lang=zh#/2d)与 [3D 场景](https://yamiyang.github.io/muser/?lang=zh#/3d)。两者可以独立运行，也可以在同一个应用中组合使用，比如[官网的复古电脑](https://yamiyang.github.io/muser/?lang=zh)。

- **自由绘制**　让波形本身成为滑块，让色谱直接响应指尖。
- **嵌套复用**　在[千车试验场](packages/muser-three/example/fleet.js)里，1,000 辆车复用同一个车轮组件，4,000 个车轮都能独立转向。
- **按需重画**　移动组件时可以复用画面，绘制依赖的数据变化时才更新相应图层。
- **像素验证**　用真实浏览器绘制，逐像素对比改动前后的结果。

## Muser 生态

| 项目 | 用途 |
| --- | --- |
| [Muser](src) | 组件、事件、动画和图层合成 |
| [Muser App](packages/muser-app/README_CN.md) | 用纯 TS 和 JSX 组合[原生组件](https://yamiyang.github.io/muser/?lang=zh#/docs/component)与[自定义画笔](https://yamiyang.github.io/muser/?lang=zh#/docs/painter) · [下载起步项目](https://yamiyang.github.io/muser/muser-starter.zip) |
| [Muser Three](packages/muser-three/README_CN.md) | 用嵌套组件搭建 Three.js 场景，自动合批绘制 · [3D 组件库](https://yamiyang.github.io/muser/three/components/?lang=zh) · [千车试验场](https://yamiyang.github.io/muser/three/fleet/) · [交互面板](https://yamiyang.github.io/muser/three/) |
| [Muser React](packages/muser-react) | [接入 React](https://yamiyang.github.io/muser/?lang=zh#/docs/react)，复用图层，支持 Worker 绘制 · [三种渲染方式同屏对比](https://yamiyang.github.io/muser/react/?compare=1&lang=zh) |
| [Muser Layout](packages/muser-layout) | 弹性行列布局、文字测量与图层定位 |
| [Vite Plugin Muser](packages/vite-plugin-muser) | 在[现有 React 应用](https://yamiyang.github.io/muser/react/?lang=zh)中按需转换 JSX |
| [Muser Text](packages/muser-text) | [画布文字排版](https://yamiyang.github.io/muser/?lang=zh#/docs/text)，统一换行、省略和光标定位 |
| [Muser UI](packages/muser-ui) | [66 个画布控件](https://yamiyang.github.io/muser/?lang=zh#/components/overview)，涵盖表单、[图片与视频](https://yamiyang.github.io/muser/?lang=zh#/components/media)和 Canvas 动效 |
| [Muser Table](packages/muser-table) | [虚拟表格](https://yamiyang.github.io/muser/?lang=zh#/examples/table)，只绘制可见行 |
| [Canvas Lab](https://yamiyang.github.io/muser/?lang=zh&lab=bounds) | 在官网查看组件边界、放大像素、体验粒子效果 |
| [Muser Skill](.agents/skills/muser) | 让 Codex 协助开发组件和测试渲染结果 |
