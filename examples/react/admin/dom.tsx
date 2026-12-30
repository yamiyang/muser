import { useLayoutEffect, type CSSProperties, type ReactElement } from 'react';
import { createRoot } from 'react-dom/client';
import { family, type Item, type Mount, type Panel } from './scene';

const rules = (
  <style>{`
  /* Keep touch events on the stable host when a virtual row gets recycled. */
  .forma-panel { position:absolute; contain:strict; pointer-events:none; }
  .forma-panel > * { position:absolute; }
  .forma-panel > span { white-space:pre; line-height:2; }
  .forma-panel > svg { overflow:visible; }
`}</style>
);

type Node = ReactElement<{ style: CSSProperties }>;
type Section = { panel: Panel; items: Node[]; view: Node };

function textStyle(item: Extract<Item, { kind: 'text' }>): CSSProperties {
  const { x, y, size, width, align } = item;
  return {
    left: align === 'center' ? x - (width ?? 0) / 2 : align === 'right' ? x - (width ?? 0) : x,
    top: y - size,
    width,
    transform:
      width === undefined && align === 'center'
        ? 'translateX(-50%)'
        : width === undefined && align === 'right'
        ? 'translateX(-100%)'
        : undefined,
    overflow: width === undefined ? undefined : 'hidden',
    fontSize: size,
    fontWeight: item.bold ? 700 : 400,
    color: item.color,
    textAlign: align,
  };
}

// A recycled table row usually changes its labels but keeps its geometry.
// Reuse React elements for unchanged decorations and style objects for text
// changes. All comparison and JSX creation is part of the timed update.
function itemView(item: Item, index: number, prior?: Section): Node {
  const { x, y } = item;
  const prev = prior?.panel.items[index];
  const old = prior?.items[index];
  const same = prev && old && prev.x === x && prev.y === y;
  switch (item.kind) {
    case 'text': {
      const style =
        same &&
        prev.kind === 'text' &&
        item.size === prev.size &&
        item.bold === prev.bold &&
        item.color === prev.color &&
        item.align === prev.align &&
        item.width === prev.width
          ? old.props.style
          : textStyle(item);
      if (old && style === old.props.style && prev?.kind === 'text' && item.value === prev.value) return old;
      return (
        <span key={index} style={style}>
          {item.value}
        </span>
      );
    }
    case 'box':
      if (
        same &&
        prev.kind === 'box' &&
        item.w === prev.w &&
        item.h === prev.h &&
        item.fill === prev.fill &&
        item.stroke === prev.stroke &&
        item.radius === prev.radius
      )
        return old;
      return (
        <div
          key={index}
          style={{
            left: x,
            top: y,
            width: item.w,
            height: item.h,
            backgroundColor: item.fill,
            borderRadius: item.radius,
            border: item.stroke ? '1px solid ' + item.stroke : undefined,
          }}
        />
      );
    case 'path':
      if (
        same &&
        prev.kind === 'path' &&
        item.w === prev.w &&
        item.h === prev.h &&
        item.fill === prev.fill &&
        item.stroke === prev.stroke &&
        item.line === prev.line &&
        item.d === prev.d
      )
        return old;
      return (
        <svg key={index} aria-hidden="true" width={item.w} height={item.h} style={{ left: x, top: y }}>
          <path
            d={item.d}
            fill={item.fill ?? 'none'}
            stroke={item.stroke}
            strokeWidth={item.line}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
  }
}

function section(panel: Panel, prior?: Section): Section {
  if (prior?.panel === panel) return prior;
  const old = prior?.panel;
  const style =
    old &&
    old.x === panel.x &&
    old.y === panel.y &&
    old.w === panel.w &&
    old.h === panel.h &&
    old.fill === panel.fill
      ? prior!.view.props.style
      : { left: panel.x, top: panel.y, width: panel.w, height: panel.h, backgroundColor: panel.fill };
  const items =
    old?.items === panel.items ? prior!.items : panel.items.map((item, i) => itemView(item, i, prior));
  return {
    panel,
    items,
    view: (
      <div className="forma-panel" key={panel.key} style={style}>
        {items}
      </div>
    ),
  };
}

function Dashboard({ views, done }: { views: Node[]; done: () => void }) {
  useLayoutEffect(() => {
    done();
  });
  return (
    <>
      {rules}
      {views}
    </>
  );
}

export const mount: Mount = (host) => {
  host.style.fontFamily = family;
  const root = createRoot(host);
  // Cache only the previous viewport. Offscreen records never accumulate.
  let previous = new Map<string, Section>();
  return {
    render(panels, done) {
      const next = new Map<string, Section>();
      const views = panels.map((panel) => {
        const current = section(panel, previous.get(panel.key));
        next.set(panel.key, current);
        return current.view;
      });
      previous = next;
      root.render(<Dashboard views={views} done={done} />);
    },
    destroy() {
      previous.clear();
      root.unmount();
    },
  };
};
