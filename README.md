<h1 align="center">Kinyo</h1>

<p align="center">
  <strong>Build interactive Canvas interfaces and Three.js scenes with reusable TypeScript components.</strong>
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/@kinyo/ui?activeTab=versions"><img src="https://img.shields.io/npm/v/%40kinyo%2Fui/next?label=npm%20preview&amp;logo=npm" alt="npm preview version"></a>
  <a href="https://github.com/yamiyang/kinyo/actions/workflows/canvas.yml"><img src="https://github.com/yamiyang/kinyo/actions/workflows/canvas.yml/badge.svg?branch=main&amp;event=push" alt="Canvas CI"></a>
</p>

<p align="center">
  <a href="README_CN.md">简体中文</a> &nbsp;·&nbsp; <a href="https://yamiyang.github.io/kinyo/?lang=en">Live demo</a> &nbsp;·&nbsp; <a href="https://yamiyang.github.io/kinyo/?lang=en#/docs/setup">Quickstart</a> &nbsp;·&nbsp; <a href="https://yamiyang.github.io/kinyo/?lang=en#/components">Component gallery</a>
</p>

<p align="center">
  <a href="https://yamiyang.github.io/kinyo/?lang=en"><img src="doc/kinyo-home-en.jpg" alt="Kinyo home page with a live Canvas interface inside a 3D computer" width="900"></a>
</p>

## Quickstart

```sh
npm install https://yamiyang.github.io/kinyo/downloads/kinyo-ui-2.0.0-dev.13.tgz
```

Set `jsx` to `react-jsx` and `jsxImportSource` to `@kinyo/ui` in `tsconfig.json`. Load this TSX entry from your HTML. `createApp()` creates and mounts a fullscreen canvas that follows the viewport and device pixel ratio. To embed Kinyo in an existing layout, pass your own canvas to `createApp(canvas)`.

<table>
<tr>
<th width="65%">TSX example</th>
<th width="35%">Canvas output</th>
</tr>
<tr>
<td valign="top">

```tsx
import { Button, Column, Text, component, createApp } from '@kinyo/ui'

const Counter = component(({ signal }) => {
  const count = signal(0)

  return () => (
    <Column className="items-start gap-3 rounded-xl bg-slate-100 p-5">
      <Text className="font-semibold text-slate-900">Canvas counter</Text>
      <Button
        className="rounded-lg bg-blue-600 px-4 py-2 text-white"
        onClick={() => count.update(n => n + 1)}
      >
        Count {count.value}
      </Button>
    </Column>
  )
})

const app = createApp()
app.render(<Counter />)
```

</td>
<td align="center" valign="middle">
<img src="doc/kinyo-counter-en.png" width="280" alt="Canvas counter showing Count 3">
</td>
</tr>
</table>

The demo uses Kinyo’s Tailwind-style `className` utilities for spacing, color and rounded corners. [See the supported classes](packages/native/docs/utilities.md).

<!-- renderer-benchmarks:start -->

## Performance comparisons

The median commit time for updating all 2,400 cells was **Kinyo 2.18 ms · React DOM 7.75 ms**. React uses a production build and memo. [Measurements and methodology](https://yamiyang.github.io/kinyo/react/trends/?lang=en).

### 2D interface

The same flat 2,400-cell interface. R3F + UIKit uses an orthographic camera.

| Metric | Kinyo 2D | React DOM | R3F + UIKit |
| --- | ---: | ---: | ---: |
| First visible frame P50 (ms) | 24.92 | 42.47 | 467 |
| Update commit P95 (ms) | 17.42 | 3.07 | 23.45 |
| Update frame interval P95 (ms) | 17.29 | 17.3 | 33.4 |
| Input to visible P95 (ms) | 18.75 | 22.56 | 28.56 |

[Run report](https://github.com/yamiyang/kinyo/tree/main/benchmarks#renderer-benchmark-data)

### 3D scene

One 1,000-car scene with matching models, camera path and wheel animation.

| Metric | Kinyo 3D | Three.js | React Three Fiber |
| --- | ---: | ---: | ---: |
| First visible frame P50 (ms) | 72.59 | 36.44 | 63.79 |
| 4,000 wheels commit P95 (ms) | 3.68 | 1.45 | 1.2 |
| Camera frame interval P95 (ms) | 17.43 | 17.33 | 17.48 |
| Draw calls per frame P50 | 7 | 7 | 7 |

[Run report](https://github.com/yamiyang/kinyo/tree/main/benchmarks#renderer-benchmark-data)

[Website comparison](https://yamiyang.github.io/kinyo/?lang=en#/home/performance) · [Method and data](benchmarks/README.md)

<!-- renderer-benchmarks:end -->

## What you can build

- **Canvas UI.** Compose text, forms and scrolling layouts, or draw your own controls. Signals tell Kinyo which layers need to repaint. [Try the controls](https://yamiyang.github.io/kinyo/?lang=en#/components)
- **Component-based 3D.** Build a scene from nested Three.js components with their own state and reuse. The site’s 3D computer runs an interactive Kinyo Canvas app on its screen. [Explore Kinyo 3D](https://yamiyang.github.io/kinyo/?lang=en#/3d)
- **Accessible interaction.** Enable the semantic DOM so screen readers and AI agents can find and operate Canvas controls by name. [Read the semantics guide](https://yamiyang.github.io/kinyo/?lang=en#/docs/semantics)

[Download the starter](https://yamiyang.github.io/kinyo/kinyo-starter.zip) · [Download the Kinyo Skill](https://yamiyang.github.io/kinyo/kinyo-skill.zip) · [Contribute](CONTRIBUTING.md)
