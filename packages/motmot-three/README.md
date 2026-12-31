# Motmot Three

**English** · [简体中文](README_CN.md) · [Example source](example/main.js) · [API](src/index.ts)

Build Three.js scenes from Motmot components. In the [1,000-car playground](https://yamiyang.github.io/motmot/three/fleet/), `Fleet` contains 1,000 instances of `Car`, each with four instances of `Wheel`. Every component has its own state and lifecycle. Motmot automatically batches compatible meshes across components.

You can also add Canvas controls to a scene. In [Signal Deck](https://yamiyang.github.io/motmot/three/), drag to orbit the camera and watch the 3D frame count rise. The panel redraw and texture upload counts stay constant. Adjust the frequency or switch the device off to see both counts rise.

## Run the demo

The demo requires **WebGL 2**. `motmot-three` is developed in this repository and has no standalone npm release. Start at the Motmot repository root.

```sh
npm run setup
npm run example --prefix packages/motmot-three
```

Open `packages/motmot-three/dist/index.html` directly in a browser. It works offline. Run the browser tests from the repository root with `npm test --prefix packages/motmot-three`.

## 3D components

Try the [Motmot 3D sampler](https://yamiyang.github.io/motmot/?lang=en#/3d). Press any of its 16 keys, turn a dial or take the case apart. See how the [component tree](example/studio-model.js) drives the [Canvas waveform display](example/studio.js). The demo is visual only and produces no audio.

Open the [3D Kit](https://yamiyang.github.io/motmot/three/components/?lang=en). Drag the blue knob, select a bar or press the black key. Rotate the case and try again. See the [instrument source](example/console.js) or open `dist/components/index.html` offline.

- `Knob3D` takes a normalized `value`. `Switch3D` takes a boolean `checked`. Write the new value back to state in `onChange`.
- `Button3D` takes an optional `label`. Press and release on the same key to trigger `onPress`. Dragging off the key and releasing cancels the action.
- `Label3D` draws one line of text. Changing its color or height reuses the texture. Picks pass through the label.
- `BarSeries3D` takes normalized `values` and an optional `highlight` index. Pass a new array when editing. The series draws in one call and can upload a single changed height.

### Faders, pads and readouts

| Component | Size in local units | Controlled props |
| --- | --- | --- |
| `Slider3D` | 2.4 × 0.44 | `value` from 0 on the left to 1 on the right, optional `step` and `onChange(value)` |
| `Segmented3D` | 2.4 × 0.56 | `options` as a list of short strings, zero-based `value` and `onChange(index)` |
| `Pad3D` | 1.8 × 1.8 | `value: { x, y }` and `onChange(point)`. Both axes run from 0 to 1, starting at the lower left. |
| `Progress3D` | 2.4 × 0.18 | Read-only `value` from 0 to 1, filling from the left |
| `Indicator3D` | Diameter 0.24 | A lit lens when `active` is true |

All five components are centered on their local XY plane. Move, rotate or scale the component's `group` or its parent. A track press seeks directly to the pointer. Grabbing the handle preserves the point of contact, even on a tilted panel. Segments activate on release over the original option and respect reduced motion.

Write changes back to the parent state. Replace the point or options array when editing. An empty array clears the selection. The five components accept a `ControlTheme3D` with optional `surface`, `track`, `ink` and `accent` colors. Use `color` to override one component's accent. The scene shares default materials and geometry. Each component owns its custom tints.

For example, place these siblings in the update function of a stage with `bindControls` and a numeric `level` state field.

```ts
const value = this.state.level
const theme = { surface: 0x1b2230, accent: '#245bff' }
this.child(Slider3D, 'level', {
  value, theme, step: 0.05,
  onChange: level => this.setState({ level }),
}).group.position.y = 0.3
this.child(Progress3D, 'meter', { value, theme }).group.position.y = -0.2
this.child(Indicator3D, 'limit', { active: value >= 0.9, color: 0xff4422 })
  .group.position.set(1.46, 0.3, 0)
```

### A complete panel

Save this as `example/panel.js` and bundle it like the cube example below. The front faces point along local +Z. The controls and bars need a light. Bind pointers once per stage and call `app.destroy()` on teardown to release listeners and resources.

```js
import { Mot } from 'motmot/core'
import { HemisphereLight } from 'three'
import { ThreeStage, Knob3D, Label3D, bindControls } from '../src/index.ts'

const canvas = document.body.appendChild(document.createElement('canvas'))
canvas.style.cssText = 'width:320px;height:240px;touch-action:none'

class Panel extends ThreeStage {
  state = { gain: 0.72 }

  render({ scene, camera, own }) {
    camera.position.z = 2.5
    scene.add(new HemisphereLight(0xffffff, 0xb6c8e6, 3))
    own(bindControls(this, canvas))
    const onChange = gain => this.setState({ gain })
    return () => {
      const value = this.state.gain
      this.child(Knob3D, 'gain', { value, onChange })
      const label = this.child(Label3D, 'level', { text: Math.round(value * 100) + '%' })
      label.group.position.y = -0.76
    }
  }
}

const app = new Mot([new Panel({ canvas, width: 320, height: 240 })])
app.render()
```

For custom interaction, call `stage.pickObject(x, y)` in logical stage coordinates. A hit includes the nearest owning `component` if one exists. For bars, `hit.instanceId` maps to the input index. Picking tests geometry and does not sample texture alpha.

## Choose a renderer

| Component | Use it for | Rendering cost |
| --- | --- | --- |
| `ThreeStage` | A 3D scene that owns the root canvas | WebGL renders directly to the visible canvas. |
| `ThreeElement` | A 3D view alongside ordinary Canvas 2D elements | Components under one 2D root share a WebGL renderer. Each new 3D frame is copied into a 2D layer. |
| `ThreeComponent` | A reusable object nested in any of these components | Children contribute objects to their parent scene and share its draw. |

All three use Motmot's `render(context)` setup method. In TypeScript use `SceneContext` for a stage or view and `ObjectContext` for a nested object. The former exposes `scene` and `camera`, the latter a local `group`. Both provide `own` and `shared` to manage resources.

Existing `createScene` and `createObject` implementations still work. To migrate, rename the method to public `render` and keep its arguments and return value. If both methods are present, `render` takes precedence.

## Click to turn a cube

Save this as `packages/motmot-three/example/cube.js`. Build the scene once in `render`. Read reactive props and state in the synchronous function it returns. Motmot schedules a frame when a value it reads changes.

```js
import { Mot } from 'motmot/core'
import { BoxGeometry, Mesh, MeshNormalMaterial } from 'three'
import { ThreeStage } from '../src/index.ts'

class Cube extends ThreeStage {
  state = { yaw: 0.4 }

  render({ scene, camera, own }) {
    const box = own(new BoxGeometry(1.6, 1.6, 1.6))
    const cube = new Mesh(box, own(new MeshNormalMaterial()))
    scene.add(cube)
    camera.position.z = 4
    return () => cube.rotation.set(-0.35, this.state.yaw, 0)
  }
}

const canvas = document.body.appendChild(document.createElement('canvas'))
const cube = new Cube({ canvas, width: 320, height: 240 })
cube.addEventListener('click', () => cube.setState({ yaw: cube.state.yaw + 0.4 }))
const app = new Mot([cube])
app.render()
```

From the repository root, bundle the example and open `packages/motmot-three/dist/cube.html`.

```sh
cd packages/motmot-three
npx esbuild example/cube.js --bundle --outfile=dist/cube.js
printf '<!doctype html><body><script src="cube.js"></script>' > dist/cube.html
```

## Nesting 3D components

In the [1,000-car playground](https://yamiyang.github.io/motmot/three/fleet/), select a car, steer its front left wheel, switch cars and come back. Each car retains its paint and steering angle. Switch between individual draws and automatic batching without replacing the scene. The [full example](example/fleet.js) uses 1,000 cars and 4,000 independent wheels.

Mount `Garage` like the cube above. Every `ThreeComponent` has its own `group`, `props` and `state`. Build the model once in `render`. Read changing inputs and declare children in the synchronous function it returns.

```js
import { Mesh, MeshBasicMaterial, TorusGeometry } from 'three'
import { ThreeComponent, ThreeStage } from '../src/index.ts'

const tire = () => new TorusGeometry(0.24, 0.085, 8, 24)
const rubber = () => new MeshBasicMaterial({ color: 0xe85622 })

class Wheel extends ThreeComponent {
  state = { steer: 0 }

  render({ group, shared }) {
    group.add(new Mesh(shared(tire), shared(rubber)))
    return () => {
      group.position.set(this.props.x, 0, this.props.z)
      group.rotation.y = this.state.steer
    }
  }
}

class Car extends ThreeComponent {
  render({ group }) {
    return () => {
      group.position.x = this.props.x
      this.child(Wheel, 'FL', { x: -0.6, z:  0.4 })
      this.child(Wheel, 'FR', { x: -0.6, z: -0.4 })
      this.child(Wheel, 'RL', { x:  0.6, z:  0.4 })
      this.child(Wheel, 'RR', { x:  0.6, z: -0.4 })
    }
  }
}

class Garage extends ThreeStage {
  render({ camera }) {
    camera.position.set(0, 3, 6)
    camera.lookAt(0, 0, 0)
    return () => {
      this.child(Car, 'left', { x: -1.2 })
      this.child(Car, 'right', { x: 1.2 })
    }
  }
}
```

After mounting, call `await garage.childMap.left.childMap.FL.setState({ steer: 0.5 })` to turn just one wheel. A native stage can update independent descendants without running unrelated parent declarations. Camera movement still requires a scene draw.

- **Identity** follows parent, string key and constructor. Use stable vehicle IDs for reorderable lists. Duplicate keys within one parent throw. Both cars can use `FL`.
- **Unmount** by omitting a key on the next update. Once the scene declaration succeeds, removed and replaced subtrees are destroyed. Reintroducing a key creates fresh state. If an ancestor declaration throws, the previous identities survive and tentative replacements are disposed. State writes persist for retry. Application side effects in callbacks cannot be rolled back.
- **Share assets** with stable factories such as `shared(tire)`. A resource is released with its last owner in the scene. Mutating shared material affects every consumer. The fleet selects from five different paint materials for independent colours.
- **Automatic batching** groups eligible visible opaque leaf meshes across parents when they reference the same geometry and compatible material objects. Separately created assets retain separate identities. Transparent, skinned, custom-drawn, shadow-casting or receiving, mirrored and sheared meshes keep their normal draw path. Buffer slots may change. Always address a component by key.

### Incremental updates

On a native `ThreeStage`, Motmot indexes the last successful draw list. When independent children change, it checks their group transforms, visibility and batch membership before writing the affected matrix ranges. The index holds no component state. Keyed children keep their identity across slot changes. In the fleet, turning one wheel visits its group and mesh and uploads a single 64-byte matrix.

Declare updates inside the returned function and mutate the component’s own subtree. After changing raw Three.js objects elsewhere, call `await stage.invalidate()` to rescan the scene. A camera or root update, membership change, failed update, or unsupported scene may require a full traversal. Custom draw hooks and ordered or transparent objects retain ordinary Three.js drawing. Embedded `ThreeElement` views keep their normal Canvas composition path.

Inspect `stage.stats.incremental` to see whether the previous draw list was reused. `visitedNodes` counts groups and objects in collection and patch attempts, including any subsequent fallback. It excludes the scene itself, ancestor validation, shared resource checks and Three.js internals. `updatedInstances` counts packed matrices that changed.

### Benchmark the fleet

After workspace setup, start in the repository root. The offline playground is at `packages/motmot-three/dist/fleet/index.html`.

```sh
cd packages/motmot-three
npm run bench:fleet -- --hardware --rounds=6 --frames=16 --out=fleet.json
```

Check the reported `backend` to verify acceleration. Omit `--hardware` to use SwiftShader. Trials alternate between the same scene with `stage.batching` enabled and disabled. The report separates synchronous submission from submission plus a one-pixel readback. Neither measures screen presentation. A fresh page audits native draw counts, buffer update bytes and full-frame pixel differences. Floating-point transform order can yield slightly different edge pixels.

### Compare other workloads

Run this inside `packages/motmot-three`. The optional `--base` requires the specified commit in local Git history. Omit it to compare just the current runtime and hand-written Three.js.

```sh
npm run bench:scenes -- --hardware --rounds=6 --frames=24 --base=8cd3307 --out=scenes.json
```

| Scene | Frame workload | Hand-written Three.js strategy |
| --- | --- | --- |
| [Particles](bench/motion.js) | 4,096 independent positions and rotations | One scratch object and a full instance upload |
| [Warehouse](bench/corridor.js) | Camera flight through 3,520 static objects | Precomputed spheres, coarse rejection and visible instance packing |
| [Key churn](bench/churn.js) | Replace 52 of 1,040 keys per frame | Recycle physical slots and upload a single span |
| [Transparency](bench/churn.js) | Rotate 52 overlapping translucent boxes | Keep sorted meshes and update only changed world matrices |

Each case checks every pixel and the triangle count at mount and on six subsequent frames in a separate page. Timings rotate mode order with fresh pages and WebGL contexts. Mount includes initialization and the first draw, excluding page load. Updates discard three warmup frames per run and report median and P95. The manual implementations specialize state and lifetime management for each scene. The comparison holds the image constant while application responsibilities differ.

When a camera moves, the runtime can retain the draw list if the previous frame clipped nothing and the entire box of sphere centers stays in view. It still validates objects, transforms and materials. A previously clipped scene goes directly to collection. Independent component updates stage changed matrix ranges and publish them only after validating the full set.

## Resources and textures

- Wrap resources owned by the component in `own(...)`. Motmot disposes them when the component is destroyed. Keep shared resources under their owner's control. Call `app.destroy()` when unmounting.
- In a `ThreeStage`, `this.panel(Component, options, props)` registers a child and returns a fixed-resolution `CanvasTexture`. The demo uses 960 × 560 logical pixels at 2×. Updating the panel uploads the entire 1920 × 1120 texture.

## Clicking a control in 3D

Pass logical stage coordinates to `pickPanel`. It finds the nearest visible mesh, maps its texture coordinates to the panel and locates the child in the Motmot tree. Controls keep their ordinary `addEventListener` handlers.

```js
stage.addEventListener('click', ({ x, y, event }) => {
  const hit = stage.pickPanel(x, y)
  hit?.dispatch(event)
})
```

Picking supports meshes with a standard `material.map` and the default UV channel. Occlusion is geometric. Transparent pixels and custom fragment shaders are not evaluated. Pass a scene subtree as the third argument to limit the search. The demo picks only the device screen and compares `hit.target` on press and release to avoid clicks while orbiting.
