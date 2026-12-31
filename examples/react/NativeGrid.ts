import { Element, Mot, useElement, type Brush } from 'motmot/core';
import { brushLabel } from 'motmot-text';

import { raceTile } from './RaceTile';
export { raceTile } from './RaceTile';

interface Geometry {
  width: number;
  height: number;
  gap: number;
  radius: number;
  fontSize: number;
  tile: typeof raceTile;
}
const live: Geometry = { width: 28, height: 24, gap: 2, radius: 3, fontSize: 12, tile: raceTile };

// A native Motmot application. No JSX, reconciler, DOM tiles or precomputed
// bitmaps. As in the React renderer, the stage itself is excluded from counts.
export function createNativeGrid(
  canvas: HTMLCanvasElement,
  {
    cache,
    direct = true,
    rows = 12,
    cols = 20,
    pixelRatio = 1,
  }: { cache: boolean; direct?: boolean; rows?: number; cols?: number; pixelRatio?: number },
  { width, height, gap, radius, fontSize, tile }: Geometry = live
) {
  const dx = width + gap,
    dy = height + gap;
  const nodes = rows * (cols + 1);
  const font = '400 ' + fontSize + 'pr monospace';
  const layer = { alpha: true, cache };
  let paints = 0;
  const cells: Cell[] = [];
  let previous: number[] | undefined;
  class Cell extends Element<{ index: number }> {
    state = { version: 0 };
    created() {
      cells[this.props.index] = this;
      this.state.version = previous![this.props.index];
    }
    render() {
      return (b: Brush) => {
        paints++;
        const { backgroundColor, color, value } = tile(this.props.index, this.state.version, cols, rows);
        if (radius) b.circleRect([0, 0, width, height, radius], { fillStyle: backgroundColor });
        else {
          b.ctx.fillStyle = backgroundColor;
          b.ctx.fillRect(0, 0, width * this.PR, height * this.PR);
        }
        brushLabel(b, this.PR, value, [width / 2, height / 2], {
          font,
          fillStyle: color,
          textAlign: 'center',
          textBaseline: 'middle',
        });
      };
    }
  }
  class Row extends Element<{ offset: number }> {
    render() {
      return () => {
        paints++;
        const { offset } = this.props;
        for (let col = 0; col < cols; col++) {
          useElement(Cell, { ...layer, key: String(col), width, height })({
            index: offset + col,
          }).paste({ x: col * dx });
        }
      };
    }
  }
  class Board extends Element {
    render() {
      return () => {
        for (let row = 0; row < rows; row++) {
          useElement(Row, { ...layer, key: String(row), width: dx * cols, height: dy })({
            offset: row * cols,
          }).paste({ y: row * dy });
        }
      };
    }
  }
  const board = new Board({
    canvas,
    width: dx * cols,
    height: dy * rows,
    pixelRatio,
    alpha: true,
    cache,
    direct: cache && direct,
  });
  const app = new Mot([board]);
  return {
    render(values: number[]) {
      const start = performance.now();
      paints = 0;
      let copied = 0;
      if (!previous) {
        previous = values;
        app.render();
      } else {
        // Both modes find changes inside the timed region. Only Motmot decides
        // whether the resulting state batch can bypass the cached parents.
        for (let i = 0; i < values.length; i++) {
          if (values[i] !== previous[i]) void cells[i].setState({ version: values[i] });
        }
        previous = values;
        copied = app.flush();
      }
      return { nodes, paints, direct: copied, reused: nodes - paints, renderMs: performance.now() - start };
    },
    destroy: () => app.destroy(),
  };
}
