# Muser website

[简体中文](README_CN.md) · [English site](https://yamiyang.github.io/muser/?lang=en) · [中文官网](https://yamiyang.github.io/muser/?lang=zh)

The site is a working example of the three packages. Every visible site element is painted on canvas. The HTML shell owns scrolling and the viewport. A temporary transparent textarea connects to browser editing services. Canvas text has limited browser search, indexing and screen reader support. The Markdown guides are available in both languages.

## First paint

On a direct visit to the home page, the [opening sequence](src/entrance.ts) samples the positions of text, controls and graphics from the first frame. An orange ribbon resolves into those pixels in 1.68 seconds. Its final crest travels through the [stack](src/art.ts). Navigation stays available. A tap, scroll or keystroke ends the sequence. In-page navigation does not replay it.

Move over the heading to stir the [ink](src/ink.ts) or across the stack to tilt the layers. Reduced motion skips the entrance and both hover effects. Direct links to Canvas Lab also skip the entrance.

## [Motion in everyday controls](https://yamiyang.github.io/muser/?lang=en#/components)

Type in a field, move the caret and select a phrase. A ridge follows the caret and a brush marks the selection. Open a dropdown and glide across the rows. The moving highlight stretches toward the next row while the hit areas stay fixed.

Pluck a slider track or reverse a drag. The thumb follows the pointer as the line settles behind it. Buttons displace a grid of dots, switches stretch and checkboxes draw a pen stroke. These effects ship in the standard controls and use their existing events. Set `motion: false` or enable reduced motion to skip transitions.

## [Canvas Motion](https://yamiyang.github.io/muser/?lang=en#/components/canvas)

The six controls move together once on entry. Press a key or touch a control to interrupt. Preview values stay separate from saved edits. Reduced motion skips the sequence. The [browser suite](verify.mjs) freezes the clock, compares the tab highlight at 85 ms, reverses direction and checks that painting stops.

## Canvas Lab

Select the dots by the logo on any page. Use 1, 2 or 3 or select a tool in the dock. Exit with Escape or ×. The lab captures input while open to protect the underlying controls.

| Tool | Interaction | Implementation |
| --- | --- | --- |
| Particles | Hold Space for a temporary preview. Drag to stir. | Sample the composited viewport, discard the background and give each point a spring, damping and velocity. Resample on scroll or resize. |
| Lens | Move or touch, then tap to cycle through 4×, 10× and 18×. | Read physical pixels before drawing the dock. Scale without interpolation and report the color and local coordinates. |
| Bounds | Point at a control, label or button. | Record component placement, text layout boxes and hit regions. Show the selected dimensions and local coordinates. |

[Input and compositing](src/lab.ts) · [Particle simulation](src/particles.ts)

## Work on the site

Follow the [workspace setup](../README.md) and run `npm test --prefix site` from the core repository. Open the generated `site/index.html` directly. For a deployed smoke test, run `MUSER_SITE_URL=https://yamiyang.github.io/muser/ npm test --prefix site`.

| Source | Responsibility |
| --- | --- |
| [main.ts](src/main.ts) | Navigation, composition, guide pages, forms and a virtual table |
| [locale.ts](src/locale.ts) | Resolve ?lang=en or ?lang=zh, then a saved choice, then browser language |
| [catalog.ts](src/catalog.ts) | Demo props and the TypeScript samples for all 38 controls |
| [design.ts](src/design.ts) and [art.ts](src/art.ts) | Typography, themes and the animated hero with reduced motion support |
| [verify.mjs](verify.mjs) | Example type checks, route and interaction tests, and PNG comparisons |

[Profile](https://yamiyang.github.io/muser/?lang=en#/examples/profile) saves to local storage on request. [Table](https://yamiyang.github.io/muser/?lang=en#/examples/table) generates 100,000 sample rows in memory. [Studio](https://yamiyang.github.io/muser/?lang=en#/examples/studio) changes the drawing parameters in real time.

Review `site/visual/results` after an image mismatch. Run `node verify.mjs --update-images` inside site only after rebuilding and reviewing all four geometry baselines. See the [deployment guide](../CONTRIBUTING.md).
