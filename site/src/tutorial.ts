declare const MOTMOT_VERSION: string;
import { Element, useElement, type Brush } from 'motmot/core';
import { Pen, mono, sans } from './design';
import { t } from './locale';

// Inlined at build time so the walkthrough and the copy button use the tested source.
declare const BLOCK_SOURCE: string;

class Tile extends Element<{ color: string; radius?: number }> {
  paints = 0;
  render() {
    return ({ circleRect }: Brush) => {
      this.paints++;
      for (const x of [0, 32]) {
        for (const y of [0, 32]) {
          circleRect([x, y, 28, 28, this.props.radius ?? 6], { fillStyle: this.props.color });
        }
      }
    };
  }
}

// Keep a separate Kinyo root so hovering and scrolling the page never affect the experiment.
class Board extends Element<{ radius?: number }> {
  state = { x: 0, y: 0, blue: false };
  paints = 0;
  tile!: Tile;
  render() {
    const block = useElement(Tile, { key: 'tile', width: 60, height: 60, alpha: true });
    return () => {
      this.paints++;
      const { x, y, blue } = this.state;
      const child = block({ radius: this.props.radius, color: blue ? '#3268dc' : '#ef581e' });
      this.tile = child.element as Tile;
      child.paste({ x: x + 10, y: y + 10 });
    };
  }
}

export function guideText(g: Pen, text: string, x: number, y: number, w: number, color = g.p.body) {
  const box = g.layout(text, w, 25, 15);
  for (const line of g.visibleLines(box, y)) g.text(line.text.trim(), x, y + line.y, 15, color);
  return y + box.height - box.lineHeight;
}

type Code = (g: Pen, x: number, y: number, w: number, source: string, language: string) => number;
const tasks = [
  t('点一个空白格，把积木移过去。', 'Pick an empty cell to move the block.'),
  t('点积木换色，看看哪个数字变了。', 'Tap the block to change its color.'),
  t('关闭积木缓存，再移动一次。', 'Turn off caching and move again.'),
  t('试试自由移动和换色，对比两种模式。', 'Done! Try both modes in any order.'),
];

export class Tutorial {
  private board = new Board({ width: 320, height: 240, alpha: true, pixelRatio: Math.max(2, devicePixelRatio || 1) });
  private preview = new Board({
    canvas: document.createElement('canvas'),
    width: 240,
    height: 80,
    alpha: true,
    pixelRatio: Math.max(2, devicePixelRatio || 1),
  });
  private radius = 6;
  private startX = 0;
  private event = '';
  private step = 0;
  private chapter = 0;
  private last: 'start' | 'move' | 'color' | 'toggle' = 'start';
  private reused = false;
  private pending = false;

  constructor(private request: () => void) {
    this.board.init({});
    this.preview.addEventListener('click', async ({ x, type }) => {
      const nextX = Math.floor(x / 80) * 80;
      this.event = type === 'bubble' ? 'type = bubble' : 'x = ' + nextX;
      await this.preview.setState(type === 'bubble' ? { blue: !this.preview.state.blue } : { x: nextX });
      if (!this.preview.disposed) this.request();
    });
  }
  destroy() {
    this.board.destroy();
    this.preview.destroy();
  }
  private reset() {
    this.board.destroy();
    this.board = new Board({ width: 320, height: 240, alpha: true, pixelRatio: Math.max(2, devicePixelRatio || 1) });
    this.board.init({});
    this.step = 0;
    this.last = 'start';
    this.reused = this.pending = false;
    this.request();
  }
  private get cached() {
    return this.board.tile.config.cache;
  }
  private toggle() {
    if (this.pending) return;
    this.board.tile.config.cache = !this.cached;
    this.last = 'toggle';
    this.request();
  }
  private async play(x: number, y: number) {
    if (this.pending) return;
    const b = this.board;
    const before = b.tile.paints;
    const color = x === b.state.x && y === b.state.y;
    this.pending = true;
    await b.setState(color ? { blue: !b.state.blue } : { x, y });
    if (b.disposed) return;
    this.pending = false;
    this.last = color ? 'color' : 'move';
    this.reused = before === b.tile.paints;
    if (
      (this.step === 0 && this.reused) ||
      (this.step === 1 && color) ||
      (this.step === 2 && !color && !this.cached)
    )
      this.step++;
    this.request();
  }

