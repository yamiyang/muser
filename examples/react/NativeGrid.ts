import { Element, Muser, useElement, type Brush } from 'muser';
import { brushLabel } from 'muser-text';

const gray = ['#30312f', '#373835', '#41423f', '#494a46'];
const ember = ['#bd471b', '#de4c15', '#f45b1d', '#fe702f', '#ff8641', '#ff9e58'];

// The three live renderers use the same content function and version array.
export function raceTile(index: number, version: number, cols = 20, rows = 12) {
  // Keep the logo in proportion without changing the backing size of a tile.
  const row = Math.floor((Math.floor(index / cols) * 12) / rows);
  const x = Math.floor(((index % cols) * 20) / cols) + Math.floor(row / 3);
  const mark = row >= 2 && row < 10 && x >= 6 && x < 17 && x % 4 !== 1;
  const wave = 0.5 + 0.5 * Math.sin((version + (index % cols) * 3 + row) * 0.09);
  const backgroundColor = mark
    ? ember[Math.round(wave * 5)]
    : version === 0
    ? gray[(index * 7 + row * 3) % 2]
    : gray[Math.round(wave * 3)];
  return {
    backgroundColor,
    color: mark ? '#ffffff' : version ? '#d5d7ce' : '#999c93',
    value: String((index + version) % 100).padStart(2, '0'),
  };
}

interface Geometry {
  width: number;
  height: number;
  gap: number;
  radius: number;
  fontSize: number;
  tile: typeof raceTile;
}
const live: Geometry = { width: 28, height: 24, gap: 2, radius: 3, fontSize: 12, tile: raceTile };

// A native Muser application. No JSX, reconciler, DOM tiles or precomputed
// bitmaps. As in the React renderer, the stage itself is excluded from counts.
export function createNativeGrid(
  canvas: HTMLCanvasElement,
  {
    cache,
    direct = true,
    rows = 12,
    cols = 20,
  }: { cache: boolean; direct?: boolean; rows?: number; cols?: number },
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
    pixelRatio: 1,
    alpha: true,
    cache,
    direct: cache && direct,
  });
  const app = new Muser([board]);
  return {
    render(values: number[]) {
      const start = performance.now();
      paints = 0;
      let copied = 0;
      if (!previous) {
        previous = values;
        app.render();
      } else {
        // Both modes find changes inside the timed region. Only Muser decides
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
