import { createApp, component, row, column } from '@kinyo/ui';
import { width, height, colors, foreground } from './model.mjs';

export function mount(host, { cols, rows, dy, w, h, barH, lengths, initial }) {
  const canvas = document.createElement('canvas');
  host.append(canvas);
  const app = createApp(canvas, { width, height, pixelRatio: 1 });
  let values;
  const Cell = component('canvas', () => ({ ctx, props: { index } }) => {
    const value = values[index].value;
    ctx.fillStyle = colors[value];
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = foreground;
    ctx.fillRect(2, h - 2 - barH, lengths[value], barH);
  });
  const Board = component(({ signal }) => {
    values = initial.map((x) => signal(x));
    return () =>
      column(
        { style: { width, height } },
        ...Array.from({ length: rows }, (_, r) =>
          row(
            { key: r, style: { height: dy, gap: 2 } },
            ...Array.from({ length: cols }, (_, c) =>
              Cell({ key: c, index: r * cols + c, width: w, height: h })
            )
          )
        )
      );
  });
  app.render(Board());
  return {
    update(edits) {
      for (const [i, value] of edits) values[i].value = value;
      return app.flush();
    },
    stats() {
      return { cells: values.length, ...app.stats() };
    },
    destroy() {
      app.unmount();
    },
  };
}
