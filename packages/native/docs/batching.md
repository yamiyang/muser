# Automatic painter batching · 画笔自动合批

## 简体中文

让每个画笔按自己的局部坐标绘制完整内容。在事件里改状态，在 render 中按需读值。用稳定的 key 标识列表项。无需声明图层顺序、共享缓存或手动失效区域。

- 同一父层下，若至少两个画笔处于可见区域，边界对齐设备像素，且能沿横轴或纵轴证明兄弟节点互不遮挡，Motmot 可以让它们共享父层。HTML 根画布、带背景的父层、混排文字或需要重采样的边界会走保守路径。
- 状态、依赖、命中测试、挂载和清理归每个逻辑实例所有。一次更新只执行失效的画笔。重绘共享表面时可以回放其他画笔之前的指令。滚出视口的画笔在再次可见时读取最新状态。
- 为了保持圆角和曲线的抗锯齿效果，相同的矢量指令可以在局部原点栅格化并复用。每个应用最多缓存 128 项、总计 524,288 个像素。越界或需要读取像素、变换、渐变、Path2D、复合等操作时使用独立画布。回退时先回放已收集的指令，再继续本次回调。
- 这是 Canvas 2D 表面复用。它可以减少独立画布数量，实际收益取决于画笔内容和更新密度。

## English

Render a complete visual in local coordinates. Write state in event handlers, read it in render, and give list items stable keys. The runtime manages surface sharing and invalidation.

- A parent can batch two or more visible sibling painters when their device-pixel bounds are integral, fully contained and provably disjoint along one axis. Document roots, backgrounds, text siblings and fractional edges stay on the conservative path.
- Each logical instance keeps its own subscriptions, hit target, mount and cleanup. Only invalidated painters execute. A shared surface can replay unchanged siblings' commands. Hidden painters observe the latest state when they re-enter the viewport.
- Repeated vector prefixes can be rasterized at the local origin to preserve antialiasing. Each app can retain up to 128 such tiles totaling 524,288 pixels. Reads, transforms, gradients, Path2D, compositing and unsupported operations switch to a private canvas. Prior commands replay once before the same callback continues.
- This optimization shares Canvas 2D surfaces. Savings depend on the content and density of changes.

## Diagnostics · 诊断

```ts
await app.flush()
const { draws, batches, batchedPainters, replays } = app.stats()
```

计数均为累计值。draws 是实际执行的画笔次数，batches 是符合条件的父层绘制次数，batchedPainters 只计入实际共享表面的画笔绘制次数，replays 是复用的画笔结果数。用 `createApp(canvas, { painterBatching: false })` 在独立画布上做像素对照。

Counters are cumulative. Compare actual painter executions (draws), eligible parent passes (batches), painter placements on shared surfaces (batchedPainters), and reused results (replays). Pass `painterBatching: false` to createApp on a second canvas for pixel comparisons.

```sh
npm run bench:arena --prefix packages/native -- --rounds=6 --out=arena.json
npm run bench:semantics --prefix packages/native -- --rounds=8 --out=semantics.json
```

竞技场可追加 `--baseline=/path/to/previous/packages/native`，目录应为已构建的可信版本。挂载从创建应用计到首次同步提交。更新从提交变更计到对应的动画帧，包含等待时间。首屏和更新使用不同的计时口径。语义测试每轮交替开关镜像，记录每次滚动一行后同步读取浏览器布局的耗时。

The arena accepts `--baseline=/path/to/previous/packages/native` for a trusted, built checkout. Mount measures app creation through first synchronous submission. Updates include waiting for the associated animation frame. The semantics benchmark alternates the mirror on and off and includes a synchronous browser layout read after each one-row scroll.
