/* @motmot */
import { useState } from 'react';

const levels = [3, 5, 7, 4, 8, 6, 2, 4, 5, 8, 6, 4, 7, 5, 3, 2];
const ink = ['#ffcd99', '#ffae66', '#ff9349', '#ff8034', '#ff6928', '#fa551e', '#ef4614', '#d83c11'];

// Both the Vite app and the website run this function in the Motmot reconciler.
export function Track({ width, english }: { width: number; english: boolean }) {
  const [bars, setBars] = useState(levels);
  const [last, setLast] = useState(-1);
  const compact = width < 490;
  const update = (index: number) => {
    setBars((prev) => prev.map((n, i) => (i === index ? (n % 8) + 1 : n)));
    setLast(index);
  };
  return (
    <div
      style={{
        padding: compact ? 14 : 24,
        gap: compact ? 16 : 12,
        height: 272,
        backgroundColor: '#212220',
        borderRadius: 16,
      }}
    >
      <div style={{ display: 'flex', height: 26, justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ fontSize: 14, fontWeight: 600, color: '#faf8ee' }}>
          {english ? 'Layer mixer' : '图层调音台'}
        </span>
        <span style={{ fontSize: 12, fontFamily: 'monospace', color: '#dfded7' }}>
          {last < 0 ? '16 CH' : 'CH ' + String(last + 1).padStart(2, '0') + ' / ' + bars[last]}
        </span>
      </div>
      <div style={{ display: 'flex', gap: compact ? 4 : 8, flexGrow: 1 }}>
        {bars.map((level, i) => (
          <div key={i} onClick={() => update(i)} style={{ flexGrow: 1, flexBasis: 0, gap: 3 }}>
            {ink
              .slice()
              .reverse()
              .map((color, k) => (
                <div
                  key={k}
                  style={{
                    flexGrow: 1,
                    backgroundColor: k >= 8 - level ? color : '#373835',
                    borderRadius: 2,
                  }}
                />
              ))}
          </div>
        ))}
      </div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', height: 34 }}>
        <span style={{ fontSize: compact ? 12 : 14, color: '#d7d6ce' }}>
          {english ? 'Tap any column' : '点一列，改变它的高度'}
        </span>
        <button
          type="button"
          onClick={() => update((last + 1) % bars.length)}
          style={{
            width: compact ? 100 : 122,
            height: 34,
            color: '#fff',
            backgroundColor: '#e64e17',
            fontWeight: 600,
          }}
        >
          {english ? 'Next column' : '下一列'}
        </button>
      </div>
    </div>
  );
}
