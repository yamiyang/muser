import {
  Column,
  Row,
  Text,
  View,
  ScrollView,
  normalize,
  collect,
  type Children,
  type Props,
} from './primitives';
import type { Node, Base } from './nodes';
import { Pressable } from './pressable';

export function Grid({
  columns,
  children,
  ...props
}: Props & { columns: number; children?: Children }): Node {
  if (!Number.isSafeInteger(columns) || columns < 1 || columns > 1024)
    throw RangeError('Invalid grid column count');
  const items = collect(children),
    rows: Node[] = [];
  const gap = normalize(props).style?.gap;
  for (let i = 0; i < items.length; i += columns) {
    const cells = Array.from({ length: columns }, (_, j) =>
      View({ flex: 1, key: items[i + j]?.props.key, children: items[i + j] })
    );
    rows.push(Row({ gap, flexShrink: 0, children: cells }));
  }
  return Column({ ...props, children: rows });
}
export function Collapse({
  open,
  onChange,
  title,
  label,
  children,
  ...props
}: Props & {
  open: boolean;
  onChange: (next: boolean) => void;
  title: Children;
  label: string;
  children: Children | (() => Children);
}): Node {
  return Column({
    ...props,
    children: [
      Pressable({ key: 'toggle', label, onClick: () => onChange(!open), children: title }),
      open
        ? View({ key: 'content', children: typeof children === 'function' ? children() : children })
        : null,
    ],
  });
}
type Option = { label: string; description?: string; disabled?: boolean };
type CheckProps = Props & Option & { checked: boolean; onChange: (checked: boolean) => void };
function choice({ label, description, checked, onChange, ...props }: CheckProps, radio: boolean) {
  return Pressable({
    ...props,
    label,
    semantics: { ...props.semantics, role: radio ? 'radio' : 'checkbox', checked },
    onClick: () => onChange(!checked),
    children: Row({
      gap: 8,
      alignItems: 'center',
      children: [
        View({
          width: 18,
          height: 18,
          flexShrink: 0,
          borderRadius: radio ? 9 : 4,
          borderWidth: 1,
          borderColor: '#64748b',
          padding: 3,
          children: checked && View({ flex: 1, borderRadius: radio ? 8 : 2, backgroundColor: '#2563eb' }),
        }),
        Column({
          flex: 1,
          children: [
            Text({ children: label }),
            description && Text({ children: description, color: '#64748b', fontSize: 13 }),
          ],
        }),
      ],
    }),
  });
}
export function Checkbox(props: CheckProps) {
  return choice(props, false);
}
export function RadioGroup<T extends string | number>({
  options,
  value,
  onChange,
  ...props
}: Props & {
  options: readonly (Option & { value: T })[];
  value: T;
  onChange: (value: T) => void;
}) {
  return Column({
    ...props,
    children: options.map(({ value: id, ...item }) =>
      choice(
        {
          ...item,
          key: id,
          checked: id === value,
          onChange: () => {
            if (id !== value) onChange(id);
          },
        },
        true
      )
    ),
  });
}
/** Place as the last root sibling. The panel is part of the same canvas and tab order. */
export function Dialog({
  open,
  onClose,
  label,
  children,
  ...props
}: Props & {
  open: boolean;
  onClose: () => void;
  label: string;
  children: Children | (() => Children);
}): Node {
  if (!open) return View({ key: props.key, position: 'absolute', width: 0, height: 0 });
  const panel = ScrollView({
    width: '90%',
    height: '85%',
    backgroundColor: '#fff',
    borderRadius: 12,
    overflow: 'hidden',
    ...props,
    key: 'panel',
    onClick: (e) => e.stopPropagation(),
    children: typeof children === 'function' ? children() : children,
  });
  const root = View({
    key: props.key,
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    backgroundColor: 'rgba(0,0,0,.38)',
    alignItems: 'center',
    justifyContent: 'center',
    semantics: { role: 'dialog', name: label },
    onClick: onClose,
    children: panel,
  });
  return { ...root, props: { ...root.props, modal: onClose } as Base };
}
