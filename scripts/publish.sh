#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
npm run build
release_directory="$(mktemp -d)"
trap 'rm -rf "$release_directory"' EXIT
tarball="$(node scripts/pack-release.mjs "$release_directory")"
KINYO_RELEASE_TARBALL="$tarball" npm run test:docs
npm publish "$tarball" --access public --tag next "$@"
