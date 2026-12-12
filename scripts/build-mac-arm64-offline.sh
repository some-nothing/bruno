#!/usr/bin/env bash
# Build Bruno for macOS arm64 in a restricted-network environment.
#
# Preconditions (see docs/offline-build.md):
#   - macOS on Apple Silicon, Xcode command line tools installed
#   - Node matching .nvmrc, npm able to reach an approved registry/proxy
#   - Electron zip pre-downloaded and path given in BRUNO_ELECTRON_DIST
#   - BRUNO_VERSION set (git tags are not available in the pipeline)
#
# Usage: BRUNO_VERSION=4.4.0 BRUNO_ELECTRON_DIST=/path/electron-v43.8.4-darwin-arm64.zip \
#        scripts/build-mac-arm64-offline.sh
set -euo pipefail

cd "$(dirname "$0")/.."

: "${BRUNO_VERSION:?set BRUNO_VERSION, e.g. 4.4.0}"
: "${BRUNO_ELECTRON_DIST:?set BRUNO_ELECTRON_DIST to the electron-v<ver>-darwin-arm64.zip path}"
[ -e "$BRUNO_ELECTRON_DIST" ] || { echo "BRUNO_ELECTRON_DIST not found: $BRUNO_ELECTRON_DIST" >&2; exit 1; }
[ "$(uname -s)" = "Darwin" ] && [ "$(uname -m)" = "arm64" ] || { echo "must run on macOS arm64" >&2; exit 1; }

want_node="$(tr -d 'v\n' < .nvmrc)"
have_node="$(node -p 'process.versions.node')"
[ "$want_node" = "$have_node" ] || echo "WARNING: node $have_node, .nvmrc wants $want_node" >&2

# No phone-home / downloads from install scripts
export ELECTRON_SKIP_BINARY_DOWNLOAD=1
export ELECTRON_BUILDER_OFFLINE=true
export SCARF_ANALYTICS=false
export DISABLE_OPENCOLLECTIVE=1
export ADBLOCK=1
export HUSKY=0
export npm_config_audit=false
export npm_config_fund=false
export npm_config_update_notifier=false

# Use the pre-populated npm cache when present (see scripts/prepare-offline-bundle.sh)
if [ -d vendor/npm-cache ]; then
  export npm_config_cache="$PWD/vendor/npm-cache" npm_config_offline=true
fi

# Packages whose locked version has a security advisory may be blocked by the npm proxy. Seed their tarballs into the
# npm cache first: package-lock.json carries their integrity hash, so `npm ci` takes them from the cache.
if [ -d vendor/npm-cve-tarballs ]; then
  for tarball in vendor/npm-cve-tarballs/*.tgz; do
    npm cache add "$tarball" > /dev/null
  done
fi

# Install exactly what package-lock.json pins. Dependency lifecycle scripts are skipped: the network-fetching
# ones (canvas via node-pre-gyp, electron's binary download) are optional or handled via BRUNO_ELECTRON_DIST.
# Workspace `prepare` scripts (e.g. @usebruno/sqlite artifact generation) still run and are local-only.
npm ci --legacy-peer-deps --ignore-scripts
npm rebuild esbuild

# Same order as scripts/setup.js (minus the clean/force-install steps)
npm run build:graphql-docs
npm run build:bruno-query
npm run build:bruno-common
npm run build:bruno-converters
npm run build:bruno-requests
npm run build:schema-types
npm run build:bruno-filestore
npm run build:bruno-io
npm run build:bruno-sqlite
npm run sandbox:bundle-libraries --workspace=packages/bruno-js

# Renderer bundle -> packages/bruno-electron/web, then electron-builder (dir target)
npm run build:web
node scripts/build-electron.js

app="packages/bruno-electron/out/mac-arm64/Bruno.app"
[ -d "$app" ] || { echo "build failed: $app not produced" >&2; exit 1; }

# Package without electron-builder's dmg/zip toolsets (which download binaries)
mkdir -p dist
ditto -c -k --sequesterRsrc --keepParent "$app" "dist/bruno_${BRUNO_VERSION}_arm64_mac.zip"
shasum -a 256 "dist/bruno_${BRUNO_VERSION}_arm64_mac.zip" | tee "dist/bruno_${BRUNO_VERSION}_arm64_mac.zip.sha256"
