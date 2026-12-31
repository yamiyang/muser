# Motmot Three

[English](README.md) · **简体中文** · [示例源码](example/main.js) · [API](src/index.ts)

用 Motmot 组件搭建 Three.js 场景。在[千车试验场](https://yamiyang.github.io/motmot/three/fleet/)，`Fleet` 复用 1,000 个 `Car` 实例，每辆车又包含四个 `Wheel` 实例。每个组件都有独立的状态和生命周期，Motmot 会自动合批绘制满足条件的网格。

场景中也可以加入 Canvas 控件。在 [Signal Deck](https://yamiyang.github.io/motmot/three/) 里拖动视角，3D 帧数会增加，面板重绘和纹理上传次数保持不变。调节频率或关闭电源，再看这两个计数如何变化。

## 运行示例

浏览器需要支持 **WebGL 2**。`motmot-three` 随仓库开发，尚未单独发布到 npm。从 Motmot 仓库根目录执行以下命令。

```sh
npm run setup
npm run example --prefix packages/motmot-three
```

用浏览器直接打开 `packages/motmot-three/dist/index.html`，离线也能运行。在仓库根目录运行 `npm test --prefix packages/motmot-three` 即可执行浏览器测试。

## 三维组件

在 [Motmot 3D](https://yamiyang.github.io/motmot/?lang=zh#/3d) 中，按下采样器的任意按键、拖动旋钮或拆开机身。查看[组件树](example/studio-model.js)和 [Canvas 波形屏](example/studio.js)如何协作。采样器只演示图形与交互，不输出声音。

打开 [3D 组件库](https://yamiyang.github.io/motmot/three/components/?lang=zh)，拖动蓝色旋钮，点选屏幕上的柱子，或按下黑色按键。旋转机身后也能直接操作。可以查看[仪表源码](example/console.js)，或直接打开离线版 `dist/components/index.html`。

- `Knob3D` 和 `Switch3D` 分别接收 `value`（0 到 1）和 `checked`。在 `onChange` 中把新值写回状态。
- `Button3D` 支持 `label` 和 `onPress`。按下并在同一按键内松开才会触发，移出松开或取消不会触发。
- `Label3D` 显示单行文字。改变颜色或高度时复用文字纹理，标签不拦截点击。
- `BarSeries3D` 接收归一化的 `values` 和可选的 `highlight` 索引。更新时传入新数组。一次绘制可以显示整组柱子，单个数值变化只需更新对应的实例数据。

### 滑杆、触控板与读数

| 组件 | 局部尺寸 | 受控属性 |
| --- | --- | --- |
| `Slider3D` | 2.4 × 0.44 | `value` 从左侧的 0 到右侧的 1，可选步长 `step`，通过 `onChange(value)` 接收新值 |
| `Segmented3D` | 2.4 × 0.56 | `options` 是短文字数组，`value` 是从 0 开始的下标，选择时触发 `onChange(index)` |
| `Pad3D` | 1.8 × 1.8 | `value: { x, y }` 和 `onChange(point)`。左下角为原点，两轴分别向右、向上从 0 增至 1 |
| `Progress3D` | 2.4 × 0.18 | 只读的 `value` 取值从 0 到 1，进度从左侧开始填充 |
| `Indicator3D` | 直径 0.24 | 当 `active` 为真时点亮灯芯 |

五个组件都以局部 XY 平面的原点为中心。可以平移、旋转、缩放组件的 `group` 或其父级。点按轨道会直接定位，抓住滑块拖动则保留原来的接触点，面板倾斜时也一样。分段选项需要在原选项内松开才会触发，系统启用减少动态效果时直接切换。

在回调中把新值写回父组件状态。修改坐标或选项时传入新对象或新数组，空数组表示清除选项。五个组件都支持 `ControlTheme3D`，可按需指定 `surface`、`track`、`ink` 和 `accent`。单个组件可以通过 `color` 覆盖强调色。默认材质和几何体在场景内共享，自定义颜色由各组件独立管理。

例如，在舞台上绑定 `bindControls` 并初始化数值状态 `level`，在更新函数中声明三个共享该状态的组件。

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

### 完整面板示例

将下面的代码保存为 `example/panel.js`，按下文立方体示例的方式打包。控件正面朝向局部 +Z 轴，旋钮、开关、按键和柱状图都需要光源。每个舞台绑定一次指针事件，退出时调用 `app.destroy()` 释放监听器和资源。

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

自定义交互可以调用 `stage.pickObject(x, y)`，传入舞台逻辑坐标。命中结果的 `component` 是最近的所属组件，独立网格的这个字段为空。柱状图的 `hit.instanceId` 对应原数组下标。拾取按几何表面判断，不读取透明贴图的像素。

## 选择渲染方式

| 组件 | 适用场景 | 渲染成本 |
| --- | --- | --- |
| `ThreeStage` | 3D 场景独占根画布 | WebGL 直接渲染到可见画布。 |
| `ThreeElement` | 3D 视图与普通 Canvas 2D 组件混排 | 同一个 2D 根节点下的组件共享 WebGL 渲染器。每次生成新的 3D 画面，都要拷贝到 2D 图层。 |
| `ThreeComponent` | 嵌套复用的 3D 对象，也可以继续声明子组件 | 对象加入父级场景，共用一次场景绘制。 |

三种组件都用 Motmot 的 `render(context)` 初始化。使用 TypeScript 时，场景和视图的参数类型为 `SceneContext`，提供 `scene` 和 `camera`。嵌套组件使用 `ObjectContext`，获得自己的 `group`。两种上下文都提供 `own` 和 `shared` 来管理资源。

旧版 `createScene` 和 `createObject` 仍可使用。迁移时将方法改成公开的 `render`，保留原参数和返回值。同时定义新旧方法时，优先调用 `render`。

## 点击旋转立方体

将下面的代码保存为 `packages/motmot-three/example/cube.js`。在 `render` 中创建一次场景，在它返回的同步函数中读取 props 和 state。读取过的值发生变化时，Motmot 会自动调度下一帧。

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

从仓库根目录执行以下命令，再打开 `packages/motmot-three/dist/cube.html`。

```sh
cd packages/motmot-three
npx esbuild example/cube.js --bundle --outfile=dist/cube.js
printf '<!doctype html><body><script src="cube.js"></script>' > dist/cube.html
```

## 嵌套三维组件

在[千车试验场](https://yamiyang.github.io/motmot/three/fleet/)选择一辆车，转动左前轮，切换到另一辆车再回来。每辆车都保有自己的转向角和车漆。切换逐个绘制和自动合批，会沿用同一棵组件树。[完整场景](example/fleet.js)由 1,000 辆车和 4,000 个独立的轮子组成。

最小示例如下。用上面的挂载方式创建 `Garage`。每个 `ThreeComponent` 有自己的 `group`、`props` 和 `state`，在 `render` 中构建模型，在返回的同步函数中声明子组件并读取会变化的数据。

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

挂载后，执行 `await garage.childMap.left.childMap.FL.setState({ steer: 0.5 })` 只会转动左车的左前轮。原生舞台上，独立的状态更新可以跳过不依赖该状态的父级声明。相机移动时仍会提交场景绘制。

- **实例身份**由父组件、字符串 key 和构造函数共同确定。列表重排时使用车辆 ID，同一父组件内的重复 key 会报错。不同车辆可以都用 `FL`。
- **卸载**时让父组件停止声明对应 key。声明成功后，缺席或被换型的实例及其子树会销毁。重新声明会创建新状态。若外层声明抛错，已有实例得以保留，新挂载的替代实例会被清理。状态写入仍然有效，修复后可重试。用户回调的任意外部副作用不在回滚范围内。
- **共享资源**使用稳定的工厂函数，例如 `shared(tire)`。同一场景中的最后一个持有者销毁时释放资源。共享材质的修改会影响所有引用它的网格。需要独立颜色时可以切换到另一种材质，示例使用五种车漆。
- **自动合批**默认开启。可见的普通不透明叶子网格若引用同一几何体和同一兼容材质，就能跨父组件合批。分别创建的同值对象保持独立。透明材质、骨骼动画、自定义绘制钩子、投射或接收阴影、镜像或剪切等情况保留常规绘制。GPU 槽位会变化，应用应始终通过组件 key 定位对象。

### 增量场景更新

原生 `ThreeStage` 会为上次成功绘制的场景建立索引。独立子组件变化时，内核先检查受影响子树的变换、可见性和合批条件，确认实例位置有效后再写入矩阵。组件状态独立于实例槽位，换批或压缩槽位时仍按 key 保留身份。千车场景中，单轮转向只需检查车轮的组和网格，上传一个 64 字节矩阵。

在 `render` 返回的函数中更新组件自己的子树。如果从外部修改原生 Three.js 对象或直接改动其他分支，请调用 `await stage.invalidate()` 让内核重新检查整个场景。相机或根组件更新、可见集合变动、失败重试、特殊绘制等情况可能需要遍历整棵树。自定义绘制钩子、有绘制顺序要求或透明的对象保留 Three.js 常规绘制。嵌入 2D 树的 `ThreeElement` 继续沿用 Canvas 合成路径。

`stage.stats.incremental` 表示本帧是否复用绘制列表。与收集场景和尝试局部更新相关的节点访问次数记录在 `visitedNodes` 中，回退时包含额外遍历，不计场景根、祖先验证、共享资源检查及 Three.js 内部操作。实际重新写入的实例矩阵数量记录在 `updatedInstances` 中。

### 复测千车场景

在仓库根目录完成安装后运行以下命令。离线示例位于 `packages/motmot-three/dist/fleet/index.html`。

```sh
cd packages/motmot-three
npm run bench:fleet -- --hardware --rounds=6 --frames=16 --out=fleet.json
```

查看报告中的 `backend` 确认是否使用硬件。去掉 `--hardware` 使用 SwiftShader。基准交替测试同一场景的两个模式，仅在对照组关闭 `stage.batching`。分别记录同步提交和包含单像素读回的时间，两者都不代表显示器呈现时间。另开页面记录实际 WebGL 调用、缓冲区更新字节数和完整画面差异。实例变换的浮点计算顺序可能使边缘像素略有变化。

### 跨场景对照

在 `packages/motmot-three` 目录执行下面的命令。指定 `--base` 时，本地 Git 历史需要包含该版本。去掉它可直接对照当前内核与手写 Three.js。

```sh
npm run bench:scenes -- --hardware --rounds=6 --frames=24 --base=8cd3307 --out=scenes.json
```

| 场景 | 每帧的任务 | 手写 Three.js 的做法 |
| --- | --- | --- |
| [粒子运动](bench/motion.js) | 4,096 个独立位置和朝向 | 复用一个临时对象，整批上传实例矩阵 |
| [仓库穿行](bench/corridor.js) | 相机穿过 3,520 个静态物件 | 预计算包围球，分段剔除并压紧可见实例 |
| [组件替换](bench/churn.js) | 1,040 个对象中每帧替换 52 个 key | 回收对应实例槽位，更新一个连续区间 |
| [透明叠加](bench/churn.js) | 交叠的半透明物体，每帧转动 52 个 | 保留普通网格和排序，只改变化的世界矩阵 |

每个场景先用独立页面比对首帧和后续六帧的全部像素与三角形数。计时轮流切换运行顺序，每次新建页面和 WebGL 上下文，排除网页加载，保留初始化和首次绘制耗时。每轮去掉前三帧更新，报告中位数和 P95。手写版针对各自的场景简化了状态和生命周期管理。两边的目标画面一致，应用层能力有差异。

相机移动时，如果之前没有对象被裁掉且所有包围球中心的包围盒仍在视野内，内核尝试沿用绘制列表。它仍然检查对象、变换和材质。可见集合经常变化时直接重新收集。独立更新先暂存变化的矩阵区间，整批校验成功后才修改实例缓冲区。

## 资源和纹理

- 用 `own(...)` 标记由当前组件独占的资源，组件销毁时 Motmot 会释放它们。共享资源交给其所有者管理。卸载整个应用时调用 `app.destroy()`。
- 在 `ThreeStage` 中调用 `this.panel(Component, options, props)` 注册子组件，返回固定分辨率的 `CanvasTexture`。示例面板为 960 × 560 逻辑像素，采用 2 倍像素比。面板更新时会上传整张 1920 × 1120 纹理。

## 从三维场景点击控件

把舞台的逻辑坐标传给 `pickPanel`。它会找到最近的可见网格，将纹理坐标换算成面板坐标，再通过 Motmot 的组件树找到子控件。控件照常用 `addEventListener` 监听事件。

```js
stage.addEventListener('click', ({ x, y, event }) => {
  const hit = stage.pickPanel(x, y)
  hit?.dispatch(event)
})
```

支持使用默认 UV 通道和 `material.map` 的网格。拾取按几何体判断遮挡，不检测透明像素或自定义着色器。可传入第三个参数限定搜索的场景分支。示例只检测设备屏幕，并比较按下和抬起时的 `hit.target`，防止拖动视角时误触按钮。
