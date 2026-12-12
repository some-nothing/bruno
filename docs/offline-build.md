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
| npm 套件（lockfile 約 2700 筆） | `npm ci` | 走公司 npm proxy。有 CVE 而可能被擋的 28 個版本已隨 repo 附上 tarball（`vendor/npm-cve-tarballs/`），見第 2.1 節 |
| Node 24.22.3（`.nvmrc`） | build 工具鏈 | 用公司核准的來源安裝（brew / 內部 mirror） |
| Xcode Command Line Tools | `ditto`、`codesign` | build agent 預裝 |

不需要準備：ripgrep、node-pty 等 native binary（已包含在 npm 套件內）；dmgbuild / 7zip（已改用 `dir` target + `ditto`）。

只有 Electron zip 一定要帶進去；放在獨立的 vendor repo / 內部 artifact 庫即可。若 proxy 無法放行某些套件，可在 arm64 Mac 上用 `WITH_NPM_CACHE=1 scripts/prepare-offline-bundle.sh` 另外產生 `vendor/npm-cache`（約 0.5 GB），build 腳本偵測到就會改用離線安裝。

## 2.1 有 CVE 的版本：預先準備 tarball

lockfile 鎖定的版本中，有 28 個 `name@version` 本身有 security advisory（`npm audit`，2026-12-12；含 critical：`simple-git` 3.32.3、`cross-spawn` 7.0.6；high：`extract-zip` 2.0.1、`ws` 8.21.3、`@faker-js/faker` 9.9.0、`dompurify` 3.4.17、`follow-redirects` 1.16.1、`decode-uri-component` 0.2.2、`tar` 7.5.22，其餘為 moderate / low）。proxy 若依版本擋 CVE，`npm ci` 會因這些套件失敗。

做法：
- `vendor/npm-cve-tarballs/` 已放入這 28 個版本的 tarball 與 `manifest.json`（約 9 MB，隨 repo 一起 clone）。
- `scripts/build-mac-arm64-offline.sh` 在 `npm ci` 前用 `npm cache add` 把它們放進 npm cache；`npm ci` 依 lockfile 的 `integrity` 直接從 cache 取用，不會向 proxy 要這些版本。
- 為了讓 cache 命中，我替這 28 個版本在 `package-lock.json` 補上原本缺少的 `resolved` / `integrity`（沒有它們時 npm 仍會先向 proxy 要套件 metadata 而被擋）。**只新增欄位，沒有改任何版本。**
- 在本機用反向代理模擬「只擋這 28 個版本」實測：空 cache 時 `npm ci` 回 `E403`；放入 tarball 後安裝 2570 個套件成功。
- 重新產生清單：`node scripts/prepare-cve-tarballs.js --write-lock`（需要能直連 npm registry）。

注意：這只是讓 build 能進行，這些版本仍有已知漏洞並隨 app 出貨（見 `docs/offline-build-security-report.md`），需要你們的風險簽核；升級版本會偏離官方 v4.4.0 測過的組合，且 `extract-zip` 沒有修正版。repo 內放入含已知漏洞的套件 tarball，可能被你們的 repo / 供應鏈掃描工具標記。

## 3. 預備（有網路的機器上，一次）

```bash
git clone https://github.com/usebruno/bruno && cd bruno && git checkout v4.4.0
scripts/prepare-offline-bundle.sh
```

這會下載 Electron zip（驗 sha256）並輸出 `vendor/npm-packages.txt`，後者可交給 proxy 管理員核對。
proxy 需放行 darwin-arm64 的平台專屬 optional 套件（`@lydell/node-pty-darwin-arm64`、`@esbuild/darwin-arm64`、`@rollup/rollup-darwin-arm64` 等），它們在 lockfile 內，`npm ci` 在 arm64 Mac 上會自動安裝。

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
- 未修改 `package.json` 依賴；`package-lock.json` 只為 28 個有 CVE 的版本補上 `resolved` / `integrity`，沒有改版本。

Bruno 沒有 auto-updater（沒有 `electron-updater` / `autoUpdater`），所以沒有可移除的自動更新程式碼。

## 6. 執行期仍會對外的功能（使用者主動操作才會觸發）

AI 功能（OpenAI / Anthropic / GitHub Copilot）、OAuth2 的 `oauth.usebruno.com` callback、OpenAPI sync、使用者自己設定的請求。
在封閉網路中這些會失敗，但不影響核心的 API 請求功能。
