import { Element, Mot, useElement, type Brush } from 'motmot/core';
export { configure2DBatching, get2DBatchStats } from 'motmot/core';

// One painter, no child surfaces. Change every fill and alternate the edges
// between gaps and overlaps to exercise ordering and stale pixel removal.
export function createRectangles(canvas: HTMLCanvasElement, count: number, nested = false) {
  const width = 1800,
    height = 1040;
  const columns = Math.ceil(Math.sqrt(count * 1.5));
  const rows = Math.ceil(count / columns);
  const dx = Math.floor(width / columns),
    dy = Math.floor(height / rows);
  const colors = Array.from({ length: count }, (_, i) => ({
    fillStyle: '#' + ((i * 0x9e3779 + 0x13579b) & 0xffffff).toString(16).padStart(6, '0'),
  }));
  let paints = 0;
  class Board extends Element<{ frame: number }> {
    render() {
      return (brush: Brush) => {
        paints++;
        const { frame } = this.props;
        for (let i = 0; i < count; i++) {
          const x = (i % columns) * dx;
          const y = Math.floor(i / columns) * dy;
          const edge = ((i + frame) % 3) - 1;
          brush.rect(
            [x, y, Math.min(dx + edge, width - x), Math.min(dy + edge, height - y)],
            colors[(i + frame) % count]
          );
        }
      };
    }
  }
  // Same workload on an app-supplied root or on a private component
  // surface. Both builds include exactly the same parent paste when nested.
  class Stage extends Element<{ frame: number }> {
    render() {
      return () =>
        useElement(Board, { width, height, alpha: true, key: 'board' })({ frame: this.props.frame }).paste(
          {}
        );
    }
  }
  const Root = nested ? Stage : Board;
  const app = new Mot([new Root({ canvas, width, height, pixelRatio: 1, alpha: true })]);
  let frame = 0;
  return {
    render() {
      paints = 0;
      const start = performance.now();
      app.render({ frame: frame++ });
      return { paints, renderMs: performance.now() - start };
    },
  };
}
