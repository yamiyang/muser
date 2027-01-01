# Renderer benchmark data

[renderer-comparison.json](renderer-comparison.json) feeds the homepage. Run `node scripts/update-benchmark-tables.mjs` to refresh both READMEs from it.

The [raw results](runs/) cover Kinyo 2.0.0-dev.13 at source commit `982078b`, measured on Apple M4 Pro with Chromium 148 and hardware WebGL via ANGLE Metal at DPR 1. Each renderer ran six rounds. Cold first-frame and isolated input results use six samples per workload and renderer, so the input p95 is the slowest of the six observations.

- **2D** uses the same 2,400 coloured tiles and progress bars at 1,200 × 720. First visible frame is the median from script injection to the first validated Chromium compositor image. Input to visible uses an isolated full-grid change. Update commit and frame interval use 96 samples during continuous full-grid changes. The interval measures animation frame callbacks during updates.
- **3D** uses the same 1,000 cars, camera path and 4,000 independent wheel angles at 1,280 × 900. Kinyo uses ordinary components with automatic batching. The Three.js and React Three Fiber lanes use hand-written instance updates. Cold first-frame timing starts at script injection and ends at the first compositor image that matches the reference image. Wheel update p95 records 120 synchronous submissions. Camera p95 records 120 frame intervals with pixel readback disabled. Draw calls are the median during wheel updates.

The raw JSON records include bundle hashes, exact browser and dependency versions, warmup, all samples and pixel verification. Decompress the files with `gzip -dc`. From `packages/motmot-three` run the following commands to reproduce the measurements.

```sh
node bench/ui/run.mjs --hardware --rounds=6 --frames=16 --warmup=4 --out=dist/ui-results.json
node bench/compare/run.mjs --hardware --sameModel --scenes=fleet --rounds=6 --frames=20 --auditFrames=26 --pacing --out=dist/fleet-results.json
node bench/compare/first-frame.mjs dist/fleet-results.json dist/fleet-visible.json
```
