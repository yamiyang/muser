# React rendering benchmark · React 渲染对比

[Open the live comparison](https://yamiyang.github.io/muser/react/?compare=1&lang=en) to change 1, 24 or 240 tiles on two synchronized boards. Its page timers measure request-to-layout and request-to-canvas completion. The benchmark below runs each renderer in isolation and measures main-thread work.

Run `npm run setup` at the Muser root, then `npm run bench --prefix examples/react`. This optional local experiment uses headless Chromium and a production React bundle. It has no pass threshold.

For a longer run, rotate the order of the four modes and report medians across rounds. Set `--tiles=24` or `--tiles=240` to vary how much changes.

```sh
npm run bench --prefix examples/react -- --rounds=5 --warmup=40 --steps=240 --tiles=1
```

For a fifth, cached mode, pass `--baseline=/path/to/older/muser-react/dist/index.mjs` with a compatible local production build of an earlier revision. Both builds use the same React dependency.

Each mode gets a new page at 800 × 384, DPR 1. The same JSX grid has 12 rows of 20 keyed, memoized labels. By default each update changes the background and number of one tile in the same deterministic order. After mounting and 12 warmups, the test measures 60 updates. Final tile backgrounds are checked outside the timed region. A worker fallback fails the run.

- **dom** uses flex rows and spans. **uncached** and **cached** use Muser on the main thread with component caching off and on. **worker** uses cached Muser in a worker.
- **p50 / p95** measure intervals between animation frame callbacks. Each step waits for a DOM commit or a Muser frame, then the next callback. These intervals include scheduling and refresh limits. They cannot tell when pixels reached a display.
- **main ms/update** averages Chromium's main-thread task time over the measured run. **main JS MiB** is the page's JavaScript heap after forced garbage collection. These metrics exclude worker execution and memory, native Canvas buffers and GPU resources.
- **Muser ms** averages the renderer's own timing. It excludes React and message latency. **paints / reused** are average painted and reused Muser nodes including rows. **sent** counts changed host records per worker update, including text nodes.
- **drawImage** counts actual canvas copies during one extra update after timing. In the cached one-tile case, the main-thread renderer can copy just the changed region twice, first into its row and then onto the canvas. Repainting only two layers can still require more copies if siblings overlap, a parent has a backdrop or the worker transfers a full frame.

Repeat on your target hardware. This small, mostly static scene does not predict performance for scrolling, input or full-screen animation.

## 中文

[打开同屏对比](https://yamiyang.github.io/muser/react/?compare=1&lang=zh)，每步同步改动 1、24 或 240 个格子。页面测量从发起更新到 DOM 布局读取完成、画布更新完成的时间。下面的独立基准分别运行每种模式，测量主线程工作时间。

在 Muser 根目录运行 `npm run setup`，再运行 `npm run bench --prefix examples/react`。这是可选的本地实验，使用无头 Chromium 和 React 生产构建，不设性能及格线。

上面的长测命令轮换四种模式的运行顺序，输出多轮中位数。把 `--tiles=1` 改为 `--tiles=24` 或 `--tiles=240` 即可增加每步的更新量。传入兼容的本地旧版构建产物 `--baseline=/path/to/older/muser-react/dist/index.mjs` 可加入第五组，比较新旧版本开启缓存时的表现。

每组使用独立页面，视口 800 × 384，像素比为 1。四组共用 12 行、20 列的 JSX，每个格子有稳定的 key 和相同的 memo 优化。默认每次按固定顺序修改一个格子的背景和数字。挂载后预热 12 次，测量 60 次更新，计时结束后检查格子背景。Worker 回退会使测试失败。

- **dom** 使用 Flex 行和 span。**uncached / cached** 分别关闭和开启主线程 Muser 组件缓存。**worker** 在 Worker 开启缓存。
- **p50 / p95** 是两次动画帧回调的间隔。每次更新等待 DOM 提交或 Muser 完成绘制，再等下一次回调。调度和刷新率会影响结果，这些数据不能反映屏幕实际显示时间。
- **main ms/update** 是每次更新平均占用 Chromium 主线程的任务时间。**main JS MiB** 是强制垃圾回收后的页面 JS 堆大小。两项都不包含 Worker、原生画布和 GPU 的开销。
- **Muser ms** 是渲染器内部平均用时，不含 React 和消息传递。**paints / reused** 是平均重绘和复用的 Muser 节点数，包含行容器。**sent** 是每次发给 Worker 的变更记录数，包含文本节点。
- **drawImage** 在计时结束后额外更新一次，统计实际贴图次数。开启缓存后，主线程可以只把一个格子的像素贴到所在行，再贴到主画布。即使只重绘两层，遇到遮挡、父层底色或 Worker 整帧传输，也可能需要更多贴图。

建议在目标设备上重复运行。这个少量内容变化的场景无法代表滚动、输入或全屏动画。
