import { useLayoutEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { direct } from './direct.js';

// React DOM hosts a single Three renderer. One React state transition per
// command, never one React update for every particle. The ref variant models
// a high-frequency animation loop that bypasses React reconciliation.
export function react(canvas, spec, viaRef) {
  const root = createRoot(document.getElementById('host'));
  let session, dispatch;
  function Controller() {
    const ref = useRef(null);
    const [command, setCommand] = useState(null);
    useLayoutEffect(() => {
      session = ref.current = direct(canvas, spec);
      dispatch = viaRef
        ? (phase, t) => ref.current.step(phase, t)
        : (phase, t) => flushSync(() => setCommand({ phase, t }));
      return () => {
        ref.current.destroy();
        ref.current = null;
      };
    }, []);
    useLayoutEffect(() => {
      if (command) ref.current.step(command.phase, command.t);
    }, [command]);
    return null;
  }
  flushSync(() => root.render(<Controller />));
  return {
    step: dispatch,
    get stats() {
      return session.stats;
    },
    destroy: () => root.unmount(),
  };
}
