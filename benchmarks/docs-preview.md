# Kinyo documentation preview benchmark

| Viewport | Metric | Current | Preview |
| --- | --- | ---: | ---: |
| Desktop | FCP | 112 ms | 118 ms |
| Desktop | Tutorial title | 102.30 ms | 112.45 ms |
| Desktop | Scroll frame interval, p95 | 17.10 ms | 17.25 ms |
| Desktop | Main-thread tasks per scroll | 169.68 ms | 50.00 ms |
| Mobile | FCP | 138 ms | 114 ms |
| Mobile | Tutorial title | 113.65 ms | 105.80 ms |
| Mobile | Scroll frame interval, p95 | 17.30 ms | 17.30 ms |
| Mobile | Main-thread tasks per scroll | 90.69 ms | 74.97 ms |

Desktop FCP increased by 6 ms. Mobile FCP fell by 24 ms. A typical preview
scroll included one frame interval over 20 ms. The median for the current
page had none. See [raw samples](docs-preview.json).

The "current" column loads the existing quickstart route. The "preview" column loads
the Labs entry for the same lesson. Both come from the same production build.

The benchmark alternates page order over eight pairs per viewport. Each page loads in a
fresh browser context from a loopback HTTP server with caching disabled. The mobile case
uses a Chromium device profile with a 390×844 viewport, DPR 3, and a synthesized touch
swipe. The desktop case uses 1360×900, DPR 1, and wheel scrolling. Both request a
780 CSS pixel scroll at 840 pixels per second. The browser uses software Canvas 2D for
these runs. The raw report records Chromium's version and host CPU.

FCP is the browser's first contentful paint. "Tutorial title" marks the first animation
frame in which the canvas publishes the tutorial heading. Frame intervals measure the
animation callbacks during the gesture. The scroll task time is the main-thread task
duration accumulated over that gesture. The table shows the median across runs for
each metric, including each run's 95th percentile frame interval.

The preview loads a dedicated bundle, so first-load timings describe the two complete
pages. The mobile numbers are from emulation on the listed host.

Run from the repository root after installing dependencies.

```sh
npm run build
npm run build --prefix site
node site/bench-docs-preview.mjs --rounds=8 --out=/tmp/kinyo-docs-preview.json
```
