# Forma · React DOM and pure Muser

[Live comparison](https://yamiyang.github.io/muser/react/admin/?lang=en) · [中文对比](https://yamiyang.github.io/muser/react/admin/?lang=zh) · [Harness](admin.mjs) · [Source](../admin/)

Measure the cost of opening a store dashboard and working through the same orders and inventory. Both builds use the same deterministic records, state transitions, panel geometry and visible row window. [React DOM](../admin/dom.tsx) renders HTML and SVG. [Pure Muser](../admin/muser.ts) paints to a canvas. [Build checks](../admin/build.mjs) keep the renderers in separate bundles.

## Muser before and after region reuse

This paired run compares [the previous Muser build](https://github.com/yamiyang/muser/tree/fb4cba1/examples/react/admin) with the same application using [regions](../admin/muser.ts). It ran on an Apple M4 Pro in Chromium 148 at 1440 × 900 and DPR 1. The current React DOM charts use a separate run. The React DOM bundle remained byte-identical (`dom-970bdf4eab.js`).

| Page | Main thread per row, ms | Main thread per action, ms | First screen main thread, ms | FCP, ms |
| --- | ---: | ---: | ---: | ---: |
| Overview | — | 0.865 → 0.554 | 28.748 → 23.755 | 32 → 32 |
| Orders | 1.211 → 0.621 | 1.326 → 0.934 | 28.096 → 22.990 | 32 → 32 |
| Inventory | 1.207 → 0.634 | 1.375 → 0.914 | 24.188 → 18.946 | 28 → 28 |

Each number is a median over 20 rounds. Taking an equal-weight average of page medians before computing the reduction gives **48.1% less main-thread time per row**, 32.6% less per mixed action and 18.9% less during initial load. All 40 paired scroll trials favored the new build. The median FCP stayed the same on each page. The Muser bundle grew from 23,430 to 24,469 bytes after gzip. These numbers describe this opt-in renderer on this machine. Ordinary component trees do not switch to it automatically.

上表为新旧 Muser 交替复测。每页取 20 轮中位数，各页等权平均后计算降幅。滚动、常用操作和首屏的主线程耗时分别下降 48.1%、32.6% 和 18.9%。首次内容绘制中位数未变。压缩后脚本增加了 1,039 字节。结果适用于本次接入区域绘制的管理端，普通组件树仍使用原有绘制路径。官网与 React DOM 的对照单独测量。

## Run from the Muser root

Use Node 22.12+ and npm 10. Run `npm run setup` once after cloning. Close other benchmarks before measuring.

```sh
npm run build --prefix examples/react
npm run bench:admin --prefix examples/react -- --rounds=20 --steps=6 --out=dist/main.json
npm run bench:admin --prefix examples/react -- --scroll --rounds=20 --warmup=12 --steps=80 --out=dist/scroll.json
```

Paths are relative to `examples/react`. Save the JSON outside `dist` before rebuilding. Use `--page=orders` for one page or `--dist=../previous-build` for a saved build containing the `admin` directory. A smoke test uses `--rounds=1 --steps=1`. Avoid drawing performance conclusions from a smoke test.

To measure a Muser change, save the previous `dist` directory as `examples/previous-build` before rebuilding. Add `--baseline=../previous-build` to either benchmark command. The harness alternates the saved Muser build (`baseline`) and the current Muser build (`muser`) in the same browser, with fresh contexts and the same business checks. Pair trials by `page` and `round`. Keep these results separate from the React DOM comparison used by `admin-report.mjs`.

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
- Muser uses one native `Element` with the [regions painter](../../../src/render/regions.ts). It draws panels directly into the canvas. A single self-copy moves consecutive matching rows before the newly exposed rows are painted. A drawer can retain its covered area until dismissal. The scrollbar occupies a separate strip. Browsers supply the same invisible keyboard and IME bridge to both front ends.
- `--scroll` advances through records without wraparound. The commands above give each renderer 12 untimed rows and 80 distinct measured rows per run. Run `npm test --prefix examples/react` to check real input, row reuse, screenshots, the paired viewer and the measurement harness.

Both layouts target desktop use at 1,180 × 768 or larger. The paired viewer scales two live instances and links their actions. Its optional four-round reload uses normal browser caches and a frame-task proxy. It cannot reproduce standalone FCP or CPU timing. The built-in charts record a specific local Chromium run. To update that snapshot after measuring a new production build, run `node bench/admin-report.mjs dist/main.json dist/scroll.json` from `examples/react` and then rebuild. Preserve the raw measurements first.

### Using the region painter

Return `regions()` as the only painter of a flat leaf element. The element can be a child of an ordinary component. [The dashboard](../admin/muser.ts) uses the same API as this small example.

```ts
import { Element, regions, type Region } from 'muser';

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

Each row has `x`, `y`, `w`, `h` and an optional background `fill`. Muser clips the callback to local CSS pixels and applies DPR. Pass immutable arrays and keep the canvas exclusive to this painter. The callback can be skipped, so use it only for drawing. Read reactive values in the first or third function. The third function supplies a content token, defaulting to object identity. Equal tokens, dimensions and fill must mean equal local pictures. Include all changes such as selection and text style in the token. Keep child placements and slots in ordinary painters.

A layout is eligible for incremental drawing when its regions are disjoint, within the surface and aligned to device pixels. The overlap check is capped at 256 visible regions. Other layouts, resize, failed paints and `cache: false` use full drawing. One appended overlay may save up to 2,097,152 pixels on a matching canvas, about 8 MiB in RGBA8. If the backup is unavailable, the next update repaints the surface. Existing painters keep their normal behavior.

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

对比新旧 Muser 时，先把旧版 `dist` 目录另存为 `examples/previous-build`，再构建新版。在任一基准命令后加上 `--baseline=../previous-build`，旧版（`baseline`）和新版（`muser`）会在同一浏览器中轮流先跑，仍使用独立上下文并核对业务状态。按 `page` 和 `round` 配对分析，单独保存结果。`admin-report.mjs` 只用于 React DOM 与 Muser 的对比。

默认预热一个完整操作循环，再测量 `--steps` 个循环。概览在 7 天和 30 天之间切换，打开并关闭首笔订单。订单页筛出待发货订单，按金额排序，滚动八行，打开并关闭明细，滚回原位，反转排序，再清除筛选。库存页改用低库存和库存量排序。基准逐步调用业务动作，等待提交和一次浏览器渲染机会。预热前、首个预热循环每一步和测量结束后都比对业务状态。截图、点击和触控另行验证。

- `first.fcpMs` 是浏览器报告的首次内容绘制。以导航为起点，`entryMs` 记录进入业务代码的时刻，`commitMs` 记录首次提交时刻，`startupMs` 为两者之差。
- `first.frameMs` 在 FCP 和首次提交后的帧任务之间取较晚时刻，估算首屏就绪时间。每次提交后通过 `requestAnimationFrame` 投递 `MessageChannel` 任务，让浏览器有机会执行样式计算、布局和绘制。这个值受刷新节奏影响，不能等同于显示器实际出图时间。
- `first.taskMs` 是加载到首屏观测结束的主线程任务时间。`updates.taskMs` 是测量循环中单次操作的平均主线程任务时间。计入浏览器主线程渲染和基准自身的少量工作，未计入 GPU 等线程。脚本、编译、布局和样式分项可能重叠。
- `samples` 记录各业务动作从调用到提交及帧任务的耗时，未计入设备输入等待和命中检测。`first.jsBytes` 与 `first.gzipJSBytes` 分别是脚本原始字节数与压缩传输字节数。
- `trials` 保留原始轮次，`summary` 按页面和渲染方式汇总。首屏和主线程均值按轮次统计，交互按动作 ID 合并，排序按钮的两个方向计入同一动作。每项包含样本数、中位数和 P95。少于 20 个样本时 P95 等于最大值。

### 两端的优化与复测

- 两端共用模拟数据和布局坐标。独立页面面向桌面，最小工作区 1,180 × 768。站内对比页把两套真实应用缩放到同一视口并联动操作。两边都使用隐藏的键盘与输入法桥接，模拟发货和入库只影响当前会话。
- 两端都按需加载订单数据，按枚举条件缓存筛选、排序结果，写入后失效。React DOM 复用未变化的 JSX、样式和现有行元素，文字使用 HTML，图标和图表使用 SVG。纯 Muser 在同一个根画布上使用 [regions 区域绘制](../../../src/render/regions.ts)。滚动时用一次画布内复制移动连续的不变行，重绘新行及有变化的区域。详情抽屉可以备份和还原遮住的部分。
- 第二条基准命令逐行滚动，预热 12 行，再测 80 条不同的新记录。两种模式都只保留可视行。运行 `npm test --prefix examples/react` 可核验实际点击、输入、行复用、截图、联动和测量流程。
- 页面内的本机复测交替重载四轮，使用浏览器现有缓存，显示提交后帧任务的时间。独立图表使用上面两条命令测得的特定环境数据。要更新图表，先保留两份原始 JSON，再在 `examples/react` 下运行 `node bench/admin-report.mjs dist/main.json dist/scroll.json` 并重新构建。

### 在项目里接入

上面的 `List` 示例适用于没有子组件的平面列表。把 `regions()` 作为这个组件唯一的绘制器。每次更新传入新的数组，区域包含 `x、y、w、h` 和可选的背景色 `fill`。回调在局部逻辑坐标中绘制，框架处理裁剪和像素比，请让该绘制器独占画布。需要插槽和子组件事件的场景继续使用普通组件树。

在第一个或第三个函数里读取响应式数据。第三个函数返回内容标识，省略时使用对象引用。内容标识、尺寸和背景色相同，意味着该区域的像素可以复用。内容标识应包含文字、选中态和样式等全部绘制依赖。绘制回调可能被跳过，请勿在其中更新状态。

同一布局的可见区域不超过 256 个，互不重叠、没有越界且对齐物理像素时，可以复用画面。布局不符合条件、尺寸变化、绘制异常后重试或关闭缓存时完整重画。单个新增浮层最多备份 2,097,152 个像素，RGBA8 约为 8 MiB。无法备份时下次更新会重新绘制。
