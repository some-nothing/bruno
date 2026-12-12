/**
 * Offline / air-gapped build config: macOS arm64 only.
 *
 * Differences from the upstream release config:
 *  - only `dir` target (a plain Bruno.app). dmg / zip / pkg targets make electron-builder download extra
 *    binaries (dmgbuild, 7zip) from GitHub; package the .app with `ditto` / `hdiutil` instead.
 *  - arm64 only, no x64 / Windows / Linux targets.
 *  - no Apple Developer ID signing, no notarization (needs apple.com). Ad-hoc signature by default;
 *    set BRUNO_MAC_IDENTITY to an internal signing identity to override.
 *  - no native module rebuild (every production native dependency ships prebuilt binaries),
 *    so node headers are never downloaded.
 *
 * Environment variables:
 *   BRUNO_VERSION        app version to stamp (e.g. 4.4.0). The package.json version is not the release version.
 *   BRUNO_ELECTRON_DIST  path to a pre-downloaded electron-v<ver>-darwin-arm64.zip (or unpacked dir)
 *   BRUNO_MAC_IDENTITY   codesign identity, default '-' (ad-hoc)
 */
const macIdentity = process.env.BRUNO_MAC_IDENTITY || '-';
const isAdHoc = macIdentity === '-';

const config = {
  appId: 'com.usebruno.app',
  productName: 'Bruno',
  extraMetadata: {
    ...(process.env.BRUNO_VERSION ? { version: process.env.BRUNO_VERSION } : {}),
    brunoBuild: {
      benchmark: false,
      builtAt: new Date().toISOString()
    }
  },
  electronVersion: '43.8.4',
  ...(process.env.BRUNO_ELECTRON_DIST ? { electronDist: process.env.BRUNO_ELECTRON_DIST } : {}),
  npmRebuild: false,
  nodeGypRebuild: false,
  directories: {
    buildResources: 'resources',
    output: 'out'
  },
  extraResources: [
    {
      from: 'resources/data/sample-collection.json',
      to: 'data/sample-collection.json'
    }
  ],
  files: ['**/*'],
  mac: {
    artifactName: '${name}_${version}_${arch}_${os}.${ext}',
    category: 'public.app-category.developer-tools',
    target: [
      {
        target: 'dir',
        arch: ['arm64']
      }
    ],
    icon: 'resources/icons/mac/icon.icns',
    identity: macIdentity,
    // ad-hoc signatures cannot satisfy hardened-runtime library validation
    hardenedRuntime: !isAdHoc,
    entitlements: 'resources/entitlements.mac.plist',
    entitlementsInherit: 'resources/entitlements.mac.plist',
    notarize: false,
    protocols: [
      {
        name: 'Bruno',
        schemes: [
          'bruno'
        ]
      }
    ]
  }
};

module.exports = config;
