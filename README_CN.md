[![Muser](site/preview-zh.png)](https://yamiyang.github.io/muser/?lang=zh)

[English](README.md) · **简体中文**　 [官网](https://yamiyang.github.io/muser/?lang=zh) · [互动教程](https://yamiyang.github.io/muser/?lang=zh#/docs/start) · [文档](https://yamiyang.github.io/muser/?lang=zh#/docs/ecosystem) · [贡献](CONTRIBUTING_CN.md)

## 现代组件式 WebGL 框架

**Muser** 让你用 TypeScript 组件构建 [Canvas 2D](https://yamiyang.github.io/muser/?lang=zh#/2d) 界面，把它放到 WebGL 场景中的曲面上。试试[官网上的复古电脑](https://yamiyang.github.io/muser/?lang=zh)，点一下屏幕里的播放键，转动机身，换个角度照样能拖动滑块调速。

- **自由绘制**　让波形本身成为滑块，让色谱直接响应指尖。
- **按需重画**　移动组件时可以复用画面，绘制依赖的数据变化时才更新相应图层。
- **像素验证**　用真实浏览器绘制，逐像素对比改动前后的结果。

## Muser 生态

| 项目 | 用途 |
| --- | --- |
| [Muser](src) | 组件、事件、动画和图层合成 |
| [Muser Three](packages/muser-three/README_CN.md) | 用组件状态驱动 Three.js 场景，把现有控件放进 [WebGL 设备面板](https://yamiyang.github.io/muser/three/) · [千车试验场，跨组件自动合批](https://yamiyang.github.io/muser/three/fleet/) |
| [Muser React](packages/muser-react) | [接入 React](https://yamiyang.github.io/muser/?lang=zh#/docs/react)，复用图层，支持 Worker 绘制 · [三种渲染方式同屏对比](https://yamiyang.github.io/muser/react/?compare=1&lang=zh) |
| [Muser Layout](packages/muser-layout) | 弹性行列布局、文字测量与图层定位 |
| [Vite Plugin Muser](packages/vite-plugin-muser) | 在[现有 React 应用](https://yamiyang.github.io/muser/react/?lang=zh)中按需转换 JSX |
| [Muser Text](packages/muser-text) | [画布文字排版](https://yamiyang.github.io/muser/?lang=zh#/docs/text)，统一换行、省略和光标定位 |
| [Muser UI](packages/muser-ui) | [39 个画布控件](https://yamiyang.github.io/muser/?lang=zh#/components)，从输入框到磁吸选择器 |
| [Muser Table](packages/muser-table) | [虚拟表格](https://yamiyang.github.io/muser/?lang=zh#/examples/table)，只绘制可见行 |
| [Canvas Lab](https://yamiyang.github.io/muser/?lang=zh&lab=bounds) | 在官网查看组件边界、放大像素、体验粒子效果 |
| [Muser Skill](.agents/skills/muser) | 让 Codex 协助开发组件和测试渲染结果 |