  paint(g: Pen, x: number, y: number, w: number, code: Code, copy: (text: string) => void) {
    const ratio = Math.max(2, devicePixelRatio || 1);
    this.board.resize(320, 240, ratio);
    this.preview.resize(240, 80, ratio);
    const { p } = g;
    const narrow = w < 690;
    const title = t('移动积木，需要重画吗？', 'Does moving mean repainting?');
    g.heading(title, x, y, w, narrow ? 26 : 36);
    const step = this.step;
    let task = tasks[step];
    if (step === 0 && !this.cached)
      task = t('先打开缓存，再点一个空白格。', 'Turn on caching and move the block.');
    if (step === 2 && !this.cached)
      task = t('再点一个空白格，对比绘制次数。', 'Move again. Watch both counts.');
    const hint = y + (narrow ? 43 : 55);
    g.box(x, hint - 13, 56, 26, 7, p.pale);
    g.text(step === 3 ? t('完成', 'Done') : step + 1 + ' / 3', x + 28, hint, 13, p.accent, 650, 'center');
    g.text(task, x + 68, hint, narrow ? 14 : 16, p.ink, 530, 'left', sans, w - 68);
    const top = hint + 34;
    const left = narrow ? w : Math.min(438, Math.floor(w * 0.47));
    const cell = Math.min(80, Math.floor((left - 28) / 4));
    const h = 3 * cell + 133;
    if (g.visible(top, h)) this.paintBoard(g, x, top, left, h, cell);
    const end = narrow
      ? this.explain(g, x, top + h + 12, w, 0)
      : this.explain(g, x + left + 16, top, w - left - 16, h);
    return this.walkthrough(g, x, end + 54, w, code, copy);
  }

  private paintBoard(g: Pen, x: number, top: number, left: number, h: number, cell: number) {
    const { p } = g;
    const step = this.step;
    const gx = Math.round(x + (left - cell * 4) / 2);
    const gy = top + 58;
    g.box(x, top, left, h, 16, p.surface, p.line);

    const toggle = t('积木缓存', 'Cache block');
    const hot = g.action(gx - 5, top + 6, 150, 43, toggle, () => this.toggle());
    g.box(gx, top + 18, 36, 20, 10, this.cached ? p.accent : p.muted);
    g.circle(gx + (this.cached ? 26 : 10), top + 28, 7, '#fff');
    g.text(toggle, gx + 46, top + 28, 14, hot ? p.accent : p.ink, 540);
    const right = gx + 4 * cell;
    const reset = t('重来', 'Reset');
    const resetHot = g.action(right - 75, top + 6, 80, 43, reset, () => this.reset());
    g.text('↺  ' + reset, right, top + 28, 14, resetHot ? p.accent : p.body, 500, 'right');

    const b = this.board;
    const { x: bx, y: by } = b.state;
    g.box(gx - 3, gy - 3, 4 * cell + 6, cell * 3 + 6, 13, p.soft);
    for (let i = 0; i < 12; i++) {
      const col = i % 4,
        row = Math.floor(i / 4);
      const cx = gx + col * cell,
        cy = gy + row * cell;
      const occupied = col * 80 === bx && row * 80 === by;
      const label = occupied
        ? t('换色', 'Recolor')
        : t('移动到', 'Move to') + ' ' + (col + 1) + ', ' + (row + 1);
      const over = g.action(cx, cy, cell, cell, label, () => void this.play(col * 80, row * 80));
      const target =
        !occupied &&
        ((step === 0 && this.cached) || (step === 2 && !this.cached)) &&
        i === (bx === 160 && by === 80 ? 4 : 6);
      g.box(cx + 3, cy + 3, cell - 6, cell - 6, 9, over || target ? p.pale : p.surface);
      if (over || target || (occupied && step === 1)) {
        g.c.save();
        if (!over) g.c.setLineDash([4, 4]);
        g.box(cx + 3.5, cy + 3.5, cell - 7, cell - 7, 9, '', p.accent);
        g.c.restore();
        if (!occupied) {
          const u = cx + cell / 2,
            v = cy + cell / 2;
          g.line(u - 6, v, u + 6, v, p.accent, 1.5);
          g.line(u, v - 6, u, v + 6, p.accent, 1.5);
        }
      }
    }
    g.c.drawImage(b.canvas, gx, gy, cell * 4, cell * 3);
    const mid = gx + 2 * cell;
    const bottom = gy + cell * 3;
    g.line(mid, bottom + 18, mid, bottom + 58);
    [t('容器绘制', 'Board paints'), t('积木绘制', 'Block paints')].forEach((label, i) => {
      const u = mid + (i ? cell : -cell);
      g.text(label, u, bottom + 23, 13, p.body, 500, 'center');
      g.text(String(i ? b.tile.paints : b.paints), u, bottom + 48, 23, p.ink, 680, 'center', mono);
    });
  }

