[![Muser](site/preview.png)](https://yamiyang.github.io/muser/?lang=en)

**English** · [简体中文](README_CN.md)　 [Website](https://yamiyang.github.io/muser/?lang=en) · [Interactive tutorial](https://yamiyang.github.io/muser/?lang=en#/docs/start) · [Docs](https://yamiyang.github.io/muser/?lang=en#/docs/component) · [Contribute](CONTRIBUTING.md) · [Performance history](https://yamiyang.github.io/muser/react/trends/)

## A component-based WebGL framework

**Muser** brings one TypeScript component model to [Canvas UI](https://yamiyang.github.io/muser/?lang=en#/2d) and [3D scenes](https://yamiyang.github.io/muser/?lang=en#/3d). Build either on its own or combine them in a single app like [Muser Classic](https://yamiyang.github.io/muser/?lang=en).

- **Draw your own controls.** Make a waveform the slider or let a fingertip pick a color directly from a spectrum.
- **Nest and reuse 3D components.** Each car in the [1,000-car scene](packages/muser-three/example/fleet.js) uses four instances of the same wheel component. All 4,000 wheels track their own steering and rotation.
- **Reuse what you paint.** Move a component using its cached image. When data changes, repaint the layers that read it.
- **Test the pixels.** Render in a real browser and compare the result against an approved image.

## Muser ecosystem

| Project | What it does |
| --- | --- |
| [Muser](src) | Components, events, animation and layer compositing |
| [Muser App](packages/muser-app) | Compose [native components](https://yamiyang.github.io/muser/?lang=en#/docs/component) and [painters](https://yamiyang.github.io/muser/?lang=en#/docs/painter) in TypeScript and JSX · [Download starter](https://yamiyang.github.io/muser/muser-starter.zip) |
| [Muser Three](packages/muser-three) | Build Three.js scenes with nested components and automatic batching · [3D Kit](https://yamiyang.github.io/muser/three/components/?lang=en) · [1,000 cars](https://yamiyang.github.io/muser/three/fleet/) · [Interactive panel](https://yamiyang.github.io/muser/three/) |
| [Muser React](packages/muser-react) | [Render a React subtree](https://yamiyang.github.io/muser/?lang=en#/docs/react) with retained layers and an optional worker · [Compare renderers](https://yamiyang.github.io/muser/react/?compare=1&lang=en) |
| [Muser Layout](packages/muser-layout) | Nested flex rows and columns, text measurement and positioned layers |
| [Vite Plugin Muser](packages/vite-plugin-muser) | Convert selected JSX into Canvas components in a [running React app](https://yamiyang.github.io/muser/react/?lang=en) |
| [Muser Text](packages/muser-text) | [Canvas typography](https://yamiyang.github.io/muser/?lang=en#/docs/text) for wrapping, truncation and caret placement |
| [Muser UI](packages/muser-ui) | [66 Canvas components](https://yamiyang.github.io/muser/?lang=en#/components/overview), including forms, [images and video](https://yamiyang.github.io/muser/?lang=en#/components/media), and animated controls |
| [Muser Table](packages/muser-table) | A [virtual grid](https://yamiyang.github.io/muser/?lang=en#/examples/table) that paints only visible rows |
| [Canvas Lab](https://yamiyang.github.io/muser/?lang=en&lab=bounds) | Inspect component bounds, magnify pixels and turn the site into particles |
| [Muser Skill](.agents/skills/muser) | Build components and test rendering with Codex |
