import type { SemanticAccess } from './semantics';

// ARIA keyshortcuts syntax: one or more space-separated chords, e.g.
// "Control+Shift+K Meta+Shift+K". Require a modifier for printable keys.
// Dispatch only at the owning canvas and through the same live action checks.
function matches(chord: string, event: KeyboardEvent) {
  const keys = chord.toLowerCase().split('+');
  if (keys.pop() !== event.key.toLowerCase()) return false;
  const mods = new Set(keys);
  const count = +event.metaKey + +event.ctrlKey + +event.altKey + +event.shiftKey;
  return (
    keys.length === count &&
    mods.size === count &&
    mods.has('control') === event.ctrlKey &&
    mods.has('meta') === event.metaKey &&
    mods.has('alt') === event.altKey &&
    mods.has('shift') === event.shiftKey
  );
}

export function bindShortcuts(canvas: HTMLCanvasElement, api: SemanticAccess) {
  function handle(event: KeyboardEvent) {
    if (
      event.target !== canvas ||
      event.defaultPrevented ||
      event.isComposing ||
      event.keyCode === 229 ||
      event.repeat ||
      event.getModifierState('AltGraph') ||
      (!event.altKey && !event.ctrlKey && !event.metaKey) ||
      /^(Tab|Escape|Enter| |Arrow\w+|Home|End|PageUp|PageDown)$/.test(event.key) ||
      ((event.ctrlKey || event.metaKey) && /^[acvxzy]$/i.test(event.key))
    )
      return;
    const { version, items } = api.snapshot();
    let id: string | undefined;
    for (const item of items) {
      if (!item.shortcut || !item.actions.includes('press')) continue;
      if (!item.shortcut.split(/\s+/).some((chord) => matches(chord, event))) continue;
      if (id !== undefined) return; // A collision never resolves by paint order.
      id = item.id;
    }
    if (id !== undefined && api.perform({ version, id, action: 'press' }).ok) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  }
  canvas.addEventListener('keydown', handle);
  return () => canvas.removeEventListener('keydown', handle);
}
