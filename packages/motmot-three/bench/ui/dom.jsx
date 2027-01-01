import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { colors, foreground } from './model.mjs';

export function mount(host, { cols, rows, dy, w, h, barH, lengths, initial }) {
  const root = createRoot(host);
  const setters = [];
  const rowStyle = { display: 'flex', height: dy, gap: 2 };
  const tile = {
    width: w,
    height: h,
    display: 'flex',
    alignItems: 'flex-end',
    padding: 2,
    boxSizing: 'border-box',
  };
  const bar = { width: w - 4, height: barH, background: foreground, transformOrigin: 'left' };
  function Cell({ index }) {
    const [value, write] = useState(initial[index]);
    setters[index] = write;
    return (
      <div style={{ ...tile, backgroundColor: colors[value] }}>
        <div style={{ ...bar, transform: 'scaleX(' + lengths[value] / (w - 4) + ')' }} />
      </div>
    );
  }
  function Board() {
    return Array.from({ length: rows }, (_, r) => (
      <div key={r} style={rowStyle}>
        {Array.from({ length: cols }, (_, c) => (
          <Cell key={c} index={r * cols + c} />
        ))}
      </div>
    ));
  }
  flushSync(() => root.render(<Board />));
  return {
    update(edits) {
      flushSync(() => {
        for (const [i, value] of edits) setters[i](value);
      });
    },
    stats() {
      return { cells: setters.length };
    },
    destroy() {
      root.unmount();
    },
  };
}
