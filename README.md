# Kinyo

**Build interactive Canvas interfaces and Three.js scenes with reusable TypeScript components.**

[简体中文](README_CN.md) · [Try Kinyo](https://yamiyang.github.io/kinyo/?lang=en) · [Get started](https://yamiyang.github.io/kinyo/?lang=en#/docs/setup) · [Components](https://yamiyang.github.io/kinyo/?lang=en#/components)

[![The Kinyo home page with a live Canvas interface inside a 3D computer](doc/kinyo-home-en.jpg)](https://yamiyang.github.io/kinyo/?lang=en)

- **Canvas UI.** Compose text, forms and scrolling layouts, or draw your own controls. Signals tell Kinyo which layers need to repaint. [Try the controls](https://yamiyang.github.io/kinyo/?lang=en#/components)
- **Component-based 3D.** Build a scene from nested Three.js components with their own state and reuse. The computer above runs an interactive Kinyo Canvas app on its screen. [Explore Kinyo 3D](https://yamiyang.github.io/kinyo/?lang=en#/3d)
- **Accessible interaction.** Enable the semantic DOM so screen readers and AI agents can find and operate Canvas controls by name. [Read the semantics guide](https://yamiyang.github.io/kinyo/?lang=en#/docs/semantics)

## First component

```sh
npm install @kinyo/ui@next
```

Set `jsx` to `react-jsx` and `jsxImportSource` to `@kinyo/ui` in tsconfig. Add a `<canvas></canvas>` to your page and run this as your TSX entry.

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

[Download the starter](https://yamiyang.github.io/kinyo/kinyo-starter.zip) · [Download the Kinyo Skill](https://yamiyang.github.io/kinyo/kinyo-skill.zip) · [Contribute](CONTRIBUTING.md)
