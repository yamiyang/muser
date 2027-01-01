# Flat UI comparison

Run in `packages/motmot-three` after installing this package's development dependencies and Playwright Chromium. The Kinyo build reads TypeScript sources from the repository and its checked-out `motmot-text`, `motmot-ui` and `motmot-layout` submodules. Set `MOTMOT_PACKAGES` to an equivalent packages directory if this worktree has uninitialized submodules.

```sh
node bench/ui/run.mjs --hardware --rounds=8 --frames=16 --warmup=4 --base=af3315c --out=dist/ui-results.json --pictures=dist/ui
node bench/ui/report.mjs dist/ui-results.json dist/ui-report.html dist/ui
```

Omit `--base` to skip the historical control. The optional control requires a core with the current RenderNode and picture APIs. It loads that core from Git while keeping the native application layer, dependencies, workload and build options identical. The JSON includes hashes of the core inputs and the actual production bundles. Use `--auditOnly` to verify one visual pass, or omit `--hardware` for software WebGL.

## Scope

Each implementation displays a 1,200 × 720 grid at DPR 1 with 240 or 2,400 tiles and a white progress indicator on every tile. The same input stream changes the colour and length in 10% or 100% of the cells. There is no external font or network traffic during the run.

- Kinyo uses the native `component('canvas')` API, reactive values per tile, row layout and default automatic painter batching.
- React DOM uses per-cell state, one synchronous commit for each incoming edit set, and progress bars scaled from the left.
- [React Three UIKit](https://pmndrs.github.io/uikit/docs/getting-started/introduction) uses R3F's `createRoot` and `advance`, a real `Fullscreen`, flex rows and two `Container` panels per tile. It uses [signals](https://pmndrs.github.io/uikit/docs/advanced/performance) for high-frequency changes. The initial render waits for Yoga layout, the final bar and the submitted panel triangles.

These measurements cover a flat, dense, opaque UI. They do not cover typography, 3D occlusion, pointer dispatch or XR.

## Timing

Each trial runs on a fresh page. Input arrives in a task following an animation callback. The runner alternates grid density, rotates renderer order and reverses order after a full cycle.

- `visible` measures from script injection for mount or from input dispatch for updates to the first captured compositor frame whose entire grid validates. Mount includes JS parsing, evaluation, renderer setup, layout and rendering. Browser navigation and network transfer are excluded. The timestamp comes from Chromium's [screencast frame metadata](https://raw.githubusercontent.com/ChromeDevTools/devtools-protocol/master/pdl/domains/Page.pdl). Capture can skip frames or add overhead. The result cannot establish physical display time.
- `parseAndEval` ends at script return. `sync` starts after evaluation and measures the immediate API call. `commit` additionally waits for asynchronous framework work. These boundaries differ. For example, React DOM may still need browser layout after a React commit, and Kinyo updates can wait for a scheduled frame. `firstRaf` measures time to the next animation callback, which can arrive before the correct UI.
- For `partial` and `all`, `clean` is a separate pass with capture disabled. `interval` measures consecutive animation timestamps. `over25ms` counts intervals above 25 ms. `afterFrame` waits for both commit and a task posted by the next animation callback. The terminal image is checked again after each phase.
- Validation checks every pixel against expected colours, bar lengths and gaps. Kinyo and DOM require byte equality. UIKit allows shader antialiasing along the inside perimeter and adjacent corners, with at most a one-level colour difference in flat interiors. The JSON records differences.
