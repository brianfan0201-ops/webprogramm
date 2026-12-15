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
- `db:seed` 建立索引、兩個範例帳號與 5 門課程。王老師 `teacher@example.com` 開設全部課程，陳同學 `student@example.com` 已加入前 3 門。請保存終端機一次性顯示的隨機密碼。
- 已有上述帳號時可單獨執行 `npm.cmd run db:seed:courses`。兩個匯入指令只新增缺少的範例，保留既有密碼、課程修改與選課名單。手動重跑會補回已刪的範例課程，平常啟動伺服器不會自動匯入。
- 之後只需執行 `npm start`，開啟 [MiniClass 登入頁](http://127.0.0.1:3000/login.html)。若修改過 PORT，請依終端機顯示的網址開啟。修改 `.env` 後請重啟伺服器。

## 註冊

在登入頁選「前往註冊」，填入姓名、Email、密碼與確認密碼，再選擇身分。密碼長度為 8 至 128 個字元。註冊成功會回到登入表單並帶入 Email。

- 學生可直接註冊。教師須向管理員取得邀請碼，後端會驗證邀請碼再建立帳號。
- 管理員可在根目錄的 `.env` 設定 `TEACHER_INVITE_CODE`，修改後請重啟伺服器。此碼可重複使用，請只分享給授權教師。留空時僅開放學生註冊，不影響既有教師登入。請勿將實際邀請碼寫入 `.env.example`。
- 新帳號與測試帳號共用 `users`，Email 不分大小寫。自行註冊不需要先執行 `db:seed`。

## 資料範圍

Express 提供前端頁面與 `/api/auth/register`、`/api/auth/login`、`/api/auth/me`、`/api/auth/logout`。Live Server 和 Python 靜態伺服器無法處理註冊與登入。MongoDB 的 `users` 保存使用者及加鹽密碼雜湊，`sessions` 保存有效期為 1 小時的登入紀錄。同一瀏覽器的分頁共享登入狀態。

## 課程管理

課程存放在 MongoDB 的 `courses`。首次啟動時會自動建立集合和索引。範例檔位於 `backend/data/courses.json`，僅供匯入。舊版瀏覽器 localStorage 中的變動會保留在原處，不會自動同步至資料庫。

與其他組員整合時，`courseId` 使用課程的字串 `id`，`teacherId` 及 `studentIds` 對應 `users.id`。課號 `number` 可用來搜尋。加入代碼 `code` 是獨立的 6 碼英數字串，只有授課教師取得。使用者的姓名與 Email 由後端依帳號查詢。

| 方法 | 路徑 | 說明 |
| --- | --- | --- |
| GET | `/api/courses` | 取得本人課程 `courses` 及時段 `periods`，學生另取得課程目錄 `catalog` 和個人分發紀錄 `results` |
| POST | `/api/courses` | 教師於開課期間送出 `name`、`description`、`capacity` 建立課程 |
| POST | `/api/courses/join` | 學生送出 `courseId` 或 `code` 和當期 `roundId` 登記，成功回傳 `status: "pending"` |
| GET | `/api/courses/:id` | 授課教師與修課學生可取得 `course` |
| PATCH | `/api/courses/:id` | 授課教師更新 `name` 或 `description`，開課期間且無待分發登記才可調整 `capacity` |
| DELETE | `/api/courses/:id` | 授課教師刪除課程及其選課名單 |
| GET | `/api/courses/:id/members` | 授課教師取得 `members`，每人包含 `id`、`name`、`email` |

所有課程 API 共用登入 Cookie。未登入回傳 401，身分或時段不符回傳 403，課程不存在或不屬於本人回傳 404，重複選課、額滿或梯次已變更回傳 409。課程含 `memberCount`、`pendingCount` 和 `capacity`。有待分發登記時不可刪除課程。

## 主控端管理開課與選課（GMT+8）

在專案根目錄的另一個終端機執行。兩個時段預設獨立關閉，設定存入 MongoDB 的 `periods`，連到相同資料庫的所有伺服器共用。請限制主控端及資料庫連線憑證的使用者。以下每行為獨立指令。

| 操作 | PowerShell 指令 |
| --- | --- |
| 檢查目前兩個時段 | `npm.cmd run period -- status` |
| 立即允許教師建立課程、調整名額 | `npm.cmd run period -- create open` |
| 停止開課 | `npm.cmd run period -- create close` |
| 立即允許學生登記 | `npm.cmd run period -- select open` |
| 截止並立即分發 | `npm.cmd run period -- select close` |

指定起訖時間時請替換成實際日期，每個日期和時間一起加引號。下例開課一次，另將選課設定為每 7 天重複。最後的天數省略時只執行一次。

```powershell
npm.cmd run period -- create schedule "2027-01-04 09:00" "2027-01-05 17:00"
npm.cmd run period -- select schedule "2027-01-06 09:00" "2027-01-07 17:00" 7
```

- 起點包含在時段內，截止當下停止受理。手動 `open` 和 `close` 會取代該類別的排程，包含往後的週期。手動開放持續到手動關閉。若仍在進行中，先關閉再改排未來時段，避免遺失登記。
- 伺服器每 10 秒檢查到期時段，啟動及查詢時也會補結算。若所有伺服器都關機，會等到下一次啟動或執行時段指令才公布結果。開課、選課及結算需要支援交易的 MongoDB，例如本專案使用的 Atlas 或本機 replica set。
- 新課程上限為 1 至 10000 人。既有課程未設定上限時預設為 30，若原修課人數更多則以該人數為上限。每次分發只使用剩餘名額，保留既有學生。沒有剩餘名額的課程停止登記。
- 學生由「選課中心」搜尋課名或課號，也可輸入代碼登記。截止前登記保存在 `courses.pendingIds`。人數小於或等於剩餘名額時全員中選，超過時以等機率不重複抽出中選者。結果保存在 `enrollmentResults`，只有中選者加入 `courses.studentIds`。已結算的結果不會被重新抽籤。
- 學生首頁每 15 秒更新，亦可按「更新結果」。測試時可用不同瀏覽器分別登入教師與學生，開設上限為 1 的課程，讓兩名學生登記，執行 `select close` 後核對兩人的結果與教師名單。

## 自動測試

執行 `npm test` 會建立獨立的本機臨時 MongoDB，結束後自動關閉，不會存取 Atlas。第一次執行可能需要下載 MongoDB 執行檔。
