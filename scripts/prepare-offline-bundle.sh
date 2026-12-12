#!/usr/bin/env bash
# Collect the non-npm inputs of the offline macOS arm64 build into ./vendor.
# Run from a checkout on a machine with internet access, then ship ./vendor to the restricted environment.
# npm packages are expected to come from the company npm proxy; pass WITH_NPM_CACHE=1 on an Apple Silicon Mac
# to also build a cache for `npm ci --offline` (it must be produced on arm64 to contain darwin-arm64 packages).
#
# Produces:
#   vendor/electron/<electron zip>           pinned Electron runtime, sha256-verified
#   vendor/npm-packages.txt                  name@version + integrity of every locked package (for CVE review)
#   vendor/npm-cve-tarballs/                 tarballs of locked versions that have their own security advisory
#   vendor/npm-cache/                        only with WITH_NPM_CACHE=1
set -euo pipefail

cd "$(dirname "$0")/.."
if [ "${WITH_NPM_CACHE:-}" = "1" ]; then
  [ "$(uname -s)" = "Darwin" ] && [ "$(uname -m)" = "arm64" ] || { echo "WITH_NPM_CACHE=1 needs macOS arm64" >&2; exit 1; }
fi

vendor="$PWD/vendor"
mkdir -p "$vendor/electron"

export npm_config_audit=false npm_config_fund=false HUSKY=0 ELECTRON_SKIP_BINARY_DOWNLOAD=1 SCARF_ANALYTICS=false

# node_modules/electron (checksums.json) is needed to verify the Electron zip
if [ "${WITH_NPM_CACHE:-}" = "1" ]; then
  npm ci --legacy-peer-deps --ignore-scripts --cache "$vendor/npm-cache"
else
  npm ci --legacy-peer-deps --ignore-scripts
fi

electron_version="$(node -p "require('./node_modules/electron/package.json').version")"
zip_name="electron-v${electron_version}-darwin-arm64.zip"
expected_sha="$(node -p "require('./node_modules/electron/checksums.json')['${zip_name}']")"
curl -fL -o "$vendor/electron/$zip_name" \
  "https://github.com/electron/electron/releases/download/v${electron_version}/${zip_name}"
actual_sha="$(shasum -a 256 "$vendor/electron/$zip_name" | cut -d' ' -f1)"
[ "$expected_sha" = "$actual_sha" ] || { echo "electron checksum mismatch: $actual_sha != $expected_sha" >&2; exit 1; }

node scripts/prepare-cve-tarballs.js --out "$vendor/npm-cve-tarballs"

node -e '
const lock = require("./package-lock.json");
const rows = Object.entries(lock.packages)
  .filter(([path, pkg]) => path && !pkg.link)
  .map(([path, pkg]) => `${path.split("node_modules/").pop()}@${pkg.version} ${pkg.integrity || "NO-INTEGRITY"}`);
console.log([...new Set(rows)].sort().join("\n"));
' > "$vendor/npm-packages.txt"

echo "Done. Ship $vendor, then build with:"
echo "  BRUNO_VERSION=<x.y.z> BRUNO_ELECTRON_DIST=\$PWD/vendor/electron/$zip_name scripts/build-mac-arm64-offline.sh"
