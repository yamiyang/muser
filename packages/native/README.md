# Kinyo

**English** · [简体中文](README_CN.md) · [Interactive tutorial](https://yamiyang.github.io/kinyo/?lang=en#/docs/start)

Each native Kinyo instance runs setup once and returns one render function. Use `component(setup)` to compose nodes and `component('canvas', setup)` to draw with Canvas 2D after layout. They share state ownership, layout and lifecycle rules. Mix TypeScript and native JSX freely without installing React.

[Automatic batching](docs/batching.md) · [Native UI and events](docs/native-ui.md) · [Utility classes](docs/utilities.md) · [Text selection](docs/selection.md) · [Accessible DOM and AI actions](docs/semantics.md) · [First-frame cache](docs/frame-cache.md)

Import `component`, `signal` and `createApp` directly from `@kinyo/ui`, or use the `Kinyo` namespace (`Kinyo.component`, `Kinyo.signal`). For an inline drawing use `component({ height: 80, render({ ctx }) { /* draw here */ } })`. The low-level renderer lives in `@kinyo/ui/core`.

## Start with a working project

Call `createApp()` for a standalone app. Kinyo mounts a canvas that covers the viewport and tracks its size and pixel density. Access it through `app.canvas`. Calling `app.unmount()` removes it. To embed an app, select the element you want, for example `document.querySelector<HTMLCanvasElement>('#preview')`, and pass it to `createApp(canvas, { width: 640, height: 360 })`. These are logical pixels. The device DPR determines the backing buffer unless you override `pixelRatio`. To follow a container, set both dimensions in CSS and use `createApp(canvas, { autoResize: true })`. You can also resize a fixed canvas with `app.resize(800, 450)`. Unmounting preserves a canvas supplied by the caller.

[Download the starter](https://yamiyang.github.io/kinyo/kinyo-starter.zip), extract it and open the `kinyo-starter` directory. With Node.js 22 and npm 10, run `npm install` and `npm run dev`, then open the [local page](http://127.0.0.1:8000/). Stop the server with Ctrl+C and use `npm run dev:ts` to try plain TypeScript. Both versions share `curve.ts`. The archive includes the `@kinyo/ui` preview. The first install downloads the build tools.

## Run the examples from source

This is the Kinyo 2.x source preview. Use Git, Node.js 22.12+ in the 22.x series and npm 10. The checkout includes the runtime and its companion packages.

```sh
git clone --recurse-submodules https://github.com/yamiyang/kinyo.git motmot
cd motmot
npm run setup
npm run example:app
```

Setup installs and builds the workspace, installs Chromium for browser tests and sets up the repository's performance hook. Open either generated file directly in a browser.

| File under `packages/native/example/dist/` · Live demo | Try this | Source |
| --- | --- | --- |
| `curves.html` · [Curves](https://yamiyang.github.io/kinyo/native/curves.html?lang=en) | Drag a control point and play the easing curve. | [JSX editor](example/curves/main.tsx) · [TypeScript painter](example/curves/curve.ts) |
| `index.html` · [Chat](https://yamiyang.github.io/kinyo/native/chat.html?lang=en) | Type and send a local message. Load earlier messages while reading. | [TypeScript chat](example/main.ts) |

## Build a first app

Make a button flip a Bézier curve. The commands below create a project and install the npm preview.

```sh
mkdir my-app
cd my-app
npm init -y
npm install https://yamiyang.github.io/kinyo/downloads/kinyo-ui-2.0.0-dev.13.tgz
npm install -D esbuild@0.28.2 typescript@5.9.3
```

Create the following four files in `my-app`.

### 1. Give the app a canvas

**index.html**

```html
<!doctype html>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Kinyo Curve</title>
<canvas id="app"></canvas>
<script src="./main.js"></script>
```

### 2. Choose Kinyo's JSX runtime

**tsconfig.json**

```json
{
  "compilerOptions": {
    "target": "ES2020",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "jsx": "react-jsx",
    "jsxImportSource": "@kinyo/ui",
    "strict": true
  }
}
```

`react-jsx` selects TypeScript's automatic JSX transform. `jsxImportSource` directs the generated calls to `@kinyo/ui/jsx-runtime`. Use native tags such as `<Column>` and `<Button>`. In a project with another JSX runtime, set `/** @jsxImportSource @kinyo/ui */` at the top of a single TSX file.

### 3. Draw the curve

**curve.ts**

```ts
import { component, type Computed } from '@kinyo/ui'

export const Curve = component<{ bend: Computed<number> }>('canvas',
  () => ({ ctx, width, height, props }) => {
    ctx.beginPath()
    ctx.moveTo(0, height / 2)
    ctx.quadraticCurveTo(width / 2, props.bend.value * height, width, height / 2)
    ctx.strokeStyle = '#2448dc'
    ctx.lineWidth = 3
    ctx.stroke()
  }
)
```

Give the painter a height or use flex layout. Coordinates start at its top left, in logical pixels. Kinyo applies the device pixel ratio. Draw the complete layer synchronously whenever the callback runs.

### 4. Connect the button

**main.tsx**

```tsx
import { createApp, component, Column, Button } from '@kinyo/ui'
import { Curve } from './curve'

const Editor = component(({ signal, computed }) => {
  const flipped = signal(false)
  const bend = computed(() => flipped.value ? 0.9 : 0.1)
  const flip = () => flipped.update(value => !value)

  return () => (
    <Column flex={1} padding={16} gap={12}>
      {Curve({ bend, height: 140 })}
      <Button onClick={flip}>Flip curve</Button>
    </Column>
  )
})

const canvas = document.querySelector<HTMLCanvasElement>('#app')!
const app = createApp(canvas, { width: 300, height: 224 })
app.render(Editor())
```

Check the types, bundle and open `my-app/index.html`.

```sh
npx tsc --noEmit
npx esbuild main.tsx --bundle --outfile=main.js
```

Click **Flip curve**. The button updates `flipped`, which invalidates `bend`. The editor passes the computed value through to the painter. Only the painter reads `bend.value`, so flipping the curve skips the editor's render function and layout. To display a number as well, read `bend.value` in the render function of the component that owns that label.

### Use plain TypeScript

`Curve({ bend, height: 140 })` and `<Curve bend={bend} height={140} />` produce the same declaration. The same goes for `Editor()` and `<Editor />`. For a TS-only app, replace `main.tsx` with **main.ts** below. You can omit both JSX options in tsconfig.json.

```ts
import { createApp, component, Column, Button } from '@kinyo/ui'
import { Curve } from './curve'

const Editor = component(({ signal, computed }) => {
  const flipped = signal(false)
  const bend = computed(() => flipped.value ? 0.9 : 0.1)

  return () => Column({
    flex: 1, padding: 16, gap: 12,
    children: [
      Curve({ bend, height: 140 }),
      Button({
        children: 'Flip curve',
        onClick: () => flipped.update(value => !value)
      })
    ]
  })
})

const canvas = document.querySelector<HTMLCanvasElement>('#app')!
const app = createApp(canvas, { width: 300, height: 224 })
app.render(Editor())
```

```sh
npx tsc --noEmit
npx esbuild main.ts --bundle --outfile=main.js
```

## From a demo to an application

- **[Components](https://yamiyang.github.io/kinyo/?lang=en#/docs/component)**. Define factories at module scope. Setup runs once per instance. Its returned render function receives the current props and children. Within one parent, stable keys preserve state for items of the same type through reordering. Unkeyed items match by position.
- **State**. Read `.value` where the UI depends on it. Write in events or effects using `.value = next` or `.update(fn)`. Replace changed arrays and objects. Keep computations, render functions and drawing free of state writes. Synchronous changes are batched.
- **[Painters](https://yamiyang.github.io/kinyo/?lang=en#/docs/painter)**. Use `component('canvas', setup)` for a reusable visual or `<Paint render={renderCurve} height={40} />` for inline drawing. Pointer callbacks receive local `x`, `y`, dimensions and the original `event`. Use `Control` to embed an existing Kinyo `Element`.
- **[Lifecycle](https://yamiyang.github.io/kinyo/?lang=en#/docs/lifecycle)**. Register resources in setup. Use `onMount` to start timers after refs are attached and return a function that stops them. Use `onCleanup` for resources acquired during setup, including rollback before mount. Cleanups run in reverse order, then scoped state and computed values are disposed. The creator of a shared module-level signal owns its disposal.
- **Focus and scrolling**. Pass a setup `ref()` to an `Input`, `Textarea` or `ScrollView`. After mount, use `editor.current?.focus()` or `list.current?.scrollToEnd()`. See the [chat composer](example/main.ts). Rows that leave the viewport keep their logical state. Variable-height rows may require initial measurement even when offscreen.
- **Canvas ownership**. This native entry runs Canvas 2D on the browser's main thread. One app owns one canvas. Call `app.resize(width, height, devicePixelRatio)` when the viewport changes and `app.unmount()` when removing the view. The optional React adapter has its own `@kinyo/ui/react` entry. Install its peers with `npm install react@^19.3 react-reconciler@0.34.0`.
- **Failure recovery**. A failed render or layout draft leaves the previous tree active. External state changes persist. A drawing failure can leave partial pixels, so the app releases the canvas and must be remounted. Catch synchronous errors and supply `createApp(canvas, { onError })` to observe asynchronous errors.

## Check what repaints

Use `await app.flush()` before inspecting pixels or reading `app.stats()`. Compare `renders`, `draws` and `layouts` before and after an interaction. Flush waits for pending updates and drawing tasks. Display presentation has its own timing.

Run the [behavior tests](test/native.test.cjs) and [update benchmarks](test/native-bench.cjs) from the Kinyo repository root.

```sh
npm test --prefix packages/native
npm run bench:app
```

For a closer look at how the lower-level `Element` API reuses a layer, try the [block cache experiment](https://yamiyang.github.io/kinyo/?lang=en#/docs/blocks).
