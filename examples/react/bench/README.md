# React DOM · React + Motmot · Pure Motmot

[Live comparison](https://yamiyang.github.io/motmot/react/?compare=1&lang=en) · [中文在线对比](https://yamiyang.github.io/motmot/react/?compare=1&lang=zh)

Choose [240 tiles](https://yamiyang.github.io/motmot/react/?compare=1&size=240&lang=en) or [2,400 tiles](https://yamiyang.github.io/motmot/react/?compare=1&size=2400&lang=en). The live page sends the same values to all three grids and rotates the first renderer every step. The timers stop after a DOM layout read, the Motmot frame callback or the synchronous native render. The worker option includes the round trip. None measures when a pixel reaches the screen.

## Commit history · 版本记录

[Performance history](https://yamiyang.github.io/motmot/react/trends/) · [Measurement details](trends.md) · [WebGL 2 modes](../../../docs/webgl-2d.md)

The default score is the median time to submit 2,400 changed tiles with default Motmot, divided by the same-run React DOM median and expressed as a percentage. Lower is better. The score and raw millisecond values come from the production grid with 28 × 24 tiles, two digits, DPR 1 and 2 px gaps. The separate stress benchmark below uses larger tiles.

默认北极星指标是 2,400 格全量更新时，默认 Motmot 提交耗时中位数占同次 React DOM 耗时中位数的百分比。数值越低越好。每条记录还保留绝对耗时、P95、首屏、帧间隔和环境信息。当前口径只衡量这类大网格提交，不能代表所有应用的渲染速度。

### Automatic recording · 自动记录

- Run `npm run setup` once in a trusted clone. For an already installed workspace run `npm run perf:install`. This sets a repository-local hooks directory. A custom hooks manager is left in place. Chain `.githooks/pre-commit` and `.githooks/post-commit` from their respective hooks in that case.
- Stage changes normally, then commit. The hook checks out the index separately and compiles the core and pinned text package. It measures fresh pages and four rounds of 16 warmup plus 40 timed updates. Each successful run stages one new record in [history.json](history.json). A failed build, pixel check or incomplete measurement stops the commit without adding a score. Slow but valid scores are retained.
- Use `MOTMOT_PERF_FULL=1 git commit` to include small grids, sparse updates and a separate direct WebGL root. Use `MOTMOT_PERF_OUTPUT=/absolute/path/run.json` for a local copy of the samples. `npm run perf:staged` explicitly runs the same recording step.
- The pre-commit record contains the staged tree before adding timings. The site build resolves its commit and title from Git without rewriting commits. The next commit persists that association. The static report uses recorded data only. A browser visit or a Pages rebuild never re-runs the workload.
- The hook applies to ordinary local commits in configured clones. Web edits, Git clients that skip hooks and `--no-verify` can leave gaps. Compare records from similar environments. A faster React build can increase the ratio even when absolute Motmot time is unchanged.

在可信克隆运行 `npm run setup` 后，正常暂存并提交即可。已安装依赖的仓库可单独运行 `npm run perf:install`。若已有 Git 钩子管理器，安装器会保留原配置，请分别从原有的提交前、提交后钩子调用 `.githooks/pre-commit` 和 `.githooks/post-commit`。使用 `MOTMOT_PERF_FULL=1 git commit` 可追加局部更新、小网格与根画布直出数据。测试失败会阻止本次提交，正常的性能回退照实记录。GitHub 网页提交及跳过本地钩子的操作不会产生新记录。

历史点是固定同一份网格业务代码、分别构建当时的内核和 motmot-text 后重新测量的结果。早期尚无同步提交接口的版本不参与比较。旧版只补录 2,400 格全量场景，未测场景保留为空。

## Reproduce locally

From the Motmot checkout, run `npm run setup` once. The independent benchmark uses production bundles and headless Chromium. Each mode gets a fresh page at DPR 1. Every tile is visible and draws three digits at 40 × 32 pixels. The 20 × 12 grid uses an 800 × 384 viewport. The 60 × 40 grid uses 2,400 × 1,280. The default run warms up for 12 updates and measures 60. For a balanced run, give each mode the same number of turns going first and report the median across rounds.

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
| `react-root` | Direct `motmot-react` root on a canvas, as on the live page |
| `pure` | [Native Motmot](../NativeGrid.ts) with automatic direct rendering enabled, no React dependencies |
| `pure-composed` | Same native components and state changes, with `direct: false` on the root |
| `cached` | React DOM app embedding the Motmot `<Canvas>` wrapper |
| `worker` | Same wrapper with caching and worker rendering. A fallback fails the trial |
| `uncached` | Wrapper with layer caching disabled |
| `pure-uncached` | Native Motmot with layer caching disabled |

To compare an earlier wrapper build, add `--baseline=/path/to/older/motmot-react/dist/index.mjs`. Both builds must support the same React version.

### First visible grid

From `examples/react`, run the isolated pages in Chromium. Each navigation gets a fresh context, gzip over loopback, DPR 1 and one grid with no title or other visible content. The browser process stays open. Add `--baseline=../before.js` for a trusted native bundle saved by the arena harness below.

```sh
npm run bench:first -- --rounds=24 --out=first.json
npm run build
node ../../test/visual/grid-first.mjs --rounds=10 --out=visible.json --screens=frames
```

- **Independent load** uses the same two-digit labels and geometry as the live arena. The script rotates execution order. The viewport is 600 × 312 or 1,800 × 1,040. `fcpMs` is navigation to browser-reported first contentful paint. `mountMs` starts at the application entry and ends at the first commit, before the browser necessarily paints. `frameMs` waits for a rendering opportunity and FCP. Compare FCP across renderers. Browser clocks can round small differences.
- **Shared page** starts React DOM and fetches the React + Motmot adapter in parallel. Pure Motmot draws after DOM commits, without waiting for the adapter. The primary pair shares one rendering opportunity, with no extra task between DOM layout and the canvas draw. On a busy main thread their combined work can delay presentation. The live DOM tiles share geometry through CSS. The standalone test retains its inline geometry for historical comparisons. React + Motmot mounts last. The browser can present more than one grid in the same frame. Use the independent test for renderer comparisons. The UI separates queue time from each initial commit and displays one frame estimate after all three commits. Changing settings starts a new measurement. Updates are tracked separately. The page FCP can be its heading.
- **Capture** requires the repository's visual test dependencies. It uses a 1,600 × 1,100 viewport and reduced motion to freeze the grids. The first captured frame whose full grid crop matches the final screenshot gives `visible` in milliseconds since navigation. Capture may miss a frame or affect timing. Use `--no-cast` to check the marks alone. These timings do not establish when a physical screen refreshed.

### Measure the actual arena tiles

[Update 240 of 2,400](https://yamiyang.github.io/motmot/react/?compare=1&lang=en&size=2400&load=240) · [Update all 2,400](https://yamiyang.github.io/motmot/react/?compare=1&lang=en&size=2400&load=2400)

The [arena harness](arena.mjs) compiles [the live component](../NativeGrid.ts) with its 28 × 24 rounded tiles and two-digit labels. From `examples/react`, save the first build, rebuild the packages being compared, then use the second command. Only use trusted local bundles as baselines.

```sh
node bench/arena.mjs --save=../before.js
node bench/arena.mjs --baseline=../before.js --rounds=8 --warmup=12 --steps=40 --out=arena.json
```

Add `--size=2400 --tiles=240` for a single case. Each pair opens fresh pages in alternating order. The harness checks direct and paint counts, then compares the full Canvas PNGs after timing.

### Compare Canvas 2D and WebGL 2

The [2D compositor](../../../src/render/webgl.ts) keeps the application's Canvas 2D root. `auto` can combine compatible drawing commands and bitmap copies in a single WebGL 2 submission. A solid rectangle can use position and color alone. Rounded corners and labels can sample a shared texture atlas. A command draw can still upload textures.

**Save the previous default.** Run this from the repository root. The temporary worktree builds the [previous revision](https://github.com/yamiyang/motmot/commit/97c3ce87ad752f29d0f3a317a6bac416f0f04fa3) separately. Save its grid bundle before changing that checkout. The archive supplies the same revision's TypeScript sources for the rectangle test. If working directly in the earlier checkout, save the bundle there before rebuilding with the new core.

```sh
previous=97c3ce87ad752f29d0f3a317a6bac416f0f04fa3
benchdir=$(mktemp -d)
echo "$benchdir"
git archive "$previous" src | tar -xf - -C "$benchdir"
git worktree add --detach "$benchdir/old" "$previous"
(
  cd "$benchdir/old" &&
  npm run setup &&
  node examples/react/bench/arena.mjs --save="$benchdir/prior.js"
)
```

**Run the current checkout.** Continue in the same shell after `npm run setup` in the current checkout. On macOS, `--angle=metal` requests Metal. Omit it for the default backend. Check `graphics.renderer` in the JSON. SwiftShader runs on the CPU.

```sh
npm run build
cd examples/react
node bench/arena.mjs --native --baseline="$benchdir/prior.js" --angle=metal --rounds=6 --warmup=16 --steps=60 --out="$benchdir/grid.json"
npm run bench:first -- --native --baseline="$benchdir/prior.js" --angle=metal --rounds=24 --out="$benchdir/first.json"
node bench/arena.mjs --rectangles --prior="$benchdir/src/index.ts" --count=2400 --angle=metal --rounds=6 --warmup=16 --steps=60 --out="$benchdir/rectangles.json"
node bench/arena.mjs --rectangles --nested --prior="$benchdir/src/index.ts" --count=2400 --angle=metal --rounds=6 --warmup=16 --steps=60 --out="$benchdir/nested.json"
node bench/arena.mjs --webgl --angle=metal --size=2400 --tiles=2400 --rounds=6 --warmup=16 --steps=60 --out="$benchdir/atlas.json"
```

Six rounds cover all orders of the three modes. Each update trial uses a fresh, cross-origin isolated document. Keep the browser, backend and workload fixed across comparisons.

| Flag | `prior` | Other two modes |
| --- | --- | --- |
| `--native` | Frozen grid bundle with its original policy. This revision already supports atlas batching. | Current `auto` and forced `native` commands. The independent first-screen run uses the same three modes and compares initial screenshots. |
| `--rectangles` | The [same painter](rectangles.ts) compiled against the archived core via `--prior`. | Current `auto` and `native`. One painter changes solid colors and integer bounds every frame, including gaps and overlaps. Use `--nested` to move it from the external root into a private child. Use `--count=10000` for a larger run. |
| `--webgl` | Current `canvas` with GPU batching disabled. Adding `--baseline` replaces this control with the saved bundle. | Current `auto` and forced `webgl` bitmap batching. Compare `prior` without a snapshot against `webgl` to isolate atlas compositing. |

- **Eligibility.** `auto` can batch compatible leaves and rectangle commands on a private child. It draws direct rectangle writes to an externally supplied root immediately on Canvas so that outside code can observe them during painting. Forced `native` also tests command batching on that root. Only use it when all context access goes through the brush and no external clip is installed.
- **Startup and contention.** `auto` considers batches of at least 384 compatible items, keeps the first eight consecutive qualifying passes (no gap over 50 ms) on Canvas, limits mutable uploads and skips recognized software renderers. It can back off when repeated WebGL error checks stall. Forced modes lower thresholds and retain safety checks. Unsupported work continues on Canvas.
- **Submission and display.** Compare `median` and `p95` for synchronous updates, `frameP95` for animation frame intervals and `warmMax` for warmup spikes. Check `firstGlStep` in the JSON for the first observed draw (0 means mount). Measure navigation to `fcpMs` separately from `mountMs`. A first screen with zero command draws is possible.
- **GPU work.** `commands` counts logical paint operations, `commandDraws` counts submissions containing them, and `uploads` counts atlas writes. `calls` independently observes browser draw calls, limited to instanced calls in the atlas test. Full 2,400-item forced command updates must show actual draws and nonzero command counters. `fallbacks` counts failed batch attempts and `backoffs` records GPU contention. In the update JSON, `measured` totals exclude warmup. Console counters are per update. Missing diagnostics in a frozen bundle appear as `null` or `n/a`.
- **Application diagnostics.** Import `configure2DBatching` and `get2DBatchStats` from `motmot` to inspect the same behavior. The policy applies to the current window or worker. Counters accumulate per root canvas. The benchmark leaves application code unchanged.

### Where reuse applies

- Ordered rows and columns need only one pass to prove sibling bounds do not overlap. Irregular layouts still use overlap checks. For the React backend, try 136, 137 and 240 edits on 2,400 tiles. The former 137-edit cutoff no longer applies. An update of 240 isolated labels copies 480 images instead of 2,440. Full updates still compose whole rows.
- [The core](../../../src/render/sprites.ts) can share a solid fill, a single label or both between compatible private leaf canvases. It still executes every painter. It checks the actual backing dimensions, colors, corner radius, text and typography. Accessing a raw canvas or adding drawing commands restores private pixels before proceeding.
- Small direct batches skip the shared lookup when every target already has its own canvas. Unmaterialized leaves can share the first occurrence. Repeatedly drawing new labels may allocate new bitmaps on each update. The root can admit up to 1,024 repeated images and 1,048,576 backing pixels, excluding the component surfaces and any still-displayed images. A low hit rate suspends lookups for eight batches. Many repeated appearances make this particular grid a good case for sharing. Unique labels and custom context work can have quite different costs.

### Reading the results

- [The shared trial](trial.mjs) updates the same cells in the same order. Each cell changes its label and background. DOM geometry, text and colors or all Canvas pixels are checked outside the timed interval. A dependency check rejects React imports in the standalone native build.
- **main ms/update** is Chromium main-thread task duration divided by measured updates. **main JS MiB** is the JS heap after forced collection. These exclude worker work and memory, native buffers and GPU resources. **p50 / p95** describe animation frame intervals, including refresh limits.
- **Motmot ms** measures the renderer internally. The native timer includes change detection, state updates and drawing. React renderer timing excludes reconciliation and message latency. **sent** counts host records sent to the worker.
- **paints / reused** count tiles and rows (252 or 2,440 layers), excluding the stage. **drawImage** counts canvas copies on one additional main-thread update after timing. For one cell, `pure` paints the cell and copies it to the root once. The **direct** column counts directly updated components. One instanced draw can cover many components. Intermediate caches counted under **reused** are skipped and refreshed lazily. With Direct off, `pure-composed` copies a row of cells and all rows (32 or 100 copies). The React main-thread renderer can copy the isolated rectangle twice. These timings include different composition strategies, so subtracting them cannot isolate React overhead.

## 中文

同屏页可选 [240 格](https://yamiyang.github.io/motmot/react/?compare=1&size=240&lang=zh)或 [2,400 格](https://yamiyang.github.io/motmot/react/?compare=1&size=2400&lang=zh)。三组渲染器每一步更新相同的格子，轮换执行顺序。React DOM 计到布局读取完成，React + Motmot 计到画布更新回调，纯 Motmot 计到同步绘制返回。Worker 模式包含消息往返。三者都不测量屏幕显示延迟。

在 Motmot 根目录先运行 `npm run setup`，再运行上面的命令。独立基准使用生产构建和无头 Chromium，每种模式单独打开页面，像素比为 1，默认预热 12 次，测量 60 次。每格固定 40 × 32 像素，显示三位数字。20 列 × 12 行和 60 列 × 40 行分别使用 800 × 384 和 2,400 × 1,280 的视口，所有格子同时可见。

`--size` 指定格子总数，`--tiles` 指定每步更新的格子数。固定改动 24 格可以观察规模的影响。分别改 24 格和 240 格，就能比较相同的 10% 更新比例。上面的循环使用 `--compare`，选取前四种模式，轮换顺序，取八轮中位数。去掉这个选项可以测全部八种模式。

### 用官网原样的圆角格子复测

[每步更新 240 格](https://yamiyang.github.io/motmot/react/?compare=1&size=2400&load=240&lang=zh) · [每步更新 2,400 格](https://yamiyang.github.io/motmot/react/?compare=1&size=2400&load=2400&lang=zh)

**首屏与更新分开测。** 在 `examples/react` 运行 `npm run bench:first -- --rounds=24 --out=first.json`，每次用独立浏览器上下文只画一张网格。用 `fcpMs` 比较导航到网格首次内容绘制。`mountMs` 只计应用入口到首次提交。可按下方方法保存旧版，用 `--baseline=../before.js` 加入测试。

同屏页启动 React DOM，同时加载 React + Motmot 适配器。DOM 提交后就可以绘制纯 Motmot，无需等待适配器。两者之间不再另排任务。两次提交共用一次绘制机会，主线程繁忙时也可能一起晚显示。同屏 DOM 使用共享 CSS 定义格子尺寸，独立测试延续历史版本的内联样式。最后运行 React + Motmot。浏览器可能在同一帧显示多张图，比较渲染器自身首屏请看独立测试。面板列出各图的排队等待、首次提交和三图完成后的首帧估计。网页 FCP 可能只代表标题。完成仓库的像素测试环境安装并构建示例后，可用上方 `grid-first.mjs` 命令采集完整网格首次出现的时间。脚本以每张网格的最终截图逐像素匹配浏览器捕获帧。采集可能漏帧或影响性能，也无法测量物理屏幕刷新。

在 `examples/react` 使用上方的 `arena.mjs` 命令。旧版先保存一份受信任的本地脚本，新版构建后再传给 `--baseline`。测试直接使用同屏页的纯 Motmot 组件，每格为 28 × 24 圆角矩形和两位数字。每轮检查组件绘制与直绘次数，计时后比对最终整张 PNG。

### 对比 Canvas 2D 与 WebGL 2

按上方 [复测命令](#compare-canvas-2d-and-webgl-2)在仓库根目录创建临时工作树，先从 `97c3ce8` 保存旧版网格脚本，再用当前版本运行对照。矩形测试使用 `git archive` 导出的同版 `src`。两组命令共用当前终端的 `$benchdir`。macOS 可请求 `--angle=metal`，省略时使用浏览器默认后端。请核对 JSON 的 `graphics.renderer`，SwiftShader 使用 CPU 渲染。

- **网格与首屏。** `--native --baseline=...` 比较旧版默认策略 `prior`、新版自动策略 `auto` 和强制指令合批 `native`，六轮覆盖所有顺序。旧版本身已有图集合批。首屏用 `bench:first` 单独比较三组初始截图、`fcpMs` 和 `mountMs`。首帧可能仍在 Canvas 上完成。
- **动态矩形。** `--rectangles --prior=...` 用两版内核分别编译同一份[绘制代码](rectangles.ts)，比较同样三种策略。同一个绘制函数逐帧改变实色矩形的颜色和整数边界，覆盖留白与局部重叠。默认直接画在外部根画布上，加 `--nested` 则画在私有子组件上。用 `--count=2400` 或 `--count=10000` 控制每帧数量。
- **位图合批。** `--webgl` 比较新版的 `canvas`、`auto` 和强制位图合批 `webgl`。省略 `--baseline` 时，直接比较 `prior` 和 `webgl` 可评估同一内核的图集合成开销。加入旧版快照后，结果也包含版本间的其他改动。
- **适用范围。** 根画布保留 Canvas 2D。自动模式可以合批叶子组件和私有子画布的矩形指令。直接写入外部根画布的矩形仍由 Canvas 立即绘制，便于外部代码在绘制过程中读取。强制 `native` 也会测试这些根画布矩形的指令合批，仅适用于统一通过画笔访问上下文且没有外部裁剪的测试。实色矩形可直接使用位置和颜色，圆角和文字仍可采样共享纹理。
- **启动与回退。** 自动模式从 384 个合格项目起评估合批，间隔不超过 50 ms 的连续前八次符合条件时仍走 Canvas。它限制可变画布上传，跳过已识别的软件渲染器，在 GPU 持续阻塞时可退回 Canvas。强制模式降低门槛，保留安全检查。
- **读数。** 同步提交看 `median` 和 `p95`，帧间隔看 `frameP95`，预热峰值看 `warmMax`。`firstGlStep` 表示首次观察到 GPU 绘制的步数，0 表示挂载。`commands` 统计逻辑绘制指令，`commandDraws` 统计含这些指令的 GPU 提交，`uploads` 统计图集写入次数，`calls` 独立记录浏览器绘制调用。`fallbacks` 表示合批失败，`backoffs` 表示因阻塞退出。更新测试的 JSON 中，`measured` 是去掉预热后的累计值，控制台按每步报告。旧版缺失的统计显示为 `null` 或 `n/a`。
- **应用调试。** 可以从 `motmot` 导入 `configure2DBatching` 选择当前窗口或 Worker 的策略，使用 `get2DBatchStats(canvas)` 读取每个根画布的累计计数。业务代码无需配合基准做修改。

### 复用与计时

有序行列通过一次扫描判断是否相交，其他布局继续检查遮挡。密集直绘中，兼容的私有子层可以共享实色背景、单个标签或两者组成的位图。未创建私有画布的叶子从第一次出现就可复用位图。每次都绘制新标签时，分配成本可能转移到后续更新。连续低命中时暂停查找。组件的状态和事件保持独立。React 适配层按传播到各祖先的贴图总数选择合成方式。可以对照 2,400 格中改 136、137 和 240 格，原先 137 格时的整行回退已经消除。改 240 格时贴图由 2,440 次降到 480 次，全量仍按整行合成。

- `dom` 是 React DOM。`react-root` 直接把 React 组件挂载到 Motmot 画布，与同屏页一致。`cached` 通过 React DOM 应用里的 `<Canvas>` 挂载。`worker` 把后者交给 Worker，回退会使基准失败。`uncached` 关闭其图层缓存。
- [纯 Motmot 网格](../NativeGrid.ts)的 `pure` 默认开启直绘，`pure-composed` 仅关闭直绘，`pure-uncached` 同时关闭缓存与直绘。网格直接使用 `Element` 和 `useElement`。独立构建会检查依赖，确保没有加载 React。三组使用同一份更新逻辑，计时结束后检查 DOM 布局、文字、颜色和 Canvas 全部像素。
- **main ms/update** 是 Chromium 每次更新的平均主线程任务时间。**main JS MiB** 是强制回收后的主线程 JS 堆大小。两者都不含 Worker、原生画布和 GPU 的开销。**p50 / p95** 是动画帧回调间隔，受屏幕刷新率和调度影响。
- **Motmot ms** 是内部渲染时间。纯 Motmot 包含数据比较、状态更新和绘制，React 适配层的计数不含 React 协调和消息传输。**sent** 是发给 Worker 的节点记录数。
- **paints / reused** 统计格子和行，合计 252 或 2,440 层，不含根画布。**drawImage** 在计时结束后单独更新一次，统计主线程贴图次数。改一个格子时，纯 Motmot 直绘一次即完成更新。**direct** 统计直绘的组件数，一次实例化绘制可覆盖多个组件。**reused** 包含本帧跳过、下次读取或合成时才刷新的中间层。关闭直绘要贴回一整行格子和所有行，共 32 或 100 次。React 适配层在主线程可以只贴两次局部矩形。因为合成方式也不同，两组耗时之差不能直接当成 React 自身开销。
