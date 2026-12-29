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

### A useful boundary case

Run with `--compare --size=2400 --tiles=136` and repeat with `--tiles=137`. Both batches touch all 40 rows. Watch **drawImage** alongside **paints**. The [React renderer](https://github.com/yamiyang/muser-react/blob/5ee6803b25af109f267dfb7bf5b1fb01dd5e406f/src/backend.ts#L419-L472) limits how many sibling bounds it checks. At this revision, the second batch exceeds that limit and recomposes the rows. The cutoff depends on the tree and the edit pattern.

### Reading the results

- [The shared trial](trial.mjs) updates the same cells in the same order. Each cell changes its label and background. DOM geometry, text and colors or all Canvas pixels are checked outside the timed interval. A dependency check rejects React imports in the standalone native build.
- **main ms/update** is Chromium main-thread task duration divided by measured updates. **main JS MiB** is the JS heap after forced collection. These exclude worker work and memory, native buffers and GPU resources. **p50 / p95** describe animation frame intervals, including refresh limits.
- **Muser ms** measures the renderer internally. The native timer includes change detection, state updates and drawing. React renderer timing excludes reconciliation and message latency. **sent** counts host records sent to the worker.
- **paints / reused** count tiles and rows (252 or 2,440 layers), excluding the stage. **drawImage** counts canvas copies on one additional main-thread update after timing. For one cell, `pure` paints the cell and copies it to the root once. The **direct** column counts actual direct copies. Intermediate caches counted under **reused** are skipped and refreshed lazily. With Direct off, `pure-composed` copies a row of cells and all rows (32 or 100 copies). The React main-thread renderer can copy the isolated rectangle twice. These timings include different composition strategies, so subtracting them cannot isolate React overhead.

## 中文

同屏页可选 [240 格](https://yamiyang.github.io/muser/react/?compare=1&size=240&lang=zh)或 [2,400 格](https://yamiyang.github.io/muser/react/?compare=1&size=2400&lang=zh)。三组渲染器每一步更新相同的格子，轮换执行顺序。React DOM 计到布局读取完成，React + Muser 计到画布更新回调，纯 Muser 计到同步绘制返回。Worker 模式包含消息往返。三者都不测量屏幕显示延迟。

在 Muser 根目录先运行 `npm run setup`，再运行上面的命令。独立基准使用生产构建和无头 Chromium，每种模式单独打开页面，像素比为 1，默认预热 12 次，测量 60 次。每格固定 40 × 32 像素，显示三位数字。20 列 × 12 行和 60 列 × 40 行分别使用 800 × 384 和 2,400 × 1,280 的视口，所有格子同时可见。

`--size` 指定格子总数，`--tiles` 指定每步更新的格子数。固定改动 24 格可以观察规模的影响。分别改 24 格和 240 格，就能比较相同的 10% 更新比例。上面的循环使用 `--compare`，选取前四种模式，轮换顺序，取八轮中位数。去掉这个选项可以测全部八种模式。

还可以用 `--compare --size=2400 --tiles=136`，再把 136 换成 137。两次都改到全部 40 行，对照 **drawImage** 和 **paints**。这个版本的 [React 适配层](https://github.com/yamiyang/muser-react/blob/5ee6803b25af109f267dfb7bf5b1fb01dd5e406f/src/backend.ts#L419-L472)限制了同级区域检查次数，第二次会超出上限，重新合成整行。临界值取决于组件树和更新位置。

- `dom` 是 React DOM。`react-root` 直接把 React 组件挂载到 Muser 画布，与同屏页一致。`cached` 通过 React DOM 应用里的 `<Canvas>` 挂载。`worker` 把后者交给 Worker，回退会使基准失败。`uncached` 关闭其图层缓存。
- [纯 Muser 网格](../NativeGrid.ts)的 `pure` 默认开启直绘，`pure-composed` 仅关闭直绘，`pure-uncached` 同时关闭缓存与直绘。网格直接使用 `Element` 和 `useElement`。独立构建会检查依赖，确保没有加载 React。三组使用同一份更新逻辑，计时结束后检查 DOM 布局、文字、颜色和 Canvas 全部像素。
- **main ms/update** 是 Chromium 每次更新的平均主线程任务时间。**main JS MiB** 是强制回收后的主线程 JS 堆大小。两者都不含 Worker、原生画布和 GPU 的开销。**p50 / p95** 是动画帧回调间隔，受屏幕刷新率和调度影响。
- **Muser ms** 是内部渲染时间。纯 Muser 包含数据比较、状态更新和绘制，React 适配层的计数不含 React 协调和消息传输。**sent** 是发给 Worker 的节点记录数。
- **paints / reused** 统计格子和行，合计 252 或 2,440 层，不含根画布。**drawImage** 在计时结束后单独更新一次，统计主线程贴图次数。改一个格子时，纯 Muser 直绘一次即完成更新。**direct** 是实际直绘次数。**reused** 包含本帧跳过、下次读取或合成时才刷新的中间层。关闭直绘要贴回一整行格子和所有行，共 32 或 100 次。React 适配层在主线程可以只贴两次局部矩形。因为合成方式也不同，两组耗时之差不能直接当成 React 自身开销。
