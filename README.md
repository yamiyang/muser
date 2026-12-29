[![Muser](doc/muser.png)](https://yamiyang.github.io/muser/?lang=en)

**English** · [简体中文](README_CN.md)　 [Website](https://yamiyang.github.io/muser/?lang=en) · [Interactive tutorial](https://yamiyang.github.io/muser/?lang=en#/docs/start) · [Docs](https://yamiyang.github.io/muser/?lang=en#/docs/ecosystem) · [Contribute](CONTRIBUTING.md)

## Turn what you draw into interactive components.

**Muser** is a TypeScript component framework for Canvas 2D. Compose a dial, a grid of 100,000 rows or the entire [Muser website](https://yamiyang.github.io/muser/?lang=en) with the same building blocks.

- **Draw your own controls.** Make a waveform the slider or let a fingertip pick a color directly from a spectrum.
- **Reuse what you paint.** Move a component using its cached image. When data changes, repaint the layers that read it.
- **Test the pixels.** Render in a real browser and compare the result against an approved image.

## Muser ecosystem

| Project | What it does |
| --- | --- |
| [Muser](src) | Components, events, animation and layer compositing |
| [Muser React](packages/muser-react) | [Render a React subtree](https://yamiyang.github.io/muser/?lang=en#/docs/react) with retained layers and an optional worker · [Compare with React DOM](https://yamiyang.github.io/muser/react/?compare=1&lang=en) |
| [Muser Layout](packages/muser-layout) | Nested flex rows and columns, text measurement and positioned layers |
| [Vite Plugin Muser](packages/vite-plugin-muser) | Convert selected JSX into Canvas components in a [running React app](https://yamiyang.github.io/muser/react/?lang=en) |
| [Muser Text](packages/muser-text) | [Canvas typography](https://yamiyang.github.io/muser/?lang=en#/docs/text) for wrapping, truncation and caret placement |
| [Muser UI](packages/muser-ui) | [38 Canvas controls](https://yamiyang.github.io/muser/?lang=en#/components), from text inputs to magnetic tabs |
| [Muser Table](packages/muser-table) | A [virtual grid](https://yamiyang.github.io/muser/?lang=en#/examples/table) that paints only visible rows |
| [Canvas Lab](https://yamiyang.github.io/muser/?lang=en&lab=bounds) | Inspect component bounds, magnify pixels and turn the site into particles |
| [Muser Skill](.agents/skills/muser) | Build components and test rendering with Codex |
