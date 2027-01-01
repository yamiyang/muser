# 编译器对照测试

用同一份应用源码验证生产编译器对密集变换更新的影响。千车场景包含 4000 个能独立更新的车轮，粒子场景包含 4096 个各自运动的八面体。三组在同一个浏览器帧内轮换运行，各有独立的画布和场景。

| 组别 | 构建方式 |
| --- | --- |
| `motmot` | 使用竞技场默认的生产编译器。符合条件的变换使用生成的批量循环和双精度数值列。 |
| `runtime` | 相同内核，仅在构建时关闭变换编译器。保留运行时信号订阅、批量调度和实例合批。 |
| `fiber` | 使用主竞技场的手写 Fiber 实例缓冲更新。 |

两组 Kinyo 都更新真实 Three.js 对象，保留组件各自的信号和生命周期。原生引用、稀疏更新、钩子、版本与销毁行为包含在 `runtime.test.mjs` 中。构建插件与编译边界见[编译器说明](../../../compiler/README.md)。

## 复测

在仓库根目录构建内核后，进入 `packages/motmot-three` 执行。报告输入需要包含 `fleet` 和 `motion` 两个场景，轮数为 6 的倍数，像素校验帧数至少等于预热和正式帧数之和。已有符合条件的主竞技场报告时，可跳过生成步骤。

```sh
node --test bench/compare/program/*.test.mjs
node bench/compare/run.mjs --hardware --scenes=fleet,motion --rounds=6 --warmup=6 --frames=20 --auditFrames=26 --out=arena.json
node bench/compare/program/run.mjs arena.json modes.json
```

脚本核对主报告的 Kinyo 和 Fiber 构建哈希、浏览器版本、GPU 与画布尺寸，并要求关闭编译后的脚本与默认构建不同。独立校验逐帧比较 Three.js 参考图像的 RGBA 哈希、绘制次数、三角形数和各组对应的上传字节数。两组 Kinyo 还核对更新实例数、批量程序行数、编译变换行数、信号列行数与实际进入编译循环的行数。

结果中 `submit` 是开始更新至提交绘制的耗时，`readback` 从相同起点计至读回一个像素完成，单位为毫秒。首次挂载单列统计。每个阶段的预热帧保存在 `raw` 中，汇总的中位数与 P95 排除预热。编译器运行在构建期。

## 对照旧内核、单组件和手写 Fiber

将 `BEFORE` 设为优化前的快照目录，保留旧版的 `dist/esm`、`packages/motmot-three/src`、构建配置和 `compiler/index.mjs`。历史编译器仅允许已核验的版本。新旧内核分别编译同一份当前应用代码。下面的命令先用独立页面测量，再在同一帧内轮换四组顺序。四组对照的轮数取 8 的倍数，校验帧数至少覆盖预热和正式帧。

```sh
node bench/compare/run.mjs --hardware --snapshot="$BEFORE" --sameModel --rounds=8 --warmup=6 --frames=20 --auditFrames=26 --out=arena.json
node bench/compare/matched.mjs arena.json "$BEFORE" matched.json
node bench/compare/report.mjs arena.json report.html
node bench/compare/report.mjs matched.json matched.html
```

`before` 和 `motmot` 均保留独立的组件树、信号和生命周期。`motmot-hand` 以一个 ThreeStage 管理整组模型，与 `fiber` 的 useFrame 共用手写实例更新函数。原生 Three.js 仅作画面和绘制校验。两次测试会核对四组脚本的 SHA-256。每帧的 `cpuInstances` 记录内核报告的 CPU 实例化数量。首次挂载使用独立页面的结果。

## 显式实例化与普通组件

在仓库根目录运行 `npm run build` 后进入 `packages/motmot-three`。用 `--instances` 可以在同一版内核上复测千车场景，无需历史快照。

```sh
node bench/compare/run.mjs --hardware --instances --out=arena.json
node bench/compare/matched.mjs arena.json matched.json
node bench/compare/report.mjs arena.json arena.html
node bench/compare/report.mjs matched.json matched.html
```

| 结果字段 | 测量内容 |
| --- | --- |
| `before` | 普通组件，使用当前内核和默认编译优化。 |
| `motmot` | 对相同的 `example/fleet.js` 在构建前仅将车的声明改成 `child(Car, key, props, { instance: true })`。 |
| `motmot-hand` | 一个 ThreeStage 手写更新整组实例。 |
| `fiber` | 一个 useFrame 调用与手写单组件相同的模型更新函数。 |

这次改动只发生在构建时的内存中，示例源文件保持原样。两个组件树共用车、车轮、状态输入和编译流程。默认使用 8 轮，每轮每个操作预热 6 帧并采集 20 帧。另用原生 Three.js 校验 1 帧挂载和 4 × 26 帧更新的像素、绘制次数、三角形数与上传量。同帧复测需要 8 的倍数轮，会检查每组构建摘要和轮换顺序。首次挂载以独立页面为准。

`virtualInstances` 表示仍未物化的叶网格数，`cpuInstances` 表示本帧通过共享模板执行的组件数。两者可以不同，例如只移动相机时仍有未物化的网格。普通组出现虚拟网格或显式组完全回退时，脚本会报告异常。
