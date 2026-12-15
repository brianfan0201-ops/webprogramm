# MiniClass

使用 Node.js 22.9 以上版本，在專案根目錄執行指令。Windows PowerShell 若擋下 `npm.ps1`，可改用 `npm.cmd`。

## 第一次設定 MongoDB Atlas

1. 登入 [Atlas](https://cloud.mongodb.com/)，建立或選取 MiniClass 專案。在 Project Overview 按 Create，選 Free（M0）和鄰近的區域，建立 Cluster。可參考[建立免費 Cluster](https://www.mongodb.com/docs/atlas/tutorial/deploy-free-tier-cluster/)。
2. 建立 Database User，例如 `miniclass_app`，在 Specific Privileges 授予 `miniclass` 資料庫的 `readWrite` 權限。這組帳密只供後端連線，與 Atlas 網站帳號和 MiniClass 師生帳號各自獨立。
3. 在 IP Access List 選 Add My Current IP Address。更換網路後若連線失敗，請重新確認目前的對外 IP。
4. 在 Clusters 選 Connect → Drivers → Node.js，複製連線字串。依照 [Atlas 連線指引](https://www.mongodb.com/docs/atlas/driver-connection/)替換資料庫帳號與密碼，移除角括號。帳密內的特殊字元需使用 [URL 百分比編碼](https://www.mongodb.com/docs/manual/reference/connection-string-formats/)，例如 `@` 寫成 `%40`。
5. 在專案根目錄編輯 `.env`。如果檔案不存在，先複製 `.env.example` 命名為 `.env`。請保留 Atlas 給你的實際主機名稱和連線選項，以下僅為格式範例。

```dotenv
MONGODB_URI=mongodb+srv://miniclass_app:<密碼>@<Atlas主機名稱>/?retryWrites=true&w=majority
MONGODB_DB=miniclass
PORT=3000
```

不要分享或提交 `.env`，也不要用靜態伺服器公開整個專案根目錄。

## 匯入測試帳號與啟動

```powershell
npm.cmd ci
npm.cmd run db:check
npm.cmd run db:seed
npm.cmd start
```

- 上述指令適用於 Windows PowerShell，macOS 和 Linux 請將 `npm.cmd` 換成 `npm`。
- `npm ci` 在新下載專案時安裝相依套件。已安裝時可略過。
- 在 Windows 上，若 Node.js 只找到本機回送位址且 Atlas SRV 查詢被拒絕，後端會使用目前網卡的 IPv4 DNS 重試一次。此設定只在該 Node.js 程序中生效。
- `db:check` 測試連線和讀取權限。空資料庫也能通過。
- `db:seed` 建立索引並新增王老師 `teacher@example.com` 和陳同學 `student@example.com`。請保存終端機一次性顯示的隨機密碼。重跑會保留已存在的帳號和密碼。
- 之後只需執行 `npm start`，開啟 [MiniClass 登入頁](http://127.0.0.1:3000/login.html)。若修改過 PORT，請依終端機顯示的網址開啟。修改 `.env` 後請重啟伺服器。

## 資料範圍

Express 提供前端頁面與 `/api/auth/login`、`/api/auth/me`、`/api/auth/logout`。Live Server 和 Python 靜態伺服器無法處理登入。MongoDB 的 `users` 保存使用者及加鹽密碼雜湊，`sessions` 保存有效期為 8 小時的登入紀錄。同一瀏覽器的分頁共享登入狀態。

註冊尚未開放。課程仍使用 `frontend/data/courses.json` 和瀏覽器 localStorage，僅供示範。網址的主機或連接埠變更後會有獨立的課程資料，舊網址下的修改不會自動轉移。

## 自動測試

執行 `npm test` 會建立獨立的本機臨時 MongoDB，結束後自動關閉，不會存取 Atlas。第一次執行可能需要下載 MongoDB 執行檔。
