# Muser

**English** · [简体中文](README_CN.md)　 [![Canvas CI](https://github.com/yamiyang/muser/actions/workflows/canvas.yml/badge.svg?branch=master)](https://github.com/yamiyang/muser/actions/workflows/canvas.yml)

**Build complex Canvas interfaces from small components.** Muser is a TypeScript framework for Canvas 2D. Write the drawing code for each component, then compose them into a form, a data grid or an entire interactive page.

[Website](https://yamiyang.github.io/muser/?lang=en) · [Interactive tutorial](https://yamiyang.github.io/muser/?lang=en#/docs/start) · [Components](https://yamiyang.github.io/muser/?lang=en#/components) · [Runtime guide](DOC_EN.md) · [Codex skill](.agents/skills/muser/SKILL.md)

## Does moving a block mean drawing it again?

Imagine a board with a single block. The board knows where the block belongs. The block knows its color. When you move it, the board can place the same image in a different cell. When you change its color, the block needs to paint again.

[![On first paint, move and recolor, the Container counter reads 1, 2, 3 while Block reads 1, 1, 2](doc/blocks-en.png)](https://yamiyang.github.io/muser/?lang=en#/docs/start)

[Try it in your browser](https://yamiyang.github.io/muser/?lang=en#/docs/start). Click an empty cell, then click the block. Each counter records how many times that component’s drawing function ran.

That division of work is the core of Muser. An `Element` owns its drawing and interaction. It receives `props` and keeps local `state`. Muser tracks which fields each drawing function reads, batches updates into a frame and reuses the images of unchanged components.

## Install and run

This tutorial uses the **2.0.0-dev.0 source preview**. The default `npm install muser` currently installs 1.x. For this example you only need Git, Node.js 22, npm 10 and the core repository.

```sh
git clone --depth 1 https://github.com/yamiyang/muser.git
cd muser
npm ci
npm run example
```

Open the generated `examples/blocks/index.html` in a browser. It works offline. Look for an orange block in the top left and two counters showing `1`. After editing [`examples/blocks/main.ts`](examples/blocks/main.ts), run `npm run example` again and refresh the page.

### Use Muser in your own app

The previous step built `muser/dist`. Start in the `muser` directory and create a sibling app. If you have an existing project, install the local package with `npm install ../muser`, adjust the relative path and keep your existing bundler.

```sh
cd ..
mkdir my-app
cd my-app
npm init -y
npm install ../muser
npm install --save-dev esbuild@0.28.2
```

Create `index.html` in `my-app`. The canvas displays the board. The two optional counters measure drawing calls.

```html
<!doctype html>
<meta charset="utf-8">
<title>Muser</title>
<canvas width="320" height="240"></canvas>
<p>Container <output id="container">0</output> · Block <output id="block">0</output></p>
<script src="./app.js" defer></script>
```

## Your first component

Create `main.ts` in `my-app` and add the next three snippets in order. They match the source of the example you just ran.

### 1. Draw a reusable block

`render()` returns a drawing function. Its `Brush` works in logical pixels. Four rounded squares, each 28 pixels wide and separated by a 4-pixel gap, form a 60 × 60 block.

```ts
import { Element, Muser, useElement, type Brush } from 'muser';

function count(id: string) {
  const output = document.getElementById(id);
  if (output) output.textContent = String(Number(output.textContent) + 1);
}

class Block extends Element<{ color: string }> {
  render() {
    return ({ circleRect }: Brush) => {
      count('block');
      for (const x of [0, 32]) {
        for (const y of [0, 32]) {
          circleRect([x, y, 28, 28, 6], { fillStyle: this.props.color });
        }
      }
    };
  }
}
```

Read `this.props.color` inside the drawing function. That is when Muser records the dependency. If you capture the color outside it, the function can keep drawing with the initial value.

### 2. Let the parent handle placement

Each cell is 80 pixels square. Use `useElement` with a stable `key` to keep the same child instance. Pass its color through `block({ color })`. Then call `paste` to center it with a 10-pixel margin on each side.

```ts
class Container extends Element {
  state = { x: 0, y: 0, blue: false };

  render() {
    const block = useElement(Block, { key: 'tile', width: 60, height: 60, alpha: true });
    return ({ rect, circleRect }: Brush) => {
      count('container');
      rect([0, 0, 320, 240], { fillStyle: '#f3f2ee' });
      for (let x = 0; x < 320; x += 80) {
        for (let y = 0; y < 240; y += 80) {
          circleRect([x + 3, y + 3, 74, 74, 10], { fillStyle: '#ffffff' });
        }
      }
      const { x, y, blue } = this.state;
      block({ color: blue ? '#3268dc' : '#ef581e' }).paste({ x: x + 10, y: y + 10 });
    };
  }
}
```

Try setting the initial `x` or `y` to `80`. You can change the starting cell without touching a single coordinate in `Block`.

### 3. Mount the board and handle clicks

Pass the container to `Muser` and call `app.render()` for the first frame. The board receives `x` and `y` in its own coordinate system. When the click hits the child, the event reaches the board with `type` set to `bubble`.

```ts
const canvas = document.querySelector('canvas')!;
const board = new Container({ canvas, width: 320, height: 240 });
const app = new Muser([board]);
app.render();

board.addEventListener('click', ({ x, y, type }) => {
  if (type === 'bubble') {
    void board.setState({ blue: !board.state.blue });
  } else {
    void board.setState({ x: Math.floor(x / 80) * 80, y: Math.floor(y / 80) * 80 });
  }
});
```

Run this command in `my-app` and open `index.html` in a browser. Repeat the command after each edit.

```sh
npx esbuild main.ts --bundle --outfile=app.js
```

Clicking an empty cell changes only the position. The container repaints using the cached block. Clicking the block changes `color`, so the child paints too. To wait for a frame in application code, use `await board.setState({ x: 80 })`. Call `app.destroy()` when the view unmounts.

**Try one change.** Add `cache: false` to the options passed to `useElement`. Rebuild and move the block again. Both counters now increase. Restore caching and try [placing one child in multiple locations](DOC_EN.md).

## Build a larger interface

| Task | Next step |
| --- | --- |
| Handle text input, keyboard focus and selection | [Muser UI](https://github.com/yamiyang/muser-ui) includes 38 controls. [Try Select](https://yamiyang.github.io/muser/?lang=en#/components/Select) and copy the working TypeScript sample. |
| Scroll through 100,000 rows | [Muser Table](https://github.com/yamiyang/muser-table) draws the visible rows. The [inventory lab](lab/README.md) combines sorting, filtering and custom cells. |
| Organize layers and move drawing into a worker | The [runtime guide](DOC_EN.md) explains field tracking, offscreen caches, direct updates and `WorkerBridge`. |
| Check a rendering change | [Visual tests](test/visual/README.md) draw in Chromium, compare decoded PNG pixels and save the expected, actual and difference images. |

The [website](https://yamiyang.github.io/muser/?lang=en) runs on Muser. Inspect [component bounds](https://yamiyang.github.io/muser/?lang=en&lab=bounds#/components) or hold Space to turn the viewport into particles. Canvas gives you precise control over placement and compositing. Keep long-form content, search and accessibility semantics available through the host page.

## Develop with Codex

The repository includes the [`$muser` skill](.agents/skills/muser/SKILL.md). Open the repository root in Codex, start a new conversation and try the prompt below. To use it in another project, copy the [entire skill directory](.agents/skills/muser) into that project’s `.agents/skills/`.

> $muser Add keyboard controls to the block example. Move with the arrow keys and change color with Space. Verify that moving increments only the container’s paint count.

## Work across all three repositories

To change the website or work on the controls and table together, start in the `muser` directory you cloned above. Keep all three repositories side by side so they share one runtime.

```sh
git clone --depth 1 https://github.com/yamiyang/muser-ui.git ../muser-ui
git clone --depth 1 https://github.com/yamiyang/muser-table.git ../muser-table
npm run setup
npm run verify
```

`npm run setup` installs dependencies, builds the packages and prepares Chromium. `npm run verify` checks types, lint, unit tests, rendering and browser interactions. Open `site/index.html` or `lab/index.html` to explore the local builds.

[Contributing](CONTRIBUTING.md) · [Website source](site/README.md) · [Deployed revisions](https://yamiyang.github.io/muser/revisions.txt) · [Previous source](https://github.com/yamiyang/muser/tree/367e48b)