  private explain(g: Pen, x: number, y: number, w: number, minHeight: number) {
    const { x: bx, y: by, blue } = this.board.state;
    const color = blue ? '#3268dc' : '#ef581e';
    const moved = this.last === 'move';
    const toggled = this.last === 'toggle';
    const title =
      this.last === 'start'
        ? t('首次绘制', 'First paint')
        : toggled
        ? this.cached
          ? t('已开启缓存', 'Cache on')
          : t('已关闭缓存', 'Cache off')
        : moved
        ? this.reused
          ? t('复用了积木', 'Block reused')
          : t('两者都重画了', 'Both repainted')
        : t('积木换色了', 'Color changed');
    const text =
      this.last === 'start'
        ? t(
            '容器管位置，积木管颜色。第一次显示时，两个组件各画了一次。只改位置，积木还要再画吗？',
            'The board owns the position. The block owns its color. Both painted once. What happens if only the position changes?'
          )
        : toggled
        ? this.cached
          ? t(
              '开关本身不触发绘制。下一次移动时，颜色相同的积木可以直接复用。',
              'The switch does not repaint the board. On the next move, Kinyo can reuse the block if its color stays the same.'
            )
          : t(
              '开关只改变下一次绘制的规则。现在移到另一个格子，看看即使颜色不变，积木会不会重画。',
              'The switch changes the next paint. Move to another cell and see what happens even though the color stays the same.'
            )
        : moved
        ? this.reused
          ? t(
              '只有容器的绘制次数增加了。paste 把已有画面贴到新坐标，积木读取的 color 没变，绘制函数就不用再执行。',
              'Only the board painted. paste placed the cached image at new coordinates. The block still reads the same color.'
            )
          : t(
              '颜色没变，积木却又画了一次。关闭缓存后，每次容器调用 paste，积木都会重新绘制。',
              'Same color, one extra block paint. With caching off, each paste runs the block painter again.'
            )
        : t(
            '积木在绘制时读取了 this.props.color。颜色变了，积木要重新画，容器再把新画面贴回原位。',
            'The painter reads this.props.color. The new color makes the block repaint. The board places the result in the same cell.'
          );
    const pad = w < 390 ? 18 : 26;
    const u = x + pad,
      inner = w - 2 * pad;
    const lines = [
      'const block = useElement(Block, {',
      '  width: 60, height: 60,',
      '  alpha: true, cache: ' + this.cached,
      '});',
      '',
      "block({ color: '" + color + "' })",
      '  .paste({ x: ' + (bx + 10) + ', y: ' + (by + 10) + ' });',
    ];
    const accent = '#a1b7ff';
    const stacked = !minHeight;
    const description = stacked ? (inner < 315 ? 147 : inner < 420 ? 123 : 95) : 0;
    const height = stacked ? description + 245 : Math.max(minHeight, inner < 400 ? 385 : 365);
    if (!g.visible(y, height)) return y + height;
    g.box(x, y, w, height, 16, '#222321');
    g.circle(u + 5, y + 29, 4, accent);
    g.text(title, u + 19, y + 29, 16, '#fff', 600);
    g.text('TypeScript', x + w - pad, y + 29, 12, '#bcbdb5', 450, 'right', mono);
    g.line(x, y + 55, x + w, y + 55, '#41423e');
    const active = toggled ? 2 : moved ? 6 : this.last === 'color' ? 5 : 0;
    lines.forEach((line, i) => {
      const cy = y + 81 + description + i * 23;
      if (active === i) {
        g.box(x, cy - 11, w, 23, 0, '#41342c');
        g.box(x, cy - 11, 3, 23, 0, accent);
      }
      g.text(line, u, cy, inner < 300 ? 12 : 14, active === i ? accent : '#f5f4ed', 480, 'left', mono, inner);
    });
    if (!stacked) g.line(u, y + 246, x + w - pad, y + 246, '#41423e');
    guideText(g, text, u, y + (stacked ? 82 : 274), inner, '#e2e1d9');
    return y + height;
  }

