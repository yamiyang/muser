# Muser

[English](README.md) · **简体中文**　 [![Canvas CI](https://github.com/yamiyang/muser/actions/workflows/canvas.yml/badge.svg?branch=master)](https://github.com/yamiyang/muser/actions/workflows/canvas.yml)

Muser 是用 TypeScript 编写的 Canvas 2D 组件框架。每个组件负责自己的绘制，父组件决定它的位置。点击事件会换算到组件的局部坐标。下面的官网也由 Muser 绘制。

[官网](https://yamiyang.github.io/muser/?lang=zh)　·　[开发文档](https://yamiyang.github.io/muser/?lang=zh#/docs)　·　[组件库](https://yamiyang.github.io/muser/?lang=zh#/components)　·　[在线示例](https://yamiyang.github.io/muser/?lang=zh#/examples)

[![Muser 官网实时绘制的旋转图层](site/preview-zh.png)](https://yamiyang.github.io/muser/?lang=zh)


## 把整页变成实验台

打开[官网](https://yamiyang.github.io/muser/?lang=zh)并按住空格。当前视口里的导航、标题、图形和控件会一起散成粒子。拖动指针搅动它们，松开空格让页面复原。触屏设备可轻触标志旁的点阵按钮。

[粒子场](https://yamiyang.github.io/muser/?lang=zh&lab=particles)　·　[像素镜](https://yamiyang.github.io/muser/?lang=zh&lab=lens)　·　[组件边界](https://yamiyang.github.io/muser/?lang=zh&lab=bounds#/components)　·　[实现原理](site/README_CN.md)

## 从一个具体问题开始

| 想做什么 | 从哪里看 | 可以验证什么 |
| --- | --- | --- |
| 动态控件 | [Canvas 动效](https://yamiyang.github.io/muser/?lang=zh#/components/canvas) | 拖动引力场，同时调整两个值。试试在磁吸选项移动时反向切换。 |
| 自定义视图 | [运行时指南](doc/INTERNAL.MD) | 修改一个状态字段，观察读取它的图层重绘。 |
| 交互表单 | [Muser UI](https://github.com/yamiyang/muser-ui/blob/master/README_CN.md) | 试用 38 个控件，检查选区、焦点和中文输入。 |
| 数据表格 | [Muser Table](https://github.com/yamiyang/muser-table/blob/master/README_CN.md) | 在固定高度的视口上浏览 10 万条模拟记录。 |
| 绘制回归 | [PNG 像素比对](test/visual/README_CN.md) | 对照基准图、实际图和标红的差异图。 |

## 运行开发预览版

**2.0.0-dev.0** 当前从源码构建。使用 Node.js 22 和 npm 10，在同一个父目录下克隆三个仓库，让各包共用一份运行时。

```sh
git clone https://github.com/yamiyang/muser.git
git clone https://github.com/yamiyang/muser-ui.git
git clone https://github.com/yamiyang/muser-table.git
cd muser
npm run setup
npm run verify
```

打开 `site/index.html` 查看离线官网，打开 `lab/index.html` 试用库存示例。只开发核心时，在本仓库执行 `npm ci && npm run build` 即可。

## 画一条可以点击的进度条

在同级 TypeScript 应用中运行 `npm install ../muser`，在页面加入 `<canvas></canvas>`，等画布就绪后运行以下代码。点击轨道任意位置，橙色进度会跟随鼠标。

```ts
import { Element, Muser, type Brush } from 'muser';

class Meter extends Element {
  state = { ratio: 0.25 };

  render() {
    return ({ rect }: Brush) => {
      const { width, height } = this.config;
      rect([0, 0, width, height], { fillStyle: '#f3eee8' });
      rect([0, 0, width * this.state.ratio, height], { fillStyle: '#ef581e' });
    };
  }
}

const canvas = document.querySelector('canvas')!;
const meter = new Meter({ canvas, width: 280, height: 12 });
const app = new Muser([meter]);
app.render();
meter.addEventListener('click', ({ x }) => {
  void meter.setState({ ratio: x / meter.config.width });
});
```

绘制函数读取了 `ratio`，点击修改它后会请求下一帧。卸载视图时调用 `app.destroy()`。

## 继续探索

- [运行时与迁移指南](doc/INTERNAL.MD) 介绍图层、子组件、动画和 Worker。
- [官网源码](site/README_CN.md) 包含双语组件目录、示例代码和浏览器测试。[库存示例](lab/README_CN.md) 覆盖滚动、排序和 CSV 导出。
- [贡献指南](CONTRIBUTING_CN.md) 说明本地检查、失败产物和 Pages 发布流程。

当界面需要精确定位、自定义绘制和命中测试时，可以使用 Canvas。长篇正文和关键无障碍语义仍应由宿主提供。可以查看[线上版本清单](https://yamiyang.github.io/muser/revisions.txt)，找到当前官网实际使用的三个提交。
