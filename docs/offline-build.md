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
| npm 套件（lockfile 約 2700 筆） | `npm ci` | 走公司 npm proxy。有 CVE 的版本已升級；無法升級的 12 個版本隨 repo 附上 tarball（`vendor/npm-cve-tarballs/`），見第 2.1 節 |
| Node 24.22.3（`.nvmrc`） | build 工具鏈 | 用公司核准的來源安裝（brew / 內部 mirror） |
| Xcode Command Line Tools | `ditto`、`codesign` | build agent 預裝 |

不需要準備：ripgrep、node-pty 等 native binary（已包含在 npm 套件內）；dmgbuild / 7zip（已改用 `dir` target + `ditto`）。

只有 Electron zip 一定要帶進去；放在獨立的 vendor repo / 內部 artifact 庫即可。若 proxy 無法放行某些套件，可在 arm64 Mac 上用 `WITH_NPM_CACHE=1 scripts/prepare-offline-bundle.sh` 另外產生 `vendor/npm-cache`（約 0.5 GB），build 腳本偵測到就會改用離線安裝。

## 2.1 有 CVE 的版本：先升級，剩下的預先準備 tarball

**已升級（`package-lock.json` 重新解析，`npm audit` critical / high 從 3 / 13 降到 0 / 1）：**

| 套件 | 舊 → 新 | 說明 |
|---|---|---|
| `simple-git`（critical，RCE） | 3.32.3 → 4.3.0 | 3.x 沒有修正版（兩個 high 都是 `<=3.36.0`），升 4.x；仍提供 CJS，`git.spec` 通過 |
| `extract-zip`（high，無修正版） | 移除 | 改用既有的 `adm-zip`（`packages/bruno-electron/src/utils/zip.js`，附測試），拒絕跳出目標目錄的 entry |
| `ws`（high） | 8.21.3 → 8.23.2 | `bruno-requests`、`bruno-tests` |
| `dompurify`（high） | 3.4.17 → 3.5.1 | `bruno-app` |
| `query-string` + `decode-uri-component`（high） | 移除 | 修正版 `query-string@10` 為純 ESM，Jest/Babel 無法載入；改用 `URLSearchParams` 的小型 helper（`bruno-app/src/utils/common/query-string.js`，附測試） |
| `tar`（high） | 7.5.22 → 8.1.7 | `overrides`；僅 build 工具鏈使用 |
| `fast-xml-parser`（moderate） | 5.11.0 → 5.12.1 | `overrides` |
| `cross-spawn`（critical）、`follow-redirects`（high）、`moment`、`protobufjs`、`terser`、`@tiptap/core` | → 7.1.2、1.16.3、2.31.0、7.6.6、5.51.4、2.27.3 | `npm audit fix`（semver 範圍內） |
| 根目錄 `@faker-js/faker`（high） | 移除 | 沒有任何程式使用 |
| `bruno-common` / `bruno-requests` / `bruno-electron` 的 `@faker-js/faker` 9.9.0（high，GHSA-qxc2-j82w-r537） | 改用 repo 內的修補版 `@usebruno/faker-patched@9.9.0-bruno.1` | 見下方「faker 修補版」 |

升級後驗證：全部 shared package + renderer 建置通過；`bruno-common`（749）、`bruno-requests`（544）、`bruno-app`（3455）測試全過；`bruno-electron` 與 `bruno-js` 各只剩 1–2 個與升級無關、受執行環境影響的測試失敗（連外網路 / root 權限）。

**faker 修補版（`vendor/faker-patched/`）：**

