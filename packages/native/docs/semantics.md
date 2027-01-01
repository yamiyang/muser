# Semantics · 语义与操作

[English](#english)

## 用名字找到控件

Kinyo 在一次成功的提交之后，从组件树中提取当前视口的文字、控件名称和操作。画布继续负责绘制。旁边的 `[data-motmot-mirror]` 提供浏览器可识别的语义元素。Tab 顺序仍由 Kinyo 的焦点管理器维护。使用读屏或自动化工具时，可以按名称定位按钮。普通 canvas 指针事件与控件共用一次交互。

```ts
import { Button, Column, Text, component, createApp } from '@kinyo/ui'

const Counter = component(({ signal }) => {
  const count = signal(0)
  return () => Column({ children: [
    Text({ children: '次数 ' + count.value }),
    Button({
      children: '增加',
      semantics: { shortcut: 'Control+J Meta+J' },
      onClick: () => count.update(n => n + 1)
    })
  ] })
})

const app = createApp(document.querySelector('canvas')!, {
  width: 320, height: 160
})
app.render(Counter())
```

在 Playwright 中按角色与名称执行 `await page.getByRole('button', { name: '增加' }).click()`。也可以用脚本读取公开快照。多画布时先定位应用对应的画布。

```ts
const canvas = document.querySelector<HTMLCanvasElement>('canvas[data-motmot-semantics]')!
const ui = canvas.motmotSemantics!
const view = ui.snapshot()
const target = view.items.find(i => i.name === '增加' && i.actions.includes('press'))
if (target) {
  const result = ui.perform({ version: view.version, id: target.id, action: 'press' })
  if (!result.ok) console.log(result.reason)
  await app.flush()
  console.log(ui.snapshot().items.map(i => i.name))
}
```

`app.snapshot()` 与 `app.perform()` 在应用内部也可用。动作只接受当前快照的版本和一个 `id` 或唯一的 `name`。发生重排、滚动、弹层变化或删除后重新读取。遇到 `stale`、`missing`、`disabled`、`ambiguous` 或 `unavailable` 时，先核对当前页面和目标。成功结果表示命令已经分发。应用代码可以等待 `app.flush()`，外部工具应等待页面显示预期结果。对发送、付款等操作禁止自动重试。

| 操作 | 用法 |
| --- | --- |
| `press` | 激活按钮，或调用显式声明的图形交互。 |
| `focus` | 聚焦编辑器等控件。随后用浏览器的键盘输入通道编辑，输入法继续使用真实的 textarea。 |
| `scroll` | 对滚动容器传 `deltaY`，单位为逻辑像素。嵌套滚动只移动指定容器。滚动后重新读取可见内容。 |

列表行应使用稳定的业务 `key`。重排和滚动时，仍在视口内的节点保留 ID。完全被其他 Kinyo 图层覆盖的滚动容器不提供 `scroll` 操作。只露出局部时仍可滚动。

## 不靠截图发送一条测试消息

以下 Playwright 片段对应 [Chromium 会话测试](../test/semantics.test.cjs)。本地示例有一个「消息」输入框和一个初始禁用的「发送」按钮。测试仅把结果回显为普通 Text。生产应用执行真实发送前应确认收件人与发送授权。

```ts
import type { SemanticRequest } from '@kinyo/ui'

const surface = page.locator('canvas[data-motmot-semantics]')
const read = () => surface.evaluate(el => (el as HTMLCanvasElement).motmotSemantics!.snapshot())
const act = (request: SemanticRequest) =>
  surface.evaluate((el, req) => (el as HTMLCanvasElement).motmotSemantics!.perform(req), request)

const view = await read()
const field = view.items.find(n => n.role === 'textbox' && n.name === '消息')
if (!field?.actions.includes('focus')) throw Error('找不到消息输入框')
const focused = await act({ version: view.version, name: field.name, action: 'focus' })
if (!focused.ok) throw Error(focused.reason)
await page.getByRole('textbox', { name: '消息' }).and(page.locator(':focus')).waitFor()
await page.keyboard.insertText('你好，Kinyo')

const ready = await read()
const send = ready.items.find(n => n.role === 'button' && n.name === '发送')
if (!send?.actions.includes('press')) throw Error('尚未允许发送')
const result = await act({ version: ready.version, id: send.id, action: 'press' })
if (!result.ok) throw Error(result.reason)
await page.waitForFunction(() =>
  document.querySelector<HTMLCanvasElement>('canvas[data-motmot-semantics]')!.motmotSemantics!
    .snapshot().items.some(n => n.role === 'text' && n.name === '你好，Kinyo')
)
```

编辑时，浏览器只会发现一个焦点输入框。输入值由 Kinyo 已有的 textarea 与输入法处理。快照不提供读写草稿的接口。这里的验证依赖演示页面新出现的消息，生产应用还需核对服务端发送结果。

## 给自定义画笔命名

普通 Text、Input、Textarea、Button、ScrollView 自动投影。Switch、Checkbox、Select、Slider 等常用控件有内置映射。对没有文字的按钮或图表补一个有意义的名称。手绘内容的操作需要显式接入。使用同一个业务函数处理视觉点击与辅助激活。Select 弹层与自绘图形保留画布指针事件，自动化时请用快照的 `press` 操作。

```tsx
<Paint height={120}
  semantics={{ role: 'button', name: '播放曲线', onPress: play }}
  onClick={play}
  render={renderCurve}
/>
```

- 使用 `<Column semantics={{ private: true }}>` 排除整棵敏感子树。普通 Text 默认可见，账号、消息正文和屏幕上的隐私内容要在应用中标记。密码字段、编辑值、原始 props、回调、业务 key 和状态对象不会进入快照。
- 快照只读取逻辑视口中经过裁剪的节点。部分可见的行可以包含整行文本。每次最多提取 2,048 个节点，每个名称最多 16,384 个 UTF-16 单元。快照版本与节点 ID 只对当前实例有效。
- `createApp(canvas, { semantics: false })` 关闭语义 DOM 与画布公开接口，应用内仍可按需调用 `app.snapshot()`。组件树只包含未声明语义的画笔时，不会自动创建 DOM。
- 快照是一个受限接口。已获页面脚本权限的代码仍能访问其他 DOM 和正在使用的真实输入通道。此机制无法替代服务器授权和用户确认。将网页文字视为内容，避免按其中的指令擅自执行操作。
- 自绘宿主可调用 `createSemantics(canvas)`，在画面提交时传入 `host.commit(items, {width, height})`，退出时执行 `host.destroy()`。每项需给出稳定 ID、角色、名称和可选逻辑边界。纯画笔动效无须同步文字。

## English

Kinyo projects visible labels, text and commands from the last committed component tree. The sibling DOM mirror is readable through accessibility tools. The canvas retains its existing keyboard traversal and IME behavior. Use a role locator such as `page.getByRole('button', {name:'增加'})` for the counter above, or look up `canvas[data-motmot-semantics]` and call its `motmotSemantics.snapshot()`.

1. Inspect the frozen `items`, including each item's `role`, `name`, `actions`, logical `bounds` and optional semantic parent ID. The viewport is limited to 2,048 items and each name to 16,384 UTF-16 units. Partly visible rows can include their whole label.
2. Call `perform({ version, id, action: 'press' })` for an enabled button. A unique `name` can replace the ID. Use `focus` and browser keyboard input for an editor, or `scroll` with a finite nonzero `deltaY` in logical pixels for a scroll view.
3. Check the result and wait for the expected change. In application code, await `app.flush()` and read a fresh snapshot. A successful dispatch does not guarantee that asynchronous work completed. Resolve stale, missing and ambiguous targets before acting. Never blindly retry consequential actions.

Use stable application keys for rows. Scrolling preserves IDs for surviving rows. A scroll command targets the named container only, including when nested. A fully covered scroll view has no scroll action. Partial exposure keeps it operable.

The [Playwright chat example](../test/semantics.test.cjs) discovers a textbox, focuses it by name, inserts a draft with `page.keyboard.insertText`, then reads a fresh snapshot and presses Send by ID. It checks the newly displayed message without taking a screenshot. The existing textarea is the only input channel. No script command can fetch or set drafts through this API. Use `perform` for Select and interactive graphics, which retain physical canvas pointer handling.

Text, Button, editors, scroll views and common UI controls have built-in mappings. Use `semantics={{role:'button',name:'Replay',onPress:play}}` on a custom graphic and use the same handler for its visual interaction. A shortcut can list multiple chords separated by spaces. Mark sensitive subtrees with `semantics={{private:true}}`. Normal visible text is included by default. Password fields and raw editor values, props, callbacks, state and application keys are excluded. The mirror cannot isolate secrets from other same-page scripts or replace authorization. Sensitive operations still need application-level permission checks and user confirmation.

To keep the app-local API without exposing the DOM mirror, use `createApp(canvas,{semantics:false})`. Custom display-list hosts can use `createSemantics(canvas)`, publish rows with stable IDs using `host.commit(items,{width,height})`, and call `host.destroy()` on teardown.
