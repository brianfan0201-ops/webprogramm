# MiniClass 雲端測試部署清單

目標是讓一位教師和兩位學生用不同裝置，在同一個 HTTPS 網址走完開課、選課、繳交和批改。以下清單記錄部署進度。預設使用 GitHub 的 `main`、一個 Render Web Service 和獨立的 Atlas 測試資料庫。建立 Web Service 後網址可從網際網路存取，只使用模擬身分及測試檔案。

## 1. 先讓程式支援雲端

- [x] [backend/server.js](backend/server.js#L8-L27) 讀取 `HOST` 與 `PORT`。本機預設 `127.0.0.1:3000`，雲端由平台指定監聽位址與連接埠。設定範例見 [.env.example](.env.example)。
- [x] [backend/app.js](backend/app.js#L50-L72) 預設忽略轉送標頭。`TRUST_PROXY=1` 只採信最近一跳。使用代理、非本機監聽或正式模式時，無法確認 HTTPS 的 API 會回傳 403，靜態登入頁仍能提供健康檢查。
- [x] 本機執行 `npm.cmd test`，38 項通過。另以暫存 MongoDB 試跑本機及模擬代理兩種啟動模式。尚未在 Render 驗收。
- [ ] 確認應用程式只能經由可信代理存取，入口會覆寫 `X-Forwarded-Proto` 並正確處理 `X-Forwarded-For`。本次假設最右側 IP 為用戶端，若實際路徑不同，依 [Express 代理設定](https://expressjs.com/en/guide/behind-proxies/) 調整後再開放測試。
- [ ] 檢查 `git status --short` 及待提交差異，確認 `.env` 和 `.env.staging` 都沒有納入版本控制。將通過測試的修改提交並推送至功能分支，向 `main` 提交 Pull Request。
- [ ] PR 通過審查並合併後，核對 GitHub 上 `main` 的 commit ID，再從該版本部署。若要先測試尚未合併的修改，需在 Render 明確選擇該 PR 的來源分支。

## 2. 建立 Atlas 測試環境

- [x] 沿用原叢集建立 `miniclass_staging`，已用新連線確認[測試帳號](https://www.mongodb.com/docs/atlas/security-add-mongodb-users/)只有 `readWrite@miniclass_staging`。新增指定權限時也要移除 `readWriteAnyDatabase`，避免兩種權限同時生效。
- [ ] 在 Atlas 的 [IP Access List](https://www.mongodb.com/docs/atlas/security/ip-access-list/) 加入管理電腦目前的對外 IP。Render 的來源範圍在第 4 步補齊。不要為了測試開放 `0.0.0.0/0`。
- [x] 從 [Connect → Drivers](https://www.mongodb.com/docs/atlas/driver-connection/) 取得 Node.js URI，替換帳密並對特殊字元進行百分比編碼。將本機管理用設定存到專案根目錄的 `.env.staging`，保留原本的 `.env`。下方第一行是占位文字，請在本機編輯器內填寫。避免將 URI 放到指令歷史、聊天或 Git。

```dotenv
MONGODB_URI=<Atlas 測試資料庫連線字串>
MONGODB_DB=miniclass_staging
HOST=127.0.0.1
PORT=3001
TRUST_PROXY=0
```

- [x] 已確認測試庫可讀，後續可用下列 PowerShell 指令重新核對目標。已存在的系統環境變數會優先於 [Node 的環境檔](https://nodejs.org/api/cli.html#--env-filefile)，因此若偵測到覆寫就先停止，換到已排除衝突的終端機再操作。後續管理指令也使用同一個終端機。

```powershell
if ($env:MONGODB_URI -or $env:MONGODB_DB) { throw '請先確認目前終端機的 MongoDB 環境變數來源。' }
node --env-file=.env.staging backend/check-db.js
```

必須看到 `miniclass_staging.users` 才繼續。這一步只驗證連線和讀取，空資料庫可以通過。伺服器啟動會建立索引。若看到其他資料庫名稱，先停止所有寫入並檢查設定。

- [x] 已初始化 11 個集合、必要索引及兩筆預設時段。未匯入範例資料。
- [x] 限權後已用 `node --env-file=.env.staging backend/server.js` 試跑。`http://127.0.0.1:3001/login.html` 回傳 200，未登入存取 `/api/auth/me` 回傳 401。測試程序已停止。再次試跑時，結束後按 Ctrl+C，避免本機與雲端同時執行測試庫的時段排程。

## 3. 建立 Render 服務

進入 [Render Dashboard](https://dashboard.render.com/) → **New → Web Service**，連接 GitHub 並選擇此專案。前端由 Express 直接提供，整個專案共用一個服務。

| 設定 | 第一次部署建議值 |
|---|---|
| Name | `miniclass-staging`，如有重名可加後綴 |
| Branch | `main`，或改為已推送部署修改的分支 |
| Region | 優先選靠近 Atlas 叢集的區域 |
| Language / Runtime | Node |
| Root Directory | 留空，使用含 `package.json` 的根目錄 |
| Build Command | `npm ci --omit=dev` |
| Start Command | `npm start` |
| Instance Type | Free，供小規模試跑 |
| Auto-Deploy | 首次建議選 Off，驗證後再決定是否跟隨推送 |
| Health Check Path | `/login.html`，只驗證 HTTP 可回應，資料庫另做登入驗收 |

在 [Environment](https://render.com/docs/configure-environment-variables) 分別設定以下值。

| 變數 | 值 |
|---|---|
| `NODE_VERSION` | `24.x`，與本機同一主版本 |
| `NODE_ENV` | `production`，控制 Node 執行模式。測試資料庫仍由下方變數指定 |
| `HOST` | `0.0.0.0` |
| `TRUST_PROXY` | `1`，適用可信單跳代理。預設 `0` 會忽略代理標頭，雲端 API 將拒絕無法確認 HTTPS 的連線 |
| `MONGODB_URI` | 測試服務專用的 Atlas URI，僅填入平台環境設定 |
| `MONGODB_DB` | `miniclass_staging`，不可省略。[資料庫程式](backend/database.js#L49-L53) 未指定時會使用 `miniclass` |

由平台提供 `PORT`。不需上傳整份本機設定檔。建置與啟動指令都不要包含 `db:seed`，避免在部署日誌中留下初始密碼。

設定依據見 [Web Service 與監聽位址](https://render.com/docs/web-services)、[Node 版本](https://render.com/docs/node-version)、[健康檢查](https://render.com/docs/health-checks)及[手動部署](https://render.com/docs/deploys)。

## 4. 接通 Render 與 Atlas

1. 建立服務後，在 Render 服務頁開啟 **Connect → Outbound**，複製全部 [Outbound IP ranges](https://render.com/docs/outbound-ip-addresses)。這些區域範圍由多個服務共用，資料庫帳密仍須獨立保護。
2. 將各段 CIDR 分別加入 Atlas 專案的 IP Access List，等狀態生效。這裡要填 Render 對外連線來源，與 Node 監聽的 `0.0.0.0` 用途不同。
3. 查看 Render 的部署日誌。[啟動程式](backend/server.js#L22-L27) 會先連資料庫、建立索引並處理時段，然後才開始監聽。若首次啟動時白名單還沒生效，待生效後選 **Manual Deploy → Deploy latest commit**，確認分支仍是預期版本。
4. 服務顯示 Live 後，用平台顯示的 HTTPS 網址開啟 `/login.html`，記下網址和實際部署的 commit ID。

## 5. 準備測試帳號與管理操作

[Render Free](https://render.com/docs/free) 沒有互動式 Shell。可在本機透過第 2 步的測試專用設定檔執行管理指令。[ADMIN.md](ADMIN.md) 裡的 npm 指令預設載入 `.env`，所以在這裡直接指定 `.env.staging`。

- [ ] 從雲端頁面註冊一位測試教師與兩位測試學生。先確認待審時不能登入，再逐一預覽與核准。每次都核對測試者身分。

```powershell
node --env-file=.env.staging backend/check-db.js
node --env-file=.env.staging backend/user-cli.js pending
$testUserId = Read-Host '輸入要審核的測試帳號 ID'
node --env-file=.env.staging backend/user-cli.js approve $testUserId
```

確認預覽無誤後，單獨執行核准。

```powershell
node --env-file=.env.staging backend/user-cli.js approve $testUserId --confirm
```

- [ ] 需要既有範例資料時，才在確認資料庫名稱後，於私人終端機執行 `node --env-file=.env.staging backend/seed.js`。新建帳號的隨機密碼只顯示一次。
- [ ] 用 `node --env-file=.env.staging backend/period-cli.js status` 查看時段。同一指令末尾以 `create open` 開放教師開課，建課後以 `select open` 開放學生登記。兩位學生都完成登記後才執行 `select close`，此操作會立即結算分發。

## 6. 驗收與回復

| 驗收 | 通過條件 |
|---|---|
| HTTPS 與登入 | 手機與電腦可登入。開發者工具顯示登入 Cookie 有 `Secure`、`HttpOnly`、`SameSite=Strict`，API 回應帶 `Cache-Control: no-store`。勿分享 Cookie 值。 |
| 師生流程 | 教師建立兩個名額的課程，兩位學生分別登記，截止後都能進入。兩人各交一份小型測試檔，教師給不同分數，學生各自只看到本人的結果。 |
| 同時操作 | 兩台裝置在同一 Wi-Fi 和不同網路各試一次，查看有無異常 429、啟動失敗或記憶體用量過高。 |
| 重新部署 | 再部署相同版本後，測試帳號、課程、附件與分數仍保留。核對原本資料庫未混入測試資料。 |
| 休眠與時段 | 免費服務閒置 15 分鐘可能休眠，喚醒約需一分鐘。確認跨過截止時間後可由 [getPeriods](backend/periods.js#L114-L125) 補結算。需要準點結算時另選持續運行的方案。 |

若部署失敗，先看最早出現的錯誤。資料庫連線失敗先查 Atlas 來源範圍、帳密及目標庫權限。連線成功後仍找不到監聽埠，再查 `HOST`、`PORT` 和實際部署版本。若登入頁正常但 API 回傳「請透過 HTTPS 連線」，核對 `TRUST_PROXY` 和入口代理傳來的協定。若新版異常且已有成功版本，可在 Deploys 使用 [Rollback](https://render.com/docs/rollbacks)。回復程式版本不會撤銷 Atlas 已寫入的資料。若發現接錯資料庫，立即暫停服務並確認影響範圍。
