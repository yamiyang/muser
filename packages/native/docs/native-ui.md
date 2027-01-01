# From web UI to native Kinyo

Use the public exports from `@kinyo/ui` with `jsxImportSource: "@kinyo/ui"`. These examples use the native JSX runtime. See [中文速查](#中文速查) for a migration checklist. A single canvas owns painting, scrolling, focus and hit testing.

## Choose an entry point

- Import `createApp`, `component`, layout primitives and all UI components directly from `@kinyo/ui` in JSX and TypeScript. The app installs focus, selection, popup and accessibility services on its canvas. The `@kinyo/ui/controls` entry exports the same functions.
- Use `@kinyo/ui/runtime` to build a library or a canvas without the standard controls. When mounting the UI library through this entry, pass `{controls: uiHost}` to `createApp` and import `uiHost` from `@kinyo/ui/controls`. Each app has its own adapter.
- Use `component('layer', setup, options)` for a custom canvas leaf. Read props and signals inside its painter. Use `onMount` for resources, `beforePaint` to sync them and `onCleanup` for disposal. Keep `measureContent` and `resolveStyle` pure. For manual placement inside another painter use `useRenderNode` from `@kinyo/ui/core` and surfaces from `@kinyo/ui/layers`.

```tsx
/** @jsxImportSource @kinyo/ui */
import { createApp, component, Row, Button, Slider } from '@kinyo/ui'

const Volume = component(({ signal }) => {
  const level = signal(40)
  return () => (
    <Row height={44} gap={12} alignItems="center">
      <Slider flex={1} value={level.value} min={0} max={100}
        semantics={{ name: 'Volume' }} onChange={v => level.value = v} />
      <Button className="px-4 py-2" onClick={() => level.value = 0}>
        Mute
      </Button>
    </Row>
  )
})

const app = createApp(document.querySelector('canvas')!, { width: 320, height: 44 })
app.render(<Volume />)
```

`p-4` sets all four insets to 16 logical pixels. It replaces the default padding on each side. `pl-8` and `pr-8` shift the button label in opposite directions. The whole outer box stays clickable. Input and Textarea use their resolved padding for wrapping, caret placement and pointer selection. Themed controls still have their own visual props. Use Pressable with child nodes for custom content.

## Show actions on hover or tap

The outer row owns hover. Walking from text to a button keeps the pointer inside the row. Touch toggles a separate flag. The fixed action slot keeps line breaks stable. Give each message a stable key when mapping a history.

```tsx
/** @jsxImportSource @kinyo/ui */
import { component, Row, View, Text, Pressable } from '@kinyo/ui'

type MessageProps = { body: string, reply: () => void, copy: () => void }
export const Message = component<MessageProps>(({ signal }) => {
  const hover = signal(false)
  const tapped = signal(false)
  return ({ body, reply, copy }) => (
    <Row className="items-center gap-2" onHoverChange={v => hover.value = v}>
      <View className="flex-1 rounded-xl bg-slate-100 px-3 py-2"
        onClick={e => {
          if (e.pointerType === 'touch') tapped.value = !tapped.value
        }}>
        <Text selectable>{body}</Text>
      </View>
      <Row width={104} gap={8}>
        {(hover.value || tapped.value) && <>
          <Pressable label="Reply" width={48} height={36} onClick={reply}>
            <Text>Reply</Text>
          </Pressable>
          <Pressable label="Copy" width={48} height={36} onClick={copy}>
            <Text>Copy</Text>
          </Pressable>
        </>}
      </Row>
    </Row>
  )
})
```

For keyboard-only users, keep a visible option to reveal the actions, or display them unconditionally. A hidden action cannot take focus.

| Familiar web task | Native JSX |
| --- | --- |
| Arrange a flex container | `Row`, `Column` or `View`. `Grid columns={2} gap={8}` wraps arbitrary children into equal width cells. The tallest cell sizes each row. |
| Enter and leave a subtree | `onHoverChange(boolean)`, `onPointerEnter`, `onPointerLeave` on View, Row, Column, ScrollView or Paint. Touch does not synthesize hover. |
| Handle a gesture | `onPointerDown/Move/Up/Cancel` and `onClick`. Use `e.x`, `e.y` relative to the current node, `e.pointerType`, `e.event`, `e.stopPropagation()` and `e.preventDefault()`. |
| Activate an icon or a whole row | `Pressable label="…"` provides a button name, focus, pressed state, disabled behavior and keyboard activation. Its content is decorative. Keep other interactive controls as siblings. |
| Render mixed text | `<RichText runs={[{ text: 'Code', code: true }, { text: 'Docs', onClick: showDocs }]} />`. Runs accept bold, italic, strike, color and backgroundColor. Selection is on by default. Tab focuses a link and Enter activates it. |
| Size a name followed by a badge | In a Row, use `<Typography text={text} font={font} maxLines={1} />`. Omit width. For custom drawing use `app.measureText(text, '500 14pr system-ui')` in logical pixels after fonts load. |
| Draw a card | `borderColor`, `borderWidth`, `borderBottomWidth`, `borderTopLeftRadius` and corresponding edges/corners. `overflow="hidden"` clips children. Borders paint inside the box. |

Pointer events bubble through containers. Enter and leave follow ancestry. A control or inline link handles its own activation so a click on it does not also trigger a container action. For custom controls use the semantic API described in [accessibility](semantics.md).

## Controlled overlays and choices

Place one Dialog last at the root so its backdrop covers the canvas. Pass a child function to defer even constructing the nodes until the panel opens. Store values that must survive closing outside the conditional content.

```tsx
/** @jsxImportSource @kinyo/ui */
import { createApp, component, signal, Button, Dialog, Collapse, Text,
  Checkbox, RadioGroup, Grid } from '@kinyo/ui'

export function mountSettings(canvas: HTMLCanvasElement) {
  const app = createApp(canvas)
  const open = signal(false)
  const Settings = component(({ signal }) => {
    const more = signal(false)
    const alerts = signal(true)
    const mode = signal('all')
    return () => (
      <Dialog label="Settings" open={open.value} onClose={() => open.value = false}>
        {() => <Collapse label="Notifications" title={<Text>Notifications</Text>}
          open={more.value} onChange={v => more.value = v}>
          {() => <Grid columns={2} gap={8}>
            <Checkbox label="Alerts" description="Show notifications"
              checked={alerts.value} onChange={v => alerts.value = v} />
            <RadioGroup value={mode.value} onChange={v => mode.value = v}
              options={[{ value: 'all', label: 'All' },
                { value: 'mentions', label: 'Mentions', description: 'Only when tagged' }]} />
          </Grid>}
        </Collapse>}
      </Dialog>
    )
  })
  app.render(<Button onClick={() => open.value = true}>Settings</Button>, <Settings />)
  return app
}
```

The panel scrolls internally. Tab stays inside. Escape closes an open menu before the dialog. Closing restores the previous control when it still exists. Collapsed content unmounts and runs cleanup. Grid creates rows, so keys identify siblings within a row. Keep durable values by item ID when reordering cells between rows.

## Utilities

Import `style` from `@kinyo/ui`. Use `className="rounded-xl px-3 py-2 bg-white dark:bg-slate-900 hover:bg-blue-500"` on native nodes, or `style('w-1/2 gap-2')` for a style snapshot. See the [utility reference](utilities.md) for supported classes, inherited text styles, breakpoints and group interactions.

## Long histories

Use stable message IDs and `<ScrollView height={320} followEnd maintainVisibleContentPosition>`. Read streaming signals in the message component and draft text in the composer. A single changed label with a known width can reuse layout. Eligible vertical lists index measured height changes and preserve the first visible item or the end. Structural updates, resizing, uncertain flex constraints and multiple height changes use a full layout. Offscreen scopes stay mounted. Selection and copying still cover offscreen text. This keeps state in memory proportional to the document.

Layout and pointer coordinates use logical pixels. Container bitmaps share rounded device edges. Oversized scrolling containers allocate viewport slices. A custom Paint still owns its drawing bounds. If a surface context is lost, handle `onError` and recreate the app. Synchronous renders also throw.

After a build, run `node --test packages/native/test/friday.test.cjs` for browser behavior and `node packages/native/test/long-list.cjs` for the 100, 1000 and 4000 row benchmark. Timings include signal writes through `app.flush()`, excluding display refresh.

## 中文速查

- JSX 和纯 TS 都从 `@kinyo/ui` 导入 `createApp`、`component`、布局和所有控件。自绘组件用 `component('layer', setup, options)`，在绘制函数内读取信号和属性。手动摆放图层时才需要用 `@kinyo/ui/layers` 和 `useRenderNode`。[组件迁移指南](https://github.com/yamiyang/kinyo-ui/blob/master/docs/migration.zh.md)
- 只需要布局、状态和绘图时可导入 `@kinyo/ui/runtime`。从该入口挂载标准控件时，给 `createApp` 传入 `{controls: uiHost}`，从 `@kinyo/ui/controls` 导入 `uiHost`。
- Button 的 `p-4` 将四边内边距设置为 16 个逻辑像素。`pl-8` 与 `pr-8` 让文字朝相反方向移动，点击区域仍覆盖整颗按钮。输入框的文字换行、光标和选区共享内边距。

- 消息操作栏用上面的 Message 示例。整行监听悬停，触屏只在点气泡时切换。按钮放在同一行，预留宽度避免消息重新换行。键盘用户需要一个始终可聚焦的展开入口。
- 样式用 `className="flex-1 rounded-xl px-3 py-2 bg-slate-100"`，每档 4 个逻辑像素。可混用 style 和直接属性，同名属性以直接属性优先。参见[工具类速查](utilities.md)。容器文字样式可传给 Text 和 RichText。
- 长列表用稳定 key，输入框和流式消息各自在组件内读 signal。保留屏外状态和全文选区。插入历史、改变宽度或复杂布局仍会重新排版。用 followEnd 跟随底部，maintainVisibleContentPosition 保持阅读位置。
- 弹窗放在根节点最后，受控开关由应用持有。折叠正文传函数，收起后清理子树。跨行移动的网格项把持久状态按业务 ID 存在网格外。
- 单行 Typography 设置 maxLines 为 1 后可省略宽度。要自己排图标，用 app.measureText 和绘制时相同的字体，返回值无需再乘像素比。

## Resize on high-density displays

In the source build, pass `{ autoResize: true }` to `createApp` when CSS owns both dimensions of your canvas. Kinyo follows the physical content box when available and updates rendering and pointer coordinates together. Set a CSS width and height independently of the canvas backing buffer. Call `app.unmount()` to remove the observer.

在 CSS 已指定画布宽高时，可给 `createApp` 传 `{ autoResize: true }`。Kinyo 会跟随可用的物理内容尺寸，同步更新绘制和事件坐标。用 `app.unmount()` 卸载时会释放监听。
