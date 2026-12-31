# Forma · React DOM and pure Motmot

[Live comparison](https://yamiyang.github.io/motmot/react/admin/?lang=en) · [中文对比](https://yamiyang.github.io/motmot/react/admin/?lang=zh) · [Harness](admin.mjs) · [Source](../admin/)

Measure the cost of opening a store dashboard and working through the same orders and inventory. Both builds use the same deterministic records, state transitions, panel geometry and visible row window. [React DOM](../admin/dom.tsx) renders HTML and SVG. [Pure Motmot](../admin/motmot.ts) paints to a canvas. [Build checks](../admin/build.mjs) keep the renderers in separate bundles.

## Dashboard results after the grid optimization

A fresh 20-round comparison against [e5b2710](https://github.com/yamiyang/motmot/commit/e5b2710) used the same application source. On Chromium 148, Apple M4 Pro and DPR 1, the equal-weight mean of page medians was 28.549 → 28.439 ms for load CPU, 1.097 → 1.106 ms per mixed action and 0.8565 → 0.8690 ms per row. The application’s compressed script grew from 26,682 to 28,618 bytes. This run shows no clear dashboard speedup. Rows draw distinct text and paths through a raw context. The [arena](README.md) benefits from a different pattern with repeated labels and fills.

相对 e5b2710，本次重新交替测了 20 轮。管理端首屏主线程耗时下降 0.4%，混合操作耗时增加 0.8%，逐行滚动耗时增加 1.5%，没有观察到明确的整体提速。管理端使用原生上下文绘制不同文本和路径，与网格重复绘制同一组外观的场景不同。下表保留上一轮结果，便于区分两个版本的收益。

## Earlier comparison of fb4cba1 and e5b2710

This run compares [fb4cba1](https://github.com/yamiyang/motmot/tree/fb4cba1/examples/react/admin) with [e5b2710](https://github.com/yamiyang/motmot/commit/e5b2710). Both use the **same application source**. The only generated change under `admin/` is the viewer’s measurement data. [Dashboard and Section](../admin/motmot.ts) use ordinary `Element` children. Neither build calls `regions()`. The React DOM bundle is identical (`dom-970bdf4eab.js`). The live React DOM comparison uses a separate set of trials.

| Page | Main thread per row, ms | Main thread per mixed action, ms | First screen main thread, ms | FCP, ms |
| --- | ---: | ---: | ---: | ---: |
| Overview | — | 1.048 → 1.026 | 34.526 → 34.647 | 40 → 40 |
| Orders | 1.018 → 0.860 | 1.256 → 1.284 | 32.231 → 34.005 | 36 → 40 |
| Inventory | 1.000 → 0.859 | 1.294 → 1.301 | 27.652 → 27.706 | 32 → 32 |

The table reports medians over 20 paired rounds in Chromium 148 on an Apple M4 Pro at 1440 × 900 and DPR 1. With equal weight for each page median, scrolling took **14.8% less main-thread time per row** (1.0090 → 0.8595 ms). The new build was faster in 27 of 40 pairs. The 95% paired bootstrap interval for the reduction was 3.5% to 22.7% (5,000 resamples of whole rounds). This is a measurement on one machine. It falls just short of the 15% target.

Mixed actions took 0.4% more main-thread time and initial load took 2.1% more. Neither shows a clear improvement. The gzipped Motmot application grew from 23,430 to 26,682 bytes. At DPR 2, a separate 12-round scroll run measured 1.391 → 1.297 ms for orders and 1.408 → 1.359 ms for inventory. The reduction was 5.1% across pages, with 20 of 24 pairs faster.

上表使用 [fb4cba1](https://github.com/yamiyang/motmot/commit/fb4cba1) 原有管理端业务代码，仅替换内核。React DOM 脚本逐字节一致，官网的 React DOM 对照数据另行测量。在 Apple M4 Pro、Chromium 148、1440 × 900、DPR 1 下交替测试 20 轮，每页取中位数后等权平均。逐行滚动每步的主线程耗时从 1.0090 降至 0.8595 ms，下降 **14.8%**，略低于 15% 的目标。40 对中有 27 对新版更快。以整轮为单位配对重采样 5,000 次，降幅的 95% 区间为 3.5% 到 22.7%。

常用操作和首屏的主线程耗时分别增加 0.4% 和 2.1%，未观察到明确提速。Motmot 应用脚本经 gzip 压缩后增加 3,252 字节。DPR 2 单独测了 12 轮，逐行滚动平均耗时下降 5.1%，24 对中有 20 对新版更快。以上结果只反映本机的主线程开销。

### Verify that the change is in the core

The production scripts for the earlier e5b2710 run are `motmot-a5c42bb384.js` and `motmot-c9876603f7.js`. Building the original app twice, replacing only `src/` on the second build, reproduces those scripts. The following check should print no changes when run at the measured commit.

```sh
git diff --exit-code fb4cba1 HEAD -- examples/react/admin ':!examples/react/admin/results.json'
```

Across 102 dashboard states in Chinese and English at DPR 1 and 2, the new and old Motmot screenshots matched pixel for pixel. The separate React DOM comparison showed minor rendering differences. The fraction of pixels with an RGB channel difference above 16 never exceeded 0.021% per screenshot.

从 `fb4cba1` 取出管理端和编译配置，仅替换内核 `src/` 后构建，即可得到本次受测脚本。上面的命令排除了官网展示的自动生成数据。新旧 Motmot 的 102 组画面逐像素一致。与 React DOM 的对照存在少量差异，单帧中任一 RGB 通道差值大于 16 的像素占比最高约为 0.021%。

## Run from the Motmot root

Use Node 22.12+ and npm 10. Run `npm run setup` once after cloning. Close other benchmarks before measuring.

```sh
npm run build --prefix examples/react
npm run bench:admin --prefix examples/react -- --rounds=20 --steps=6 --out=dist/main.json
npm run bench:admin --prefix examples/react -- --scroll --rounds=20 --warmup=12 --steps=80 --out=dist/scroll.json
```

Paths are relative to `examples/react`. Save the JSON outside `dist` before rebuilding. Use `--page=orders` for one page or `--dist=../previous-build` for a saved build containing the `admin` directory. A smoke test uses `--rounds=1 --steps=1`. Avoid drawing performance conclusions from a smoke test.

To measure a Motmot change, save the previous `dist` directory as `examples/previous-build` before rebuilding. Add `--baseline=../previous-build` to either benchmark command. To reproduce the larger backing store, also use `--dpr=2` and change the scroll run to 12 rounds. The harness alternates the saved Motmot build (`baseline`) and the current Motmot build (`motmot`) in the same browser, with fresh contexts and the same business checks. Pair trials by `page` and `round`. Keep these results separate from the React DOM comparison used by `admin-report.mjs`.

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
- Motmot uses the same keyed panel tree as the baseline. The [core](../../../src/render/view.ts) compares child identity, bitmap revision and geometry. It skips unchanged placements. If consecutive rows move by a common vertical offset, a [single copy](../../../src/render/moves.ts) can move them together. On surfaces above 2,097,152 physical pixels, it uses the existing child bitmaps directly to avoid a large canvas snapshot. Browsers supply the same invisible keyboard and IME bridge to both front ends.
- `--scroll` advances through records without wraparound. The commands above give each renderer 12 untimed rows and 80 distinct measured rows per run. Run `npm test --prefix examples/react` to check real input, row reuse, screenshots, the paired viewer and the measurement harness.

Both layouts target desktop use at 1,180 × 768 or larger. The paired viewer scales two live instances and links their actions. Its optional four-round reload uses normal browser caches and a frame-task proxy. It cannot reproduce standalone FCP or CPU timing. The built-in charts record a specific local Chromium run. To update that snapshot after measuring a new production build, run `node bench/admin-report.mjs dist/main.json dist/scroll.json` from `examples/react` and then rebuild. Preserve the raw measurements first.

### What the core does automatically

A parent can retain a single layer of up to 256 disjoint, in-bounds child placements on device-pixel boundaries. Motmot checks for opaque child surfaces, matching pixel ratios and enabled caching and direct drawing. The defaults already enable both. A raw context read or incompatible placement flushes queued draws in order. Rotation, overlap, effects, slots and layout changes can require normal composition. Keep Motmot in control of the canvas between frames. If another renderer writes through a saved canvas reference, use `direct: false` to disable automatic reuse on that parent.

For this dashboard, one row of scrolling at DPR 1 changes root `drawImage` calls from 17 to 4. One copy moves the retained rows and three draws update the remaining content. At DPR 2 the count goes from 17 to 13. Both avoid the full clear. The [browser test](../tests/admin-input.mjs) checks the DPR 1 copy geometry and verifies that only the incoming record’s label gets painted. Call counts describe the work submitted to the canvas. The benchmark above measures the time it takes on the main thread.

### Optional region painter for flat drawings

A leaf without child placements can return [regions()](../../../src/render/regions.ts) as its only painter. Use this when the data already consists of immutable rectangles. The benchmark above uses ordinary components.

```ts
import { Element, regions, type Region } from 'motmot/core';

type Row = Region & { label: string };

class List extends Element<{ rows: Row[] }> {
  render() {
    return regions(
      () => this.props.rows,
      (ctx, row) => {
        ctx.fillStyle = '#182438';
        ctx.fillText(row.label, 12, 20);
      },
      row => row.label
    );
  }
}
```

Each row has `x`, `y`, `w`, `h` and an optional background `fill`. Motmot clips the callback to local CSS pixels and applies DPR. Pass immutable arrays and keep the canvas exclusive to this painter. The callback can be skipped, so use it only for drawing. Read reactive values in the first or third function. The third function supplies a content token, defaulting to object identity. Equal tokens, dimensions and fill must mean equal local pictures. Include all changes such as selection and text style in the token. Keep child placements and slots in ordinary painters.

A layout is eligible for incremental drawing when its regions are disjoint, within the surface and aligned to device pixels. The overlap check is capped at 256 visible regions. Other layouts, resize, failed paints and `cache: false` use full drawing. An opaque, equal-height band moving over 1,048,576 device pixels can use a circular canvas with up to 4,194,304 pixels (16 MiB in RGBA8). The painter draws incoming rows into retired slots. One or two copies put the visible range back in order. One appended overlay may save up to 2,097,152 pixels on a matching canvas, about 8 MiB in RGBA8. If the backup is unavailable, the next update repaints the surface. Existing painters keep their normal behavior.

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

在仓库根目录执行上面的命令。两套生产构建使用相同的数据、业务操作、布局和可见行范围。每轮分别打开运营概览、订单和库存，轮换页面顺序，同一页面的两种渲染方式交替先跑。建议用偶数轮。每次都在新的浏览器上下文中打开独立页面，浏览器进程共用。测试环境为无头 Chromium，视口 1440 × 900，DPR 默认为 1。页面从本机服务读取预先 gzip 压缩的 HTML 和 JS，每次使用空 HTTP 缓存，不含浏览器启动、外网及后端延迟。

对比新旧 Motmot 时，先把旧版 `dist` 目录另存为 `examples/previous-build`，再构建新版。在任一基准命令后加上 `--baseline=../previous-build`，旧版（`baseline`）和新版（`motmot`）会在同一浏览器中轮流先跑，仍使用独立上下文并核对业务状态。按 `page` 和 `round` 配对分析，单独保存结果。高分屏补测在滚动命令中另加 `--dpr=2` 并改为 12 轮。`admin-report.mjs` 只用于 React DOM 与 Motmot 的对比。

默认预热一个完整操作循环，再测量 `--steps` 个循环。概览在 7 天和 30 天之间切换，打开并关闭首笔订单。订单页筛出待发货订单，按金额排序，滚动八行，打开并关闭明细，滚回原位，反转排序，再清除筛选。库存页改用低库存和库存量排序。基准逐步调用业务动作，等待提交和一次浏览器渲染机会。预热前、首个预热循环每一步和测量结束后都比对业务状态。截图、点击和触控另行验证。

- `first.fcpMs` 是浏览器报告的首次内容绘制。以导航为起点，`entryMs` 记录进入业务代码的时刻，`commitMs` 记录首次提交时刻，`startupMs` 为两者之差。
- `first.frameMs` 在 FCP 和首次提交后的帧任务之间取较晚时刻，估算首屏就绪时间。每次提交后通过 `requestAnimationFrame` 投递 `MessageChannel` 任务，让浏览器有机会执行样式计算、布局和绘制。这个值受刷新节奏影响，不能等同于显示器实际出图时间。
- `first.taskMs` 是加载到首屏观测结束的主线程任务时间。`updates.taskMs` 是测量循环中单次操作的平均主线程任务时间。计入浏览器主线程渲染和基准自身的少量工作，未计入 GPU 等线程。脚本、编译、布局和样式分项可能重叠。
- `samples` 记录各业务动作从调用到提交及帧任务的耗时，未计入设备输入等待和命中检测。`first.jsBytes` 与 `first.gzipJSBytes` 分别是脚本原始字节数与压缩传输字节数。
- `trials` 保留原始轮次，`summary` 按页面和渲染方式汇总。首屏和主线程均值按轮次统计，交互按动作 ID 合并，排序按钮的两个方向计入同一动作。每项包含样本数、中位数和 P95。少于 20 个样本时 P95 等于最大值。

### 两端的优化与复测

- 两端共用模拟数据和布局坐标。独立页面面向桌面，最小工作区 1,180 × 768。站内对比页把两套真实应用缩放到同一视口并联动操作。两边都使用隐藏的键盘与输入法桥接，模拟发货和入库只影响当前会话。
- 两端都按需加载订单数据，按枚举条件缓存筛选、排序结果，写入后失效。React DOM 复用未变化的 JSX、样式和现有行元素，文字使用 HTML，图标和图表使用 SVG。纯 Motmot 使用普通的 `Element` 组件树。内核比较子组件实例、位图版本、位置和尺寸，跳过不变的组件。连续行整体移动时，内核可以一次复制整段。画布超过 2,097,152 个物理像素时直接用子组件已有的位图，避免大画布快照。
- 逐行滚动时，根画布每步贴图次数在 DPR 1 下从 17 减为 4，在 DPR 2 下从 17 减为 13。两种情况下都省去一次整屏清空。调用次数与主线程耗时分别测量。
- 第二条基准命令逐行滚动，预热 12 行，再测 80 条不同的新记录。两种模式都只保留可视行。运行 `npm test --prefix examples/react` 可核验实际点击、输入、行复用、截图、联动和测量流程。
- 页面内的本机复测交替重载四轮，使用浏览器现有缓存，显示提交后帧任务的时间。独立图表使用上面两条命令测得的特定环境数据。要更新图表，先保留两份原始 JSON，再在 `examples/react` 下运行 `node bench/admin-report.mjs dist/main.json dist/scroll.json` 并重新构建。

### 普通组件如何受益

沿用 `useElement` 和 `paste` 即可。保留稳定的组件标识，按业务需要更新数据。默认打开的缓存和直接绘制允许内核复用已绘制的内容。适用范围为单层父组件中最多 256 个不透明、无重叠、未越界、像素比相同且对齐物理像素的子组件。布局变化、透明、旋转、插槽和额外绘制等情况会按需回退。绘制中读取原生上下文前，内核会先提交之前的贴图。请让 Motmot 独占画布。若其他绘制器持有画布引用并在帧间写入，可以在父组件上设置 `direct: false` 关闭自动复用。

### 可选的区域绘制

上面的 `List` 示例适用于没有子组件的平面列表。把 `regions()` 作为这个组件唯一的绘制器。每次更新传入新的数组，区域包含 `x、y、w、h` 和可选的背景色 `fill`。回调在局部逻辑坐标中绘制，框架处理裁剪和像素比，请让该绘制器独占画布。需要插槽和子组件事件的场景继续使用普通组件树。

在第一个或第三个函数里读取响应式数据。第三个函数返回内容标识，省略时使用对象引用。内容标识、尺寸和背景色相同，意味着该区域的像素可以复用。内容标识应包含文字、选中态和样式等全部绘制依赖。绘制回调可能被跳过，请勿在其中更新状态。

同一布局的可见区域不超过 256 个，互不重叠、没有越界且对齐物理像素时，可以复用画面。布局不符合条件、尺寸变化、绘制异常后重试或关闭缓存时完整重画。当移动区域大于 1,048,576 个物理像素且满足不透明等高行条件时，可以额外使用上限为 4,194,304 像素的循环缓存，RGBA8 约为 16 MiB。新行覆盖已滚出的行，一到两次贴图恢复显示顺序。单个新增浮层最多备份 2,097,152 个像素，RGBA8 约为 8 MiB。无法备份时下次更新会重新绘制。
