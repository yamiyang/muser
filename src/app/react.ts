import { createElement, type ReactNode, type FC, type Ref } from 'react';
import { createHostRoot, discreteEvent } from 'motmot-react/host';
import { createApp } from './default-app';
import type { Options } from './app';
import { button, input, textarea, type EditorProps, type ActionProps } from 'motmot-ui/native';
import {
  types,
  type Base,
  type ScrollProps,
  type Handle,
  type ControlProps,
  type TextProps,
  type Node,
} from './nodes';

type Props<P> = Omit<P, 'key' | 'ref'> & { ref?: Ref<Handle> };
type Content = { children?: ReactNode };
type Label = { children?: string | number | (string | number)[] };
const host = <P extends Base>(name: string) => name as unknown as FC<Props<P>>;

export const View = host<Base & Content>('view');
export const Row = host<Base & Content>('row');
export const Column = host<Base & Content>('column');
export const ScrollView = host<ScrollProps & Content>('scroll');
export const Button = host<ActionProps & Label>('button');
export const Text = host<TextProps & Label>('text');
export const Input = host<EditorProps>('input');
export const Textarea = host<EditorProps>('textarea');
const controlTypes = new WeakMap<object, number>();
let sequence = 0;
export function Control<P extends object>(props: Props<ControlProps<P>>): ReactNode {
  let key = controlTypes.get(props.component);
  if (key === undefined) controlTypes.set(props.component, (key = ++sequence));
  // A different Element constructor also requires React to detach the old ref.
  return createElement('control', { ...props, key });
}
export type { Handle, Options };

export function createRoot(canvas: HTMLCanvasElement, options: Options = {}) {
  const app = createApp(canvas, options);
  let failed = false,
    closed = false;
  function fail(error: unknown) {
    if (!failed) {
      // React has committed a new tree. Its previous controls can no longer
      // safely receive input even if the replacement failed validation.
      failed = true;
      queueMicrotask(() => react.unmount());
      app.unmount();
    }
    (options.onError ?? console.error)(error);
  }
  const react = createHostRoot<Node>(
    {
      types: [...types, 'button', 'input', 'textarea'],
      create(type, id, props, children) {
        const p: Record<string, any> & { key: number } = { ...props, key: id };
        if (type === 'input' || type === 'textarea' || type === 'button') {
          for (const name of [
            'onChange',
            'onSubmit',
            'onClick',
            'onCompositionStart',
            'onCompositionEnd',
            'onKeyDown',
          ]) {
            const callback = props[name];
            if (typeof callback === 'function')
              p[name] = (...args: unknown[]) => discreteEvent(() => callback(...args));
          }
        }
        if (type === 'text' || type === 'button') {
          if (children.some((node) => node.type !== 'text')) throw Error('Labels only accept text children');
          const text = children.map((n) => (n.props as { text?: string }).text).join('');
          if (type === 'button') return button(text, p as unknown as ActionProps);
          return { type, props: Object.assign(p, { text }), children: [] };
        }
        if (type === 'input' || type === 'textarea')
          return (type === 'input' ? input : textarea)(p as unknown as EditorProps);
        return { type: type === 'raw' ? 'text' : (type as Node['type']), props: p, children };
      },
      handle: app.byKey,
      commit(roots) {
        if (!failed && !closed) app.render(...roots);
      },
    },
    fail
  );
  return {
    render(children: ReactNode) {
      if (failed) throw Error('Failed application must be remounted');
      react.render(children);
    },
    resize: app.resize,
    find: app.find,
    stats: app.stats,
    selectedText: app.selectedText,
    selectAll: app.selectAll,
    clearSelection: app.clearSelection,
    unmount() {
      if (closed) return;
      closed = true;
      try {
        react.unmount();
      } finally {
        app.unmount();
      }
    },
  };
}
