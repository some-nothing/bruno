# 受限網路環境 build Bruno（macOS arm64）

適用：pipeline 只能 clone git（無 tag / 無 history）、npm 經過 CVE 審核 proxy、無法下載 binary。

## 1. 版本識別

pipeline 的 clone 沒有 tag，而 `packages/*/package.json` 裡的 `version` 不是發行版號（electron 套件是 `2.0.0`）。
發行版號由環境變數 `BRUNO_VERSION` 蓋印進 app（`electron-builder-config.js` → `extraMetadata.version`）。

- 要 build 的基底是 tag **`v4.4.0`**（commit `8a7a91481`）。在能連 GitHub 的機器上用
  `git ls-remote --tags https://github.com/usebruno/bruno v4.4.0` 核對 SHA，並在 pipeline 記錄這個 SHA。
- 所有依賴版本以 `package-lock.json` 為準，不需要 git history。

## 2. 必須預先準備的東西

| 項目 | 為什麼 | 怎麼準備 |
|---|---|---|
| Electron 43.8.4 darwin-arm64 zip（約 100 MB） | `electron` 的 postinstall 與 electron-builder 都會從 GitHub releases 下載；這是唯一必須的 binary | `scripts/prepare-offline-bundle.sh` 下載並以 `node_modules/electron/checksums.json` 驗 sha256（`eda97c88…0392`）；build 時用 `BRUNO_ELECTRON_DIST` 指向 |
| npm 套件（lockfile 約 2700 筆；darwin-arm64 的 optional 套件要包含在內） | `npm ci` | 二選一：(A) 把 `vendor/npm-cache` 一起帶入，build 時自動 `--offline`；(B) 把 `vendor/npm-packages.txt` 交給 proxy 管理員預先放行 |
| Node 24.22.3（`.nvmrc`） | build 工具鏈 | 用公司核准的來源安裝（brew / 內部 mirror） |
| Xcode Command Line Tools | `ditto`、`codesign` | build agent 預裝 |

不需要準備：ripgrep、node-pty 等 native binary（已包含在 npm 套件內）；dmgbuild / 7zip（已改用 `dir` target + `ditto`）。

`vendor/npm-cache` 約 0.5 GB，建議放在獨立的 vendor repo / 內部 artifact 庫，不要放進原始碼 repo 的 history。

## 3. 預備（有網路的 Apple Silicon Mac 上，一次）

```bash
git clone https://github.com/usebruno/bruno && cd bruno && git checkout v4.4.0
scripts/prepare-offline-bundle.sh
```

快取必須在 arm64 Mac 上產生，這樣才會包含 `@lydell/node-pty-darwin-arm64`、`@esbuild/darwin-arm64`、
`@rollup/rollup-darwin-arm64` 等平台專屬的 optional 套件。

## 4. Build（受限環境的 arm64 Mac agent）

```bash
BRUNO_VERSION=4.4.0 \
BRUNO_ELECTRON_DIST="$PWD/vendor/electron/electron-v43.8.4-darwin-arm64.zip" \
scripts/build-mac-arm64-offline.sh
```

產出 `dist/bruno_4.4.0_arm64_mac.zip` 與 `.sha256`。

簽章：預設 ad-hoc（`-`），可在本機執行但 Gatekeeper 會要求使用者放行。若公司有內部簽章憑證，設
`BRUNO_MAC_IDENTITY="<identity>"`；不做 Apple notarization（需連 apple.com）。

## 5. 相對於上游的修改

- `electron-builder-config.js`：只剩 mac arm64 `dir` target；移除 x64 / Windows / Linux、Apple Developer ID 與 notarize、`npmRebuild`（不需下載 node headers）。
- 移除 `notarize.js`、`app-requirements.txt`、`installer.nsh` 與 `dist:win|linux|deb|rpm|snap` scripts。
- 移除匿名使用統計（`useTelemetry`，PostHog）與啟動時對 `appinfo.usebruno.com` 的通知抓取（`ipc/notifications.js`）。
- 新增 `scripts/build-mac-arm64-offline.sh`、`scripts/prepare-offline-bundle.sh`。
- 未修改 `package.json` 依賴與 `package-lock.json`，避免偏離已審核的版本集合。

Bruno 沒有 auto-updater（沒有 `electron-updater` / `autoUpdater`），所以沒有可移除的自動更新程式碼。

## 6. 執行期仍會對外的功能（使用者主動操作才會觸發）

AI 功能（OpenAI / Anthropic / GitHub Copilot）、OAuth2 的 `oauth.usebruno.com` callback、OpenAPI sync、使用者自己設定的請求。
在封閉網路中這些會失敗，但不影響核心的 API 請求功能。
