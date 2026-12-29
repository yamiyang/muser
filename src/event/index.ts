import Element from '../element';

enum EventTriggerType {
  trigger = 'trigger',
  bubble = 'bubble',
}

interface ElementEvent {
  name: string;
  event: Event;
  x: number;
  y: number;
  type?: EventTriggerType;
}

export type EventCallBack = (event: ElementEvent) => void;

export function addEventListener(element: Element, eventName: string, callback: EventCallBack) {
  const { eventMap } = element.$;
  if (!eventMap.has(eventName)) eventMap.set(eventName, new Set());
  eventMap.get(eventName)!.add(callback);
}

function trigger(element: Element, event: ElementEvent) {
  element.$.eventMap.get(event.name)?.forEach((callback) => callback(event));
}

function broadcastEvent(element: Element, event: ElementEvent, hits: Set<Element>) {
  const { x, y } = event;
  let hasChildTrigger = false;
  for (const child of element.$.childList) {
    const { width, height } = child.config;
    for (const { style } of child.$.placements) {
      const localX = x - (style.x ?? 0);
      const localY = y - (style.y ?? 0);
      if (localX >= 0 && localX < width && localY >= 0 && localY < height) {
        hasChildTrigger = true;
        hits.add(child);
        broadcastEvent(child, { ...event, x: localX, y: localY }, hits);
      }
    }
  }
  trigger(element, {
    ...event,
    type: hasChildTrigger ? EventTriggerType.bubble : EventTriggerType.trigger,
  });
}

export function listenEvent(element: Element) {
  const canvas = element.canvas;
  if (typeof HTMLCanvasElement === 'undefined' || !(canvas instanceof HTMLCanvasElement)) return;

  // Hover state belongs to one canvas, independent of other roots on the page.
  let hovered = new Set<Element>();
  const handle = (event: MouseEvent) => {
    const bounds = canvas.getBoundingClientRect();
    const x = Math.floor((event.clientX - bounds.left) * (bounds.width ? element.config.width / bounds.width : 1));
    const y = Math.floor((event.clientY - bounds.top) * (bounds.height ? element.config.height / bounds.height : 1));
    const hits = new Set<Element>();
    if (event.type !== 'mouseleave') broadcastEvent(element, { name: event.type, event, x, y }, hits);
    for (const child of hovered) {
      if (!hits.has(child)) trigger(child, { name: 'out', event, x, y });
    }
    for (const child of hits) {
      if (!hovered.has(child)) trigger(child, { name: 'in', event, x, y });
    }
    hovered = hits;
  };

  canvas.addEventListener('mousemove', handle);
  canvas.addEventListener('click', handle);
  canvas.addEventListener('mouseleave', handle);
}
