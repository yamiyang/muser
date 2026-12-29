# Muser

**English** · [简体中文](README_CN.md)　 [![Canvas CI](https://github.com/yamiyang/muser/actions/workflows/canvas.yml/badge.svg?branch=master)](https://github.com/yamiyang/muser/actions/workflows/canvas.yml)

Muser is a TypeScript framework for interactive Canvas 2D views. Give each component its own drawing code, place it in a parent and handle input in local coordinates. The site below runs on Muser itself.

[Website](https://yamiyang.github.io/muser/?lang=en)　·　[Guides](https://yamiyang.github.io/muser/?lang=en#/docs)　·　[Components](https://yamiyang.github.io/muser/?lang=en#/components)　·　[Playground](https://yamiyang.github.io/muser/?lang=en#/examples)

[![Muser running a live stack of rotating Canvas layers](site/preview.png)](https://yamiyang.github.io/muser/?lang=en)


## Inspect the canvas itself

Hold **Space** on the [live site](https://yamiyang.github.io/muser/?lang=en) to turn the entire viewport into particles. Stir the navigation, type, artwork and controls with your pointer. Release to put everything back. On touchscreens, tap the dots next to the logo.

[Particles](https://yamiyang.github.io/muser/?lang=en&lab=particles)　·　[Pixel lens](https://yamiyang.github.io/muser/?lang=en&lab=lens)　·　[Component bounds](https://yamiyang.github.io/muser/?lang=en&lab=bounds#/components)　·　[How it works](site/README.md)

## Where to start

| Build | Explore | What to look for |
| --- | --- | --- |
| Animated controls | [Canvas Motion](https://yamiyang.github.io/muser/?lang=en#/components/canvas) | Bend a grid to edit two values, or reverse the moving tab highlight mid-flight. |
| A custom view | [Runtime guide](DOC_EN.md) | Change one state field and redraw the layers that read it. |
| A form | [Muser UI](https://github.com/yamiyang/muser-ui) | Try 38 controls with selection, keyboard navigation and input method support. |
| A data grid | [Muser Table](https://github.com/yamiyang/muser-table) | Scroll a fixed-height viewport over 100,000 sample rows. |
| A regression test | [PNG comparisons](test/visual/README.md) | Review the expected frame, the actual frame and a marked diff. |

## Run the preview

**2.0.0-dev.0** is a source preview. Use Node.js 22 and npm 10. Clone the three repositories into one parent directory so npm can resolve a single copy of the runtime.

```sh
git clone https://github.com/yamiyang/muser.git
git clone https://github.com/yamiyang/muser-ui.git
git clone https://github.com/yamiyang/muser-table.git
cd muser
npm run setup
npm run verify
```

Open `site/index.html` for the offline website or `lab/index.html` for the inventory demo. To work on the runtime alone, run `npm ci && npm run build` in this repository.

## Draw a meter

In a sibling TypeScript app, run `npm install ../muser`. Add `<canvas></canvas>` to the page and run the following after that element exists. Click anywhere on the track to set the fill level.

```ts
import { Element, Muser, type Brush } from 'muser';

class Meter extends Element {
  state = { ratio: 0.25 };

  render() {
    return ({ rect }: Brush) => {
      const { width, height } = this.config;
      rect([0, 0, width, height], { fillStyle: '#f3eee8' });
      rect([0, 0, width * this.state.ratio, height], { fillStyle: '#ef581e' });
    };
  }
}

const canvas = document.querySelector('canvas')!;
const meter = new Meter({ canvas, width: 280, height: 12 });
const app = new Muser([meter]);
app.render();
meter.addEventListener('click', ({ x }) => {
  void meter.setState({ ratio: x / meter.config.width });
});
```

The painter reads `ratio`, so a click schedules a frame. Call `app.destroy()` when the view unmounts.

## Engineering notes

- [Runtime and migration](DOC_EN.md) covers layers, child placement, animation and workers.
- [Website source](site) includes the bilingual catalog, code examples and browser tests. [Inventory lab](lab) exercises scrolling, sorting and CSV export.
- [Contributing](CONTRIBUTING.md) explains local checks, failure artifacts and the Pages release workflow.

Canvas works well when exact placement, custom drawing and hit testing matter. Keep text-heavy content and essential accessibility semantics available through the host application. See the [deployed revisions](https://yamiyang.github.io/muser/revisions.txt) for the exact sources behind the live site.
