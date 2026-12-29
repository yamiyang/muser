# Muser

A TypeScript Canvas 2D runtime for composable views. State changes schedule one frame per root. Independent painters can cache transparent layers, while child placement and hit testing share the same coordinates.

Use Node 22 and npm 10. Run `npm ci`, `npm run test:visual:setup`, then `npm run check`. This development version builds CommonJS modules and TypeScript declarations in `dist/`.

See the [Chinese API and migration guide](README_CN.md), [visual tests](test/visual/README.md), and [component examples](test/visual/scenes).