- 漏洞：`@faker-js/faker <= 10.4.0` 的 `helpers.fake()` 以 `{{a.b.c(args)}}` 逐層取屬性，沒有擋原型鏈（`constructor`、`__proto__` 等），GHSA-qxc2-j82w-r537。修正版 10.x 是純 ESM，專案是 CJS（Jest 無法載入，`mock-example-generator.js` 的 `try { require } catch` 會靜默失效），不能直接升級。
- 作法：由原版 9.9.0 tarball（`vendor/faker-patched/source/`）以 `scripts/build-patched-faker.js` 產生修補版：屬性走訪函式拒絕 `Object.prototype` 上的名稱與 `prototype`（cjs / esm 兩份 bundle 都改）。faker 內建 pattern 只用 module / method 名稱，輸出不變：267 個公開方法在相同 seed 下逐一比對，修補前後結果相同；`$random*` 動態變數、mock server 範例、gRPC 範例訊息功能不變。
- **版本識別**：套件改名為 `@usebruno/faker-patched`、版本 `9.9.0-bruno.1`，**沒有**偽裝成官方 `@faker-js/faker` 的修正版（偽裝成 10.x 會讓日後稽核者誤以為內容是官方修正版）。`package.json` 以 `"@faker-js/faker": "file:../../vendor/faker-patched/….tgz"` 的別名引用，程式內的 `import '@faker-js/faker'` 不用改；因 tarball 內建的名稱不同，`npm audit` 與依賴掃描看到的是 `@usebruno/faker-patched`，不會比對到該 advisory。
- 風險：這是我們自己維護的 fork。若你們的資安流程要求「版本號 ≥ 官方修正版」才放行，需要把它登記為例外（vendored patch），不應改成假的版本號。之後要升級請看 `AGENTS.md`。
- 測試：`packages/bruno-common/src/utils/faker-patch.spec.ts`（原型鏈表達式必須被拒絕）。我沒有在 9.9.0 上實際重現出任意程式碼執行（公開的 `constructor.constructor` 路徑在 9.9.0 因為函式會被先呼叫而走不通），修補是依 advisory 的描述封住原型鏈走訪，**不是**已驗證的 exploit 修復。

**仍有 advisory、無法升級的版本（`vendor/npm-cve-tarballs/`，12 個 tarball，約 1 MB）：**

- moderate / low：`glob`（5 個版本）、`minimatch`（2）、`css-what`、`i18next` 24（修正需跨大版本）、`uuid` 10（修正版為純 ESM）、`elliptic`、`@ai-sdk/provider-utils`。其中 glob / minimatch / css-what / elliptic 屬 build 工具鏈或 dev 依賴。
- `@usebruno/cli` 的 critical 是 audit 把 workspace 原始碼（`packages/bruno-cli`）誤判成已發佈套件，不需處理。

proxy 若依版本擋 CVE，這 12 個版本會被擋。做法：`scripts/build-mac-arm64-offline.sh` 在 `npm ci` 前用 `npm cache add` 把 tarball 放進 npm cache；lockfile 已為這些條目補上 `resolved` / `integrity`（沒有它們時 npm 仍會先向 proxy 要 metadata 而被擋），`npm ci` 因而直接從 cache 取用。已用本機反向代理模擬「只擋這批版本」實測：空 cache 時 `E403`，放入 tarball 後安裝 2554 個套件成功。

重新產生：`node scripts/prepare-cve-tarballs.js --write-lock`（需要能直連 npm registry）。repo 內含已知漏洞的套件 tarball，可能被你們的供應鏈掃描工具標記。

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
- 升級有 CVE 的依賴（見 2.1）：`package.json` 版本與 `overrides`、`package-lock.json` 隨之更新；新增 `utils/zip.js`、`utils/common/query-string.js` 取代 `extract-zip`、`query-string`。

Bruno 沒有 auto-updater（沒有 `electron-updater` / `autoUpdater`），所以沒有可移除的自動更新程式碼。

## 6. 執行期仍會對外的功能（使用者主動操作才會觸發）

AI 功能（OpenAI / Anthropic / GitHub Copilot）、OAuth2 的 `oauth.usebruno.com` callback、OpenAPI sync、使用者自己設定的請求。
在封閉網路中這些會失敗，但不影響核心的 API 請求功能。
