# 離線 build 安全掃描報告（v4.4.0 + 離線修改）

掃描日期：2026-12-12，Linux x64 容器。基底：tag `v4.4.0`（`8a7a91481`）+ `docs/offline-build.md` 所述修改。

## 工具與範圍

| 工具 | 版本 / 規則 | 範圍 |
|---|---|---|
| semgrep OSS | 1.189.0；規則取自 `semgrep/semgrep-rules` `8eb1ac1`（javascript、typescript、generic/secrets、generic/ci、bash、yaml、json、html、problem-based-packs），離線載入 | 專案原始碼（2803 檔，套用 semgrep 預設 ignore，例如 `test/`、`dist/`） |
| semgrep OSS | 同上；javascript、typescript | `bruno-electron` production 依賴閉包（603 個頂層套件、15493 檔；排除 `.min.js`/ESM/UMD/測試/文件） |
| flawfinder | 2.0.20 | `node_modules` 與 `packages` 內所有 C/C++ 檔（245 檔）；專案自身沒有 C/C++ |
| npm audit | npm 10.9.9，registry advisory DB | `package-lock.json` |

semgrep.dev 在受限網路不可達，所以規則必須預先放進離線環境（`semgrep --config <本機目錄>`）。
secrets 規則屬於需登入的 Pro 規則，OSS 掃描只回報位置，不顯示該行內容。
未掃描：只在 build 時使用的 devDependencies、前端 bundle 內只存在於 `bruno-app` 的依賴（只做了 audit）。

## 結果摘要

**沒有發現需要因此阻擋 build 的專案原始碼問題；有需要處理的依賴 CVE（見下）。**

### semgrep：專案原始碼（severity ERROR：61 筆）

- 17 筆在測試 / fixture：`packages/bruno-tests` 的 OAuth1 測試用 RSA private key（`TEST_RSA_PRIVATE_KEY`）、spec 內的測試用 secret。
- 16 筆 `insecure-innerhtml` / `insecure-document-method`（7 個檔案）：逐一檢視，全部是靜態 SVG 常數，或經 `DOMPurify.sanitize` 後才寫入（`EditorRawHtmlBlock`）。判定為誤報；但 DOMPurify 本身有已知 advisory（見下），所以升級 DOMPurify 有實際意義。
- 7 筆 `detect-child-process` / `spawn-shell-true`：僅在 `scripts/`（dev、build 輔助腳本）與 `plugins/remote-images`；不進 app。
- 8 筆 `detect-insecure-websocket`：`bruno-requests/src/ws/ws-url.js` 對 localhost 預設 `ws://`，其餘預設 `wss://`，屬 client 預期行為。
- 2 筆 `calling-set-state-on-current-state`：React 程式品質問題，非安全問題。
- 22 筆掃描錯誤（解析失敗 / 規則比對內部錯誤），影響範圍是個別檔案，未影響其他檔案掃描。
- WARNING 級（約 1400 筆）絕大多數是 `detect-non-literal-fs-filename`、`path-join-resolve-traversal`：本機檔案型 client 的預期模式，未逐筆審查。

### semgrep：production 依賴（ERROR：63 筆）

全部是函式庫的正常用法，未見可疑程式碼：`cross-spawn` / `execa` / `node-gyp-build`（child_process）、`ws` / `https-proxy-agent`（ws:// 判斷）、`@smithy/core`（屬性存取）、`moment` / `zod` 等（`useless-ternary`，非安全問題）、`conf`（`createDecipher`）與 `dotenv`（`aes-gcm` 解密，vault 功能）。

### flawfinder

200 筆，最高 level 4，**沒有 level 5**。level 4 共 32 筆：

- `snprintf` / `vsnprintf` / `fprintf` 的 format string 疑慮（CWE-134）：`tree-sitter`、`tree-sitter-json`、`tree-sitter-yaml`、`apidom-parser-adapter-yaml-1-2`、`canvas`——格式字串由函式庫內部傳入，多為誤報。
- `popen`：`@parcel/watcher`（2）。
- `access`（TOCTOU）：`native-reg`（4，只在 Windows 使用）。

這些 native 套件在離線 build 中不會被編譯（`--ignore-scripts`；`npmRebuild: false`），也不在 mac arm64 app 的執行路徑上。

### npm audit（全部 90：critical 3、high 13、moderate 63、low 11）

下表為 `bruno-app` / `bruno-electron` 的 production 依賴閉包中的 critical / high，並標註各自是否隨 app 出貨（以 `npm ls --omit=dev` 閉包與 `npm explain` 判定）：

| 嚴重度 | 套件（lock 版本） | 問題 | 是否進 mac app |
|---|---|---|---|
| critical | `simple-git` 3.32.3 | RCE（GHSA-hffm-xvc3-vprc 等），修正版 3.36.0 | 是（main process，Git 功能） |
| critical | `cross-spawn` 7.0.6 | Windows 批次檔 command injection | 是，但只影響 Windows |
| high | `extract-zip` 2.0.1 | symlink path traversal，無修正版 | 是（main process） |
| high | `ws` 8.21.3 | pong 記憶體耗盡 DoS，修正版 8.23.2 | 是（main process） |
| high | `@faker-js/faker` 9.9.0 | `helpers.fake` 任意程式碼執行，修正版 10.6.0 | 是（經 `@usebruno/requests` / `@usebruno/common`） |
| high | `follow-redirects` 1.16.1 | sensitive header 處理 | 是（axios 相依） |
| high | `dompurify` 3.4.17 | SAFE_FOR_TEMPLATES bypass，修正版 3.5.1 | 是（renderer bundle，富文字編輯器） |
| high | `decode-uri-component` 0.2.2、`query-string` 7.1.3 | DoS | 是（renderer bundle，`bruno-app` 直接依賴 `query-string`） |
| high | `tar` 7.5.22 | symlink containment bypass | 否：僅在 build 工具鏈（electron-builder）與 optional 的 `canvas`（pdfjs-dist） |
| high | `@mapbox/node-pre-gyp` 1.0.11 | 見 audit 輸出 | 否：僅 optional 的 `canvas` |

審核提示：`@usebruno/cli` <3.2.0 的 critical 是針對 npm 已發佈套件的 advisory，本專案是 workspace 原始碼（`packages/bruno-cli`），不是從 registry 安裝，且不在 Electron app 內，屬誤判。

## Lockfile 完整性

`package-lock.json` 共 2700 筆 registry 套件，其中 **1580 筆沒有 `integrity` 欄位**（多數也沒有 `resolved`）。
npm 對這些項目無法驗證下載內容的雜湊，只能信任 registry / proxy。受限環境建議：以內部 registry 為唯一來源、以 `vendor/npm-packages.txt` 做版本核對，或在受控環境重新產生含 integrity 的 lockfile。

## 本報告未變更依賴

沒有修改 `package.json` 依賴，也沒有改任何鎖定的版本；`package-lock.json` 只為有 advisory 的 28 個版本補上 `resolved` / `integrity`（見 `docs/offline-build.md` 2.1）。是否升級上表的套件（以及升級後重新審核），需要你們的 CVE 流程決定。
