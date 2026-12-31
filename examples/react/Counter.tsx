/* @motmot */
import { useState } from 'react';
import { Canvas } from 'motmot-react';
import { createWorker } from 'virtual:motmot-worker';

export function Counter() {
  const [count, setCount] = useState(0);
  return (
    <Canvas width={320} height={120} worker={createWorker} cache>
      <div style={{ padding: 16, gap: 10 }}>
        <span style={{ fontSize: 18 }}>Count {count}</span>
        <button onClick={() => setCount((n) => n + 1)}>Add one</button>
      </div>
    </Canvas>
  );
}
