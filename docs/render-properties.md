# 基础渲染属性与增量更新

组件用 `component` 声明，setup 返回完整的 render 函数。框架在取得渲染结果后判断哪些旧结果还能用。业务代码无需设置脏标记。普通 props 里名为 `rotation` 的字段没有特殊含义。

## 属性属于谁

[RenderDirty](../src/render/dirty.ts) 定义 15 类影响。按位或合并同一帧的变更，一项变更可以同时影响变换、边界、合成和输入。每张表按所属对象单独维护。例如 Canvas 文字的 `color` 影响文字像素，Three.js 的材质颜色由原生材质管理。

| 入口 | 规则范围 | 如何更新 |
| --- | --- | --- |
| [Canvas 放置](../src/render/properties.ts) | 10 个放置记录字段，含派生范围 | 若命中子树或图像内容变化，且次序和几何不变，可以沿用遮挡索引。重新绑定新一帧的命中对象。 |
| [Canvas 绘图](../src/render/properties.ts) | 18 个 Brush 样式、5 个填充字段、8 个文字字段 | 回放可裁剪的矩形时检查样式的影响范围。字形和位图缓存匹配时同时核对背景、像素比例、字体、字体版本、内容、颜色、位置和对齐。 |
| [Three.js](../packages/motmot-three/src/properties.ts) | 49 条按对象类型区分的属性和方法 | 在世界矩阵、几何、材质、层级和相机等校验点判断能否复用绘制列表。通过校验后仅写入实际变化的实例矩阵。 |

### 旋转

识别规则取决于字段的归属。假设排班组件用 `rotation` 表示早班或晚班，组件可以直接根据它设置颜色。下面的组件在切换班次时保持尺寸和方向，信号变化时只需更新图形颜色。

```ts
import { component } from '@kinyo/ui';

const ShiftBadge = component<{ rotation: 'day' | 'night' }>('canvas', () =>
  function render({ ctx, props, width, height }) {
    ctx.fillStyle = props.rotation === 'night' ? 'blue' : 'red';
    ctx.fillRect(0, 0, width, height);
  }
);
```

Canvas 的 `child(props).rotate({ angle }).paste({ x, y })` 使用弧度，以贴图左上角为中心。放置时按四个顶点计算保守范围，额外保留两个物理像素。只在可以证明安全时跳过完全不可见的复制。旋转目标本身仍按顺序合成，距离足够远的其他组件可以直接更新。命中测试继续使用逆旋转，屏外组件仍执行状态维护与生命周期。这里没有给原生 UI 的 Style 增加 rotation 字段。

Three.js 的 `rotation`、`quaternion`、`position`、`scale` 和父变换共同决定世界矩阵。相同的最终实例数据无需重新写入。组件以外的代码直接改变原生对象后，调用 `await stage.invalidate()`。内核仍检查场景中的对象。颜色和贴图的变化可以复用绘制列表，纹理上传由 Three.js 处理。手动矩阵没有强制传播标记时先完整遍历，避免试探性更新消耗子树唯一的脏标记。

### 保守回退

- 文字度量、布局约束、百分比偏移、滚动列表直接子项的移动和未知 UI 样式均可能触发完整布局。样式 getter 留给正式布局读取。
- 原生 Canvas 上下文、任意回调、阴影、跨区域混合和无法确认的数值范围各自保留必要的完整绘制。旋转裁剪要求角度绝对值不超过 32 弧度，坐标绝对值与尺寸之和不超过 65536 个物理像素。
- 3D 表覆盖 Kinyo 保留绘制列表的校验范围。任意着色器、材质扩展和所有第三方字段没有逐项编译。特殊钩子、可见集合变化和不兼容的合批条件可触发重新收集或原生渲染。
- 这里优化的是渲染结果的应用。业务 render 仍可执行。没有拆分用户的 JavaScript 副作用，也没有改变组件的 key、状态归属或清理顺序。

## 增加一条规则

修改所属表，并在真正消费这个字段的地方检查影响范围。新增 UI、Brush、文字、填充或放置字段时，TypeScript 会校验表的完整性。Three.js 以已有原生类型校验键名，每条登记规则需要对应的变更用例。同步维护以下验证。

| 测试 | 检查内容 |
| --- | --- |
| [核心](../test/render-properties.test.ts) | 各字段的影响、缓存失效和遮挡索引 |
| [跨浏览器](../test/visual/cross/clipping.ts) | 原生 Canvas 全量重绘、旋转进出屏幕和嵌套命中 |
| [Three.js](../packages/motmot-three/properties.test.mjs) | 针对每条规则改变属性，与新建绘制列表对照 |
| [真实 WebGL](../packages/motmot-three/incremental.test.mjs) | 材质、贴图、实例矩阵和生命周期 |

完成依赖安装和构建后，可以在仓库根目录运行以下命令。最后一条要求旧工作区已构建出 dist/index.js，输出 27 帧逐像素对照和两版耗时。

```sh
npm run build
npm test -- --runInBand test/render-properties.test.ts test/element-cull.test.ts
npm test --prefix packages/native
npm run test:cross -- chromium firefox webkit
npm test --prefix packages/motmot-three
node test/visual/element-cull.mjs --rotation=0.01 --baseline=/path/to/previous/dist
```
