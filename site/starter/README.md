# Kinyo Starter

[中文教程](https://yamiyang.github.io/motmot/?lang=zh#/docs/start) · [English guide](https://yamiyang.github.io/motmot/?lang=en#/docs/start)

每个实例执行一次 setup，返回一个 render 函数。打开 demo.tsx 和 curve.ts 对照看，Demo 返回节点，Wave 用 ctx 绘制。只有 Wave 读取相位，改变相位只触发 Wave 的 render。

## 让波形动起来

建议使用 Node.js 22 和 npm 10。在解压后的 `kinyo-starter` 目录里执行以下命令。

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
2. 两种写法都把 `phase` 传给 `curve.ts` 中的画笔。画笔读取 `props.phase.value`，因此值改变时 Kinyo 可以只重画波形。试着修改 `ctx.fillStyle` 的背景色。
3. 运行 `npm run check` 检查两个入口的类型。选一种写法构建，再将生成的 `app.js` 和 `index.html` 一起部署。

请保留 `vendor` 里的 `@kinyo/ui` 预览包。首次安装时，npm 还会下载 esbuild 和 TypeScript。JSX 由 `@kinyo/ui` 处理，无需安装 React。

## Move the wave

Each instance runs setup once and returns a render function. Compare demo.tsx with curve.ts. Demo returns nodes and Wave paints with ctx. Only Wave reads the phase, so a phase update only runs its render function.

Use Node.js 22 and npm 10. In the extracted `kinyo-starter` folder, run `npm install` followed by `npm run dev`. Open [the local app](http://127.0.0.1:8000/) and click the wave or the button to shift the lines. Refresh after editing. Press Ctrl+C to stop the server.

| Syntax | Mount | Component | Start | Build |
| --- | --- | --- | --- | --- |
| JSX | `main.tsx` | `demo.tsx` | `npm run dev` | `npm run build` |
| TypeScript | `main.ts` | `plain.ts` | `npm run dev:ts` | `npm run build:ts` |

1. Find `phase.update(v => v + 1)` in `demo.tsx` or `plain.ts`. Change the step to `0.25` and compare how far the lines move with each click.
2. Both components pass `phase` to the painter in `curve.ts`. Only the painter reads `props.phase.value`, so Kinyo can repaint just the wave when it changes. Try a new background color in `ctx.fillStyle`.
3. Run `npm run check` to type-check both entries. Choose a build command and deploy the generated `app.js` alongside `index.html`.

Keep the bundled `@kinyo/ui` preview in `vendor`. On first install npm also downloads esbuild and TypeScript. The native JSX runtime comes from `@kinyo/ui` and runs without React.
