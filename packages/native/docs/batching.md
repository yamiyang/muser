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
npm run bench:cold --prefix packages/native -- --rounds=12 --out=cold.json
npm run bench:semantics --prefix packages/native -- --rounds=8 --out=semantics.json
```

竞技场可追加 `--baseline=/path/to/previous/packages/native`，目录应为已构建的可信版本。挂载从创建应用计到首次同步提交。更新从提交变更计到对应的动画帧，包含等待时间。首屏和更新使用不同的计时口径。语义测试每轮交替开关镜像，记录每次滚动一行后同步读取浏览器布局的耗时。

The arena accepts `--baseline=/path/to/previous/packages/native` for a trusted, built checkout. Mount measures app creation through first synchronous submission. Updates include waiting for the associated animation frame. The semantics benchmark alternates the mirror on and off and includes a synchronous browser layout read after each one-row scroll.

### Cold start · 冷启动

`bench:cold` 每轮为每种实现打开独立的新页面，轮换顺序，分别比较 240 格和 2400 格。表中 `mot` 使用 `mot('canvas', setup)` 和逐格信号，`element` 是官网同屏竞技场的底层实现，`dom` 是生产版 React DOM。`mountMs` 从应用入口计到首次提交，`fcpMs` 从导航开始计到浏览器报告首次内容绘制，包含脚本加载。计时结束后才检查 DOM 布局、绘制次数及初始、空更新、10% 和全量更新后的像素。

`bench:cold` rotates fresh pages for the 240 and 2,400 cell grids. Compare `mot` (one signal per canvas component), `element` (the site's low-level grid) and `dom` (production React DOM). `mountMs` measures entry to first commit. `fcpMs` includes script loading from navigation until the browser reports first contentful paint. DOM geometry, draw counts and pixel checks for initial, unchanged, 10% and full updates run after timing.

两个网格测试都可以传入已构建的 `packages/native` 目录，或先保存可信版本的绘制脚本再用 `--baseline` 对照。Both grids accept a built `packages/native` directory or a frozen, trusted painter script. Run the first command on the reference revision and the second on the candidate.

```sh
npm run bench:cold --prefix packages/native -- --save=/tmp/motmot-before.js
npm run bench:cold --prefix packages/native -- --baseline=/tmp/motmot-before.js --rounds=36 --out=cold.json
```
