import type { RenderNode } from '../render/node';

// Synchronous scope. A nested paint always restores its caller, including on failure.
let owner: RenderNode | null = null;
export const getCurrentRenderElement = () => owner;
export function withOwner<T>(next: RenderNode, task: (element: RenderNode) => T): T {
  const previous = owner;
  owner = next;
  try {
    return task(next);
  } finally {
    owner = previous;
  }
}

// One synchronous owner scope for a retained queue. Nested paints restore
// their immediate caller, and a throw restores the enclosing root.
export function forOwners<T, P = undefined>(
  items: T[],
  element: (item: T) => RenderNode,
  run: (host: RenderNode, item: T, pass: P | undefined, index: number) => void,
  pass?: P
) {
  const previous = owner;
  try {
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      owner = element(item);
      run(owner, item, pass, i);
    }
  } finally {
    owner = previous;
  }
}

// A generated batch owns a synchronous iteration scope. A reentrant
// paint must restore its caller even when a native setter throws.
export function exchangeOwner(next: RenderNode | null) {
  const previous = owner;
  owner = next;
  return previous;
}
