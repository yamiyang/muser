# Tailwind-style utilities for Canvas

Import `style`, `View`, `Row`, `Column`, `Text`, `RichText`, `Grid` and `Pressable` from `@kinyo/ui`. The utility parser lives in the native runtime. The underlying `motmot-ui` package exports themed controls such as Typography and Select. Their control-specific props and themes still govern how they paint.

Kinyo uses familiar Tailwind syntax for the subset of utilities listed below. The Canvas runtime resolves these classes directly, with no CSS file or Tailwind build step. Use `className` when appearance should follow the app width, color scheme or pointer. Use `style(classes, state?)` to resolve a style object once for the supplied state. Each call returns a separate object.

```tsx
/** @jsxImportSource @kinyo/ui */
import { Pressable, Text, style } from '@kinyo/ui'

export function Reply({ send, busy }: { send: () => void, busy: boolean }) {
  return (
    <Pressable label="Reply" disabled={busy} onClick={send}
      className="group self-start rounded-xl border border-blue-600 bg-white dark:bg-slate-900
        px-3 py-2 md:px-5 hover:bg-blue-600 active:bg-blue-800 disabled:bg-slate-100">
      <Text className="text-sm/5 font-medium text-blue-600 group-hover:text-white group-disabled:text-slate-500">
        Reply
      </Text>
    </Pressable>
  )
}

export const compactReply = <Text style={style('px-2 py-1')}>Reply</Text>
```

## Resolution and state

- Explicit node props take precedence over the same fields in `style`, then `className`. A later shorthand replaces the corresponding side rules. For example, `px-6 p-2` sets all sides to 8 logical pixels. Within the same variant the last matching utility wins.
- `sm:`, `md:`, `lg:`, `xl:` and `2xl:` start at 640, 768, 1024, 1280 and 1536 logical pixels of **app width**. Use `app.resize` to update the viewport. A larger matching breakpoint wins. `dark:` follows the host window's color scheme. Breakpoints can combine with it, for example `md:dark:bg-zinc-900`.
- `hover:`, `active:` and `disabled:` change background, foreground, border color or text decoration. Active takes precedence over hover and disabled takes precedence over both. These states only repaint, so hovering cannot move the target. Active follows a pointer press. Touch taps do not latch hover. Pressable retains its keyboard focus and activation behavior.
- Mark the containing node with `group`. Use `group-hover:`, `group-active:` and `group-disabled:` on descendants. The nearest group owns the state. Use `disabled` on Pressable. For interactive graphics, place a Paint inside a styled container. For changes to the component tree, such as revealing actions, use `onHoverChange` and a signal.
- Styled containers pass text color, font, line height, alignment and decoration through the tree to Text and RichText. Label-level props override these defaults. Inline runs keep their own colors and links. Layout, selection and link hit testing share the same line offsets.
- For a one-time resolution use `style('p-2 md:p-4 dark:bg-black', { width: 900, dark: true })`. Other optional state fields are `hover`, `active`, `disabled`, `groupHover`, `groupActive`, `groupDisabled`. The default is a zero-width viewport with all flags off.

## Supported vocabulary

Spacing uses 4 logical pixels per step. `px` as a length means one logical pixel, and one rem means 16 logical pixels. Use decimal steps or bracketed sizes. Unsupported tokens throw a TypeError naming the token.

| Category | Examples and limits |
| --- | --- |
| Flex | `flex`, `flex-row`, `flex-col`, `flex-1`, `flex-auto`, `flex-initial`, `flex-none`, `grow`, `grow-0`, `shrink`, `shrink-0`, `basis-auto`, `basis-1/3`. Row and Column keep their declared axis. Use View to switch direction responsively. |
| Alignment | `items-start`, `items-center`, `items-end`, `items-stretch` and the corresponding `self-*` variants plus `self-auto`. Justify accepts start, center, end, between, around and evenly. |
| Spacing | `p-2`, `px-3`, `py-1.5`, `mb-px`, `-mt-1`, `gap-4`, `gap-x-2`, `gap-y-3`. Use x, y, t, r, b or l for padding and margins. Only margins and positioned offsets accept negative lengths. |
| Dimensions | `size-8`, `w-1/2`, `h-full`, `min-w-0`, `max-h-[85%]`, `w-[150px]`, `h-[1.5rem]`, `max-w-xs` through `max-w-7xl`. Percentages refer to the parent's content box. |
| Position | `relative`, `absolute`, `inset-0`, `inset-x-4`, `inset-y-px`, `top-1/2`, `-right-2`, `bottom-0`, `left-[8px]`. |
| Border and clipping | `border`, `border-0`, `border-x-2`, `border-b-[0.5px]`, `rounded`, `rounded-none`, `rounded-xs` through `rounded-4xl`, `rounded-full`, `rounded-t-lg`, `rounded-br-[12px]`, `overflow-hidden`, `overflow-visible`. |
| Text | `text-xs` through `text-9xl`, `text-base`, `text-[15px]/6`, `leading-[22px]`, `font-sans`, `font-serif`, `font-mono`, `font-thin` through `font-black`, `font-[550]`, `italic`, `not-italic`, `text-left`, `text-center`, `text-right`, `underline`, `line-through`, `no-underline`. |
| Color | Prefix with `bg-`, `text-` or `border-`. Use `white`, `black`, `transparent`, bracketed hex or a palette shade. Try `bg-blue-600/50`, `text-[#334455]` and `border-black/10`. The slash modifies that color's alpha only. |

The 22 palettes are slate, gray, zinc, neutral, stone, red, orange, amber, yellow, lime, green, emerald, teal, cyan, sky, blue, indigo, violet, purple, fuchsia, pink and rose. Each has 11 steps from 50 through 100–900 to 950.

## 中文速查

从 `@kinyo/ui` 导入 `style`。Kinyo 采用类 Tailwind 写法并在 Canvas 运行时解析，无需 CSS 或 Tailwind 构建步骤。原生节点用 `className` 自动响应状态，`style()` 按传入状态生成独立的样式快照。支持的工具类以表格为准，专用控件的外观仍可通过自身属性和主题配置。

- 消息行写 `group hover:bg-slate-100`，行内文字写 `group-hover:text-blue-600`。切换显示内容仍用 signal。
- 断点看画布逻辑宽度，深色模式跟随系统。要切换横纵布局，用 `<View className="flex-col md:flex-row">`。
- 交互状态只允许前景、背景、边框颜色和文字装饰。触屏以按下和取消为准。选区、光标和链接热区跟随文字对齐。
