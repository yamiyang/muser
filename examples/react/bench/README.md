# React DOM · React + Muser · Pure Muser

[Live comparison](https://yamiyang.github.io/muser/react/?compare=1&lang=en) · [中文在线对比](https://yamiyang.github.io/muser/react/?compare=1&lang=zh)

Choose [240 tiles](https://yamiyang.github.io/muser/react/?compare=1&size=240&lang=en) or [2,400 tiles](https://yamiyang.github.io/muser/react/?compare=1&size=2400&lang=en). The live page sends the same values to all three grids and rotates the first renderer every step. The timers stop after a DOM layout read, the Muser frame callback or the synchronous native render. The worker option includes the round trip. None measures when a pixel reaches the screen.

## Reproduce locally

From the Muser checkout, run `npm run setup` once. The independent benchmark uses production bundles and headless Chromium. Each mode gets a fresh page at DPR 1. Every tile is visible and draws three digits at 40 × 32 pixels. The 20 × 12 grid uses an 800 × 384 viewport. The 60 × 40 grid uses 2,400 × 1,280. The default run warms up for 12 updates and measures 60. For a balanced run, give each mode the same number of turns going first and report the median across rounds.

```sh
npm run bench --prefix examples/react
for size in 240 2400; do
  for n in 1 24 240 2400; do
    [ "$n" -le "$size" ] || continue
    npm run bench --prefix examples/react -- --compare --size="$size" --tiles="$n" --rounds=8 --warmup=20 --steps=80
  done
done
```

`--size` sets the total and `--tiles` sets the number of edits per step. Hold edits at 24 to see the cost of a larger grid, then compare 24 of 240 against 240 of 2,400 to hold the edit rate at 10%. Use `--compare` for the first four modes below. Omit it for all eight.

| Mode | Rendering path |
| --- | --- |
| `dom` | React DOM with flex rows and memoized spans |
| `react-root` | Direct `muser-react` root on a canvas, as on the live page |
| `pure` | [Native Muser](../NativeGrid.ts) with automatic direct rendering enabled, no React dependencies |
| `pure-composed` | Same native components and state changes, with `direct: false` on the root |
| `cached` | React DOM app embedding the Muser `<Canvas>` wrapper |
| `worker` | Same wrapper with caching and worker rendering. A fallback fails the trial |
| `uncached` | Wrapper with layer caching disabled |
| `pure-uncached` | Native Muser with layer caching disabled |

To compare an earlier wrapper build, add `--baseline=/path/to/older/muser-react/dist/index.mjs`. Both builds must support the same React version.

### First visible grid

From `examples/react`, run the isolated pages in Chromium. Each navigation gets a fresh context, gzip over loopback, DPR 1 and one grid with no title or other visible content. The browser process stays open. Add `--baseline=../before.js` for a trusted native bundle saved by the arena harness below.

```sh
npm run bench:first -- --rounds=24 --out=first.json
npm run build
node ../../test/visual/grid-first.mjs --rounds=10 --out=visible.json --screens=frames
```

- **Independent load** uses the same two-digit labels and geometry as the live arena. The script rotates execution order. The viewport is 600 × 312 or 1,800 × 1,040. `fcpMs` is navigation to browser-reported first contentful paint. `mountMs` starts at the application entry and ends at the first commit, before the browser necessarily paints. `frameMs` waits for a rendering opportunity and FCP. Compare FCP across renderers. Browser clocks can round small differences.
- **Shared page** starts React DOM and fetches the React + Muser adapter in parallel. Pure Muser draws after DOM commits, without waiting for the adapter. If the DOM work has already taken a 60 Hz frame, the page yields to the browser before drawing Pure Muser. React + Muser mounts last. The browser can present more than one grid in the same frame. Use the independent test for renderer comparisons. The UI separates queue time from each initial commit and displays one frame estimate after all three commits. Changing settings starts a new measurement. Updates are tracked separately. The page FCP can be its heading.
- **Capture** requires the repository's visual test dependencies. It uses a 1,600 × 1,100 viewport and reduced motion to freeze the grids. The first captured frame whose full grid crop matches the final screenshot gives `visible` in milliseconds since navigation. Capture may miss a frame or affect timing. Use `--no-cast` to check the marks alone. These timings do not establish when a physical screen refreshed.

### Measure the actual arena tiles

[Update 240 of 2,400](https://yamiyang.github.io/muser/react/?compare=1&lang=en&size=2400&load=240) · [Update all 2,400](https://yamiyang.github.io/muser/react/?compare=1&lang=en&size=2400&load=2400)

The [arena harness](arena.mjs) compiles [the live component](../NativeGrid.ts) with its 28 × 24 rounded tiles and two-digit labels. From `examples/react`, save the first build, rebuild the packages being compared, then use the second command. Only use trusted local bundles as baselines.

```sh
node bench/arena.mjs --save=../before.js
node bench/arena.mjs --baseline=../before.js --rounds=8 --warmup=12 --steps=40 --out=arena.json
```

Add `--size=2400 --tiles=240` for a single case. Each pair opens fresh pages in alternating order. The harness reads the full canvas after timing, compares the two PNGs and checks direct and paint counts. This earlier Canvas 2D comparison shows the median of eight per-round medians in Chromium 148 on an Apple M4 Pro, DPR 1. All timings are in milliseconds.

| Tiles | Edits | Pure Muser at e5b2710 | New core | Main thread per step, before → after |
| ---: | ---: | ---: | ---: | ---: |
| 240 | 24 | 0.500 | 0.500 | 0.788 → 0.864 |
| 240 | 240 | 2.600 | 1.375 | 3.259 → 1.956 |
| 2,400 | 1 | 0.200 | 0.200 | 0.556 → 0.503 |
| 2,400 | 24 | 0.600 | 0.500 | 0.939 → 0.831 |
| 2,400 | 240 | 3.300 | 1.600 | 4.040 → 2.335 |
| 2,400 | 2,400 | 23.200 | 8.100 | 26.859 → 10.959 |

In the three-way viewer, the median of four runs of at least 48 steps each changed from 3.40 to 1.55 ms for 240 edits, and 24.40 to 8.55 ms for 2,400 edits. React + Muser went from 18.15 to 16.70 ms and from 41.15 to 41.10 ms respectively. The full batch still pays React reconciliation and full composition costs. The viewer waits for all three renderers. Its animation rate depends on the combined workload. Browser timer precision limits conclusions about small edits.

### Compare Canvas 2D and WebGL 2

Run these commands from `examples/react` after saving the earlier Canvas build with `--save=../before.js` as above and rebuilding the current core. On macOS, `--angle=metal` requests Metal. Omit it for the browser default. Check `graphics.renderer` in the JSON before comparing machines. SwiftShader runs on the CPU.

```sh
node bench/arena.mjs --webgl --angle=metal --baseline=../before.js --rounds=6 --warmup=16 --steps=60 --out=upgrade.json
node bench/arena.mjs --webgl --angle=metal --size=2400 --tiles=2400 --rounds=6 --warmup=16 --steps=60 --out=backend.json
npm run bench:first -- --angle=metal --baseline=../before.js --rounds=24 --out=first-ab.json
```

- **Updates.** Six rounds cover every order of `prior`, `auto` and `webgl`. With `--baseline`, `prior` runs the saved bundle unchanged, so the difference includes changes to bitmap caching. Without it, `prior` uses the current core with WebGL batching disabled. Use this second run to isolate the compositor. The harness checks paint counts and compares the final PNGs after timing.
- **Eligibility.** The root stays Canvas 2D. [Auto](../../../src/render/webgl.ts) considers batches of at least 384 compatible copies at integer pixel positions. It keeps the first eight qualifying updates on Canvas, skips known software renderers and limits uploads of mutable surfaces. WebGL draws eligible copies from a texture atlas and blits the result to the root. Forced `webgl` lowers the threshold but keeps safety checks. Unsupported copies still use Canvas.
- **Diagnostics.** No application change is required. For experiments, import `configure2DBatching` and `get2DBatchStats` from `muser`. The policy (`auto`, `canvas` or `webgl`) applies to the current window or worker. Counters are cumulative for each root canvas. All three test modes use identical cross-origin isolated pages for higher-resolution timers.
- **GPU contention.** The compositor checks for silent WebGL errors before publishing. If that check takes at least 8 ms twice in three regular submissions, auto keeps the completed frame and switches this root back to Canvas for later updates. The `backoffs` counter distinguishes contention from a failed batch. The first stalls still count toward latency. Check the live three-panel viewer separately because other canvases can occupy the GPU queue.
- **Timing.** Compare `median` and `p95` for synchronous submissions, `frameP95` for animation frame spacing and `warmMax` for warmup spikes. `calls` counts actual instanced draws per measured update. Check `firstGlStep` in each JSON record to see when batching began. For the independent first screen, compare `baseline` and `pure` using `fcpMs` and `mountMs`. This run checks the two initial images separately from update timing.

### Where reuse applies

- Ordered rows and columns need only one pass to prove sibling bounds do not overlap. Irregular layouts still use overlap checks. For the React backend, try 136, 137 and 240 edits on 2,400 tiles. The former 137-edit cutoff no longer applies. An update of 240 isolated labels copies 480 images instead of 2,440. Full updates still compose whole rows.
- [The core](../../../src/render/sprites.ts) can share a complete background and single label between private transparent leaf canvases. It still executes every painter. It checks the actual backing dimensions, colors, corner radius, text and typography. Accessing a raw canvas or adding drawing commands restores private pixels before proceeding.
- Small direct batches skip the shared lookup when every target already has its own canvas. Unmaterialized leaves can share the first occurrence. Repeatedly drawing new labels may allocate new bitmaps on each update. The root can admit up to 1,024 repeated images and 1,048,576 backing pixels, excluding the component surfaces and any still-displayed images. A low hit rate suspends lookups for eight batches. Many repeated appearances make this particular grid a good case for sharing. Unique labels and custom context work can have quite different costs.

### Reading the results

- [The shared trial](trial.mjs) updates the same cells in the same order. Each cell changes its label and background. DOM geometry, text and colors or all Canvas pixels are checked outside the timed interval. A dependency check rejects React imports in the standalone native build.
- **main ms/update** is Chromium main-thread task duration divided by measured updates. **main JS MiB** is the JS heap after forced collection. These exclude worker work and memory, native buffers and GPU resources. **p50 / p95** describe animation frame intervals, including refresh limits.
- **Muser ms** measures the renderer internally. The native timer includes change detection, state updates and drawing. React renderer timing excludes reconciliation and message latency. **sent** counts host records sent to the worker.
- **paints / reused** count tiles and rows (252 or 2,440 layers), excluding the stage. **drawImage** counts canvas copies on one additional main-thread update after timing. For one cell, `pure` paints the cell and copies it to the root once. The **direct** column counts directly updated components. One instanced draw can cover many components. Intermediate caches counted under **reused** are skipped and refreshed lazily. With Direct off, `pure-composed` copies a row of cells and all rows (32 or 100 copies). The React main-thread renderer can copy the isolated rectangle twice. These timings include different composition strategies, so subtracting them cannot isolate React overhead.

## 中文

同屏页可选 [240 格](https://yamiyang.github.io/muser/react/?compare=1&size=240&lang=zh)或 [2,400 格](https://yamiyang.github.io/muser/react/?compare=1&size=2400&lang=zh)。三组渲染器每一步更新相同的格子，轮换执行顺序。React DOM 计到布局读取完成，React + Muser 计到画布更新回调，纯 Muser 计到同步绘制返回。Worker 模式包含消息往返。三者都不测量屏幕显示延迟。

在 Muser 根目录先运行 `npm run setup`，再运行上面的命令。独立基准使用生产构建和无头 Chromium，每种模式单独打开页面，像素比为 1，默认预热 12 次，测量 60 次。每格固定 40 × 32 像素，显示三位数字。20 列 × 12 行和 60 列 × 40 行分别使用 800 × 384 和 2,400 × 1,280 的视口，所有格子同时可见。

`--size` 指定格子总数，`--tiles` 指定每步更新的格子数。固定改动 24 格可以观察规模的影响。分别改 24 格和 240 格，就能比较相同的 10% 更新比例。上面的循环使用 `--compare`，选取前四种模式，轮换顺序，取八轮中位数。去掉这个选项可以测全部八种模式。

### 用官网原样的圆角格子复测

[每步更新 240 格](https://yamiyang.github.io/muser/react/?compare=1&size=2400&load=240&lang=zh) · [每步更新 2,400 格](https://yamiyang.github.io/muser/react/?compare=1&size=2400&load=2400&lang=zh)

**首屏与更新分开测。** 在 `examples/react` 运行 `npm run bench:first -- --rounds=24 --out=first.json`，每次用独立浏览器上下文只画一张网格。用 `fcpMs` 比较导航到网格首次内容绘制。`mountMs` 只计应用入口到首次提交。可按下方方法保存旧版，用 `--baseline=../before.js` 加入测试。

同屏页启动 React DOM，同时加载 React + Muser 适配器。DOM 提交后就可以绘制纯 Muser，无需等待适配器。如果 DOM 已经用完 60 Hz 的一帧时间，先让浏览器有机会处理输入和绘制。最后运行 React + Muser。浏览器可能在同一帧显示多张图，比较渲染器自身首屏请看独立测试。面板列出各图的排队等待、首次提交和三图完成后的首帧估计。网页 FCP 可能只代表标题。完成仓库的像素测试环境安装并构建示例后，可用上方 `grid-first.mjs` 命令采集完整网格首次出现的时间。脚本以每张网格的最终截图逐像素匹配浏览器捕获帧。采集可能漏帧或影响性能，也无法测量物理屏幕刷新。

在 `examples/react` 下使用上方的 `arena.mjs` 命令。在旧版保存受信任的本地脚本，重新构建待测包后指定 `--baseline`。它调用同屏页原有的纯 Muser 组件，使用 28 × 24 圆角格和两位数字。每轮交替先跑新旧版本，预热 12 步后测 40 步，计时结束才比对整张画布。上表是此前 Canvas 2D 的八轮中位数，主线程耗时按每轮动作数取平均后再取中位数。

在独立页面上，2,400 格中改 240 格和改全部格子时，纯 Muser 同步提交耗时分别下降 51.5% 和 65.1%。同屏页另测四轮，每轮至少 48 步，两档分别从 3.40 降至 1.55 ms、从 24.40 降至 8.55 ms。React + Muser 对应从 18.15 降至 16.70 ms、从 41.15 降至 41.10 ms。默认只改 1 格时两版纯 Muser 都约为 0.20 ms。播放时三方相互等待，单方提交时间无法直接换算成整页帧率。

### 对比 Canvas 2D 与 WebGL 2

在 `examples/react` 运行上方 [WebGL 对比命令](#compare-canvas-2d-and-webgl-2)。macOS 可用 `--angle=metal`，省略时采用浏览器默认后端。先核对 JSON 中的 `graphics.renderer`，SwiftShader 使用 CPU 渲染。

- **两种基线。** `--webgl` 轮换测试 `prior`、`auto` 和 `webgl`。指定 `--baseline` 时，`prior` 原样运行保存的旧版，差异包含位图缓存等内核改动。省略时，`prior` 使用新版内核并关闭 WebGL 合批，适合单独评估合成方式。每轮检查绘制次数，计时后比对整张 PNG。
- **适用范围。** 根画布仍用 Canvas 2D。自动模式只考虑至少 384 个位置对齐到整数像素的合格贴图。前八次符合条件时仍使用 Canvas，之后才尝试 WebGL 2 合批并把结果贴回根画布。自动模式限制可变画布的上传量，跳过已识别的软件渲染器。强制模式降低门槛，无法安全合批时仍用 Canvas。
- **诊断。** 业务代码无需修改。调试时可从 `muser` 导入 `configure2DBatching`，在当前窗口或 Worker 选择 `auto`、`canvas` 或 `webgl`。用 `get2DBatchStats(canvas)` 读取该根画布的累计计数。三组测试都用相同的跨源隔离页面提高计时精度。
- **GPU 竞争。** 合成器在发布前检查 WebGL 的静默错误。若三次常规提交中有两次检查耗时达到 8 ms，自动模式保留已成功绘制的帧，该根画布后续用 Canvas 更新。`backoffs` 记录因阻塞退出合批的次数。前几次等待仍计入耗时。其他画布可能占用 GPU 队列，因此要另测三栏同屏页面。
- **读数。** 同步提交看 `median`、`p95`，帧间隔看 `frameP95`，预热峰值看 `warmMax`。`calls` 是测量期间每步实际的实例化绘制次数，JSON 中的 `firstGlStep` 记录首次合批时机。首屏单独用 `bench:first` 比较 `baseline` 与 `pure` 的 `fcpMs` 和 `mountMs`，脚本还会比对两版首屏图像。

### 复用与计时

有序行列通过一次扫描判断是否相交，其他布局继续检查遮挡。密集直绘中，私有透明子层的背景和文字完全相同时可以共享位图。未创建私有画布的叶子从第一次出现就可复用位图。每次都绘制新标签时，分配成本可能转移到后续更新。连续低命中时暂停查找。组件的状态和事件保持独立。React 适配层按传播到各祖先的贴图总数选择合成方式。可以对照 2,400 格中改 136、137 和 240 格，原先 137 格时的整行回退已经消除。改 240 格时贴图由 2,440 次降到 480 次，全量仍按整行合成。

- `dom` 是 React DOM。`react-root` 直接把 React 组件挂载到 Muser 画布，与同屏页一致。`cached` 通过 React DOM 应用里的 `<Canvas>` 挂载。`worker` 把后者交给 Worker，回退会使基准失败。`uncached` 关闭其图层缓存。
- [纯 Muser 网格](../NativeGrid.ts)的 `pure` 默认开启直绘，`pure-composed` 仅关闭直绘，`pure-uncached` 同时关闭缓存与直绘。网格直接使用 `Element` 和 `useElement`。独立构建会检查依赖，确保没有加载 React。三组使用同一份更新逻辑，计时结束后检查 DOM 布局、文字、颜色和 Canvas 全部像素。
- **main ms/update** 是 Chromium 每次更新的平均主线程任务时间。**main JS MiB** 是强制回收后的主线程 JS 堆大小。两者都不含 Worker、原生画布和 GPU 的开销。**p50 / p95** 是动画帧回调间隔，受屏幕刷新率和调度影响。
- **Muser ms** 是内部渲染时间。纯 Muser 包含数据比较、状态更新和绘制，React 适配层的计数不含 React 协调和消息传输。**sent** 是发给 Worker 的节点记录数。
- **paints / reused** 统计格子和行，合计 252 或 2,440 层，不含根画布。**drawImage** 在计时结束后单独更新一次，统计主线程贴图次数。改一个格子时，纯 Muser 直绘一次即完成更新。**direct** 统计直绘的组件数，一次实例化绘制可覆盖多个组件。**reused** 包含本帧跳过、下次读取或合成时才刷新的中间层。关闭直绘要贴回一整行格子和所有行，共 32 或 100 次。React 适配层在主线程可以只贴两次局部矩形。因为合成方式也不同，两组耗时之差不能直接当成 React 自身开销。
