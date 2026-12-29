# React rendering benchmark · React 渲染对比

Run `npm run setup` at the Muser root, then `npm run bench --prefix examples/react`. This optional local experiment uses headless Chromium and a production React bundle. It has no pass threshold.

Each mode gets a new page at 800 × 384, DPR 1. The same JSX grid has 12 rows of 20 keyed, memoized labels. Each update changes the background and number of one tile in the same deterministic order. After mounting and 12 warmups, the test measures 60 updates. Final tile backgrounds are checked outside the timed region. A worker fallback fails the run.

- **dom** uses flex rows and spans. **uncached** and **cached** use Muser on the main thread with component caching off and on. **worker** uses cached Muser in a worker.
- **p50 / p95** measure intervals between animation frame callbacks. Each step waits for a DOM commit or a Muser frame, then the next callback. These intervals include scheduling and refresh limits. They cannot tell when pixels reached a display.
- **main ms/update** averages Chromium's main-thread task time over the measured run. **main JS MiB** is the page's JavaScript heap after forced garbage collection. These metrics exclude worker execution and memory, native Canvas buffers and GPU resources.
- **Muser ms** averages the renderer's own timing. It excludes React and message latency. **paints / reused** are average painted and reused Muser nodes including rows. **sent** counts changed host records per worker update, including text nodes.

Repeat on your target hardware. This small, mostly static scene does not predict performance for scrolling, input or full-screen animation.

## 中文

在 Muser 根目录运行 `npm run setup`，再运行 `npm run bench --prefix examples/react`。这是可选的本地实验，使用无头 Chromium 和 React 生产构建，不设性能及格线。

每组使用独立页面，视口 800 × 384，像素比为 1。四组共用 12 行、20 列的 JSX，每个格子有稳定的 key 和相同的 memo 优化。每次按固定顺序修改一个格子的背景和数字。挂载后预热 12 次，测量 60 次更新，计时结束后检查格子背景。Worker 回退会使测试失败。

- **dom** 使用 Flex 行和 span。**uncached / cached** 分别关闭和开启主线程 Muser 组件缓存。**worker** 在 Worker 开启缓存。
- **p50 / p95** 是两次动画帧回调的间隔。每次更新等待 DOM 提交或 Muser 完成绘制，再等下一次回调。调度和刷新率会影响结果，这些数据不能反映屏幕实际显示时间。
- **main ms/update** 是每次更新平均占用 Chromium 主线程的任务时间。**main JS MiB** 是强制垃圾回收后的页面 JS 堆大小。两项都不包含 Worker、原生画布和 GPU 的开销。
- **Muser ms** 是渲染器内部平均用时，不含 React 和消息传递。**paints / reused** 是平均重绘和复用的 Muser 节点数，包含行容器。**sent** 是每次发给 Worker 的变更记录数，包含文本节点。

建议在目标设备上重复运行。这个少量内容变化的场景无法代表滚动、输入或全屏动画。
