# Kinyo Three

[English](README.md) · **简体中文** · [示例源码](example/fleet.js) · [API](src/setup.ts)

用 Kinyo 组件搭建 Three.js 场景。在[千车试验场](https://yamiyang.github.io/kinyo/three/fleet/)，`Fleet` 复用 1,000 个 `Car` 实例，每辆车又包含四个 `Wheel` 实例。每个组件都有独立的状态和生命周期，Kinyo 会自动合批绘制满足条件的网格。

场景中也可以加入 Canvas 控件。在 [Signal Deck](https://yamiyang.github.io/kinyo/three/) 里拖动视角，3D 帧数会增加，面板重绘和纹理上传次数保持不变。调节频率或关闭电源，再看这两个计数如何变化。

## 运行示例

浏览器需要支持 **WebGL 2**。`motmot-three` 随仓库开发，尚未单独发布到 npm。从 Kinyo 仓库根目录执行以下命令。

```sh
npm run setup
npm run example --prefix packages/motmot-three
```

用浏览器直接打开 `packages/motmot-three/dist/index.html`，离线也能运行。在仓库根目录运行 `npm test --prefix packages/motmot-three` 即可执行浏览器测试。

## 点击旋转立方体

用 `component('scene', setup)` 定义场景，用 `component('three', setup)` 定义可复用的三维组件。项目已链接本地包时，直接从 `motmot-three` 导入 `component`。如果已从 `@kinyo/ui` 导入 `component`，再执行一次 `import 'motmot-three'` 注册这两个渲染目标。下方仓库示例直接导入本包的源码入口。

将示例保存为 `packages/motmot-three/example/cube.js`。每个实例只执行一次 setup，创建模型、声明信号并注册生命周期回调。返回的同步渲染函数读取 `yaw.value`。点击画布改变角度时，Kinyo 会自动调度下一帧。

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

在事件回调里更新信号。渲染函数可以读取信号、更新 Three.js 对象和声明子组件，渲染期间禁止写入信号。首次成功提交后调用 `onMount`。退出时调用 `app.destroy()`，框架会执行 `onCleanup`，释放信号与 `own(...)` 登记的资源。首次提交前被丢弃的实例也会执行清理。

从仓库根目录执行以下命令，再打开 `packages/motmot-three/dist/cube.html`。

```sh
cd packages/motmot-three
npx esbuild example/cube.js --bundle --alias:@kinyo/ui=motmot --outfile=dist/cube.js
printf '<!doctype html><body><script src="cube.js"></script>' > dist/cube.html
```

## 嵌套三维组件

在[千车试验场](https://yamiyang.github.io/kinyo/three/fleet/)选择一辆车，转动左前轮，切换到另一辆车再回来。每辆车都保有自己的转向角和车漆。切换逐个绘制和自动合批，会沿用同一棵组件树。[完整场景](example/fleet.js)由 1,000 辆车和 4,000 个独立的轮子组成。

下面只画出两辆车的车轮。每个 `Wheel` 有独立的 `group` 和转向信号。父组件通过 `child(组件, key, props)` 声明子组件，子组件的渲染函数直接接收最新的只读属性。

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

最后一行只让左车的左前轮转向。通过 `expose` 公开的信号或方法可以从实例的 `api` 访问。`find(组件, key)` 查找当前父级下的实例，找不到时返回 `undefined`。需要等这次更新完成时，在异步代码中调用 `await garage.whenRendered()`。

- **实例身份**由父组件、字符串 key 和组件定义共同确定。列表重排时使用车辆 ID，同一父组件内的重复 key 会报错。不同车辆可以都用 `FL`。
- **卸载**时让父组件停止声明对应 key。声明成功后，缺席或被换型的实例及其子树会销毁。重新声明会创建新状态。若外层声明抛错，已有实例得以保留，新挂载的替代实例会被清理。状态写入仍然有效，修复后可重试。用户回调的任意外部副作用不在回滚范围内。
- **共享资源**使用稳定的工厂函数，例如 `shared(tire)`。同一场景中的最后一个持有者销毁时释放资源。共享材质的修改会影响所有引用它的网格。需要独立颜色时可以切换到另一种材质，示例使用五种车漆。
- **自动合批**默认开启。可见的普通不透明叶子网格若引用同一几何体和同一兼容材质，就能跨父组件合批。分别创建的同值对象保持独立。透明材质、骨骼动画、自定义绘制钩子、投射或接收阴影、镜像或剪切等情况保留常规绘制。GPU 槽位会变化，应用应始终通过组件 key 定位对象。

## 选择渲染方式

| 入口 | 适用场景 | 渲染方式 |
| --- | --- | --- |
| `component('scene', setup)` | 独占根画布的场景 | 通过 `scene` 和 `camera` 配置场景，WebGL 直接绘制到可见画布。 |
| `component('three', setup)` | 嵌套、复用三维对象 | 每个实例都有局部 `group`，由所属场景统一绘制。 |
| `ThreeElement` | 在 Canvas 2D 组件树中嵌入三维视图 | 同一根节点共用 WebGL 渲染器，每次生成的三维画面会复制到 2D 图层。 |

`ThreeStage`、`ThreeComponent` 等类式 API 为已有项目保留。旧版 `createScene` 和 `createObject` 仍可使用，同时定义时优先调用 `render(context)`。新组件可直接使用上面的 setup 写法。

## 三维组件

在 [Kinyo 3D](https://yamiyang.github.io/kinyo/?lang=zh#/3d) 中，按下采样器的任意按键、拖动旋钮或拆开机身。查看[组件树](example/studio-model.js)和 [Canvas 波形屏](example/studio.js)如何协作。采样器只演示图形与交互，不输出声音。

打开 [3D 组件库](https://yamiyang.github.io/kinyo/three/components/?lang=zh)，拖动蓝色旋钮，点选屏幕上的柱子，或按下黑色按键。旋转机身后也能直接操作。可以查看[仪表源码](example/console.js)，或直接打开离线版 `dist/components/index.html`。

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

把三个控件封装成一个 `Meter`，它们共享一个数值信号。在已绑定 `bindControls` 的场景渲染函数中调用 `child(Meter, 'meter', {})` 即可复用。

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

### 完整面板示例

将下面的代码保存为 `example/panel.js`，按上文立方体示例的方式打包。控件正面朝向局部 +Z 轴，旋钮、开关、按键和柱状图都需要光源。每个舞台绑定一次指针事件，退出时调用 `app.destroy()` 释放监听器和资源。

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

自定义交互可以调用 `stage.pickObject(x, y)`，传入舞台逻辑坐标。命中结果的 `component` 是最近的所属组件，独立网格的这个字段为空。柱状图的 `hit.instanceId` 对应原数组下标。拾取按几何表面判断，不读取透明贴图的像素。

### 增量场景更新

`component('scene', setup)` 创建的舞台会为上次成功绘制的场景建立索引。独立子组件变化时，内核先检查受影响子树的变换、可见性和合批条件，确认实例位置有效后再写入矩阵。组件状态独立于实例槽位，换批或压缩槽位时仍按 key 保留身份。千车场景中，单轮转向只需检查车轮的组和网格，上传一个 64 字节矩阵。

在 setup 返回的渲染函数中更新组件自己的子树。如果从外部修改原生 Three.js 对象或直接改动其他分支，请调用 `await stage.invalidate()` 让内核重新检查整个场景。相机或根组件更新、可见集合变动、失败重试、特殊绘制等情况可能需要遍历整棵树。自定义绘制钩子、有绘制顺序要求或透明的对象保留 Three.js 常规绘制。嵌入 2D 树的 `ThreeElement` 继续沿用 Canvas 合成路径。

[属性失效规则](src/properties.ts) 只针对 Three.js 对象。内核用最终的世界矩阵统一检查位置、旋转、缩放和父级变换。相机静止时，根级刷新仍检查整个场景，通过校验便能复用绘制列表。此时只改共享材质的颜色或贴图可以省去全部实例矩阵写入，变化的纹理仍由 Three.js 上传。裁剪规则、层级或合批条件发生变化时，内核可能重新收集整个场景。

`stage.stats.incremental` 表示本帧是否复用绘制列表。与收集场景和尝试局部更新相关的节点访问次数记录在 `visitedNodes` 中，回退时包含额外遍历，不计场景根、祖先验证、共享资源检查及 Three.js 内部操作。实际重新写入的实例矩阵数量记录在 `updatedInstances` 中。

3D Direct 会把只依赖信号、没有子组件和放置记录的稳定叶组件加入同一帧的队列。每个组件仍按通知顺序执行渲染回调，独立追踪依赖并管理挂载和清理。父子同时更新、结构变化或分支失效时会回到完整的组件调度。

当至少 32 个稳定叶组件一起更新时，内核按本次通知顺序绑定一份执行计划。每个根只保留一份计划。使用配套的 [Kinyo Vite 插件](https://github.com/yamiyang/vite-plugin-kinyo) 和 TypeScript 5.9.3 或更新版本时，[构建编译器](compiler/README.md) 会自动为符合条件的 `component('three', setup)` 生成共享变换函数。同一个变换的实例还能一起执行编译后的循环。直接赋值、向量方法、条件表达式和辅助函数调用都保留原有的求值顺序。组件无需添加标注。没有构建插件时，内核仍会调度批量计划，并调用原始渲染函数。

编译函数直接修改现有 Three.js 对象。正常提交后，已有的旋转、局部矩阵和世界矩阵引用仍然有效。少量更新、依赖变化和带更新钩子的行可以走普通路径。渲染期间新增的依赖会进入本次事务，失败时不会发布。框架无法撤销应用在抛错前对外部对象所做的修改。

### 显式实例化

为重复出现的组件加一个选项，子组件会继承这项设置。下面两种写法任选其一。

```ts
// 仅在这个列表中启用
child(Car, car.id, car, { instance: true })

// 或者在定义处为所有 Car 启用
const Car = component('three', setupCar, { instance: true })
```

`key` 仍是每辆车自己的稳定字符串标识。每个组件独立持有信号、引用、挂载和清理回调。更改选项不会重新挂载原有的键。子级可以用 `{ instance: false }` 退出。已经创建的网格会继续保留，重新启用时存量引用依然有效。

启用 [Kinyo 编译器](compiler/README.md) 后，内核可以让 `group.add(new Mesh(shared(shape), shared(ink)))` 这样的叶节点直接使用父组的变换。每个组件始终持有真实的 Three.js Group。读取叶组件的 `.group`、访问其子列表或拾取到候选对象时，内核同步构造真实的 Mesh 并保留引用。遍历整棵树可能创建全部网格。未使用编译器、网格已被引用、材质透明、无法合批等情况走原生路径。

`stage.stats.virtualInstances` 是最近一帧中仍由组直接表示的叶网格数量。下方的 `cpuInstances` 只统计本帧通过共享模板执行的更新行数。可用[四组对照](bench/compare/program/README.md)检查两项指标。

### CPU 组件实例化

不同父组件下的同一种叶组件可以共用一份变换模板。编译器提取顶层属性字段，内核按实例身份绑定信号和原生对象。数值属性放入双精度数组，对象属性保留原引用。键或属性变化时，旧计划失效。即使更新顺序是 A、B、A，两种模板也会按通知顺序交错执行。

每个键独立执行 setup、挂载和清理。Group、网格、旋转和矩阵都保留各自的引用，内核逐项调用原来的辅助函数和原生方法。某行不符合条件时可以单独回退。CPU 模板与 GPU 合批分开判断，同一种变换也可以使用不同材质。

`stage.stats.cpuInstances` 记录本帧实际由 CPU 实例表执行的行数。[四方对照测试](bench/compare/program/README.md)同时保留完整组件树和手写单组件两种写法，方便核对两种状态管理方式的成本。

`stage.stats.programInstances` 统计本帧执行计划覆盖的组件数，`transformInstances` 是其中调用构建期共享函数的数量，`packedInstances` 进一步统计使用信号引用列的数量。`loopInstances` 统计在编译循环内执行的行。可用[编译器对照测试](bench/compare/program/README.md)分离构建优化的收益。

生成的循环把连续数字信号存入 `Float64Array`，仍在原表达式的位置读取每个公开的 `.value`。已有对象引用、替换过的 getter、`-0` 和 `NaN` 都保持原来的行为。写入对象等非数字值时，该信号退回普通存储。计划失效、换键和销毁时，最后一次写入的值仍可通过已有信号引用读取。

当通知顺序与上次一致时，队列只需推进游标。出现重复、部分或乱序写入时，内核按组件身份重建索引，依照首次通知顺序执行，保留各自最后一次写入的值。钩子和动态依赖仍可让单行切换到常规流程。所有组件成功更新后才会提交合并的实例缓冲区间。

内核在回调执行后校验单网格组的实例槽位。连续的同批实例达到 32 个时，从第一次批量更新起就能用一次循环校验和写入变换。稀疏、乱序和跨材质的变更可单独寻址，按物理槽位合并上传范围。`stage.stats.directInstances` 统计通过直接寻址校验的实例，包含 `compiledInstances` 统计的连续区间。两项都包含矩阵未变的实例。材质、层级、可见性等校验失败时重新收集。透明网格仍由 Three.js 排序和绘制。

内核把每个组件前 31 个本地信号的读取集合编码为位掩码。写入命中当前依赖时，同一帧只把该组件排队一次。对稳定叶组件，队列记录不可变的输入快照、原始回调与目标组。每次执行都重新记录读取集合，整次声明成功后才发布变动。跨组件读取、计算值及更多信号使用通用依赖图。继承时包装过的渲染函数会完整执行。

当子网格的局部变换是单位矩阵时，一次乘法可同时更新组和网格的两个独立世界矩阵。`stage.stats.fusedInstances` 统计使用这一操作的实例。矩阵引用、更新方法或变换改变时，内核重新校验，并按需使用 Three.js 原生更新。所有组件回调和检查完成后才提交实例缓冲区。

### 复测千车场景

在仓库根目录完成安装后运行以下命令。离线示例位于 `packages/motmot-three/dist/fleet/index.html`。

```sh
cd packages/motmot-three
npm run bench:fleet -- --hardware --rounds=6 --frames=16 --out=fleet.json
```

查看报告中的 `backend` 确认是否使用硬件。去掉 `--hardware` 使用 SwiftShader。基准交替测试同一场景的两个模式，仅在对照组关闭 `stage.batching`。分别记录同步提交和包含单像素读回的时间，两者都不代表显示器呈现时间。另开页面记录实际 WebGL 调用、缓冲区更新字节数和完整画面差异。实例变换的浮点计算顺序可能使边缘像素略有变化。

### 对照 React Three Fiber、React 和 Three.js

在 `packages/motmot-three` 中运行下列命令。React 和 Fiber 仅为开发依赖。先在仓库根目录构建内核，再安装本包锁定的依赖。

```sh
npm ci
npm run bench:compare -- --hardware --rounds=8 --warmup=6 --frames=16 --pacing --pictures=dist/frames --out=dist/three.json
npm run bench:compare -- --hardware --profile --rounds=4 --warmup=6 --frames=16 --out=dist/profile.json
node bench/compare/report.mjs dist/three.json dist/three-report.html dist/frames dist/profile.json
```

- **千车组件树**。三种写法都保留 1,000 个车组件和 4,000 个车轮组件。React DOM 负责挂载和卸载普通 Three.js 对象，Fiber 用 JSX 声明网格。两者均共享资源，以引用更新变换。Kinyo 使用同一个 `Fleet` 的独立组件信号，分别测量默认自动合批和关闭合批。相机、单轮、全轮同速和全轮独立转速分别计时。
- **手写优化**。原生 Three.js、React 和 Fiber 共用每个场景的手写模型。应用负责适用的实例化、裁剪和局部上传。Fiber 经 `useFrame` 更新，React DOM 分别测量每帧一次同步状态提交和直接通过引用驱动动画。Kinyo 仍由内核管理各个组件。替换键时，手写模型可以复用槽位，Kinyo 会执行新旧组件的生命周期。
- **计时**。每组用独立页面和 WebGL 上下文，轮换顺序。首次挂载从应用开始创建场景计到首次提交，含初始化和着色器工作，排除脚本加载执行。每帧单独记录提交与同步读回一个像素的耗时。加 `--pacing` 会另测无读回的连续帧间隔。读回含同步等待，帧间隔会受刷新率限制，均无法直接给出真实上屏时间。
- **耗时拆解**。单独用 `--profile` 在函数边界计时，拆出输入、组件更新、合批、Three.js 绘制和收尾的开销。只看框架对照时可以跳过第二次测试并省略生成报告命令的最后一个参数。
- **正确性**。正式计时前独立核对 RGBA、三角形、真实 WebGL 调用和更新上传字节数。同一种绘制方式要求像素完全一致。另比较千车实例化和普通网格，最多允许千分之一的像素有变化，且普通网格的 3×3 同色区域内不得变化。使用 `--auditOnly --auditFrames=24` 单跑每个操作连续 24 帧的校验，`--scenes=fleet,motion` 指定场景。`--hardware` 拒绝已知软件后端或无法识别的设备，去掉该参数使用 SwiftShader。

### 对照历史内核

对比两个支持 `component()` 的内核时，在旧工作区执行 `npm run build:core`，然后将下方的 `--base=ebcd725` 换成 `--snapshot=/旧工作区绝对路径`。两组共用当前组件和输入，只替换旧版的 `dist/esm` 与 `packages/motmot-three/src`。

如需测量首个完整场景，使用包含六轮或六的倍数轮、且已通过像素校验的 `--snapshot` 报告。以下命令为每版打开独立页面，从脚本注入计时，直到首个与参考图逐像素一致的 Chromium 合成帧。耗时包含脚本解析，不含下载。录屏采样可能错过一帧，其时间戳与浏览器的 FCP 指标不同。

```sh
node bench/compare/first-frame.mjs arena.json /path/to/previous visible.json
```

传入 `--base` 后，工具会在临时目录编译本地历史提交的内核及 3D 包。历史组运行保留的类式组件，当前组运行 `component` 组件和信号。两组使用相同的场景数据、更新输入和 Three.js 版本。差异包括 API 和内核两部分。第三组为手写优化的 Fiber。原生 Three.js 单独提供像素基准。历史版本需有兼容的 API 与构建配置。

```sh
npm run bench:compare -- --base=ebcd725 --hardware --rounds=9 --warmup=6 --frames=16 --pacing --pictures=dist/frames --out=dist/kernel.json
node bench/compare/report.mjs dist/kernel.json dist/kernel.html dist/frames
```

需要控制页面间的系统负载差异时，再做同帧复测。先在独立页面验证每一帧。复测会核对脚本哈希，按帧轮换三个版本的执行顺序，每组读回一个像素后再执行下一组。因为浏览器共享缓存，首次挂载以独立页面为准。

```sh
npm run bench:compare -- --snapshot=/path/to/before --hardware --rounds=6 --warmup=6 --frames=20 --auditFrames=26 --pictures=dist/frames --out=dist/arena.json
node bench/compare/matched.mjs dist/arena.json /path/to/before dist/matched.json
node bench/compare/report.mjs dist/matched.json dist/matched.html dist/frames
```

千车侧重重复资产。[风电小镇](bench/compare/mixed.js) 混用 1,778 个网格、7 份几何体和 14 份材质，包含多层联动、静态建筑和单件绘制。其余场景覆盖裁剪、增删、动画和透明排序。另有 [2D UI 对照](bench/ui/README.md)，比较 Fullscreen UIKit、React DOM 和 Kinyo 的首屏与更新。

### 同一套手写模型，三种宿主

使用 `--sameModel` 可以把框架入口开销与组件管理开销分开测。原生 Three.js 直接更新模型，Fiber 通过一个 `useFrame` 订阅更新，[Kinyo 手写版](bench/compare/motmot-hand.js) 每帧给一个根组件更新一次状态。三者共用实例缓冲、父级矩阵和变换算法。另列的 Kinyo 自动版保留每个对象独立的组件状态和生命周期。评估内核自动优化时请看自动版。

```sh
npm run bench:compare -- --sameModel --hardware --scenes=fleet --rounds=8 --warmup=6 --frames=16 --pacing --auditFrames=24 --out=dist/hosts.json --pictures=dist/host-frames
node bench/compare/report.mjs dist/hosts.json dist/hosts.html dist/host-frames
```

### 定位 4000 个独立车轮的更新开销

`--trace` 只测试千车场景。先在根目录执行 `npm run build:core`，再在本包目录运行以下命令。

```sh
npm run bench:compare -- --trace --hardware --rounds=8 --frames=24 --warmup=8 --auditFrames=12 --out=dist/fleet.json
```

- 以 `summary.fleet.variedWheels.motmot` 为正式耗时。`legacy` 在同一内核上运行类式组件，便于单独比较开发范式。对照组 `motmot-hand` 与 `fiber` 用同一份手写实例代码，两者都没有维护 4000 个响应式组件。
- `trace.clock` 记录整段计时，`trace.handClock` 单独记录手写循环。占比用总时长计算。各段中位数不可直接相加。`trace.beforeBatch` 是每帧输入和提交阶段（扣除合批与绘制）的和，再取分位数。
- `trace.counts` 只在像素校验页计数。另开页面采样原始生产构建，`trace.self` 列出更新调用栈内的独占采样占比。JIT 内联可能把成本归给调用者。原始 Chromium CPU 记录与源码映射在 `dist/fleet.json.cpu/`。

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

- 用 `own(...)` 标记由当前组件独占的资源，组件销毁时 Kinyo 会释放它们。共享资源交给其所有者管理。卸载整个应用时调用 `app.destroy()`。
- 在兼容的类式 `ThreeStage` 中调用 `this.panel(Component, options, props)` 注册子组件，返回固定分辨率的 `CanvasTexture`。示例面板为 960 × 560 逻辑像素，采用 2 倍像素比。面板更新时会上传整张 1920 × 1120 纹理。

## 从三维场景点击控件

把舞台的逻辑坐标传给 `pickPanel`。它会找到最近的可见网格，将纹理坐标换算成面板坐标，再通过 Kinyo 的组件树找到子控件。控件照常用 `addEventListener` 监听事件。

```js
stage.addEventListener('click', ({ x, y, event }) => {
  const hit = stage.pickPanel(x, y)
  hit?.dispatch(event)
})
```

支持使用默认 UV 通道和 `material.map` 的网格。拾取按几何体判断遮挡，不检测透明像素或自定义着色器。可传入第三个参数限定搜索的场景分支。示例只检测设备屏幕，并比较按下和抬起时的 `hit.target`，防止拖动视角时误触按钮。
