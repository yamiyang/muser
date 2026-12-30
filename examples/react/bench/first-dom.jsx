// Match the memoized live DOM tiles without loading either Canvas implementation.
import { memo, useLayoutEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { grids, labelStyle } from '../GridSpec';
import { raceTile } from '../RaceTile';

const Tile = memo(function Tile({ index, version, size }) {
  const { cols, rows } = grids[size];
  const { backgroundColor, color, value } = raceTile(index, version, cols, rows);
  return <span style={{ ...labelStyle, backgroundColor, color, lineHeight: '24px' }}>{value}</span>;
});

function Grid({ size, values, commit }) {
  const { cols, rows, domStyle } = grids[size];
  useLayoutEffect(commit, [commit]);
  return Array.from({ length: rows }, (_, row) => (
    <div key={row} style={domStyle}>
      {Array.from({ length: cols }, (_, col) => {
        const index = row * cols + col;
        return <Tile key={index} index={index} version={values[index]} size={size} />;
      })}
    </div>
  ));
}

export function mount(host, values, commit) {
  createRoot(host).render(<Grid size={values.length} values={values} commit={commit} />);
}
