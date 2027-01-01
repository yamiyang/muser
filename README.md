# Kinyo

**English** · [简体中文](README_CN.md)　 [Website](https://yamiyang.github.io/motmot/?lang=en) · [Interactive tutorial](https://yamiyang.github.io/motmot/?lang=en#/docs/start) · [Docs](https://yamiyang.github.io/motmot/?lang=en#/docs/component) · [Contribute](CONTRIBUTING.md) · [Performance history](https://yamiyang.github.io/motmot/react/trends/)

## Install from npm

```bash
npm install @kinyo/ui@2.0.0-dev.11
```

Import native components from `@kinyo/ui` and set `jsxImportSource` to `@kinyo/ui` for TSX. Low-level rendering lives at `@kinyo/ui/core` and the Canvas widget catalog at `@kinyo/ui/controls`.

## A UI framework for the AI era

**Kinyo** brings one TypeScript component model to [Canvas UI](https://yamiyang.github.io/motmot/?lang=en#/2d) and [3D scenes](https://yamiyang.github.io/motmot/?lang=en#/3d). Build either on its own or combine them in a single app like [Kinyo Classic](https://yamiyang.github.io/motmot/?lang=en).

- **Draw your own controls.** Make a waveform the slider or let a fingertip pick a color directly from a spectrum.
- **Nest and reuse 3D components.** Each car in the [1,000-car scene](packages/motmot-three/example/fleet.js) uses four instances of the same wheel component. All 4,000 wheels track their own steering and rotation.
- **Reuse what you paint.** Move a component using its cached image. When data changes, repaint the layers that read it.
- **Make Canvas readable.** The optional [semantic DOM](packages/native/docs/semantics.md#english) lets screen readers and AI agents find controls by name and operate them.
- **Test the pixels.** Render in a real browser and compare the result against an approved image.

## Kinyo ecosystem

| Project | What it does |
| --- | --- |
| [Kinyo](packages/native) | Compose [native components](https://yamiyang.github.io/motmot/?lang=en#/docs/component) and [painters](https://yamiyang.github.io/motmot/?lang=en#/docs/painter) in TypeScript and JSX · [Download starter](https://yamiyang.github.io/motmot/kinyo-starter.zip) |
| [Kinyo Three](packages/motmot-three) | Build Three.js scenes with nested components and automatic batching · [3D Kit](https://yamiyang.github.io/motmot/three/components/?lang=en) · [1,000 cars](https://yamiyang.github.io/motmot/three/fleet/) · [Interactive panel](https://yamiyang.github.io/motmot/three/) |
| [Kinyo React](packages/motmot-react) | [Render a React subtree](https://yamiyang.github.io/motmot/?lang=en#/docs/react) with retained layers and an optional worker · [Compare renderers](https://yamiyang.github.io/motmot/react/?compare=1&lang=en) |
| [Kinyo Layout](packages/motmot-layout) | Nested flex rows and columns, text measurement and positioned layers |
| [Vite Plugin Kinyo](packages/vite-plugin-motmot) | Convert selected JSX into Canvas components in a [running React app](https://yamiyang.github.io/motmot/react/?lang=en) |
| [Kinyo Text](packages/motmot-text) | [Canvas typography](https://yamiyang.github.io/motmot/?lang=en#/docs/text) for wrapping, truncation and caret placement |
| [Kinyo UI](packages/motmot-ui) | [66 Canvas components](https://yamiyang.github.io/motmot/?lang=en#/components/overview), including forms, [images and video](https://yamiyang.github.io/motmot/?lang=en#/components/media), and animated controls |
| [Kinyo Table](packages/motmot-table) | A [virtual grid](https://yamiyang.github.io/motmot/?lang=en#/examples/table) that paints only visible rows |
| [Canvas Lab](https://yamiyang.github.io/motmot/?lang=en&lab=bounds) | Inspect component bounds, magnify pixels and turn the site into particles |
| [Kinyo Skill](.agents/skills/kinyo/SKILL.md) | [First component](https://yamiyang.github.io/motmot/?lang=en#/docs/quickstart) · Build components and test rendering with Codex |
