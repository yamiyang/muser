import type { Element } from '../element';

// Synchronous scope. A nested paint always restores its caller, including on failure.
let owner: Element | null = null;
export const getCurrentRenderElement = () => owner;
export function withOwner<T>(next: Element, task: () => T): T {
  const previous = owner;
  owner = next;
  try {
    return task();
  } finally {
    owner = previous;
  }
}
