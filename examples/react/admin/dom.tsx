import { memo, useLayoutEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { family, type Item, type Mount, type Panel } from './scene';

// The renderer receives immutable panels, including a bounded window of row
// slots. Keep node identity within each slot as the record underneath changes.
function itemView(item: Item, index: number) {
  const { x, y } = item;
  switch (item.kind) {
    case 'box':
      return (
        <div
          key={index}
          style={{
            position: 'absolute',
            left: x,
            top: y,
            width: item.w,
            height: item.h,
            boxSizing: 'border-box',
            backgroundColor: item.fill,
            borderRadius: item.radius,
            border: item.stroke ? '1px solid ' + item.stroke : undefined,
          }}
        />
      );
    case 'path':
      return (
        <svg
          key={index}
          aria-hidden="true"
          width={item.w}
          height={item.h}
          style={{
            position: 'absolute',
            left: x,
            top: y,
            overflow: 'visible',
          }}
        >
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
    case 'text': {
      const { size, width, align } = item;
      const left = align === 'center' ? x - (width ?? 0) / 2 : align === 'right' ? x - (width ?? 0) : x;
      return (
        <span
          key={index}
          style={{
            position: 'absolute',
            left,
            top: y - size,
            width,
            whiteSpace: 'pre',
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
            lineHeight: 2,
            textAlign: align,
          }}
        >
          {item.value}
        </span>
      );
    }
  }
}

const Section = memo(function Section({ panel }: { panel: Panel }) {
  return (
    <div
      style={{
        position: 'absolute',
        left: panel.x,
        top: panel.y,
        width: panel.w,
        height: panel.h,
        contain: 'strict',
        backgroundColor: panel.fill,
      }}
    >
      {panel.items.map(itemView)}
    </div>
  );
});

function Dashboard({ panels, done }: { panels: Panel[]; done: () => void }) {
  useLayoutEffect(() => {
    done();
  });
  return panels.map((panel) => <Section key={panel.key} panel={panel} />);
}

export const mount: Mount = (host) => {
  host.style.fontFamily = family;
  const root = createRoot(host);
  return {
    render(panels, done) {
      root.render(<Dashboard panels={panels} done={done} />);
    },
    destroy() {
      root.unmount();
    },
  };
};
