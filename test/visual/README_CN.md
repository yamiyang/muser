# Motmot 画布回归测试

[English](README.md) · [绘制场景](scenes) · [基准图](baselines)

在项目根目录运行，建议使用 Node.js 22。视觉测试在独立目录安装依赖，直接打包 `src`，无需启动 Demo 或安装根目录的开发工具。

```sh
npm run test:visual:setup
npm run test:visual
npm run test:visual -- moved-child
node --test test/visual/pixel-grid.mjs
```

`pixel-grid.mjs` 在多档原生显示缩放下启动 Chromium，逐像素比对子控件位图、CSS 控制尺寸的根画布和浏览器合成截图，覆盖文字与单像素细线。可用 `CHROMIUM` 指定本机浏览器路径。

每个场景单独打开一个 Chromium 页面。浏览器默认 DPR 为 1，场景可单独指定像素比，使用 sRGB，读取 Canvas 原始 PNG。先检查宽高，再逐像素比较解码后的 RGBA，任何一个通道不同都会失败。测试不会比较页面边距，也不会因为 PNG 压缩方式改变而失败。

## 看懂失败

打开 `test/visual/results/<场景名>/`。同名场景下次运行时会清理旧结果。

| 文件 | 含义 |
| --- | --- |
| `expected.png` | 仓库中已确认的基准图 |
| `actual.png` | 本次运行绘制的图 |
| `diff.png` | 红色标出所有变化的像素，灰色保留画面轮廓 |

缺少基准图时只输出实际图，尺寸变化时输出两张原图。普通测试不会写入基准目录。PR 工作流失败时可下载 `canvas-diffs` 查看差异。

## 增加一个测试

在 `test/visual/scenes/` 创建 `square.ts`。每个文件对应一个独立用例，默认导出绘制函数。

```ts
import { Element, type Brush } from '../../../src/index';

class Square extends Element {
  render() {
    return ({ rect }: Brush) => {
      rect([8, 8, 48, 48], { fillStyle: '#0f766e' });
    };
  }
}

export default function draw(canvas: HTMLCanvasElement) {
  new Square({ canvas, width: 64, height: 64, alpha: true }).init({});
}
```

1. 执行 `npm run test:visual -- square`，首次运行会报告缺图。检查 `results/square/actual.png` 的形状、位置和颜色。
2. 确认符合预期后，执行 `npm run test:visual:update -- square`，只更新这个场景。
3. 再执行 `npm run test:visual`。将场景和对应的 `baselines/square.png` 一起提交。

更新已有基准时同样先看差异。CI 禁止更新基准。异步场景请在导出函数里 `await element.setState(...)` 等待重绘完成。避免使用随机数、系统字体和固定时长的睡眠。若涉及文字或曲线，需要先评估跨平台字体和抗锯齿差异。

## 当前场景

| 场景 | 验证内容 |
| --- | --- |
| bars | 百分比尺寸、线条与矩形叠放 |
| clear-alpha | 清除区域、透明通道及半透明色叠加 |
| props-layers | 同一子组件多次复用、参数变化与遮挡顺序 |
| child-update | 同一组件贴到两个位置，更新后两处同步变化 |
| moved-child | 同一任务内连续移动和变色，旧位置不应再出现 |
| direct-auto | 逐帧对照关闭直绘的参考画布，覆盖透明格子、同帧更新、遮挡和父层移动 |
| auto-compose | 对照关闭缓存的普通组件树，逐帧检查滚动、直接更新、重复贴图、遮挡、读取与更换画布、尺寸变化和绘制失败重试 |
| shared-labels | 验证 DPR 1 和 2 下相同文字和背景共享位图，读回的子画布相互独立，当前路径和追加绘制与逐个合成一致 |
| direct-slot | 显式 DPR 2 下，首次出现的插槽和不触发父级重画的直接更新 |
| regions | DPR 2 下，逐帧对照无缓存重绘，验证透明行双向滚动、内容替换、遮挡、尺寸变化及大画布循环复用 |
| layer-order | 底层更新后，缓存的前景仍按声明顺序覆盖在上方 |

逻辑测试保留在 `test/runtime.test.ts`、`test/render.test.ts` 和 `test/rect.test.ts`。安装根目录开发依赖后运行 `npm test -- --runInBand`，检查绘制顺序、条件依赖、异常恢复、帧调度与鼠标事件。像素比较验证最终画面，逻辑断言验证中间执行过程。
