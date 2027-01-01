# Motmot Starter

[中文教程](https://yamiyang.github.io/motmot/?lang=zh#/docs/start) · [English guide](https://yamiyang.github.io/motmot/?lang=en#/docs/start)

## 第一个组件 · First component

解压后进入 `motmot-starter`，推荐使用 Node.js 22 和 npm 10。

In the extracted `motmot-starter` directory, use Node.js 22 and npm 10.

```sh
npm install
npm run dev:first
```

打开[本地页面](http://127.0.0.1:8000/)，点击「收藏」，再按空格取消。只用键盘时，从页面起点按两次 Tab，先进入画布再聚焦按钮。`first.tsx` 把按钮挂到画布，`bookmark.tsx` 用 `signal` 保存状态。把 `bg-blue-600` 改成 `bg-green-600`，保存并刷新，看看哪种状态变绿了。按 Ctrl+C 停止服务。运行 `npm run check` 检查类型，`npm run build:first` 生成 `app.js`。

Open [the local page](http://127.0.0.1:8000/), click Save, then use Space to undo. With just the keyboard, Tab twice from the start of the page to focus the canvas and then the button. `first.tsx` mounts the button and `bookmark.tsx` holds its state in a signal. Replace `bg-blue-600` with `bg-green-600`, reload and see which state turns green. Stop with Ctrl+C. Run `npm run check` to check types and `npm run build:first` to generate `app.js`.

### Codex

起步包内置 [.agents/skills/motmot](.agents/skills/motmot/SKILL.md)。用 Codex 打开本目录，在新会话中试试下方指令。已有项目可将整个 `motmot` 技能目录复制到项目的 `.agents/skills/` 下。

Open this folder in Codex and try the bundled skill in a new session. For another project, copy the whole `motmot` skill folder into its `.agents/skills/` directory.

> $motmot 在 first.tsx 中并排放两个收藏按钮，调整画布宽度。验证点击左边时右边不变，再用键盘测试右边。

> $motmot Place two save buttons side by side in first.tsx and resize the canvas. Verify that clicking the left button leaves the right one unchanged. Test the right button with the keyboard.

## 让波形动起来

建议使用 Node.js 22 和 npm 10。在解压后的 `motmot-starter` 目录里执行以下命令。

```sh
npm install
npm run dev
```

打开[本地示例](http://127.0.0.1:8000/)，点击波形或下方按钮，观察线条如何移动。保存改动后刷新浏览器。按 Ctrl+C 停止服务。

| 写法 | 挂载应用 | 组合界面 | 启动 | 构建 |
| --- | --- | --- | --- | --- |
| JSX | `main.tsx` | `demo.tsx` | `npm run dev` | `npm run build` |
| 纯 TS | `main.ts` | `plain.ts` | `npm run dev:ts` | `npm run build:ts` |

1. 在 `demo.tsx` 或 `plain.ts` 里找到 `phase.update(v => v + 1)`。把步长改成 `0.25`，再点一次按钮，比较移动距离。
2. 两种写法都把 `phase` 传给 `curve.ts` 中的画笔。画笔读取 `props.phase.value`，因此值改变时 Motmot 可以只重画波形。试着修改 `ctx.fillStyle` 的背景色。
3. 运行 `npm run check` 检查所有入口的类型。选一种写法构建，再将生成的 `app.js` 和 `index.html` 一起部署。

请保留 `vendor` 里的四个 Motmot 预览包。首次安装时，npm 还会下载 esbuild 和 TypeScript。JSX 由 `motmot` 处理，无需安装 React。

## Move the wave

Each instance runs setup once and returns a render function. Compare demo.tsx with curve.ts. Demo returns nodes and Wave paints with ctx. Only Wave reads the phase, so a phase update only runs its render function.

Use Node.js 22 and npm 10. In the extracted `motmot-starter` folder, run `npm install` followed by `npm run dev`. Open [the local app](http://127.0.0.1:8000/) and click the wave or the button to shift the lines. Refresh after editing. Press Ctrl+C to stop the server.

| Syntax | Mount | Component | Start | Build |
| --- | --- | --- | --- | --- |
| JSX | `main.tsx` | `demo.tsx` | `npm run dev` | `npm run build` |
| TypeScript | `main.ts` | `plain.ts` | `npm run dev:ts` | `npm run build:ts` |

1. Find `phase.update(v => v + 1)` in `demo.tsx` or `plain.ts`. Change the step to `0.25` and compare how far the lines move with each click.
2. Both components pass `phase` to the painter in `curve.ts`. Only the painter reads `props.phase.value`, so Motmot can repaint just the wave when it changes. Try a new background color in `ctx.fillStyle`.
3. Run `npm run check` to type-check all entries. Choose a build command and deploy the generated `app.js` alongside `index.html`.

Keep the four Motmot preview packages in `vendor`. On first install npm also downloads esbuild and TypeScript. The native JSX runtime comes from `motmot` and runs without React.
