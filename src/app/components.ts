import { Column, Row, View, collect, type Children, type Props } from './primitives';
import type { Node, Base } from './nodes';

export function Grid({
  columns,
  children,
  ...props
}: Props & { columns: number; children?: Children }): Node {
  if (!Number.isSafeInteger(columns) || columns < 1 || columns > 1024)
    throw RangeError('Invalid grid column count');
  const items = collect(children),
    rows: Node[] = [];

  for (let i = 0; i < items.length; i += columns) {
    const cells = Array.from({ length: columns }, (_, j) =>
      View({ flex: 1, key: items[i + j]?.props.key, children: items[i + j] })
    );
    const row = Row({ flexShrink: 0, children: cells });
    rows.push({ ...row, props: { ...row.props, gridRow: true } as Base });
  }
  return Column({ ...props, children: rows });
}
