# Kinyo Inspector

[简体中文](#画布检查器)

This entry is available in the source build and in a starter built from this revision.

Use the optional development entry with a native app or a mounted render node. Pass the instance returned by `createApp` to inspect its Canvas layers and visible semantic regions. The app closes the inspector and releases its listeners on unmount.

```ts
import { Button, createApp } from '@kinyo/ui'

const canvas = document.querySelector('canvas')!
const app = createApp(canvas)
app.render(Button({ text: 'Save', onClick: () => console.log('saved') }))

if (import.meta.env.DEV) {
  const { installInspector } = await import('@kinyo/ui/inspector')
  installInspector(app)
}
```

Install one inspector per page. For several roots, call `installInspector([first, second], options)`. For `Mot`, use `app.use(inspectorPlugin(options))` from the same entry. This covers all roots and disposes the tool on `app.destroy()`. Ordinary imports from `@kinyo/ui` and `@kinyo/ui/core` omit the inspector. Guard the import itself with a compile-time flag to omit it from your production bundle.

- **Ctrl/⌘ + Shift + F8** opens the panel with nothing selected. Keep using the canvas normally while checking **Root paints** for each root's rate, last draw time and total. **Flash paints** works with or without a selection.
- Hover a tree item to preview its bounds. Select it in the tree, or turn on **Pick element** and click or tap the canvas. Picking intercepts the canvas action and ends on selection. **Clear selection** returns to the overview. A disappearing selection clears automatically. Each press of **Escape** takes the first applicable action: stop picking, clear the selection, or close the panel.
- Drag the header to float; resize from the dock edge or floating corner. On narrow screens the dock moves to the bottom.
- The handle exposes `isOpen`, `open()`, `close()`, `toggle()` and `destroy()`. Pass `shortcut: false` or a `(event: KeyboardEvent) => boolean` predicate to change the shortcut. Use `onOpenChange(open)` to start and stop collecting layout data. Closing removes the overlay, timers and draw instrumentation; only the configured shortcut remains.
- `regions` supplies current, read-only rectangles. Coordinates are logical pixels relative to the owner or the containing region. Nest `children` under a viewport and subtract its scroll offset from their positions. Clipping follows the parent rectangles. Marks above components take precedence; the last matching sibling wins. Use static names without user data. Raw context paths, arbitrary transforms and Worker scenes are outside the placement tree.
- Copy a placement path or a primitive prop/state value. Previews skip accessors, summarize objects and mask common credentials and input values. Keep application secrets out of labels and diagnostic data. Clipboard access requires a secure context.
- **Flash paints** outlines recently drawn components. Counts start when a component is observed. The rate covers the preceding second. Last time sums synchronous layer draws in the latest painted revision, including child work inside those calls. Layers also show their individual counts and last times. These measurements exclude final multi-layer composition and GPU presentation. Marked regions display their owner's statistics; repeated placements share one component's measurements.

## 画布检查器

将 `createApp` 返回的应用传给检查器，可以查看画布图层和当前可见的语义区域。应用卸载时会自动清理检查器。请用编译期开发开关包住整个 `import('@kinyo/ui/inspector')`，常规的 `@kinyo/ui` 和 `@kinyo/ui/core` 入口不会引入检查器。每个页面只安装一个检查器，多根节点用 `installInspector([first, second], options)` 一起传入。使用 `Mot` 时，可从同一入口导入 `inspectorPlugin`，调用 `app.use(inspectorPlugin(options))` 检查所有根节点。`app.destroy()` 会自动清理插件。单独安装时请在销毁根节点前调用 `tool.destroy()`。

- 按 **Ctrl/⌘ + Shift + F8** 打开面板，默认不选中任何组件。可以照常操作画布，同时在 **Root paints** 查看各根节点的每秒重绘次数、最近耗时和累计次数。空选时也能打开 **Flash paints** 查看重绘高亮。
- 悬停树节点可临时预览边界。点击树节点即可选中，也可先开启 **Pick element**，再点击或轻触画布。拾取会拦截这次画布操作，选中后自动退出。点 **Clear selection** 可清空选择、回到总览；选中的节点消失时也会自动清空。每次按 **Esc** 依次执行当前适用的第一项操作：退出拾取、清空选择、关闭面板。
- 拖动标题栏可切换到悬浮模式，拖动停靠边缘或悬浮窗右下角可调整大小。小屏默认停靠在底部。
- 可用 `isOpen` 读取状态，调用 `open()`、`close()`、`toggle()` 控制面板。`shortcut` 可设为 `false` 或自定义键盘事件判断函数。可在 `onOpenChange(open)` 里控制应用侧的布局采集。关闭时会移除高亮、定时器和绘制计时，只保留配置的快捷键。
- `regions` 返回当前手绘区域。位置和尺寸使用逻辑像素，原点是所属组件或父区域的左上角。滚动内容可放在视口区域的 `children` 中，位置减去滚动偏移量，超出父区域的部分自动裁剪。手绘区域优先于所属组件的子组件；同级重叠时最后一项优先。请使用不含用户数据的固定名称。原生路径、任意上下文变换和 Worker 场景的布局需要应用自行提供。
- 可复制路径和简单属性值。面板跳过访问器，复杂对象只显示类型，常见凭据字段与输入值会被遮蔽。请避免在标签和诊断数据中存放机密。复制功能需要安全上下文。
- **Flash paints** 高亮近期重绘的组件。计数从开始观察该组件时起算，频率统计过去一秒。最近一次耗时为该次更新中各绘制层的同步执行时间之和，包含期间调用的子组件绘制。各层单列次数及最近耗时。多层最终合成和 GPU 呈现不计入。手绘区域显示所属组件的统计，同一组件的多次贴图共享计数。
