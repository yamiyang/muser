// Optional renderers add overloads here and register their factories at import
// time. Neither the default Canvas build nor the core imports Three.js.
export interface MotTargets {}
const factories = new Map<string, (setup: unknown, options?: unknown) => unknown>();

export function registerTarget(name: string, factory: (setup: unknown, options?: unknown) => unknown) {
  if (name === 'canvas' || name === 'layer' || factories.has(name))
    throw Error('Duplicate component target: ' + name);
  factories.set(name, factory);
}

export function renderTarget(name: string, setup: unknown, options?: unknown): unknown {
  const factory = factories.get(name);
  if (!factory) throw Error('Import the renderer before using component("' + name + '")');
  if (typeof setup !== 'function') throw TypeError('Expected a component setup function');
  return factory(setup, options);
}
