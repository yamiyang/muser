# React × Muser

[English tutorial](https://yamiyang.github.io/muser/?lang=en#/docs/react) · [中文教程](https://yamiyang.github.io/muser/?lang=zh#/docs/react) · [Live example](https://yamiyang.github.io/muser/react/) · [Three-way comparison](https://yamiyang.github.io/muser/react/?compare=1&lang=en) · [2,400 tiles](https://yamiyang.github.io/muser/react/?compare=1&size=2400&lang=en) · [Store comparison](https://yamiyang.github.io/muser/react/admin/?lang=en) · [Benchmarks](bench/README.md)

[管理端同屏对比](https://yamiyang.github.io/muser/react/admin/?lang=zh) · [独立基准 / Benchmark guide](bench/admin.md)

From the Muser root, use Node 22.12+ and npm 10. This source preview targets React 19.3. The [Vite entry](main.tsx) keeps the surrounding page in React DOM and mounts [the mixer](Track.tsx) inside one Muser canvas. [Counter.tsx](Counter.tsx) is the minimal opt-in example. [NativeGrid.ts](NativeGrid.ts) implements the same board directly in Muser.

在 Muser 根目录使用 Node 22.12+ 和 npm 10 运行以下命令。示例使用 React 19.3，页面由 React DOM 管理，交互图层交给 Muser 绘制。[三方同屏对比](https://yamiyang.github.io/muser/react/?compare=1&lang=zh)支持 240 格和 [2,400 格](https://yamiyang.github.io/muser/react/?compare=1&size=2400&lang=zh)，可切换每步更新数量、图层缓存、直绘和 Worker。纯 Muser 的实现见 [NativeGrid.ts](NativeGrid.ts)。可以从 [Counter.tsx](Counter.tsx) 开始迁移已有组件。

```sh
npm run setup
npm run dev --prefix examples/react
```

```sh
npm test --prefix examples/react
npm run bench --prefix examples/react
```
