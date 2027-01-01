# Automatic painter batching · 画笔自动合批

## 简体中文

让每个画笔按自己的局部坐标绘制完整内容。在事件里改状态，在 render 中按需读值。用稳定的 key 标识列表项。无需声明图层顺序、共享缓存或手动失效区域。

### 一棵树如何提交一帧

组件的 key、信号、依赖、命中测试和挂载清理归各自的逻辑实例所有。物理渲染节点 `RenderNode` 负责画布和 `View`。旧的 `Element` 适配类组件的初始状态与 `render(this)`。两种入口都使用同一个帧队列、图集和 WebGL 合成器。

1. 布局完成后，内核沿横轴或纵轴检查兄弟节点。每一层都需要满足互不遮挡、完整可见和设备像素对齐。透明容器中同级的多个画笔可以共享表面。
2. 如果整棵树只包含这些画笔和透明容器，内核尝试跳过中间画布。完整矩形、圆角填充和可复用的单行文字可以复用与 Brush 相同的图集。高分屏保留原始文字变换，WebGL 可以合批已栅格化的图片。
3. 只改变画笔读取的信号时，内核按最新布局顺序提交失效区域。重复写入合并到同一帧。布局、遮挡或分辨率变化时重新检查，已经移除的节点不能再提交。
4. 直接放在文档根下的画笔、滚动裁剪、混排文字、容器背景和亚像素边界保留逐层合成。共享层可能需要回放邻居指令。滚出视口的画笔在重新可见时读取最新状态。读取像素、变换、渐变、Path2D 等操作可切换到私有画布。回退使用已记录的指令，同一帧不会为探测能力再次调用业务画笔。

## English

Render a complete visual in local coordinates. Write state in event handlers, read it during rendering and give list items stable keys. The runtime manages placement, caching and invalidation.

### How one frame is composed

Each logical instance owns its keys, subscriptions, hit target and lifecycle. A physical `RenderNode` owns a canvas and a `View`. The `Element` adapter preserves class field initialization and `render(this)`. Both APIs share the frame queue, sprite atlas and WebGL compositor.

1. After layout the renderer checks containment, device-pixel alignment and sibling separation on either axis at every level. Several painters under a transparent parent can share a surface.
2. A tree of such painters and transparent containers can omit intermediate canvases. Full rectangular and rounded fills and supported single-line labels use the Brush atlas. High-DPI text retains its original transform. WebGL can batch the rasterized pictures.
3. Signal-only updates submit the affected rectangles in committed layout order. Repeated writes share a frame. The renderer rechecks placement on layout, occlusion or scale changes. Removed nodes cannot publish a pending edit.
4. Direct document children, scrolling clips, mixed text, parent backgrounds and fractional edges keep ordinary layer composition. A shared layer may replay sibling commands. Hidden painters read the latest state on reveal. Pixel reads, transforms, gradients and Path2D can promote a painter to a private canvas. Fallback consumes the recorded commands without invoking a painter again to probe its capabilities.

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

`bench:cold` 每轮为每种实现打开独立的新页面，轮换顺序，分别比较 240 格和 2400 格。表中 `component` 使用 `component('canvas', setup)` 和逐格信号，`element` 是官网同屏竞技场的底层实现，`dom` 是生产版 React DOM。`mountMs` 从应用入口计到首次提交，`fcpMs` 从导航开始计到浏览器报告首次内容绘制，包含脚本加载。计时结束后才检查 DOM 布局、绘制次数及初始、空更新、10% 和全量更新后的像素。

`bench:cold` rotates fresh pages for the 240 and 2,400 cell grids. Compare `component` (one signal per canvas component), `element` (the site's low-level grid) and `dom` (production React DOM). `mountMs` measures entry to first commit. `fcpMs` includes script loading from navigation until the browser reports first contentful paint. DOM geometry, draw counts and pixel checks for initial, unchanged, 10% and full updates run after timing.

在已构建的参考版本冻结 `component()` 和 `Element` 两个入口，切换到候选版本后运行第二条命令。旧版本若缺少 `--save-element`，请在参考版本中临时使用这两个新版测试脚本，保持生产代码不变。只加载可信的本地脚本。`bench:cold` 和 `bench:arena` 都接受 `--baseline`、`--element`，输出中 `prior` 表示冻结的 `component()`，`element` 表示指定的旧版 `Element`。省略 `--element` 时使用当前工作区的底层实现。

Run the first command on the built reference revision and the second on the candidate. If the reference predates `--save-element`, copy only the two current benchmark scripts to its test directory, leaving its runtime untouched. Use only trusted local scripts. Both `bench:cold` and `bench:arena` accept `--baseline` for the earlier `component()` build (`prior`) and `--element` for the frozen low-level grid (`element`). Omitting `--element` builds the current low-level renderer.

```sh
npm run bench:cold --prefix packages/native -- --save=/tmp/motmot-before.js --save-element=/tmp/element-before.js
npm run bench:cold --prefix packages/native -- --baseline=/tmp/motmot-before.js --element=/tmp/element-before.js --rounds=36 --updates=40 --warmup=16 --update-rounds=4 --out=grid.json
```

### Updates · 更新

`--updates=40` 在全部冷启动测试结束后，另开页面分别测试单格、10% 和全量更新。每种组合先执行 `--warmup` 次更新，再采集 40 次，重复 `--update-rounds` 轮。只测更新可加 `--rounds=0`。结果在 `updates.summary`，原始样本在 `updates.trials`。

- `cpuMs` 是 Chromium 主线程任务总时长的增量除以采样次数，包含公共数据生成和布局等开销，排除空闲等帧时间。它不计 GPU 执行时间。
- `wallMs` 从提交数据计到框架完成。React DOM 在提交后同步读取布局，Element 同步返回，component() 等待 `app.flush()`，可能包含等帧时间。
- `frameMs` 记录两次更新间隔。提交与下一个动画帧回调都完成后才发起下一次更新。它不保证屏幕已呈现。
- 计时后核对实际画笔执行次数、DOM 状态和 Canvas 像素。每个 Canvas 页面再提交一次同规模更新，`probe` 记录浏览器的绘制调用和最终像素哈希。画笔只执行一次时，浏览器也可能回放相邻画笔的文字。

`--updates=40` starts fresh pages after the cold series, separately testing a single cell, 10% and the entire grid. Each workload runs `--warmup` edits before measuring 40 updates per trial, repeated for `--update-rounds` rounds. Add `--rounds=0` to measure only updates. Find medians in `updates.summary` and raw samples in `updates.trials`.

- `cpuMs` is the change in Chromium's main-thread TaskDuration per update, including common input generation and layout. It excludes idle frame waits and GPU execution.
- `wallMs` measures submission to framework completion. React DOM forces a layout read at commit. Element returns synchronously. The wait for `app.flush()` in component() can include frame scheduling.
- `frameMs` measures update intervals. Each step awaits both commit and the next animation frame callback. Display presentation has its own timing.
- After timing, the runner verifies painter counts, DOM state and Canvas pixels. Each Canvas page then executes one extra edit of the same size. Its `probe` records browser draw calls and the resulting pixel hash. A single painter execution may still replay text from neighboring cells.
