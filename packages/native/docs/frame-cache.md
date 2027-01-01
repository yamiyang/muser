# First-frame cache

Use the optional `frameCache` parameter on `createApp` to prepare the visible
part of a destination and show it while Kinyo commits the destination's
interactive component tree. A cache hit can make the destination visible
sooner. The live component commit still has its full cost, and preparing
a frame spends main-thread time before navigation.

Start with the matching
[website example](https://yamiyang.github.io/kinyo/?lang=en#/docs/frames).
The application supplies a dedicated overlay canvas stacked over the live
canvas. Give both canvases matching display dimensions. Kinyo manages the
overlay's pixel buffer, visibility and accessibility only while the
cache is in use.

```html
<button id="prepare">Prepare the guide</button>
<button id="open">Open the guide</button>
<div style="position: relative; width: 480px; height: 220px">
  <canvas id="reading" style="display: block"></canvas>
  <canvas id="preview" hidden
    style="position: absolute; inset: 0; width: 100%; height: 100%"></canvas>
</div>
```

- `prepare(key, view, signal?)` returns whether the frame was prepared or was
  already cached. Use a separate preview tree made of `View`, `Row`,
  `Column`, `Text`, or `RichText`. Build it with plain JSX helper functions.
  The real `component()` tree, controls, mount callbacks and references
  belong in the live view passed to `render`.
- `render(key, view)` returns `"hit"`, `"miss"`, or `"cancelled"` when a newer
  render takes over. On a hit, the overlay shows the prepared frame while
  input to the old tree is paused. The overlay disappears when the live
  tree commits. On a miss the live tree commits through the regular renderer.
- `clear()` discards resident frames and pending preparation. Use it after an
  application theme or content change, or put those versions in the key.
  Use public, stable content in previews. Geometry, DPR, font and system
  color-scheme changes invalidate frames. Kinyo also releases them when
  the tab is hidden or the app unmounts.
- `stats()` returns the entry count, retained byte estimate and configured
  `maxBytes`. The default budget is 24 MiB per app. Admission counts the
  temporary preview surface and staged frame delivery. Least-recently-used
  entries are removed as needed. Prepared frames that have never been displayed
  are evicted before previously used frames. Set the budget to zero to
  exercise the normal rendering path.

Start with a stable viewport of each destination. Schedule preparations
after interaction has settled. Pass an abort signal when the user leaves
the link or starts scrolling. Keep the link usable on a miss and measure
both time to first visible frame and time to interaction, along with frame
intervals while preparing. Route prediction and component cache admission
are application decisions in this release.
