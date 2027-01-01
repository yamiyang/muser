import { Button as ButtonControl, type Theme } from 'motmot-ui';
import type { Brush } from 'motmot/core';
import { View, Control, normalize, type Props, type Children } from './primitives';
import type { ContainerProps, Node } from './nodes';

// Reuse the same input host as Button, including focus traversal, pointer
// cancellation, touch slop, Space release and semantic activation.
class Feedback extends ButtonControl {
  render() {
    return (b: Brush) => {
      if (this.props.disabled) return;
      const w = this.config.width,
        h = this.config.height;
      const color = this.props.theme?.accent ?? '#2563eb';
      const r = Math.min(6, w / 2, h / 2);
      if (this.held || this.state.hover)
        b.circleRect([0, 0, w, h, r], { fillStyle: color, globalAlpha: this.held ? 0.16 : 0.08 });
      if (this.showFocus && w > 3 && h > 3)
        b.circleRect([1, 1, w - 2, h - 2, r], { strokeStyle: color, lineWidth: 2 * this.PR });
    };
  }
}
export type PressableProps = Props &
  Omit<ContainerProps, 'onClick'> & {
    label: string;
    onClick: () => void;
    disabled?: boolean;
    children?: Children;
    theme?: Partial<Theme>;
  };
export function Pressable({
  label,
  onClick,
  disabled,
  children,
  theme,
  ref,
  testId,
  semantics,
  ...props
}: PressableProps): Node {
  const { style, ...events } = normalize(props);
  const {
    padding = 0,
    paddingLeft = padding,
    paddingRight = padding,
    paddingTop = padding,
    paddingBottom = padding,
  } = style ?? {};
  return View({
    ...events,
    style,
    children: [
      View({ semantics: { private: true }, flexGrow: 1, flexShrink: 1, children }),
      Control({
        component: Feedback,
        ref,
        testId,
        semantics: { ...semantics, name: semantics?.name ?? label },
        position: 'absolute',
        left: -paddingLeft,
        right: -paddingRight,
        top: -paddingTop,
        bottom: -paddingBottom,
        props: { text: label, disabled, action: onClick, theme: { ...theme, appearance: 'web' } },
      }),
    ],
  });
}
