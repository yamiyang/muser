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
