import { component, type LocalPointer, type Computed } from '@kinyo/ui';

export type Curve = readonly [number, number, number, number];

function plot(width: number, height: number) {
  const top = height < 240 ? 36 : 62;
  const bottom = height < 240 ? 40 : 72;
  return { left: 26, top, w: Math.max(1, width - 52), h: Math.max(1, height - top - bottom) };
}

// Share the painter's coordinate system with the pointer handlers.
export function position(event: LocalPointer) {
  const { left, top, w, h } = plot(event.width, event.height);
  const clamp = (v: number) => Math.max(0, Math.min(1, v));
  return { x: clamp((event.x - left) / w), y: clamp(1 - (event.y - top) / h) };
}

export function handleAt(curve: Curve, event: LocalPointer) {
  const { left, top, w, h } = plot(event.width, event.height);
  const distance = (i: number) =>
    Math.hypot(event.x - (left + curve[i] * w), event.y - (top + (1 - curve[i + 1]) * h));
  const a = distance(0),
    b = distance(2);
  if (Math.min(a, b) <= 24) return a <= b ? 0 : 2;
}

// Time is the curve's x coordinate. Solve x(t) first, then use y(t) as the distance.
function progress([x1, y1, x2, y2]: Curve, time: number) {
  if (time === 0 || time === 1) return time;
  const cubic = (a: number, b: number, t: number) =>
    3 * (1 - t) ** 2 * t * a + 3 * (1 - t) * t * t * b + t ** 3;
  let low = 0,
    high = 1;
  for (let i = 0; i < 20; i++) {
    const mid = (low + high) / 2;
    if (cubic(x1, x2, mid) < time) low = mid;
    else high = mid;
  }
  return cubic(y1, y2, (low + high) / 2);
}

interface GraphProps {
  curve: Computed<Curve>;
  time: Computed<number>;
  css: Computed<string>;
}

export const Graph = component<GraphProps>('canvas', () => ({ ctx, width, height, props }) => {
  const curve = props.curve.value;
  const time = props.time.value;
  const position = progress(curve, time);
  const { left, top, w, h } = plot(width, height);
  const x = (v: number) => left + w * v;
  const y = (v: number) => top + h * (1 - v);
  const cyan = '#73F6EC';
  const rail = height - (height < 240 ? 16 : 30);

  function line(x1: number, y1: number, x2: number, y2: number, color: string, size = 1) {
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.strokeStyle = color;
    ctx.lineWidth = size;
    ctx.stroke();
  }
  function dot(cx: number, cy: number, radius: number, color: string) {
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, 2 * Math.PI);
    ctx.fillStyle = color;
    ctx.fill();
  }

  const backdrop = ctx.createLinearGradient(0, 0, width, height);
  backdrop.addColorStop(0, '#2449DC');
  backdrop.addColorStop(1, '#122A8A');
  ctx.fillStyle = backdrop;
  ctx.beginPath();
  ctx.roundRect(0, 0, width, height, 17);
  ctx.fill();
  ctx.font = '500 ' + Math.min(15, (width - 40) / 21) + 'px ui-monospace, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#fff';
  ctx.fillText(props.css.value, width / 2, top / 2, width - 28);

  for (let i = 0; i <= 8; i++) {
    const color = i % 2 ? '#ffffff15' : '#ffffff30';
    line(x(i / 8), y(0), x(i / 8), y(1), color);
    line(x(0), y(i / 8), x(1), y(i / 8), color);
  }
  const [x1, y1, x2, y2] = curve;
  ctx.setLineDash([4, 5]);
  line(x(0), y(0), x(1), y(1), '#ffffff66');
  line(x(time), y(position), x(time), y(0), cyan);
  ctx.setLineDash([]);
  ctx.lineCap = 'round';
  line(x(0), y(0), x(x1), y(y1), cyan, 1.5);
  line(x(1), y(1), x(x2), y(y2), cyan, 1.5);
  ctx.beginPath();
  ctx.moveTo(x(0), y(0));
  ctx.bezierCurveTo(x(x1), y(y1), x(x2), y(y2), x(1), y(1));
  ctx.lineWidth = 3.5;
  ctx.strokeStyle = '#fff';
  ctx.stroke();
  dot(x(time), y(position), 6, '#fff');
  for (const i of [0, 2]) {
    const cx = x(curve[i]),
      cy = y(curve[i + 1]);
    dot(cx, cy, 17, '#73F6EC30');
    dot(cx, cy, 10, cyan);
    dot(cx, cy, 5, '#183CB5');
  }

  line(x(0), rail, x(1), rail, '#ffffff42', 3);
  line(x(0), rail, x(position), rail, cyan, 3);
  dot(x(position), rail, 8, cyan);
});
