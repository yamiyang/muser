# Muser website

[简体中文](README_CN.md) · [English site](https://yamiyang.github.io/muser/?lang=en) · [中文官网](https://yamiyang.github.io/muser/?lang=zh)

The site is a working example of the three packages. Every visible site element is painted on canvas. The HTML shell owns scrolling and the viewport. A temporary transparent textarea connects to browser editing services. Canvas text has limited browser search, indexing and screen reader support. The Markdown guides are available in both languages.

## Work on the site

Follow the [workspace setup](../README.md) and run `npm test --prefix site` from the core repository. Open the generated `site/index.html` directly. For a deployed smoke test, run `MUSER_SITE_URL=https://yamiyang.github.io/muser/ npm test --prefix site`.

| Source | Responsibility |
| --- | --- |
| [main.ts](src/main.ts) | Navigation, composition, guide pages, forms and a virtual table |
| [locale.ts](src/locale.ts) | Resolve ?lang=en or ?lang=zh, then a saved choice, then browser language |
| [catalog.ts](src/catalog.ts) | Demo props and the TypeScript samples for all 32 controls |
| [design.ts](src/design.ts) and [art.ts](src/art.ts) | Typography, themes and the animated hero with reduced motion support |
| [verify.mjs](verify.mjs) | Example type checks, route and interaction tests, and PNG comparisons |

[Profile](https://yamiyang.github.io/muser/?lang=en#/examples/profile) saves to local storage on request. [Table](https://yamiyang.github.io/muser/?lang=en#/examples/table) generates 100,000 sample rows in memory. [Studio](https://yamiyang.github.io/muser/?lang=en#/examples/studio) changes the drawing parameters in real time.

Review `site/visual/results` after an image mismatch. Run `node verify.mjs --update-images` inside site only after rebuilding and reviewing all three geometry baselines. See the [deployment guide](../CONTRIBUTING.md).