  // These small exercises change the code the reader will copy, independently of the counters above.
  private exercise(g: Pen, x: number, y: number, w: number) {
    const { p } = g;
    const radius = this.chapter === 1;
    const place = this.chapter === 2;
    const small = w < 570;
    const height = small ? 152 : 106;
    if (!g.visible(y, height)) return y + height + 18;
    const label = radius
      ? t('圆角半径', 'Corner radius')
      : place
      ? t('初始位置', 'Start position')
      : t('点击积木或空白格', 'Tap a block or cell');
    const value = radius ? 'radius = ' + this.radius : place ? 'x = ' + this.startX : this.event;
    g.box(x, y, w, height, 12, p.soft);
    const line = y + (small ? 28 : 38);
    g.text(label, x + 18, line, 15, p.ink, 600);
    g.text(
      value,
      small ? x + w - 16 : x + 18,
      small ? line : line + 31,
      13,
      p.body,
      500,
      small ? 'right' : 'left',
      mono,
      small ? w - 160 : w - 320
    );
    const left = small ? x + (w - 240) / 2 : x + w - 266;
    const top = y + (small ? 56 : 13);
    this.preview.init({ radius: this.radius });
    const selected = this.preview.state.x;
    if (radius && !small) {
      const tile = this.preview.tile.canvas;
      g.c.drawImage(tile, left - 94, top + 10, 60, 60);
    }
    for (let i = 0; i < 3; i++) {
      const u = left + i * 80;
      const r = [0, 6, 14][i];
      const active = radius ? this.radius === r : i * 80 === selected;
      const hot = g.action(u, top, 80, 80, label + ' ' + (radius ? r : i * 80), () => {
        if (radius) this.radius = r;
        else if (place) {
          this.startX = i * 80;
          this.restorePosition();
        } else {
          // Project the chosen cell onto a detached canvas. Kinyo performs hit testing and bubbling.
          this.preview.canvas.dispatchEvent(new MouseEvent('click', { clientX: i * 80 + 40, clientY: 40 }));
          return;
        }
        this.request();
      });
      g.box(u + 3, top + 3, 74, 74, 10, hot ? p.pale : p.surface, active ? p.accent : '');
      if (radius) {
        g.box(u + 26, top + 14, 28, 28, r, p.accent);
        g.text(String(r), u + 40, top + 59, 14, p.ink, 550, 'center', mono);
      } else if (!active) g.text(String(i * 80), u + 40, top + 40, 14, p.muted, 450, 'center', mono);
    }
    if (!radius) g.c.drawImage(this.preview.canvas, left, top, 240, 80);
    return y + height + 18;
  }

