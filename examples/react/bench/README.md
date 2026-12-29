# React DOM · React + Muser · Pure Muser

[Live comparison](https://yamiyang.github.io/muser/react/?compare=1&lang=en) · [中文在线对比](https://yamiyang.github.io/muser/react/?compare=1&lang=zh)

The live page sends the same 240 values to three grids, rotating the first renderer every step. The timers stop after a DOM layout read, the Muser frame callback or the synchronous native render. The worker option includes the round trip. None measures when a pixel reaches the screen.

## Reproduce locally

From the Muser checkout, run `npm run setup` once. The independent benchmark uses production bundles and headless Chromium. Each mode starts on a fresh page at 800 × 384 and DPR 1. The default run warms up for 12 updates and measures 60. For a balanced run, rotate through all eight starting positions and report the median across rounds.

```sh
npm run bench --prefix examples/react
for n in 1 24 240; do
  npm run bench --prefix examples/react -- --tiles="$n" --rounds=8 --warmup=20 --steps=80
done
```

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

### Reading the results

- [The shared trial](trial.mjs) updates the same cells in the same order. Each cell changes its label and background. DOM geometry, text and colors or all Canvas pixels are checked outside the timed interval. A dependency check rejects React imports in the standalone native build.
- **main ms/update** is Chromium main-thread task duration divided by measured updates. **main JS MiB** is the JS heap after forced collection. These exclude worker work and memory, native buffers and GPU resources. **p50 / p95** describe animation frame intervals, including refresh limits.
- **Muser ms** measures the renderer internally. The native timer includes change detection, state updates and drawing. React renderer timing excludes reconciliation and message latency. **sent** counts host records sent to the worker.
- **paints / reused** count 240 cells and 12 rows, excluding the stage. **drawImage** counts canvas copies on one additional main-thread update after timing. For one cell, `pure` paints the cell and copies it to the root once. The **direct** column counts actual direct copies. Intermediate caches counted under **reused** are skipped and refreshed lazily. With Direct off, `pure-composed` copies 20 cells and 12 rows. The React main-thread renderer can copy the isolated rectangle twice. These timings include different composition strategies, so subtracting them cannot isolate React overhead.

## 中文

同屏页每一步把相同的 240 个值交给三组渲染器，轮换执行顺序。React DOM 计到布局读取完成，React + Muser 计到画布更新回调，纯 Muser 计到同步绘制返回。Worker 模式包含消息往返。三者都不测量屏幕显示延迟。

在 Muser 根目录先运行 `npm run setup`，再运行上面的命令。独立基准使用生产构建和无头 Chromium，每种模式单独打开 800 × 384、像素比为 1 的页面。默认预热 12 次，测量 60 次。长测每步分别改动 1、24、240 个格子，轮换八组的运行顺序，取八轮中位数。

- `dom` 是 React DOM。`react-root` 直接把 React 组件挂载到 Muser 画布，与同屏页一致。`cached` 通过 React DOM 应用里的 `<Canvas>` 挂载。`worker` 把后者交给 Worker，回退会使基准失败。`uncached` 关闭其图层缓存。
- [纯 Muser 网格](../NativeGrid.ts)的 `pure` 默认开启直绘，`pure-composed` 仅关闭直绘，`pure-uncached` 同时关闭缓存与直绘。网格直接使用 `Element` 和 `useElement`。独立构建会检查依赖，确保没有加载 React。三组使用同一份更新逻辑，计时结束后检查 DOM 布局、文字、颜色和 Canvas 全部像素。
- **main ms/update** 是 Chromium 每次更新的平均主线程任务时间。**main JS MiB** 是强制回收后的主线程 JS 堆大小。两者都不含 Worker、原生画布和 GPU 的开销。**p50 / p95** 是动画帧回调间隔，受屏幕刷新率和调度影响。
- **Muser ms** 是内部渲染时间。纯 Muser 包含数据比较、状态更新和绘制，React 适配层的计数不含 React 协调和消息传输。**sent** 是发给 Worker 的节点记录数。
- **paints / reused** 共计 240 个格子和 12 行，不含根画布。**drawImage** 在计时结束后单独更新一次，统计主线程贴图次数。改一个格子时，纯 Muser 直绘一次即完成更新。**direct** 是实际直绘次数。**reused** 包含本帧跳过、下次读取或合成时才刷新的中间层。关闭直绘要贴回 20 个格子和 12 行，React 适配层在主线程可以只贴两次局部矩形。因为合成方式也不同，两组耗时之差不能直接当成 React 自身开销。
