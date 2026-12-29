[![Muser](doc/muser.png)](https://yamiyang.github.io/muser/?lang=zh)

[English](README.md) · **简体中文**　 [官网](https://yamiyang.github.io/muser/?lang=zh) · [互动教程](https://yamiyang.github.io/muser/?lang=zh#/docs/start) · [文档](https://yamiyang.github.io/muser/?lang=zh#/docs/ecosystem) · [贡献](CONTRIBUTING_CN.md)

## 把你能画出来的，变成可交互的组件。

**Muser** 是一个用 TypeScript 构建复杂界面的 Canvas 2D 组件框架。从一枚旋钮到十万行表格，再到整个 [Muser 官网](https://yamiyang.github.io/muser/?lang=zh)，都能用同一套组件组合出来。

- **自由绘制**　让波形本身成为滑块，让色谱直接响应指尖。
- **按需重画**　移动组件时可以复用画面，绘制依赖的数据变化时才更新相应图层。
- **像素验证**　用真实浏览器绘制，逐像素对比改动前后的结果。

## Muser 生态

| 项目 | 用途 |
| --- | --- |
| [Muser](src) | 组件、事件、动画和图层合成 |
| [Muser React](packages/muser-react) | [接入 React](https://yamiyang.github.io/muser/?lang=zh#/docs/react)，复用图层，支持 Worker 绘制 · [同屏对比 React DOM](https://yamiyang.github.io/muser/react/?compare=1&lang=zh) |
| [Muser Layout](packages/muser-layout) | 弹性行列布局、文字测量与图层定位 |
| [Vite Plugin Muser](packages/vite-plugin-muser) | 在[现有 React 应用](https://yamiyang.github.io/muser/react/?lang=zh)中按需转换 JSX |
| [Muser Text](packages/muser-text) | [画布文字排版](https://yamiyang.github.io/muser/?lang=zh#/docs/text)，统一换行、省略和光标定位 |
| [Muser UI](packages/muser-ui) | [38 个画布控件](https://yamiyang.github.io/muser/?lang=zh#/components)，从输入框到磁吸选择器 |
| [Muser Table](packages/muser-table) | [虚拟表格](https://yamiyang.github.io/muser/?lang=zh#/examples/table)，只绘制可见行 |
| [Canvas Lab](https://yamiyang.github.io/muser/?lang=zh&lab=bounds) | 在官网查看组件边界、放大像素、体验粒子效果 |
| [Muser Skill](.agents/skills/muser) | 让 Codex 协助开发组件和测试渲染结果 |
