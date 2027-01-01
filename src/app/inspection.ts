
/** Shared by the app runtime and the optional inspector entry. */
export interface InspectableApp {
  snapshot(): { items: readonly { id: string; name: string; bounds?: { x: number; y: number; width: number; height: number } }[] };
  unmount(): void;
}

interface Inspection {
  root: object;
  onUnmount(dispose: () => void): () => void;
}

const apps = new WeakMap<InspectableApp, Inspection>();

export function registerInspection(app: InspectableApp, root: object, cleanups: Set<() => void>) {
  apps.set(app, {
    root,
    onUnmount(dispose) {
      cleanups.add(dispose);
      return () => { cleanups.delete(dispose); };
    },
  });
  cleanups.add(() => { apps.delete(app); });
}

export function inspectable(app: object) {
  return apps.get(app as InspectableApp);
}
