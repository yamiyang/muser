---
name: muser
description: Build, explain, or debug TypeScript Canvas 2D components with Muser, muser-app, muser-text, muser-ui, muser-table, muser-layout, muser-react and vite-plugin-muser. Use for Muser setup, component composition, selective redraw, canvas input, and browser pixel regression tests. 适用于 Muser 组件开发、性能排查与画布回归测试。
---

# Muser

Use this skill for the Muser framework. Keep an existing app’s tooling, language and runtime version unless migration is part of the task.

## Find the right package

- Check the installed package version and its public exports before using examples. The workflow below targets the 2.x source preview. The older 1.x examples use different drawing and mounting conventions.
- For a new Canvas UI, start with `muser-app`. The [starter](https://yamiyang.github.io/muser/muser-starter.zip) includes all five preview packages. From the extracted `muser-starter` folder use `npm install`, then `npm run dev` for JSX or `npm run dev:ts` for TypeScript. Run `npm run check` to check both entries.
- For the full source preview, run `git clone --recurse-submodules https://github.com/yamiyang/muser.git muser`, then `npm run setup` from the repository root using Node 22.12+ in the 22.x series and npm 10. From a sibling project link the builds with `npm install ../muser ../muser/packages/muser-layout ../muser/packages/muser-text ../muser/packages/muser-ui ../muser/packages/muser-app`. Add `../muser/packages/muser-table` if needed. Multiple copies of core can break the render context used by `useElement`.
- Start with `packages/muser-app/src/index.ts` for native apps and `src/index.ts` for low-level painting. The website lives in `site/`, the inventory demo in `lab/`. To study low-level layer caching, run `npm run example` and open `examples/blocks/index.html`.

## Native applications

- See `packages/muser-app/README.md` or `packages/muser-app/README_CN.md` and run `npm run example:app` after setup. Use the plain TypeScript chat in `example/main.ts` or the mixed TS and JSX curve editor in `example/curves/` inside that package.
- Define `component(setup)` and `painter(setup)` at module scope. Keep `const app = createApp(canvas)` and call `app.render(App())`. Use `"jsx": "react-jsx"` and `"jsxImportSource": "muser-app"` for JSX. React is optional and lives in a separate adapter. Both forms construct the same nodes. Keep state, computed values, refs and cleanup local to setup. Use stable keys for lists.
- Use Row, Column, ScrollView, Text, Input, Textarea, Button and Control for application UI. Reuse layout, selection, scrolling and IME support. Reserve painter for custom visuals. Its ctx already uses local logical pixels. Read signals in the narrowest render or draw that needs them. Never write state in render or draw.
- Keep the app instance for resize, flush and unmount. Use `await app.flush()` before comparing pixels and app.stats(). Run `npm test --prefix packages/muser-app` for lifecycle, JSX and real browser tests.

## React applications

- With Node 22.12+ and the 19.3 React preview integration, run `npm run setup` from the core and start `npm run dev --prefix examples/react`. The working Vite app uses a single React peer. Keep deduplication for React and React DOM in linked projects.
- Use canvas primitives from `muser-react` or opt a JSX module into `vite-plugin-muser` with a leading `/* @muser */`. The plugin maps a supported tag and style subset. Keep DOM refs, CSS selectors and accessibility semantics in the host. Bridge providers using the Canvas contexts prop.
- Use worker rendering for View, Text and Button. Controls that need the DOM and tables switch the whole scene to the main thread. Compare actual frame counts with `npm test --prefix examples/react` and local timings with `npm run bench --prefix examples/react`.

## Compose a low-level Element view

Start with the component that owns each changing value. A parent usually owns placement and passes appearance or data to the child. Pass values to controlled UI components and render the new value on `onChange`.

- Extend `Element<Props>`. Return a painter or an ordered array of painters from `render()`. Read `this.props` and `this.state` **inside each painter**. Reading a primitive only in the outer setup function can leave the painter with stale data.
- Call `useElement(Child, { key, width, height })` in the parent render context. Use a stable key per independent instance. `child(props).paste({ x, y })` records the placement for drawing and hit testing. Pasting the same child twice shares state. Set `alpha: true` for transparent corners.
- Use logical coordinates with `Brush`. For raw `brush.ctx` work, account for the pixel ratio once and restore the context afterward. Redraw all contents of a dirty layer. A cached child can still be composited again when its parent moves it.
- Mount a root with a real canvas, dimensions and `new Muser([root]).render()`, or initialize a single control with `control.init(props)`. Keep the instance for updates and teardown. `init` merges top-level props. Use `setState` for local state and replace changed object references.
- Listen once in `created()` or at mount. Event coordinates are local to the receiving component. A parent can distinguish a child hit by `type === 'bubble'`. Remove external listeners and timers in `destroyed()`. Call `app.destroy()` when unmounting.
- When animating controls, keep value changes and hit targets immediate. Test rapid reversal and reduced motion. For UI overlays, check keyboard focus, dismissal and touch. Use the library’s existing input bridge for IME and selection.
- Start with ordinary keyed children. The core can skip unchanged placements and move consecutive rows automatically in an opaque, disjoint layout. Keep the drawing surface under Muser’s control between frames. Compare against `cache: false` when checking pixels. No special painter or manual dirty flags are required.
- For a flat leaf with immutable panels, check whether the installed core exports `regions`. It handles local clipping and DPR. Read reactive values in the list or content selector, and include every drawing change in the content token. Keep paint callbacks pure and use a normal component for children, slots and input. See `examples/react/bench/admin.md` for a runnable pattern and paired `--baseline` measurements.
- For a large table, pass viewport dimensions and scroll offsets, keep durable row state by record ID outside recycled cells, and synchronize horizontal scrolling with the header. See the table package’s `src/model.ts` and `src/table.ts`.

## Verify the behavior

Choose checks that exercise the change. Run commands from the core unless specified otherwise.

- Use `layoutText` from `muser-text` for lines, caret positions and pointer hits. Keep offsets in UTF-16. Use `brushLabel` with the component pixel ratio for bounded labels. Rebuild text before its consumers.
- Rebuild touched packages in dependency order. For example, run `npm run build`, then `npm run build --prefix packages/muser-ui` after changing UI code. The website imports package builds.
- For update bugs, count **painter executions** separately from setup calls. Await `setState` before sampling pixels. In the block example, initial paint, move and recolor should yield parent/child counts of 1/1, 2/1 and 3/2.
- For drawing changes, inspect `test/visual/scenes/`. Add a deterministic scene with fixed dimensions and DPR. Run `npm run test:visual:setup` once, then `npm run test:visual -- moved-child` or substitute the relevant scene. Inspect `test/visual/results/<scene>/` on failure. Review the actual image before intentionally updating that scene with `npm run test:visual:update -- <scene>`.
- For controls and popups, use real browser input and assert values, focus and geometry. See `site/verify.mjs` for clock-controlled transitions. Run `npm test --prefix site` for the catalog, `npm test --prefix lab` for the inventory demo or `npm run verify` for the full workspace.
- Keep the READMEs focused on the brand and ecosystem. The native tutorial at `#/docs/start` shares the files in `site/src/lesson/` with the downloadable starter. Check both TS and JSX entries. The cache experiment at `#/docs/blocks` lives in `site/src/tutorial.ts` and embeds `examples/blocks/main.ts`. Check the exported code and painter counts in a browser.
