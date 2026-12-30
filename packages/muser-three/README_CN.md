# Muser Three

[English](README.md) · **简体中文** · [示例源码](example/main.js) · [API](src/index.ts)

把 Three.js 场景和 Canvas 控件放进同一棵 Muser 组件树。在 [Signal Deck](https://yamiyang.github.io/muser/three/) 里拖动视角，3D 帧数会增加，面板重绘和纹理上传次数保持不变。调节频率或关闭电源，再看这两个计数如何变化。

## 运行示例

浏览器需要支持 **WebGL 2**。`muser-three` 随仓库开发，尚未单独发布到 npm。从 Muser 仓库根目录执行以下命令。

```sh
npm run setup
npm run example --prefix packages/muser-three
```

用浏览器直接打开 `packages/muser-three/dist/index.html`，离线也能运行。在仓库根目录运行 `npm test --prefix packages/muser-three` 即可执行浏览器测试。

## 选择渲染方式

| 组件 | 适用场景 | 渲染成本 |
| --- | --- | --- |
| `ThreeStage` | 3D 场景独占根画布 | WebGL 直接渲染到可见画布。 |
| `ThreeElement` | 3D 视图与普通 Canvas 2D 组件混排 | 同一个 2D 根节点下的组件共享 WebGL 渲染器。每次生成新的 3D 画面，都要拷贝到 2D 图层。 |

## 点击旋转立方体

将下面的代码保存为 `packages/muser-three/example/cube.js`。在 `createScene` 中创建一次场景，在它返回的同步函数中读取 props 和 state。读取过的值发生变化时，Muser 会自动调度下一帧。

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

从仓库根目录执行以下命令，再打开 `packages/muser-three/dist/cube.html`。

```sh
cd packages/muser-three
npx esbuild example/cube.js --bundle --outfile=dist/cube.js
printf '<!doctype html><body><script src="cube.js"></script>' > dist/cube.html
```

## 资源和纹理

- 用 `own(...)` 标记由当前组件独占的资源，组件销毁时 Muser 会释放它们。共享资源交给其所有者管理。卸载整个应用时调用 `app.destroy()`。
- 在 `ThreeStage` 中调用 `this.panel(Component, options, props)` 注册子组件，返回固定分辨率的 `CanvasTexture`。示例面板为 960 × 560 逻辑像素，采用 2 倍像素比。面板更新时会上传整张 1920 × 1120 纹理。

## 从三维场景点击控件

把舞台的逻辑坐标传给 `pickPanel`。它会找到最近的可见网格，将纹理坐标换算成面板坐标，再通过 Muser 的组件树找到子控件。控件照常用 `addEventListener` 监听事件。

```js
stage.addEventListener('click', ({ x, y, event }) => {
  const hit = stage.pickPanel(x, y)
  hit?.dispatch(event)
})
```

支持使用默认 UV 通道和 `material.map` 的网格。拾取按几何体判断遮挡，不检测透明像素或自定义着色器。可传入第三个参数限定搜索的场景分支。示例只检测设备屏幕，并比较按下和抬起时的 `hit.target`，防止拖动视角时误触按钮。
