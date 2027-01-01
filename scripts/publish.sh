#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
npm run build
release_directory="$(mktemp -d)"
trap 'rm -rf "$release_directory"' EXIT
tarball="$(node scripts/pack-release.mjs "$release_directory")"
npm publish "$tarball" --access public --tag next "$@"
