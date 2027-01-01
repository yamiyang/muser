# Kinyo Three

**English** · [简体中文](README_CN.md) · [Example source](example/fleet.js) · [API](src/setup.ts)

Build Three.js scenes from Kinyo components. In the [1,000-car playground](https://yamiyang.github.io/kinyo/three/fleet/), `Fleet` contains 1,000 instances of `Car`, each with four instances of `Wheel`. Every component has its own state and lifecycle. Kinyo automatically batches compatible meshes across components.

You can also add Canvas controls to a scene. In [Signal Deck](https://yamiyang.github.io/kinyo/three/), drag to orbit the camera and watch the 3D frame count rise. The panel redraw and texture upload counts stay constant. Adjust the frequency or switch the device off to see both counts rise.

## Run the demo

The demo requires **WebGL 2**. `motmot-three` is developed in this repository and has no standalone npm release. Start at the Kinyo repository root.

```sh
npm run setup
npm run example --prefix packages/motmot-three
```

Open `packages/motmot-three/dist/index.html` directly in a browser. It works offline. Run the browser tests from the repository root with `npm test --prefix packages/motmot-three`.

## Click to turn a cube

Define a scene with `component('scene', setup)` and a reusable object with `component('three', setup)`. If your project links the local package, import `component` from `motmot-three`. If you already import `component` from `@kinyo/ui`, add `import 'motmot-three'` once to register both targets. The examples here import the package source directly.

Save this as `packages/motmot-three/example/cube.js`. Setup runs once per instance. It creates the model, declares the signal and registers lifecycle callbacks. The synchronous render function it returns reads `yaw.value`. Clicking the canvas changes that value and schedules a frame.

```js
import { Mot } from '@kinyo/ui/core'
import { BoxGeometry, Mesh, MeshNormalMaterial } from 'three'
import { component } from '../src/index.ts'

const canvas = document.body.appendChild(document.createElement('canvas'))

const Cube = component('scene', ({ scene, camera, own, signal, onMount, onCleanup }) => {
  const yaw = signal(0.4)
  const box = own(new BoxGeometry(1.6, 1.6, 1.6))
  const cube = new Mesh(box, own(new MeshNormalMaterial()))
  scene.add(cube)
  camera.position.z = 4

  const turn = () => yaw.update(angle => angle + 0.4)
  onMount(() => canvas.addEventListener('click', turn))
  onCleanup(() => canvas.removeEventListener('click', turn))

  return () => {
    cube.rotation.set(-0.35, yaw.value, 0)
  }
})

const stage = Cube({ canvas, width: 320, height: 240 })
const app = new Mot([stage])
app.render()
```

Update signals in event handlers. The render function can read signals, update Three.js objects and declare children. Signal writes during rendering throw. Kinyo calls `onMount` after the first successful submission. Call `app.destroy()` on teardown to run `onCleanup` and release signals and resources registered with `own(...)`. Cleanup also runs for instances discarded before their first commit.

From the repository root, bundle the example and open `packages/motmot-three/dist/cube.html`.

```sh
cd packages/motmot-three
npx esbuild example/cube.js --bundle --alias:@kinyo/ui=motmot --outfile=dist/cube.js
printf '<!doctype html><body><script src="cube.js"></script>' > dist/cube.html
```

## Nesting 3D components

In the [1,000-car playground](https://yamiyang.github.io/kinyo/three/fleet/), select a car, steer its front left wheel, switch cars and come back. Each car retains its paint and steering angle. Switch between individual draws and automatic batching without replacing the scene. The [full example](example/fleet.js) uses 1,000 cars and 4,000 independent wheels.

This smaller example draws just the wheels of two cars. Each `Wheel` owns a local `group` and a steering signal. A parent declares each child with `child(Component, key, props)`. The child’s render function receives its current read-only props directly.

```js
import { Mot } from '@kinyo/ui/core'
import { Mesh, MeshBasicMaterial, TorusGeometry } from 'three'
import { component } from '../src/index.ts'

const tire = () => new TorusGeometry(0.24, 0.085, 8, 24)
const rubber = () => new MeshBasicMaterial({ color: 0xe85622 })

const Wheel = component('three', ({ group, shared, signal, expose }) => {
  const steer = signal(0)
  expose({ steer })
  group.add(new Mesh(shared(tire), shared(rubber)))
  return ({ x, z }) => {
    group.position.set(x, 0, z)
    group.rotation.y = steer.value
  }
})

const Car = component('three', ({ group, child, find, expose }) => {
  expose({ wheel: key => find(Wheel, key)?.api })
  return ({ x }) => {
    group.position.x = x
    child(Wheel, 'FL', { x: -0.6, z:  0.4 })
    child(Wheel, 'FR', { x: -0.6, z: -0.4 })
    child(Wheel, 'RL', { x:  0.6, z:  0.4 })
    child(Wheel, 'RR', { x:  0.6, z: -0.4 })
  }
})

const Garage = component('scene', ({ camera, child, find, expose }) => {
  camera.position.set(0, 3, 6)
  camera.lookAt(0, 0, 0)
  expose({ car: key => find(Car, key)?.api })
  return () => {
    child(Car, 'left', { x: -1.2 })
    child(Car, 'right', { x: 1.2 })
  }
})

const canvas = document.body.appendChild(document.createElement('canvas'))
const garage = Garage({ canvas, width: 480, height: 320 })
const app = new Mot([garage])
app.render()
garage.api.car('left').wheel('FL').steer.value = 0.5
```

The last line turns only the front left wheel of the left car. Use `expose` to publish signals or methods on the instance’s `api`. The parent can call `find(Component, key)` to look up a child. It returns `undefined` if the child is absent. In async code, `await garage.whenRendered()` waits for the pending update.

- **Identity** follows parent, string key and component definition. Use stable vehicle IDs for reorderable lists. Duplicate keys within one parent throw. Both cars can use `FL`.
- **Unmount** by omitting a key on the next update. Once the scene declaration succeeds, removed and replaced subtrees are destroyed. Reintroducing a key creates fresh state. If an ancestor declaration throws, the previous identities survive and tentative replacements are disposed. State writes persist for retry. Application side effects in callbacks cannot be rolled back.
- **Share assets** with stable factories such as `shared(tire)`. A resource is released with its last owner in the scene. Mutating shared material affects every consumer. The fleet selects from five different paint materials for independent colours.
- **Automatic batching** groups eligible visible opaque leaf meshes across parents when they reference the same geometry and compatible material objects. Separately created assets retain separate identities. Transparent, skinned, custom-drawn, shadow-casting or receiving, mirrored and sheared meshes keep their normal draw path. Buffer slots may change. Always address a component by key.

## Choose a renderer

| Entry point | Use it for | Rendering |
| --- | --- | --- |
| `component('scene', setup)` | A scene that owns the root canvas | Configure `scene` and `camera`. WebGL draws directly to the visible canvas. |
| `component('three', setup)` | Reusable, nested 3D objects | Each instance has a local `group` and shares its scene’s draw. |
| `ThreeElement` | A 3D view embedded in a Canvas 2D tree | Views under the same root share a WebGL renderer. Each new 3D frame is copied into a 2D layer. |

The class APIs, including `ThreeStage` and `ThreeComponent`, remain available for compatibility. Existing `createScene` and `createObject` methods still work. A public `render(context)` takes precedence if both are present. Use the setup form above for new components.

## 3D components

Try the [Kinyo 3D sampler](https://yamiyang.github.io/kinyo/?lang=en#/3d). Press any of its 16 keys, turn a dial or take the case apart. See how the [component tree](example/studio-model.js) drives the [Canvas waveform display](example/studio.js). The demo is visual only and produces no audio.

Open the [3D Kit](https://yamiyang.github.io/kinyo/three/components/?lang=en). Drag the blue knob, select a bar or press the black key. Rotate the case and try again. See the [instrument source](example/console.js) or open `dist/components/index.html` offline.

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

Wrap three controls in a `Meter` that shares a single level signal. Declare it with `child(Meter, 'meter', {})` in the render function of a scene with `bindControls`.

```js
import { component, Slider3D, Progress3D, Indicator3D } from '../src/index.ts'

const Meter = component('three', ({ signal, child }) => {
  const level = signal(0.4)
  const theme = { surface: 0x1b2230, accent: '#245bff' }
  const onChange = next => { level.value = next }
  return () => {
    const value = level.value
    child(Slider3D, 'level', { value, theme, step: 0.05, onChange }).group.position.y = 0.3
    child(Progress3D, 'meter', { value, theme }).group.position.y = -0.2
    child(Indicator3D, 'limit', { active: value >= 0.9, color: 0xff4422 })
      .group.position.set(1.46, 0.3, 0)
  }
})
```

### A complete panel

Save this as `example/panel.js` and bundle it like the cube example above. The front faces point along local +Z. The controls and bars need a light. Bind pointers once per stage and call `app.destroy()` on teardown to release listeners and resources.

```js
import { Mot } from '@kinyo/ui/core'
import { HemisphereLight } from 'three'
import { component, Knob3D, Label3D, bindControls } from '../src/index.ts'

const canvas = document.body.appendChild(document.createElement('canvas'))
canvas.style.cssText = 'width:320px;height:240px;touch-action:none'

const Panel = component('scene', ({ scene, camera, signal, child, onMount }) => {
  const gain = signal(0.72)
  const onChange = next => { gain.value = next }
  camera.position.z = 2.5
  scene.add(new HemisphereLight(0xffffff, 0xb6c8e6, 3))
  onMount(() => {
    const controls = bindControls(stage, canvas)
    return () => controls.dispose()
  })
  return () => {
    const value = gain.value
    child(Knob3D, 'gain', { value, onChange })
    const label = child(Label3D, 'level', { text: Math.round(value * 100) + '%' })
    label.group.position.y = -0.76
  }
})

const stage = Panel({ canvas, width: 320, height: 240 })
const app = new Mot([stage])
app.render()
```

For custom interaction, call `stage.pickObject(x, y)` in logical stage coordinates. A hit includes the nearest owning `component` if one exists. For bars, `hit.instanceId` maps to the input index. Picking tests geometry and does not sample texture alpha.

### Incremental updates

On a stage created with `component('scene', setup)`, Kinyo indexes the last successful draw list. When independent children change, it checks their group transforms, visibility and batch membership before writing the affected matrix ranges. The index holds no component state. Keyed children keep their identity across slot changes. In the fleet, turning one wheel visits its group and mesh and uploads a single 64-byte matrix.

Declare updates inside the render function returned by setup and mutate the component’s own subtree. After changing raw Three.js objects elsewhere, call `await stage.invalidate()` to rescan the scene. A camera or root update, membership change, failed update, or unsupported scene may require a full traversal. Custom draw hooks and ordered or transparent objects retain ordinary Three.js drawing. Embedded `ThreeElement` views keep their normal Canvas composition path.

The [property rules](src/properties.ts) apply to Three.js objects. Kinyo checks position, rotation, scale and parent motion together in the final world matrix. With a stationary camera, a root invalidation still inspects the scene but can reuse its draw list. Changing only a shared material’s color or texture can then leave all instance matrices untouched. Three.js still uploads changed textures. Changes to clipping conventions, hierarchy or batch eligibility can force a fresh collection.

Inspect `stage.stats.incremental` to see whether the previous draw list was reused. `visitedNodes` counts groups and objects in collection and patch attempts, including any subsequent fallback. It excludes the scene itself, ancestor validation, shared resource checks and Three.js internals. `updatedInstances` counts packed matrices that changed.

3D Direct queues stable signal-driven leaves with no child declarations or placements. Scheduled components still render in notification order, track dependencies and keep independent mount and cleanup hooks. Ancestor updates or invalid branches take the normal scheduling path.

For at least 32 stable leaves updating together, the runtime binds a plan in notification order and retains at most one plan per root. With the matching [Kinyo Vite plugin](https://github.com/yamiyang/vite-plugin-kinyo) and TypeScript 5.9.3 or later, the [build compiler](compiler/README.md) automatically emits shared transform functions for eligible `component('three', setup)` declarations. Instances sharing an eligible transform can execute in one generated loop. Assignments, vector methods, conditional expressions and helper calls retain their evaluation order. No component annotations are needed. Without a build transform, the runtime can still batch the original callbacks.

Generated code updates the existing Three.js objects. References to rotations, local matrices and world matrices stay live after a successful commit. Sparse writes, changed subscriptions and rows with update hooks can take the regular path. Reads acquired during rendering join the current transaction and are discarded on failure. User mutations to external objects before an exception cannot be rolled back.

### Explicit instancing

Opt in once for a subtree. Choose either the list declaration or the component definition.

```ts
// Enable only for this list
child(Car, car.id, car, { instance: true })

// Or enable every use of Car
const Car = component('three', setupCar, { instance: true })
```

Give each car its own stable string key. Each owner keeps its signals, references, mount and cleanup callbacks. Changing the policy preserves existing keys. Children can override the inherited policy with `{ instance: false }`. Re-enabling preserves previously created meshes and their references.

With the [Kinyo compiler](compiler/README.md), a leaf such as `group.add(new Mesh(shared(shape), shared(ink)))` can submit its group transform directly. Every owner keeps a real Three.js Group. Reading the leaf component’s `.group`, accessing its children or picking a candidate creates its native Mesh synchronously and preserves its identity. Traversing the full hierarchy can materialize every mesh. Uncompiled code, captured meshes, transparent materials and incompatible batches use the native path.

`stage.stats.virtualInstances` counts deferred leaf meshes in the latest frame. The `cpuInstances` counter below measures rows updated through CPU templates that frame. Check both in the [four-way comparison](bench/compare/program/README.md).

### CPU component instancing

A repeated leaf definition can use one transform template across different parents. The compiler extracts its top-level prop bindings. Each active root stores numerical fields in double precision, keeps object references live, and binds signal columns and native groups by owner identity. Changing a key or props retires the affected plan. A mixed sequence such as A, B, A keeps its notification order even when A and B use different templates.

Each key runs setup, mount and cleanup independently. Native Groups, meshes, rotations and matrices remain distinct and update in place. The engine still runs each live helper and setter. An unsupported row can take the ordinary path without replaying its neighbors. A successful render can use one CPU template and several GPU batches, or the reverse.

`stage.stats.cpuInstances` counts rows actually processed by a CPU instance table in this frame. The full tree and the single-host control have different state and lifecycle costs. See the [four-way comparison](bench/compare/program/README.md) for the measurement protocol.

`stage.stats.programInstances` counts rows in a runtime plan. Of those, `transformInstances` counts generated transforms and `packedInstances` counts the subset using signal columns. `loopInstances` counts rows executed by a compiled loop. The [compiler comparison](bench/compare/program/README.md) isolates build-time savings.

Generated loops store numeric local signals in `Float64Array` columns. Public `.value` reads remain at their original positions so replacement getters, signed zero and NaN keep their behavior. A nonnumeric write moves that signal back to ordinary storage. Releasing a plan, replacing a key or destroying a component preserves the last value through retained signal references.

A repeated notification sequence advances a cursor through the existing plan. Partial or reordered batches map live owners back to their original slots. Repeated writes keep the first notification order and the latest value. Hooks and dynamic reads can take the regular path for an individual row. Contiguous instance buffer writes are published only after all components succeed.

After callbacks, the kernel validates the instance slots of single-mesh groups. It can compile consecutive runs of at least 32 instances within one batch on the first dense update. Sparse, permuted and mixed-material updates can address slots individually. Only the pending uploads are coalesced in physical order. `stage.stats.directInstances` counts all validated direct addresses, including the contiguous subset in `compiledInstances`. Both include unchanged matrices. Failed material, structure or visibility checks can trigger a full collection. Three.js still sorts and renders transparent meshes individually.

Kinyo compiles the first 31 local signal dependencies of each component into a bit mask. A matching write queues the component once per frame. A stable leaf binds its immutable inputs, original callback and target group in the queue. Each execution records the current reads. Changed dependencies publish after a successful declaration. Cross-component reads, computed values and additional signals use the dependency graph. A subclass that wraps a render function still runs the entire wrapper.

For an identity mesh under a group, one matrix product can populate both independent world matrices. `stage.stats.fusedInstances` counts these pairs. The kernel checks matrix references, methods and transforms and can delegate a changed pair to Three.js. It commits the instance buffer after all callbacks and validation succeed.

### Benchmark the fleet

After workspace setup, start in the repository root. The offline playground is at `packages/motmot-three/dist/fleet/index.html`.

```sh
cd packages/motmot-three
npm run bench:fleet -- --hardware --rounds=6 --frames=16 --out=fleet.json
```

Check the reported `backend` to verify acceleration. Omit `--hardware` to use SwiftShader. Trials alternate between the same scene with `stage.batching` enabled and disabled. The report separates synchronous submission from submission plus a one-pixel readback. Neither measures screen presentation. A fresh page audits native draw counts, buffer update bytes and full-frame pixel differences. Floating-point transform order can yield slightly different edge pixels.

### Compare React Three Fiber, React and Three.js

Build the core in the repository root, then run these commands in `packages/motmot-three`. React and Fiber are development dependencies only.

```sh
npm ci
npm run bench:compare -- --hardware --rounds=8 --warmup=6 --frames=16 --pacing --pictures=dist/frames --out=dist/three.json
npm run bench:compare -- --hardware --profile --rounds=4 --warmup=6 --frames=16 --out=dist/profile.json
node bench/compare/report.mjs dist/three.json dist/three-report.html dist/frames dist/profile.json
```

- **Fleet components** keep 1,000 cars and 4,000 wheels. React DOM manages the lifetimes of Three.js objects. Fiber mounts JSX meshes. Both share assets, retain refs and update only changing transforms. Kinyo keeps independent signals in each component with automatic batching enabled or disabled. Camera motion, one wheel, equal wheel speeds and independent speeds are separate phases.
- **Manual optimization** uses the same hand-tuned model in Three.js, React and Fiber. The application owns instancing, culling and buffer ranges where applicable. Fiber uses `useFrame`. React DOM measures both a synchronous state commit per command and animation through a ref. Kinyo still manages individual components. For key churn the manual model can recycle physical slots while Kinyo retires and creates components.
- **Timing** rotates fresh pages and WebGL contexts. Mount includes initialization and first render after bundle evaluation. Each frame records submission and the time through a synchronous one-pixel readback. With `--pacing`, a separate pass measures consecutive frame intervals without readbacks. The former includes synchronization and the latter depends on refresh rate. Neither measures display latency.
- **Diagnostics** are optional. A separate `--profile` run times input, component work, batching, Three.js drawing and cleanup at function boundaries. Omit the second benchmark and the final JSON argument for an uninstrumented report.
- **Verification** compares full RGBA, triangle counts, native draws and buffer update bytes on separate pages. Matching draw strategies must match every pixel. The fleet also compares instancing against ordinary meshes, allowing up to 0.1% changed pixels with no differences inside uniform 3×3 regions. Use `--auditOnly --auditFrames=24` to check 24 consecutive frames per operation without timings and `--scenes=fleet,motion` to filter workloads. The hardware flag rejects hidden or known software backends. Omit it for SwiftShader.

### Measure kernel changes

To compare two kernels that support `component()`, run `npm run build:core` in the older checkout. Replace `--base=ebcd725` below with `--snapshot=/absolute/path/to/checkout`. This uses the same current components and inputs in both lanes, substituting only the older `dist/esm` and `packages/motmot-three/src`.

To measure the first complete scene, use a pixel-verified `--snapshot` report with six rounds or a multiple of six. Each trial opens a fresh page and measures from script injection to the first Chromium compositor capture that matches every pixel of the reference. This includes parsing and excludes download time. Capture can miss frames and measures a different event from browser FCP.

```sh
node bench/compare/first-frame.mjs arena.json /path/to/previous visible.json
```

Pass `--base` to compile a historical core and 3D package in a temporary directory. The historical run uses the preserved class components. The current run uses `component` and signals. Both share the scene data, update inputs and Three.js dependency. The difference includes both component API and kernel changes. The third timed implementation drives tuned Three.js objects from Fiber. Raw Three.js supplies a separate pixel reference. Use a local commit that provides compatible APIs and build configurations.

```sh
npm run bench:compare -- --base=ebcd725 --hardware --rounds=9 --warmup=6 --frames=16 --pacing --pictures=dist/frames --out=dist/kernel.json
node bench/compare/report.mjs dist/kernel.json dist/kernel.html dist/frames
```

For a secondary check on load variation, interleave the three builds in one animation frame. The second run verifies script hashes against the audited independent pages, rotates execution order and drains each submission with a one-pixel readback. Use the independent pages for mount timings because the interleaved runs share browser caches.

```sh
npm run bench:compare -- --snapshot=/path/to/before --hardware --rounds=6 --warmup=6 --frames=20 --auditFrames=26 --pictures=dist/frames --out=dist/arena.json
node bench/compare/matched.mjs dist/arena.json /path/to/before dist/matched.json
node bench/compare/report.mjs dist/matched.json dist/matched.html dist/frames
```

The fleet emphasizes repeated assets. [Wind town](bench/compare/mixed.js) mixes 1,778 meshes, seven geometries, 14 materials, nested moving parts, static structures and singleton draws. The other cases cover clipping, structural edits, animation and transparency. See [2D UI comparisons](bench/ui/README.md) for a separate Fullscreen UIKit, React DOM and Kinyo benchmark.

### Isolate the cost of the host

The `--sameModel` experiment compares the same hand-written Three.js model under three hosts. Raw Three calls it directly, Fiber uses one `useFrame` subscriber and [the Kinyo control](bench/compare/motmot-hand.js) sets state once on a single stage. The fourth series uses the ordinary independent Kinyo components. Only this fourth series has a separate keyed lifecycle and reactive state per object. Use it to judge automatic optimization.

```sh
npm run bench:compare -- --sameModel --hardware --scenes=fleet --rounds=8 --warmup=6 --frames=16 --pacing --auditFrames=24 --out=dist/hosts.json --pictures=dist/host-frames
node bench/compare/report.mjs dist/hosts.json dist/hosts.html dist/host-frames
```

### Trace 4,000 independent wheel updates

Run `npm run build:core` at the repository root, then run the fleet trace inside this package.

```sh
npm run bench:compare -- --trace --hardware --rounds=8 --frames=24 --warmup=8 --auditFrames=12 --out=dist/fleet.json
```

- Use `summary.fleet.variedWheels.motmot` for uninstrumented timings. The `legacy` series runs class components on the same kernel to isolate the component API change. The `motmot-hand` and `fiber` controls share one manual instance loop. Neither maintains 4,000 reactive components.
- `trace.clock` times whole passes. `trace.handClock` isolates the manual loop. Shares use aggregate time. For `trace.beforeBatch` the runner combines input and commit per frame, excluding batching and drawing, before computing quantiles.
- `trace.counts` comes from pixel audits only. Separate pages sample the production bundle. `trace.self` reports exclusive samples in the update stack. Inlining can attribute work to the caller. Chromium CPU profiles and the source map are in `dist/fleet.json.cpu/`.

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

- Wrap resources owned by the component in `own(...)`. Kinyo disposes them when the component is destroyed. Keep shared resources under their owner's control. Call `app.destroy()` when unmounting.
- In the compatibility class `ThreeStage`, `this.panel(Component, options, props)` registers a child and returns a fixed-resolution `CanvasTexture`. The demo uses 960 × 560 logical pixels at 2×. Updating the panel uploads the entire 1920 × 1120 texture.

## Clicking a control in 3D

Pass logical stage coordinates to `pickPanel`. It finds the nearest visible mesh, maps its texture coordinates to the panel and locates the child in the Kinyo tree. Controls keep their ordinary `addEventListener` handlers.

```js
stage.addEventListener('click', ({ x, y, event }) => {
  const hit = stage.pickPanel(x, y)
  hit?.dispatch(event)
})
```

Picking supports meshes with a standard `material.map` and the default UV channel. Occlusion is geometric. Transparent pixels and custom fragment shaders are not evaluated. Pass a scene subtree as the third argument to limit the search. The demo picks only the device screen and compares `hit.target` on press and release to avoid clicks while orbiting.
