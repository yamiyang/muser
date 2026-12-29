# Forma · React DOM and pure Muser

[Live comparison](https://yamiyang.github.io/muser/react/admin/?lang=en) · [中文对比](https://yamiyang.github.io/muser/react/admin/?lang=zh) · [Harness](admin.mjs) · [Source](../admin/)

Measure the cost of opening a store dashboard and working through the same orders and inventory. Both builds use the same deterministic records, state transitions, panel geometry and visible row window. [React DOM](../admin/dom.tsx) renders HTML and SVG. [Pure Muser](../admin/muser.ts) paints to a canvas. [Build checks](../admin/build.mjs) keep the renderers in separate bundles.

## Run from the Muser root

Use Node 22.12+ and npm 10. Run `npm run setup` once after cloning. Close other benchmarks before measuring.

```sh
npm run build --prefix examples/react
npm run bench:admin --prefix examples/react -- --rounds=12 --steps=6 --out=dist/main.json
npm run bench:admin --prefix examples/react -- --scroll --rounds=12 --warmup=12 --steps=80 --out=dist/scroll.json
```

Paths are relative to `examples/react`. Save the JSON outside `dist` before rebuilding. Use `--page=orders` for one page or `--dist=../previous-build` for a saved build containing the `admin` directory. A smoke test uses `--rounds=1 --steps=1`. Avoid drawing performance conclusions from a smoke test.

| Page | One cycle |
| --- | --- |
| `overview` | Switch to seven days, return to 30 days, open the first order, close details. |
| `orders` | Filter pending orders, sort by amount, scroll eight rows, open and close details, scroll back, reverse the sort, clear the filter. |
| `inventory` | Filter low stock and sort by quantity, then follow the same sequence as orders. |

Each round opens both versions of each page in fresh browser contexts, one at a time. Page order rotates. The renderer that runs first alternates on each page. Choose an even round count for balance. A loopback server precompresses production HTML and JS with gzip at level 6. Headless Chromium uses a 1440 × 900 viewport at DPR 1, a cold HTTP cache per page and one shared browser process. This measures a local page load. Network distance, browser startup and backend latency are outside the scenario.

Each page runs one unmeasured cycle by default (`--warmup`), then `--steps` measured cycles. The harness dispatches the same application actions, waits for one commit and a rendering opportunity per action and checks matching business snapshots before warmup, after each action of its first cycle and after measurement. A missing commit, failed resource, page exception or state mismatch fails the run. Screenshot comparisons and actual pointer tests run separately.

### What is optimized

- Both apps share an in-memory store, text and box positions, vector paths and a viewport-sized pool of rows. Both generate identical fixtures locally. Inventory loads the order ledger only on demand. Filters and sort orders cache references, and a shipment or receipt invalidates affected data.
- React DOM uses a production root, ordinary HTML text and boxes, and SVG for charts and icons. Unchanged React elements and style objects survive each update. A row moving through the window keeps its existing labels.
- Muser retains native `Element` surfaces, reuses row pixels on scroll and sends eligible changes directly to the root. The scrollbar occupies a separate strip. Browsers supply the same invisible keyboard and IME bridge to both front ends.
- `--scroll` advances through records without wraparound. The commands above give each renderer 12 untimed rows and 80 distinct measured rows per run. Run `npm test --prefix examples/react` to check real input, row reuse, screenshots, the paired viewer and the measurement harness.

Both layouts target desktop use at 1,180 × 768 or larger. The paired viewer scales two live instances and links their actions. Its optional four-round reload uses normal browser caches and a frame-task proxy. It cannot reproduce standalone FCP or CPU timing. The built-in charts record a specific local Chromium run. To update that snapshot after measuring a new production build, run `node bench/admin-report.mjs dist/main.json dist/scroll.json` from `examples/react` and then rebuild. Preserve the raw measurements first.

## Read the JSON

| Field | Interpretation |
| --- | --- |
| `first.fcpMs` | Browser-reported First Contentful Paint since navigation. Chromium can quantize this time. |
| `first.entryMs`, `first.commitMs` | Navigation to the application entry mark and to the first complete application commit, respectively. |
| `first.startupMs` | Entry to commit, covering shared application work and rendering through submission. The DOM may still need layout and paint. |
| `first.frameMs` | Later of FCP and the first post-commit frame task. This approximates first-screen readiness. |
| `first.taskMs`, `updates.taskMs` | CDP main-thread task duration during load through the first-frame observation and during measured updates, divided by action count for updates. Includes test bookkeeping and browser rendering tasks. |
| `samples[].commitMs`, `samples[].frameMs` | Action dispatch to commit and to the post-commit frame task. Both include renderer scheduling. |
| `first.jsBytes`, `first.gzipJSBytes`, `first.encodedBytes` | Uncompressed JS, gzip JS and all encoded response bodies from navigation and resource timing. |

After each commit, a `requestAnimationFrame` callback posts a `MessageChannel` task. The browser can perform style, layout and paint before the task. This proxy cannot identify physical presentation or GPU completion. The scripted sequence excludes device input delay and hit testing. CPU measurements exclude work off the page's main thread. Script, compile, style and layout breakdowns can overlap. Do not sum them.

`meta` records the environment. `trials` retains every run, resource and action sample. For each page and renderer, `summary.first` and `summary.updates` aggregate across runs. `summary.actions` pools samples by action ID, including both sort directions. Each metric reports sample count, median and nearest-rank P95. With fewer than 20 samples P95 is the maximum. Repeat close comparisons in a quiet environment.

## 中文说明

在仓库根目录执行上面的命令。两套生产构建使用相同的数据、业务操作、布局和可见行范围。每轮分别打开运营概览、订单和库存，轮换页面顺序，同一页面的两种渲染方式交替先跑。建议用偶数轮。每次都在新的浏览器上下文中打开独立页面，浏览器进程共用。测试环境为无头 Chromium，视口 1440 × 900，DPR 为 1。页面从本机服务读取预先 gzip 压缩的 HTML 和 JS，每次使用空 HTTP 缓存，不含浏览器启动、外网及后端延迟。

默认预热一个完整操作循环，再测量 `--steps` 个循环。概览在 7 天和 30 天之间切换，打开并关闭首笔订单。订单页筛出待发货订单，按金额排序，滚动八行，打开并关闭明细，滚回原位，反转排序，再清除筛选。库存页改用低库存和库存量排序。基准逐步调用业务动作，等待提交和一次浏览器渲染机会。预热前、首个预热循环每一步和测量结束后都比对业务状态。截图、点击和触控另行验证。

- `first.fcpMs` 是浏览器报告的首次内容绘制。以导航为起点，`entryMs` 记录进入业务代码的时刻，`commitMs` 记录首次提交时刻，`startupMs` 为两者之差。
- `first.frameMs` 在 FCP 和首次提交后的帧任务之间取较晚时刻，估算首屏就绪时间。每次提交后通过 `requestAnimationFrame` 投递 `MessageChannel` 任务，让浏览器有机会执行样式计算、布局和绘制。这个值受刷新节奏影响，不能等同于显示器实际出图时间。
- `first.taskMs` 是加载到首屏观测结束的主线程任务时间。`updates.taskMs` 是测量循环中单次操作的平均主线程任务时间。计入浏览器主线程渲染和基准自身的少量工作，未计入 GPU 等线程。脚本、编译、布局和样式分项可能重叠。
- `samples` 记录各业务动作从调用到提交及帧任务的耗时，未计入设备输入等待和命中检测。`first.jsBytes` 与 `first.gzipJSBytes` 分别是脚本原始字节数与压缩传输字节数。
- `trials` 保留原始轮次，`summary` 按页面和渲染方式汇总。首屏和主线程均值按轮次统计，交互按动作 ID 合并，排序按钮的两个方向计入同一动作。每项包含样本数、中位数和 P95。少于 20 个样本时 P95 等于最大值。

### 两端的优化与复测

- 两端共用模拟数据和布局坐标。独立页面面向桌面，最小工作区 1,180 × 768。站内对比页把两套真实应用缩放到同一视口并联动操作。两边都使用隐藏的键盘与输入法桥接，模拟发货和入库只影响当前会话。
- 两端都按需加载订单数据，按枚举条件缓存筛选、排序结果，写入后失效。React DOM 复用未变化的 JSX、样式和现有行元素，文字使用 HTML，图标和图表使用 SVG。纯 Muser 复用子图层，未被遮挡时直接写入根画布，滚动条与行分开绘制。
- 第二条基准命令逐行滚动，预热 12 行，再测 80 条不同的新记录。两种模式都只保留可视行。运行 `npm test --prefix examples/react` 可核验实际点击、输入、行复用、截图、联动和测量流程。
- 页面内的本机复测交替重载四轮，使用浏览器现有缓存，显示提交后帧任务的时间。独立图表使用上面两条命令测得的特定环境数据。要更新图表，先保留两份原始 JSON，再在 `examples/react` 下运行 `node bench/admin-report.mjs dist/main.json dist/scroll.json` 并重新构建。