  private restorePosition() {
    this.event = '';
    void this.preview.setState({ x: this.startX, blue: false }).then(() => {
      if (!this.preview.disposed) this.request();
    });
  }

  private walkthrough(g: Pen, x: number, y: number, w: number, code: Code, copy: (text: string) => void) {
    const { p } = g;
    g.text(
      t('从零写出这块积木', 'Build it yourself'),
      x,
      y,
      w < 480 ? 22 : 26,
      p.ink,
      680,
      'left',
      sans,
      w - 108
    );
    const source = BLOCK_SOURCE.replace('28, 28, 6]', '28, 28, ' + this.radius + ']').replace(
      'state = { x: 0,',
      'state = { x: ' + this.startX + ','
    );
    const copyAll = t('复制 main.ts', 'Copy main.ts');
    const hot = g.action(x + w - 130, y - 20, 130, 40, copyAll, () => copy(source));
    g.text(copyAll, x + w, y, 14, hot ? p.ink : p.accent, 600, 'right');
    let dx = x,
      dy = y + 33;
    const labels = [
      t('安装', 'Setup'),
      t('画积木', 'Draw'),
      t('放入容器', 'Place'),
      t('响应点击', 'Click'),
      t('接入项目', 'Your app'),
    ];
    labels.forEach((label, i) => {
      const text = i + 1 + '  ' + label;
      const width = g.width(text, 14, 550) + 24;
      if (dx + width > x + w) {
        dx = x;
        dy += 42;
      }
      const hot = g.action(dx, dy, width, 36, label, () => {
        this.chapter = i;
        if (i === 2) this.restorePosition();
        this.request();
      });
      const active = i === this.chapter;
      g.box(dx, dy, width, 36, 8, active ? p.ink : hot ? p.soft : p.bg);
      g.text(text, dx + width / 2, dy + 18, 14, active ? p.bg : p.body, 550, 'center');
      dx += width + 4;
    });
    let cy = dy + 68;
    const prose = (zh: string, english: string) => {
      cy = guideText(g, t(zh, english), x, cy, w) + 30;
    };
    const sample = (source: string, language = 'TypeScript') => {
      cy = code(g, x, cy, w, source.trim(), language) + 32;
    };
    const start = source.indexOf('class Container');
    const mount = source.indexOf('const canvas =');
    switch (this.chapter) {
      case 0:
        prose(
          '准备 Git、Node.js 22 和 npm 10。先从源码启动绘图示例，随后在独立项目中从 npm 安装 @kinyo/ui。先在终端运行这四行命令。',
          'Use Git, Node.js 22 and npm 10. Start with the drawing example in the source repository, then install @kinyo/ui in a separate project. Run these four commands in a terminal.'
        );
        sample(
          'git clone --recurse-submodules https://github.com/yamiyang/kinyo.git\ncd motmot\nnpm run setup\nnpm run example',
          'Shell'
        );
        prose(
          '在浏览器里打开 examples/blocks/index.html。看到左上角的橙色积木了吗？接下来打开 examples/blocks/main.ts。每次修改后，重新运行 npm run example 并刷新页面。',
          'Open examples/blocks/index.html in a browser. See the orange block at the top left? Open examples/blocks/main.ts in your editor. After each edit, run npm run example and refresh the page.'
        );
        break;
      case 1:
        prose(
          '积木是一个 Element。render 返回绘制函数，函数用 circleRect 画四个圆角方块。每块宽 28，下一块从 32 开始，中间正好留 4 像素。点下面的半径，看看代码和形状怎么变。',
          'A block is an Element. Its render method returns a painter. Four calls to circleRect draw squares 28 pixels wide, spaced 32 pixels apart. That leaves a 4 pixel gap. Pick a radius to change the shape and code.'
        );
        cy = this.exercise(g, x, cy, w);
        sample(source.slice(0, start));
        prose(
          '半径为 14 时，直径正好等于边长，四个方块都变成了圆。注意在绘制函数里读取 this.props.color，Kinyo 才能跟踪颜色变化。',
          'At radius 14, the diameter equals the side length. All four squares become circles. Keep this.props.color inside the painter so Kinyo can track color changes.'
        );
        break;
      case 2:
        prose(
          '容器用 useElement 创建积木，给它稳定的 key。每个格子宽 80，积木宽 60，所以 paste 时横纵坐标各加 10 就能居中。',
          'The board uses useElement with a stable key. Each cell is 80 pixels wide and the block is 60. Add 10 to both coordinates in paste to center it.'
        );
        cy = this.exercise(g, x, cy, w);
        sample(source.slice(start, mount));
        prose(
          '选中第二格，state 的初始 x 就变成 80。给 useElement 的配置加上 cache: false，就能复现上面的关缓存实验。',
          'Pick the second cell to set the initial x to 80. Add cache: false to the useElement options to repeat the no-cache experiment.'
        );
        break;
      case 3:
        prose(
          '调用 app.render() 完成首次绘制。点到积木时，事件冒泡到容器，type 为 bubble。点到空格时，用局部坐标除以 80 再向下取整，得到行和列。',
          'Call app.render() for the first paint. Clicking the block bubbles to its parent with type set to bubble. For an empty cell, divide each local coordinate by 80 and round down to get the column and row.'
        );
        cy = this.exercise(g, x, cy, w);
        sample(source.slice(mount));
        prose(
          '在完整棋盘上点击 (180, 100)，容器的位置状态变为 (160, 80)，积木左上角就在 (170, 90)。卸载时调用 app.destroy() 释放资源。',
          'On the full board, click (180, 100). The cell starts at (160, 80), placing the block at (170, 90). Call app.destroy() when unmounting.'
        );
        break;
      case 4:
        prose(
          '完成第一步后，从 motmot 目录执行以下命令，创建同级应用。已有项目可以直接在应用目录里安装 npm 包。',
          'After setup, run these commands from motmot to create a sibling app. In an existing app, run the npm install command in your application directory.'
        );
        sample(
          `cd ..\nmkdir my-app\ncd my-app\nnpm init -y\nnpm install https://yamiyang.github.io/kinyo/downloads/kinyo-ui-${MOTMOT_VERSION}.tgz\nnpm install --save-dev esbuild@0.28.2`,
          'Shell'
        );
        prose('新建 index.html，放入画布和两个计数器。', 'Create index.html with a canvas and two counters.');
        sample(
          '<!doctype html>\n<meta charset="utf-8">\n<canvas width="320" height="240"></canvas>\n<p>Container <output id="container">0</output>\n   Block <output id="block">0</output></p>\n<script src="./app.js" defer></script>',
          'HTML'
        );
        prose(
          '点本节顶部的「复制 main.ts」，粘贴到同目录的 main.ts。代码会保留你选的圆角和初始位置。执行打包命令，然后在浏览器打开 index.html。',
          'Copy main.ts above and paste into main.ts in the same folder. It includes your corner radius and start position. Bundle the app, then open index.html in your browser.'
        );
        sample('npx esbuild main.ts --bundle --outfile=app.js', 'Shell');
    }
    if (this.chapter < labels.length - 1) {
      g.button(x, cy, Math.min(w, 210), t('下一步 · ', 'Next · ') + labels[this.chapter + 1], () => {
        this.chapter++;
        if (this.chapter === 2) this.restorePosition();
        scrollBy(0, y - 117);
        this.request();
      });
      cy += 64;
    }
    return cy;
  }
}
