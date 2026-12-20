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
- 初次下載或更新 `package-lock.json` 後執行一次 `npm.cmd ci`。本次新增 Helmet，更新舊版時請先停止舊程序，安裝相依套件後再執行 `npm.cmd start`，不需重新匯入範例。
- 在 Windows 上，若 Node.js 只找到本機回送位址且 Atlas SRV 查詢被拒絕，後端會使用目前網卡的 IPv4 DNS 重試一次。此設定只在該 Node.js 程序中生效。
- `db:check` 測試連線和讀取權限。空資料庫也能通過。
- `db:seed` 建立索引、兩個範例帳號與 5 門課程。王老師 `teacher@example.com` 開設全部課程，陳同學 `student@example.com` 已加入前 3 門。請保存終端機一次性顯示的隨機密碼。
- 已有上述帳號時可單獨執行 `npm.cmd run db:seed:courses`。兩個匯入指令只新增缺少的範例，保留既有密碼、課程修改與選課名單。手動重跑會補回已刪的範例課程，平常啟動伺服器不會自動匯入。
- 之後只需執行 `npm start`，開啟 [MiniClass 登入頁](http://127.0.0.1:3000/login.html)。若修改過 PORT，請依終端機顯示的網址開啟。修改 `.env` 後請重啟伺服器。

## 註冊

在登入頁選「前往註冊」，填入姓名、Email、密碼與確認密碼，再選擇身分。密碼長度為 8 至 128 個字元。註冊成功會回到登入表單並帶入 Email。

- 學生填學號（`studentNumber`），教師填教職員編號（`staffNumber`）。兩者皆須核對確認視窗中的姓名、編號與 Email，送出後等待主控人工核准。編號限 1 至 32 碼英數字，可含連字號，首碼須為英數字。會保留前導零並轉為大寫。
- 師生共用 `users`。Email 不分大小寫且全站唯一。學號與教職員編號各自唯一，待審期間也會占用編號與 Email。註冊成功回傳 HTTP 201 與 `reviewStatus: "pending"`，不發登入憑證。待審時以正確密碼登入回傳 403，重複申請回傳 409。
- 新版不再讀取 `TEACHER_INVITE_CODE`，舊的環境變數可移除。既有正式帳號與範例帳號不需補審或補填編號。自行註冊不需要先執行 `db:seed`。

## 主控端人工審核師生

1. 在專案根目錄執行 `npm.cmd run user -- pending`，依時間列出待審者、身分、編號與期限（GMT+8）。請向本人確認申請，並依學生證、教職員證或可信名冊核對身分、姓名、編號及 Email。系統不會寄信或驗證信箱所有權。
2. 從清單的 `id` 欄複製完整的使用者 ID，取代下表的 `user-xxxx`。預覽操作後，依核對結果擇一確認。

| 操作 | PowerShell 指令 |
| --- | --- |
| 預覽核准 | `npm.cmd run user -- approve user-xxxx` |
| 確認核准 | `npm.cmd run user -- approve user-xxxx --confirm` |
| 預覽退回 | `npm.cmd run user -- reject user-xxxx` |
| 確認退回 | `npm.cmd run user -- reject user-xxxx --confirm` |

3. 人工告知申請人結果。核准後師生可用原密碼登入，在「個人帳號」查看本人的編號。退回會移除該筆待審申請並釋出編號和 Email，讓本人重新申請。重送會取得新的 ID。正式帳號無法透過退回指令移除。

審核結果可用原 ID 執行 `npm.cmd run user -- history user-xxxx` 查詢。待審帳號僅可核准或退回，不能以 `enable` 或重設密碼跳過審核。網站沒有提供審核 API。

### 逾期申請

申請送出後 **7 天**內須完成核准。到期後立即禁止核准。新申請有 `reviewExpiresAt`，MongoDB 的 TTL 索引只清除過期的待審申請。背景清理可能稍有延遲，清除後才能重用原 Email 和編號。核准會移除期限，已核准或後續停用的正式帳號不會因此被清除。

舊版待審申請依 `createdAt` 加 7 天計算，欠缺期限欄位時須使用以下指令清理。第一行預覽，第二行重新查詢並清除執行當下所有符合條件的過期申請。手動清理會留下 `accountActions` 紀錄，MongoDB 自動清除不會留下主控操作紀錄。

```powershell
npm.cmd run user -- cleanup-expired
npm.cmd run user -- cleanup-expired --confirm
```

## 主控端帳號管理

在專案根目錄開另一個 PowerShell 視窗，使用與網站相同的 `.env` 和 MongoDB。只有持有資料庫權限的主控端能執行管理指令。網站的教師與學生均無此權限。以下使用範例 ID `user002`，執行時請替換為查詢到的完整使用者 ID。

| 操作 | PowerShell 指令 |
| --- | --- |
| 列出使用者及狀態 | `npm.cmd run user -- list` |
| 搜尋學號、教職員編號、姓名、Email 或 ID，支援部分關鍵字 | `npm.cmd run user -- search "陳同學"` |
| 查詢管理操作紀錄（GMT+8） | `npm.cmd run user -- history user002` |
| 預覽停用帳號 | `npm.cmd run user -- disable user002` |
| 預覽恢復帳號 | `npm.cmd run user -- enable user002` |
| 預覽強制登出所有裝置 | `npm.cmd run user -- logout user002` |
| 預覽重設密碼 | `npm.cmd run user -- reset-password user002` |

**變更前請核對 ID、姓名和 Email。** 在預覽指令末尾加入 `--confirm` 才會真正執行。例如 `npm.cmd run user -- logout user002 --confirm` 會撤銷該帳號的所有登入憑證。主控異動與紀錄使用同一筆 MongoDB 交易，`accountActions` 記錄目標 ID、動作、執行指令的作業系統使用者名稱及時間。啟動伺服器會自動建立索引。

停用會撤銷登入憑證並阻擋登入。停用學生時會在同一筆交易內取消該學生的全部待分發登記，保留正式修課名單及過往紀錄。恢復後需重新登入，原登記不會復原，仍在選課時間內可自行重新登記。強制登出仍允許使用原密碼重新登入。停用期間請先恢復帳號再重設密碼。

## 忘記密碼

1. 使用者在登入頁展開「忘記密碼？」並聯絡管理員。此流程由主控人工核實身分，不會自動寄送 Email。
2. 管理員確認本人身分和帳號後，先預覽 `npm.cmd run user -- reset-password user002`。核對無誤後執行 `npm.cmd run user -- reset-password user002 --confirm`。原密碼與全部舊憑證會失效。
3. 主控終端機只輸出一次臨時密碼，請私下交付本人，避免分享終端機畫面或保留明碼。資料庫只保存密碼雜湊。
4. 使用者以原本的 Email 和臨時密碼登入，在核發後 **30 分鐘內**輸入兩次新密碼並確認。臨時密碼限登入一次，受限憑證只能完成改密碼或登出，無法存取課程、改名或續期。相同瀏覽器在有效期內重新整理可繼續設定。
5. 設定成功會自動登入並換發一小時憑證。若臨時密碼逾期、遺失、已登出或中途更換瀏覽器，請由主控再次核發。

## 登入與請求限制

| 範圍 | 預設值 | 達到限制後的行為 |
| --- | --- | --- |
| 同一 Email，忽略大小寫和前後空白 | 連續 5 次密碼驗證失敗 | 第 5 次起暫停登入 15 分鐘，期間重試不延長鎖定 |
| 每個 IP 的所有 `/api` 請求 | 每分鐘 180 次 | 第 181 次起暫停受理，靜態頁面不計入 |
| 每個 IP 的登入請求 | 每分鐘 20 次 | 第 21 次起暫停受理 |
| 每個 IP 的註冊請求 | 每 10 分鐘 10 次 | 第 11 次起暫停受理 |

- 限制生效時回傳 HTTP 429，`Retry-After` 標頭與 JSON 的 `retryAfter` 都是需等待的秒數。登入和註冊也計入 API 總量，無效格式的請求也會計入 IP 限額。
- 密碼失敗計數以 Email 的 SHA-256 雜湊作為 `loginFailures` 的鍵，跨 IP 和重新啟動仍有效。成功登入、主控重設密碼或距上次失敗滿 15 分鐘後重置。登入鎖定不會撤銷既有登入。
- IP 計數由各 Node.js 程序獨立保存在記憶體，從首次請求起算固定時間窗口，重啟即歸零。同一出口 IP 的師生共用額度。現有伺服器只監聽本機，若改到校園網路或多台伺服器，請依實際人數調整 `backend/limits.js`，並檢查代理來源 IP 設定與跨程序計數。
- Helmet 為網頁與 API 加入安全標頭。CSP 限制指令碼及樣式使用同源資源，禁止行內程式碼。另有 `nosniff` 及限制跨來源嵌入的 `SAMEORIGIN`。本機 HTTP 不強制升級，僅在伺服器辨識為 HTTPS 時傳送 HSTS 並設定 Cookie 的 Secure 屬性。對外部署前仍須設定 HTTPS。

## 登入到期與續期

一般登入每次有效一小時，**同一次登入從發行起最多 8 小時**。到期前五分鐘會出現倒數視窗。按「繼續登入」可從當下重新計算一小時，保留目前表單，並通知同一瀏覽器的其他分頁。選擇「稍後提醒」會在一分鐘後或剩餘 30 秒時再次提醒，以較早者為準。背景更新不會自動續期。

伺服器維護 `expiresAt` 與固定的 `absoluteExpiresAt`，續期取「現在加一小時」和「總期限」較早的時間。`X-Session-Remaining` 表示剩餘毫秒，`X-Session-Final: true` 代表已不能延長，倒數視窗會提示先儲存並重新登入。缺少總期限的舊版憑證只可使用至原到期時間。臨時密碼仍限核發後 30 分鐘，不能續期。

到期後需重新登入，未送出的內容不會自動保存。停用、主控登出或密碼變更後，伺服器會拒絕舊憑證。使用中的頁面在下次請求或定期檢查時回登入頁，顯示失效原因。失效的 Session 保留原因到原有效期限，再由 MongoDB TTL 索引清除。

## 個人帳號

登入後，在首頁或課程詳細頁按「個人帳號」。教師和學生可以查看本人的姓名、身分、Email、使用者 ID 及帳號建立日期（GMT+8）。舊資料缺少 `createdAt` 時，畫面會標示以 MongoDB ObjectId 推估的日期，無法推估時顯示「無紀錄」。

- **修改姓名**會先顯示原姓名和新姓名。確認後同步更新個人資料，課程和名單會依相同使用者 ID 顯示新姓名。Email、使用者 ID 與身分僅供查看。
- **修改密碼**須輸入目前密碼，並輸入兩次相同的新密碼。新密碼限 8 至 128 個字元，不可全為空白或與目前密碼相同。送出前會再次確認，選擇取消不會寫入資料庫。
- 改密碼成功後，伺服器撤銷該帳號全部舊憑證，並給目前瀏覽器一組新的 1 小時憑證。同一瀏覽器設定檔的分頁共享 Cookie。其他裝置下次請求受保護資料時需要重新登入。這項操作使用 MongoDB 交易，需使用 Atlas 或本機 replica set。

| 方法 | 路徑 | 用途 |
| --- | --- | --- |
| GET | `/api/auth/me` | 取得本人資料，包含 `createdAt` 及 `createdAtEstimated`。臨時登入只回傳需改密碼的旗標 |
| POST | `/api/auth/renew` | 以有效的一般登入憑證提交 JSON 空物件，最多延長至一小時且不超過總期限 |
| POST | `/api/auth/name` | 送出 `name` 更新本人姓名 |
| POST | `/api/auth/password` | 送出 `currentPassword`、`newPassword`、`confirmPassword`，成功後由伺服器設定新 Cookie。受限登入已驗證臨時密碼，只需提交後兩欄 |

## 資料範圍

Express 提供前端頁面與 `/api/auth/register`、`/api/auth/login`、`/api/auth/me`、`/api/auth/logout`。Live Server 和 Python 靜態伺服器無法處理註冊與登入。MongoDB 的 `users` 保存使用者及加鹽密碼雜湊，`sessions` 保存登入憑證雜湊、使用者 ID、密碼版本與期限等資料。每次存取受保護 API 都重新從 `users` 確認角色、帳號狀態與密碼版本，課程權限由後端檢查。同一瀏覽器的分頁共享登入狀態。

## 個人首頁與導覽

教師與學生共用 `index.html`。切換主導覽只顯示對應內容，會保留當頁搜尋條件和未送出的表單，重新載入時不保留草稿。瀏覽器上一頁、下一頁和直接開啟各網址皆可使用。

| 入口 | 教師 | 學生 |
| --- | --- | --- |
| `index.html` 或 `index.html#home` | 開設課程數、修課人次、待分發人次、授課概況、開課與選課時段 | 修讀課程數、可登記課程數、待分發數、修課捷徑、最新選課紀錄和選課時段 |
| `index.html#course-list` | 搜尋、開課及進入授課課程 | 搜尋及進入已修讀課程 |
| `index.html#selection` | 顯示個人首頁 | 依課名、課號或代碼登記，取消待分發登記及查看完整紀錄 |

首頁的課程捷徑最多顯示 3 門，教師優先看到待分發人次較多的課程。修課人次按各課程人數加總，同一名學生修兩門課算兩人次。學生的可登記課程數只計算在選課時段內，尚未修讀、尚未登記且仍有名額的課程。選課紀錄先列待分發項目，再按時間由新至舊顯示分發與異動，首頁最多顯示 3 筆。

## 課程管理

課程存放在 MongoDB 的 `courses`。首次啟動時會自動建立集合和索引。範例檔位於 `backend/data/courses.json`，僅供匯入。舊版瀏覽器 localStorage 中的變動會保留在原處，不會自動同步至資料庫。

與其他組員整合時，`courseId` 使用課程的字串 `id`，`teacherId` 及 `studentIds` 對應 `users.id`。課號 `number` 可用來搜尋。加入代碼 `code` 是獨立的 6 碼英數字串，只有授課教師取得。使用者的姓名與 Email 由後端依帳號查詢。

| 方法 | 路徑 | 說明 |
| --- | --- | --- |
| GET | `/api/courses` | 取得本人課程 `courses` 及時段 `periods`，學生另取得課程目錄 `catalog`、個人分發紀錄 `results` 和名單異動 `changes` |
| POST | `/api/courses` | 教師於開課期間送出 `name`、`description`、`capacity` 建立課程 |
| POST | `/api/courses/join` | 學生送出 `courseId` 或 `code` 和當期 `roundId` 登記，成功回傳 `status: "pending"` |
| POST | `/api/courses/:id/cancel` | 學生於截止前送出當期 `roundId`，取消本人的待分發登記，成功回傳 `status: "cancelled"` |
| GET | `/api/courses/:id` | 授課教師與修課學生可取得 `course` |
| PATCH | `/api/courses/:id` | 授課教師更新 `name` 或 `description`，開課期間且無待分發登記才可調整 `capacity` |
| DELETE | `/api/courses/:id` | 授課教師只可刪除沒有待分發登記且沒有正式修課學生的課程 |
| GET | `/api/courses/:id/members` | 授課教師取得 `members`，每人包含 `id`、`name`、`email` |

登記與取消都必須傳入當期 `periods.select.roundId`。缺少梯次或格式無效回傳 400，開放期間傳入舊梯次回傳 409，請重新載入選課中心再確認。

所有課程 API 共用登入 Cookie。未登入回傳 401，身分或時段不符回傳 403，課程不存在或不屬於本人回傳 404，重複選課、額滿、梯次已變更、取消不存在的登記或刪除非空課程回傳 409。課程含 `memberCount`、`pendingCount` 和 `capacity`。

## 批改與成績（成員 C）

批改頁位於 `frontend/grading.html`，由 `grading.html?courseId=<課程 ID>` 開啟。教師可以查看該課程作業、學生繳交內容並儲存分數與回饋；學生只能查看自己課程中的作業與本人分數。批改權限由後端確認授課教師和修課學生，不以頁面隱藏區塊作為權限保護。

成績 API：

| 方法 | 路徑 | 用途 |
| --- | --- | --- |
| GET | `/api/grading/teacher/courses/:courseId/assignments` | 授課教師取得作業與學生繳交、已存評分 |
| PUT | `/api/grading/assignments/:assignmentId/students/:studentId/grade` | 授課教師新增或更新評分，JSON 欄位為 `score`、`feedback` |
| GET | `/api/grading/student/courses/:courseId/grades` | 修課學生取得該課程作業狀態及自己的成績 |

已與成員 B 的作業功能整合。作業存放於 `assignments`，欄位包含 `id`、`courseId`、`title`、`dueAt` 和 `maxScore`；新作業滿分預設為 100，可在發布作業時設定。學生繳交存放於 `assignmentSubmissions`，以 `assignmentId` 和 `studentId` 對應作業與學生，狀態為 `submitted` 的繳交包含 `text`、`submittedAt` 和 `files`。附件透過受權限檢查的 `/api/assignments/files/:fileId` 下載。評分存入 `grades`，以 `assignmentId` 和 `studentId` 唯一識別，欄位包含 `score`、`feedback`、`gradedBy`、`gradedAt`。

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
- 學生由「選課中心」搜尋課名或課號，也可輸入代碼登記。截止前登記保存在 `courses.pendingIds`。截止結算時會重新確認學生身分，排除已停用、待審、非學生或已不存在的帳號，失格者不產生分發結果。合格人數小於或等於剩餘名額時全員中選，超過時以等機率不重複抽出中選者。結果保存在 `enrollmentResults`，只有中選者加入 `courses.studentIds`。已結算的結果不會被重新抽籤。
- 學生首頁每 15 秒更新，亦可按「更新結果」。測試時可用不同瀏覽器分別登入教師與學生，開設上限為 1 的課程，讓兩名學生登記，執行 `select close` 後核對兩人的結果與教師名單。

## 取消登記與主控端名單管理

選課截止前，學生可在「選課中心 → 我的選課結果」找到待分發的課程，按「取消登記」並確認。取消後不參與該次分發。若仍有名額，截止前可再次登記。截止後，學生如需退選，請聯絡管理員。教師只能查看自己課程的名單。

主控端沿用專案根目錄的 `.env` 連線。請限制終端機和 MongoDB 憑證的存取權限，師生網站沒有退選或移除成員的 API。指令可在另一個 PowerShell 視窗執行，無須停止網站。

1. 執行 `npm.cmd run roster -- courses` 查看課號和課名。
2. 執行 `npm.cmd run roster -- list CS210` 查看正式名單，核對學生的姓名、Email 和 `id`。請使用課號，例如 `CS210`，以及名單中的學生 ID。
3. 依原因選擇一項操作。下表為**預覽**，請用實際課號和學生 ID 取代範例。

| 用途 | 預覽指令 | 學生端紀錄 |
| --- | --- | --- |
| 學生提出退選，由主控代辦 | `npm.cmd run roster -- withdraw CS210 user002` | 已退選 |
| 管理員主動調整名單 | `npm.cmd run roster -- remove CS210 user002` | 已移除 |

4. 核對無誤後，在原預覽指令末尾加上空格與 `--confirm` 再執行一次。未加該參數時不會更動名單。重新執行 `list` 即可確認。

兩種操作都不受開課或選課時段限制。成功後只移除該學生在該課程的正式資格，並在同一筆 MongoDB 交易中寫入 `enrollmentChanges`，保存課程、學生 ID、操作種類及時間。集合與索引由伺服器啟動時自動建立。學生首頁按「更新結果」可查看自己的異動和歷次分發結果，目前的修課資格以「我的課程」為準。

原帳號及分發紀錄保留。釋出的名額不會觸發重新抽籤或自動遞補。若目前仍有進行中的梯次，該次截止時會使用最新剩餘名額。學生往後仍可在開放期間重新登記。

## 自動測試

執行 `npm test` 會建立獨立的本機臨時 MongoDB，結束後自動關閉，不會存取 Atlas。第一次執行可能需要下載 MongoDB 執行檔。

本次驗收以 `npm.cmd test` 執行，28 項全部通過。涵蓋登入鎖定與解除、三種 IP 限制、註冊期限和主控清理、師生審核、停用與分發、梯次檢查、續期上限及 Helmet 回應標頭。時間邊界透過調整測試資料的時間驗證。

另以 Chrome 在 360 像素寬的畫面驗證切換身分、取消確認、教師送件、拒絕待審登入、核准後登入、個人編號顯示和最後一次到期提醒。此瀏覽器驗收獨立於 `npm.cmd test`。
