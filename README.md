<h1 align="center">Kinyo</h1>

<p align="center">
  <strong>Build interactive Canvas interfaces and Three.js scenes with reusable TypeScript components.</strong>
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/@kinyo/ui?activeTab=versions"><img src="https://img.shields.io/npm/v/%40kinyo%2Fui/next?label=npm%20preview&amp;logo=npm" alt="npm preview version"></a>
  <a href="https://github.com/yamiyang/kinyo/actions/workflows/canvas.yml"><img src="https://github.com/yamiyang/kinyo/actions/workflows/canvas.yml/badge.svg?branch=master&amp;event=push" alt="Canvas CI"></a>
</p>

<p align="center">
  <a href="README_CN.md">简体中文</a> &nbsp;·&nbsp; <a href="https://yamiyang.github.io/kinyo/?lang=en">Live demo</a> &nbsp;·&nbsp; <a href="https://yamiyang.github.io/kinyo/?lang=en#/docs/setup">Quickstart</a> &nbsp;·&nbsp; <a href="https://yamiyang.github.io/kinyo/?lang=en#/components">Component gallery</a>
</p>

<p align="center">
  <a href="https://yamiyang.github.io/kinyo/?lang=en"><img src="doc/kinyo-home-en.jpg" alt="Kinyo home page with a live Canvas interface inside a 3D computer" width="900"></a>
</p>

## Quickstart

```sh
npm install @kinyo/ui@next
```

Set `jsx` to `react-jsx` and `jsxImportSource` to `@kinyo/ui` in `tsconfig.json`. Add a `<canvas></canvas>` to your page and use this TSX entry.

```tsx
import { Button, component, createApp } from '@kinyo/ui'

const Counter = component(({ signal }) => {
  const count = signal(0)
  return () => (
    <Button onClick={() => count.update(n => n + 1)}>
      Count {count.value}
    </Button>
  )
})

const app = createApp(document.querySelector('canvas')!, { width: 320, height: 56 })
app.render(<Counter />)
```

## What you can build

- **Canvas UI.** Compose text, forms and scrolling layouts, or draw your own controls. Signals tell Kinyo which layers need to repaint. [Try the controls](https://yamiyang.github.io/kinyo/?lang=en#/components)
- **Component-based 3D.** Build a scene from nested Three.js components with their own state and reuse. The site’s 3D computer runs an interactive Kinyo Canvas app on its screen. [Explore Kinyo 3D](https://yamiyang.github.io/kinyo/?lang=en#/3d)
- **Accessible interaction.** Enable the semantic DOM so screen readers and AI agents can find and operate Canvas controls by name. [Read the semantics guide](https://yamiyang.github.io/kinyo/?lang=en#/docs/semantics)

[Download the starter](https://yamiyang.github.io/kinyo/kinyo-starter.zip) · [Download the Kinyo Skill](https://yamiyang.github.io/kinyo/kinyo-skill.zip) · [Contribute](CONTRIBUTING.md)
