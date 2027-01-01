# Text selection · 文字选择

Mark the paragraphs readers may select. The same app can mix JSX and TypeScript.

给允许用户选择的段落加上 `selectable`。JSX 和 TypeScript 可以在同一个应用里混用。

```tsx
import { createApp, ScrollView, Text, text } from '@kinyo/ui'

const canvas = document.querySelector<HTMLCanvasElement>('#app')!
const app = createApp(canvas)
app.render(
  <ScrollView height={180}>
    <Text key="a" selectable>今天去桂林。</Text>
    {text('Meet at the station at 9.', { key: 'b', selectable: true })}
  </ScrollView>
)
```

## English

- Drag across paragraphs in the same `ScrollView`. Hold near the top or bottom edge to scroll. Nested scroll views have separate selection ranges.
- Click to set the anchor. Hold **Shift** with the arrow keys to extend the selection or with **Home / End** to reach a visual line boundary. Add **Ctrl / ⌘** to **Shift + Home / End** for the start or end of the selection scope.
- Use **Ctrl / ⌘ + A** to select all, **Ctrl / ⌘ + C** to copy and **Esc** to clear. Editors keep their native text selection and IME behavior.
- On touchscreens, hold for 450 ms to select a word. Drag either handle and tap **Copy**. Starting a swipe before the hold completes scrolls the view. If clipboard access fails, the selection stays available for retry.

Read plain text from `app.selectedText()`. Kinyo joins selected paragraphs with a newline and draws the highlight on Canvas. Use `app.selectAll()` to select the current scope, or the whole app without an anchor. `app.clearSelection()` clears both the selection and its scope. Keep stable keys when updating a list. Replacing either endpoint or changing its text clears the selection.

## 简体中文

- 在同一个 `ScrollView` 内拖动可以跨段落选择，停在上、下边缘会自动滚动。嵌套滚动容器的选区各自独立。
- 单击设置起点。按住 **Shift** 配合方向键扩选，配合 **Home / End** 选到当前显示行的开头或结尾。再按住 **Ctrl / ⌘**，可直接选到当前范围的开头或结尾。
- **Ctrl / ⌘ + A** 全选，**Ctrl / ⌘ + C** 复制，**Esc** 取消。输入框保留自己的选区和输入法行为。
- 触摸屏上长按 450 毫秒选词，拖动任意一端的手柄调整范围，点「复制」。长按生效前滑动仍会滚动。剪贴板写入失败时保留选区，方便重试。

用 `app.selectedText()` 读取纯文本。选中的段落用换行符连接，高亮绘在画布上。`app.selectAll()` 全选当前范围，没有起点时全选整个应用。`app.clearSelection()` 同时清除选区和范围。列表更新时请保持键值稳定。替换任一端的节点或修改其文字会取消选区。
