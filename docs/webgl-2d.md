# Kinyo 2D · WebGL 2

[版本趋势](https://yamiyang.github.io/kinyo/react/trends/) · [复测方法](../examples/react/bench/trends.md) · [GPU 路径](gpu-paths.md)

## 多图层合成

当根组件的 `render()` 已返回多个独立 painter 时，内核可以复用上次绘制的图层。各层仍按原顺序更新，合成阶段只处理已完成的绘制结果。单个 painter 中的子组件继续使用原有的缓存和局部重绘策略。

- 默认的 `auto` 保留 2D 根上下文。对于至少四层的可缓存根，连续六次相似更新且底部至少三层保持不变时，内核尝试用离屏 WebGL 2 把底层和背景合成一张快照。顶部至少两层仅含整像素不透明矩形时可另作一张快照。中间层仍能独立更新。快照创建后释放源图集，避免每帧把 WebGL 整图传回 Canvas。
- 已使用 WebGL 2 直出的根画布可在一次实例化绘制中混合矩形和图层纹理。矩形直接提交坐标和颜色，其他内容保留浏览器绘制结果。首帧先合成完整画面，首次符合条件的局部更新才创建图集。该帧会承担分配和初次上传成本。后续图集布局稳定时仅上传变化的位图。全量位图失效、超出预算、读取原生上下文、上传失败等情况会走兼容合成路径。
- 每个根为新图集和保留的快照合计预算 32 MiB。按实际像素的 RGBA8 大小计算，计入生成快照时与源图集重叠的部分。已有的画布存储、驱动内部开销和顶点缓冲不计入该值。多个根分别预算。合成时最多提交 16,384 个四边形。

`get2DBatchStats(canvas)` 的 `layerDraws`、`layerReuses` 和 `layerFallbacks` 分别记录 GPU 合成、快照复用与回退。用 `layerUploads` 和 `layerUploadBytes` 检查位图上传，用 `layerBytes` 和 `layerPeakBytes` 查看当前和峰值预算占用。GPU 合成可能增加首次绘制的开销。测量时应分别查看冷挂载、稳定更新和包含一次像素读回的耗时。

在仓库根目录复测。基线目录需要包含旧版 `src/`，硬件测试要求浏览器能识别 GPU。

```sh
node test/visual/layer-arena.mjs --baseline /path/to/before --out layers.json
node --test test/visual/layer-compositor.mjs
```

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
import { VERSION, configure2DBatching, get2DBatchStats } from '@kinyo/ui/core'

configure2DBatching('direct')
// 按照原有方式挂载组件并更新状态
console.log(VERSION, get2DBatchStats(canvas))
```

浏览器为每张画布固定一种原生上下文。已绑定 2D 的画布保留原有上下文。选择 WebGL 根画布后，外部的 `canvas.getContext('2d')` 会返回 `null`。业务需要直接获取宿主 2D 上下文、在提交之间任意写像素、使用跨域污染源或与第三方共享同一张画布时，请保持默认模式。切回 `canvas` 可以关闭 GPU 批处理，但无法解除浏览器已经建立的 GL 绑定。要恢复外部 2D 上下文请使用新画布。

`b.ctx` 和 `element.context` 始终提供真实的 2D 上下文。直出模式下它位于同类型的兼容画布上，`ctx.canvas` 与展示画布是两个对象。读取前，框架按提交顺序恢复此前已画出的内容。根上下文暴露后保留其身份，后续通过 2D 完成绘制，并在 Kinyo 提交时上传整帧。在框架提交之外使用已保留引用写入的像素，要等下一次提交才能显示。

### 指令与兼容性

- 等宽数字按字体、像素尺寸、背景、前景色、对齐方式和字形所在的子像素位置缓存。先与浏览器原生文本像素比较，组合不可靠时保留整段文字。连字、复杂文字和其他字体继续使用浏览器原生排版。
- 整像素、纯色的直角路径在 CPU 分解为不重叠的覆盖区间，由 GPU 执行实例化光栅化。斜线、渐变、曲线和分数像素边界继续由 Canvas 2D 处理。详见[支持范围](gpu-paths.md)。
- 局部直出要求绘制顺序、尺寸和遮挡证明仍然有效。GPU 丢失时继续提交状态和执行生命周期。恢复时重放保留的绘制数据，重新上传现有画面，不调用组件绘制函数。卸载时释放图集、缓冲和监听器。
- `directDraws` 仅计入直接在展示画布提交的批次，`presentUploads` 记录兼容帧的整图上传。另有 `glyphs`、`glyphEntries`、`paths`、`uploads` 与 `fallbacks`。读取两次累计值并相减可以测量指定区间。组件树的局部直绘计数与 GPU 的批次计数是两种不同的指标。

## English

For a cacheable root returning multiple painters, the default 2D policy can flatten stable layers into reusable GPU snapshots after six similar updates. It requires at least three unchanged bottom layers and at least one other layer. A WebGL root can instead issue an ordered instanced draw combining solid rectangles and cached bitmaps. The first frame uses a full composite. The first eligible partial update pays the atlas allocation and upload cost. Pure opaque rectangle layers can postpone rasterization until a bitmap is needed. Painter order, state and lifecycle stay independent of composition. Unsupported operations or a failed upload fall back to the retained Canvas surfaces.

The 32 MiB budget per root covers the new RGBA8 atlas and retained snapshots, including their overlap during construction. It excludes canvas backing stores, vertex buffers and driver allocations. Check `layerBytes`, `layerPeakBytes`, `layerReuses` and `layerUploadBytes` in `get2DBatchStats(canvas)`. The hardware benchmark above measures startup and steady updates separately.

Existing components use the same Brush, state and lifecycle APIs. The default policy keeps a supplied 2D canvas usable. For sustained dense workloads it can batch into an offscreen WebGL 2 framebuffer. Use the HTML attribute above on a fresh, exclusive root to present through WebGL 2 while retaining adaptive thresholds. The `direct` setting forces eligible batches in the current JS realm, including small ones. Set it before mounting, separately in a worker if needed.

A WebGL canvas cannot return an external 2D context. Brush and Element context access synchronizes the committed pixels to a real 2D surface of the same kind. Escaped contexts stay stable and are published on Kinyo commits. Keep the default policy for external 2D writers, untrusted cross-origin images or shared canvases. A context type stays bound for the lifetime of a browser canvas.

Independent glyph samples are validated against browser text rendering. Complex text keeps browser shaping. Integer orthogonal paths become instanced spans. Unsupported geometry and raw operations retain native Canvas behavior. GPU context restoration reuses committed data without calling user painters or hooks again. Compare `directDraws` and `presentUploads` to distinguish framebuffer draws from entire compatibility frames.
