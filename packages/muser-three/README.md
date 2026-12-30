# Muser Three

**English** · [简体中文](README_CN.md) · [Example source](example/main.js) · [API](src/index.ts)

Put a Three.js scene and its Canvas controls in one Muser component tree. In [Signal Deck](https://yamiyang.github.io/muser/three/), drag to orbit the camera and watch the 3D frame count rise. The panel redraw and texture upload counts stay constant. Adjust the frequency or switch the device off to see both counts rise.

## Run the demo

The demo requires **WebGL 2**. `muser-three` is developed in this repository and has no standalone npm release. Start at the Muser repository root.

```sh
npm run setup
npm run example --prefix packages/muser-three
```

Open `packages/muser-three/dist/index.html` directly in a browser. It works offline. Run the browser tests from the repository root with `npm test --prefix packages/muser-three`.

## Choose a renderer

| Component | Use it for | Rendering cost |
| --- | --- | --- |
| `ThreeStage` | A 3D scene that owns the root canvas | WebGL renders directly to the visible canvas. |
| `ThreeElement` | A 3D view alongside ordinary Canvas 2D elements | Components under one 2D root share a WebGL renderer. Each new 3D frame is copied into a 2D layer. |

## Click to turn a cube

Save this as `packages/muser-three/example/cube.js`. Build the scene once in `createScene`. Read reactive props and state in the synchronous function it returns. Muser schedules a frame when a value it reads changes.

```js
import { Muser } from 'muser'
import { BoxGeometry, Mesh, MeshNormalMaterial } from 'three'
import { ThreeStage } from '../src/index.ts'

class Cube extends ThreeStage {
  state = { yaw: 0.4 }

  createScene({ scene, camera, own }) {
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
const app = new Muser([cube])
app.render()
```

From the repository root, bundle the example and open `packages/muser-three/dist/cube.html`.

```sh
cd packages/muser-three
npx esbuild example/cube.js --bundle --outfile=dist/cube.js
printf '<!doctype html><body><script src="cube.js"></script>' > dist/cube.html
```

## Resources and textures

- Wrap resources owned by the component in `own(...)`. Muser disposes them when the component is destroyed. Keep shared resources under their owner's control. Call `app.destroy()` when unmounting.
- In a `ThreeStage`, `this.panel(Component, options, props)` registers a child and returns a fixed-resolution `CanvasTexture`. The demo uses 960 × 560 logical pixels at 2×. Updating the panel uploads the entire 1920 × 1120 texture.

## Clicking a control in 3D

Pass logical stage coordinates to `pickPanel`. It finds the nearest visible mesh, maps its texture coordinates to the panel and locates the child in the Muser tree. Controls keep their ordinary `addEventListener` handlers.

```js
stage.addEventListener('click', ({ x, y, event }) => {
  const hit = stage.pickPanel(x, y)
  hit?.dispatch(event)
})
```

Picking supports meshes with a standard `material.map` and the default UV channel. Occlusion is geometric. Transparent pixels and custom fragment shaders are not evaluated. Pass a scene subtree as the third argument to limit the search. The demo picks only the device screen and compares `hit.target` on press and release to avoid clicks while orbiting.
