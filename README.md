[![Muser](site/preview.png)](https://yamiyang.github.io/muser/?lang=en)

**English** · [简体中文](README_CN.md)　 [Website](https://yamiyang.github.io/muser/?lang=en) · [Interactive tutorial](https://yamiyang.github.io/muser/?lang=en#/docs/start) · [Docs](https://yamiyang.github.io/muser/?lang=en#/docs/ecosystem) · [Contribute](CONTRIBUTING.md)

## A component-based WebGL framework

With **Muser**, you can build a [Canvas 2D](https://yamiyang.github.io/muser/?lang=en#/2d) interface in TypeScript and put it on a curved surface in WebGL. Try the [Muser Classic](https://yamiyang.github.io/muser/?lang=en). Press play on its screen, drag the speed slider, then turn the computer and try the controls from a different angle.

- **Draw your own controls.** Make a waveform the slider or let a fingertip pick a color directly from a spectrum.
- **Reuse what you paint.** Move a component using its cached image. When data changes, repaint the layers that read it.
- **Test the pixels.** Render in a real browser and compare the result against an approved image.

## Muser ecosystem

| Project | What it does |
| --- | --- |
| [Muser](src) | Components, events, animation and layer compositing |
| [Muser Three](packages/muser-three) | Drive Three.js scenes with component state and place controls on a [3D instrument panel](https://yamiyang.github.io/muser/three/) · [1,000 cars with automatic batching](https://yamiyang.github.io/muser/three/fleet/) |
| [Muser React](packages/muser-react) | [Render a React subtree](https://yamiyang.github.io/muser/?lang=en#/docs/react) with retained layers and an optional worker · [Compare renderers](https://yamiyang.github.io/muser/react/?compare=1&lang=en) |
| [Muser Layout](packages/muser-layout) | Nested flex rows and columns, text measurement and positioned layers |
| [Vite Plugin Muser](packages/vite-plugin-muser) | Convert selected JSX into Canvas components in a [running React app](https://yamiyang.github.io/muser/react/?lang=en) |
| [Muser Text](packages/muser-text) | [Canvas typography](https://yamiyang.github.io/muser/?lang=en#/docs/text) for wrapping, truncation and caret placement |
| [Muser UI](packages/muser-ui) | [39 Canvas controls](https://yamiyang.github.io/muser/?lang=en#/components), from text inputs to magnetic tabs |
| [Muser Table](packages/muser-table) | A [virtual grid](https://yamiyang.github.io/muser/?lang=en#/examples/table) that paints only visible rows |
| [Canvas Lab](https://yamiyang.github.io/muser/?lang=en&lab=bounds) | Inspect component bounds, magnify pixels and turn the site into particles |
| [Muser Skill](.agents/skills/muser) | Build components and test rendering with Codex |
