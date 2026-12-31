# Grid performance across versions · 网格版本对比

[trends.mjs](trends.mjs) runs the [live React DOM grid](../Compare.tsx) and [Pure Motmot](../NativeGrid.ts) in separate documents. React uses the production build, memoized tiles and flex rows. Motmot uses cached components and automatic direct updates. Both render the same rounded tiles, colors and two-digit labels at DPR 1. The benchmark includes the complete grid in the viewport.

## Reproduce · 复测

Run from a checkout with `npm run setup` completed. The two optional, detached worktrees build trusted older snapshots independently. Skip that block if you already have frozen bundles. Use only local snapshots you trust.

在当前仓库根目录完成 `npm run setup` 后运行。下面用两个独立工作区构建旧版。已有可信快照可跳过这一步，直接指定文件。

```sh
runs=$(mktemp -d)
echo "$runs"
git worktree add --detach "$runs/atlas" 97c3ce87ad752f29d0f3a317a6bac416f0f04fa3
git worktree add --detach "$runs/commands" 5d8e7b95293be659215208a47b14fc0328031024
(
  cd "$runs/atlas" && npm run setup &&
  node examples/react/bench/arena.mjs --save="$runs/atlas.js"
)
(
  cd "$runs/commands" && npm run setup &&
  node examples/react/bench/arena.mjs --native --save="$runs/commands.js"
)
```

Continue in the same shell. `--angle=metal` requests Metal on macOS. Omit it for Chromium's default backend. Check `graphics.renderer` before comparing runs.

在同一个终端继续执行。macOS 可用 `--angle=metal` 指定 Metal，其他平台可省略。对比前先查看 `graphics.renderer` 确认实际后端。

```sh
npm run build
node examples/react/bench/trends.mjs \
  --baseline="97c3ce8=$runs/atlas.js" --baseline="5d8e7b9=$runs/commands.js" \
  --direct --angle=metal --rounds=5 --first-rounds=10 --warmup=16 --steps=40 \
  --out="$runs/trends.json"
node examples/react/bench/report.mjs "$runs/trends.json" "$runs/trends.html"
```

- The self-contained Chinese report opens offline. It follows the supplied baseline order, shows the current default and Direct at the same version, and includes the full JSON for download.
- 生成的中文报告可离线打开。折线按输入顺序呈现各版本的实测点，当前版默认模式和 Direct 共用横坐标。可切换指标和网格规模，也可下载原始数据。
- Repeat `--baseline=label=file.js` to add snapshots. Each runs its original policy. `auto` uses the current default. `--direct` adds a second run of the same current bundle with a WebGL2 presentation canvas. The 2,400-tile full update requires actual direct draws in this mode. Smaller or partial updates may take another path.
- By default, the harness updates 10% and 100% of both 240 and 2,400 tiles. Use `--size=2400 --tiles=24` for a specific workload. It rotates renderer order every round. Multiples of the number of renderers give each one equal turns in each position.
- 可重复传入 `--baseline=版本名=文件路径`，每份快照沿用当时的默认策略。`auto` 是当前默认策略。`--direct` 增加一组相同代码、直接输出至 WebGL2 画布的测试。该模式下全量更新 2,400 格必须实际发生直绘，小网格或局部更新允许回退。
- 默认分别更新 240 格和 2,400 格的 10% 与全部。用 `--size=2400 --tiles=24` 指定单个场景。每轮会轮换运行顺序，轮数取渲染方案总数的倍数可平衡出场顺序。

## Read the JSON · 解读数据

| Field | Measurement · 测量方式 |
| --- | --- |
| `summary.first` | Fresh navigation over loopback gzip, one grid per document. `mountMs` measures entry to commit. `fcpMs` starts at navigation and ends at browser-reported first contentful paint. 首屏单独打开页面，挂载从入口到提交，FCP 从导航开始计时。 |
| `summary.updates` | One update in flight. `medianMs` and `p95Ms` time submission through React's layout read or Motmot's synchronous render. `cpuMs` is Chromium main-thread task duration per update. 每次只提交一帧，分别统计更新耗时和主线程任务时间。 |
| `frameMs`, `frameP95Ms`, `over25` | Animation-frame intervals and the percentage above 25 ms. These are sensitive to refresh rate. 帧间隔及超过 25 毫秒的占比受刷新率影响，不能等同于屏幕实际显示延迟。 |
| `calls`, `directDraws`, `glyphs`, `paths`, `uploads` | Mean per mount or measured update. The browser probe counts WebGL2 calls. Framework counters depend on the snapshot. 浏览器独立统计绘制调用，框架计数按首屏或更新取平均，旧版缺失的字段表示无法获取。 |
| `trials`, `scripts` | Raw samples, warmup, renderer order, diagnostics, pixel checksums and bundle hashes. 原始采样、预热、顺序、计数器、像素与脚本校验值。 |

Update latency and frame summaries take the median of per-round statistics. The harness checks every DOM tile's geometry, text and colors. It compares all RGBA bytes across Motmot versions after first paint and after the final update, outside timing. Browser text rasterization can differ between DOM and Canvas.

更新延迟和帧间隔先按轮计算，再取各轮中位数。计时结束后逐格验证 DOM 的位置、尺寸、文字及颜色，按完整 RGBA 数据比较各 Motmot 版本首屏与最后一帧的一致性。DOM 和 Canvas 的文字栅格化可能有差异。
