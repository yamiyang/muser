# Motmot 2D · WebGL 2

[版本趋势](https://yamiyang.github.io/motmot/react/trends/) · [复测方法](../examples/react/bench/trends.md) · [GPU 路径](gpu-paths.md)

## 2.0.0-dev.2

本版在 dev.1 的基础上改进了字形校验。遇到分数像素起点时，用真实字形像素判断是否超出单个字格，避免不同系统对字体边界的取整影响合批。

已有组件继续使用 `render()`、`Brush` 和 `setState()`。默认的 `auto` 保留外部 Canvas 2D 上下文。持续出现大批量更新时，内核会尝试在离屏 WebGL 2 画布上按绘制顺序合批，再合成到原画布。短时更新、设备能力不足或 GPU 拥塞时，可以继续走 Canvas 2D。

### 根画布直出

如果应用独占一张新画布，可以在 HTML 上声明它的用途。组件代码无需修改。

```html
<canvas id="app" data-motmot-renderer="webgl2"></canvas>
```

该标记为根画布选择 WebGL 2，默认策略仍会评估合批阈值。要复测强制直出，可在创建应用前设置当前 JS 环境的策略。Worker 需要在 Worker 入口设置。

```ts
import { VERSION, configure2DBatching, get2DBatchStats } from 'motmot/core'

configure2DBatching('direct')
// 按照原有方式挂载组件并更新状态
console.log(VERSION, get2DBatchStats(canvas))
```

浏览器为每张画布固定一种原生上下文。已绑定 2D 的画布保留原有上下文。选择 WebGL 根画布后，外部的 `canvas.getContext('2d')` 会返回 `null`。业务需要直接获取宿主 2D 上下文、在提交之间任意写像素、使用跨域污染源或与第三方共享同一张画布时，请保持默认模式。切回 `canvas` 可以关闭 GPU 批处理，但无法解除浏览器已经建立的 GL 绑定。要恢复外部 2D 上下文请使用新画布。

`b.ctx` 和 `element.context` 始终提供真实的 2D 上下文。直出模式下它位于同类型的兼容画布上，`ctx.canvas` 与展示画布是两个对象。读取前，框架按提交顺序恢复此前已画出的内容。根上下文暴露后保留其身份，后续通过 2D 完成绘制，并在 Motmot 提交时上传整帧。在框架提交之外使用已保留引用写入的像素，要等下一次提交才能显示。

### 指令与兼容性

- 等宽数字按字体、像素尺寸、背景、前景色、对齐方式和字形所在的子像素位置缓存。先与浏览器原生文本像素比较，组合不可靠时保留整段文字。连字、复杂文字和其他字体继续使用浏览器原生排版。
- 整像素、纯色的直角路径在 CPU 分解为不重叠的覆盖区间，由 GPU 执行实例化光栅化。斜线、渐变、曲线和分数像素边界继续由 Canvas 2D 处理。详见[支持范围](gpu-paths.md)。
- 局部直出要求绘制顺序、尺寸和遮挡证明仍然有效。GPU 丢失时继续提交状态和执行生命周期。恢复时重放保留的绘制数据，重新上传现有画面，不调用组件绘制函数。卸载时释放图集、缓冲和监听器。
- `directDraws` 仅计入直接在展示画布提交的批次，`presentUploads` 记录兼容帧的整图上传。另有 `glyphs`、`glyphEntries`、`paths`、`uploads` 与 `fallbacks`。读取两次累计值并相减可以测量指定区间。组件树的局部直绘计数与 GPU 的批次计数是两种不同的指标。

## English

Existing components use the same Brush, state and lifecycle APIs. The default policy keeps a supplied 2D canvas usable. For sustained dense workloads it can batch into an offscreen WebGL 2 framebuffer. Use the HTML attribute above on a fresh, exclusive root to present through WebGL 2 while retaining adaptive thresholds. The `direct` setting forces eligible batches in the current JS realm, including small ones. Set it before mounting, separately in a worker if needed.

A WebGL canvas cannot return an external 2D context. Brush and Element context access synchronizes the committed pixels to a real 2D surface of the same kind. Escaped contexts stay stable and are published on Motmot commits. Keep the default policy for external 2D writers, untrusted cross-origin images or shared canvases. A context type stays bound for the lifetime of a browser canvas.

Independent glyph samples are validated against browser text rendering. Complex text keeps browser shaping. Integer orthogonal paths become instanced spans. Unsupported geometry and raw operations retain native Canvas behavior. GPU context restoration reuses committed data without calling user painters or hooks again. Compare `directDraws` and `presentUploads` to distinguish framebuffer draws from entire compatibility frames.
