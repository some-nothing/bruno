#!/usr/bin/env bash
# Collect everything the offline macOS arm64 build needs into ./vendor.
# Run on an Apple Silicon Mac that CAN reach the internet (so the npm cache contains the darwin-arm64
# optional packages), from a full checkout. Then ship ./vendor to the restricted environment.
#
# Produces:
#   vendor/npm-cache/                        npm cache for `npm ci --offline`
#   vendor/electron/<electron zip>           pinned Electron runtime, sha256-verified
#   vendor/npm-packages.txt                  name@version + integrity of every locked package (for CVE review)
set -euo pipefail

cd "$(dirname "$0")/.."
[ "$(uname -s)" = "Darwin" ] && [ "$(uname -m)" = "arm64" ] || { echo "run on macOS arm64" >&2; exit 1; }

vendor="$PWD/vendor"
mkdir -p "$vendor/electron"

export npm_config_audit=false npm_config_fund=false HUSKY=0 ELECTRON_SKIP_BINARY_DOWNLOAD=1 SCARF_ANALYTICS=false

npm ci --legacy-peer-deps --ignore-scripts --cache "$vendor/npm-cache"

electron_version="$(node -p "require('./node_modules/electron/package.json').version")"
zip_name="electron-v${electron_version}-darwin-arm64.zip"
expected_sha="$(node -p "require('./node_modules/electron/checksums.json')['${zip_name}']")"
curl -fL -o "$vendor/electron/$zip_name" \
  "https://github.com/electron/electron/releases/download/v${electron_version}/${zip_name}"
actual_sha="$(shasum -a 256 "$vendor/electron/$zip_name" | cut -d' ' -f1)"
[ "$expected_sha" = "$actual_sha" ] || { echo "electron checksum mismatch: $actual_sha != $expected_sha" >&2; exit 1; }

node -e '
const lock = require("./package-lock.json");
const rows = Object.entries(lock.packages)
  .filter(([path, pkg]) => path && !pkg.link)
  .map(([path, pkg]) => `${path.split("node_modules/").pop()}@${pkg.version} ${pkg.integrity || "NO-INTEGRITY"}`);
console.log([...new Set(rows)].sort().join("\n"));
' > "$vendor/npm-packages.txt"

echo "Done. Ship $vendor, then build with:"
echo "  BRUNO_VERSION=<x.y.z> BRUNO_ELECTRON_DIST=\$PWD/vendor/electron/$zip_name NPM_CONFIG_CACHE=\$PWD/vendor/npm-cache NPM_CONFIG_OFFLINE=true scripts/build-mac-arm64-offline.sh"
