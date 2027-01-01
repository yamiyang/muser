# Contributing to Kinyo

During setup, Kinyo installs a repository-local pre-commit hook if you have no conflicting hook manager. It benchmarks the staged SDK against production React DOM and stages a summary alongside your change. See the [measurement protocol and hook instructions](examples/react/bench/README.md).

[简体中文](CONTRIBUTING_CN.md) · [Workspace setup](https://yamiyang.github.io/kinyo/?lang=en#/docs/ecosystem) · [Latest checks](https://github.com/yamiyang/kinyo/actions/workflows/canvas.yml)

Use Node.js 22.12+ with npm 10. Run commands in the core repository. Setup initializes missing Git submodules under packages and downloads Chromium. The site build also uses the zip command.

| Task | Command |
| --- | --- |
| Install locked dependencies and build the workspace | `npm run setup` |
| Compile the runtime, lint and run Jest and pixel tests | `npm run check` |
| Run all package, website and inventory checks | `npm run verify` |
| Rebuild a changed submodule before retesting | `npm run build --prefix packages/motmot-text`, `npm run build --prefix packages/motmot-ui` or `npm run build --prefix packages/motmot-table` |
| Build native TS and JSX examples | `npm run example:app` |
| Test lifecycle and local redraws | `npm test --prefix packages/native` · `npm run bench:app` |
| Run the React app and compare updates | `npm run dev --prefix examples/react` or `npm run bench --prefix examples/react` |
| Verify React, JSX and Worker integration | `npm test --prefix examples/react` |
| Check browser behavior and bilingual examples | `npm test --prefix site` |
| Check sorting, scrolling, Worker rendering and CSV | `npm test --prefix lab` |

## A focused change

1. Branch from the relevant repository's master. Add a failing assertion or a [small drawing scene](test/visual/README.md).
2. Make the change and update both language editions of the affected guide. Run `npm run verify`. Review pixel changes before accepting new baselines.
3. In the pull request, name the user-visible change, list the checks and include images for rendering changes. Link companion changes in other repositories. Merge the package changes first, then commit the updated submodule pointers in the core repository.

## What gets deployed

Layout, React and the Vite plugin have dedicated package checks. Core, Text, UI and Table call the [same read-only suite](.github/workflows/suite.yml) for pushes and pull requests targeting their default branches. Core pushes and pull requests test pinned submodules. Package runs use the calling commit and the configured branches for the other repositories. On visual failure, look for the `canvas-diffs` artifact.

The [Pages workflow](.github/workflows/canvas.yml) publishes the tested site after core main passes. It checks the latest package branches at minute 19 of each hour and skips unchanged builds. Use **Actions → Canvas CI → Run workflow** on core main for a manual refresh. Only the deployment job requests Pages write and OIDC permissions. Pull requests cannot publish. [revisions.txt](https://yamiyang.github.io/kinyo/revisions.txt) records all seven deployed commits.

Website development lives in [site](site). The original canvas-site and gh-pages branches are historical snapshots. To recover a release, revert the offending change in its source repository and let the checks run again.
