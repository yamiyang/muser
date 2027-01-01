# Compiling Kinyo Three transforms

The matching [Kinyo Vite plugin](https://github.com/yamiyang/vite-plugin-kinyo) (`vite-plugin-motmot` in this checkout) automatically invokes the compiler when the application and `motmot-three` resolve the same compatible core and TypeScript 5.9.3 or later is installed. The examples and arena enable the same transform in esbuild. Without a supported build integration, the core still batches stable updates with the original render callbacks.

For a custom build, install TypeScript 5.9.3 or later as a development dependency and use one of the following plugins. The compiler runs in Node and leaves the component API unchanged.

```js
// vite.config.mjs
import { kinyoTransforms } from 'motmot-three/compiler/index.mjs'

export default { plugins: [kinyoTransforms()] }
```

```js
// build.mjs
import { build } from 'esbuild'
import { transformPlugin } from 'motmot-three/compiler/index.mjs'

await build({
  entryPoints: ['src/main.ts'],
  bundle: true,
  outfile: 'dist/app.js',
  plugins: [transformPlugin()],
})
```

The plugins inspect local JS and TS modules, including JSX and TSX. They recognize named `component` imports from `motmot-three` or `@kinyo/ui` and compile eligible `component('three', setup)` declarations. A scene adapter that receives `component` through a parameter must also use that binding for `component('scene', setup)`. The adapter checks the actual factory at runtime.

A shared function can update position, rotation, scale or a quaternion, or call a helper with the group as its first argument. The helper stays in its original scope. Instances keep their own group, signals, props and lifecycle. For at least 32 matching leaves the compiler can run a single loop over the full set or an ordered selection of rows. Numeric local signals use double-precision columns. A nonnumeric write detaches only that slot. Custom accessors are still invoked normally. The generated code reads each getter in place, including repeated and conditional reads. Inline setters keep the same receiver. The runtime falls back to the original closure if the target or subscription changes.

The original render callback stays available for ordinary updates and fallback. Unsupported declarations are left alone. To inspect which declarations qualified, call `await lower(file, source?)` from the same module. The result contains `contents` and a `programs` array of component names. The plugins do not emit source maps for generated functions.

## CPU instance tables

The compiler emits a template factory next to each eligible definition. The runtime reuses its code only within that lexical scope, with a separate table for each root. A plan can contain multiple tables of 32 or more matching leaves and ordinary callbacks. The schedule maps first notifications to table slots without sorting or merging updates across component keys. An instance slot is private to the plan and never replaces a component key.

Only own fields of the immutable top-level prop snapshot can be lifted into a column. Nested accessors stay live. Missing fields fall back per row because inherited values can change between two updates. A hook or subscription change can also send a row to the regular path. A change to composition, lifetime or props releases the plan. No scene-specific transform or shared native object is required.

## Deferred identity meshes

The compiler recognizes a direct, discarded `group.add(new Mesh(shared(shape), shared(ink)))` in a supported setup. It verifies the Three.js import and bindings. A supported static leaf can also qualify without a signal program. Code retaining the mesh or using an unsupported setup keeps the original attachment. The build can prepare an attachment without enabling it. Only a subtree opted in at runtime through `child(Car, id, props, { instance: true })` or `component('three', setup, { instance: true })` can defer it.

Each owner retains its native Group. The renderer validates assets, transforms, visibility and batch membership before using a group matrix as a mesh matrix. Native child access permanently switches that leaf to a real mesh, including during recursive Three.js traversal. No instance policy changes the meaning of a key. See the [runtime guide](../README.md#explicit-instancing) for the two counters.
