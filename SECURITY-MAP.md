# MiniClass 資安功能與程式位置

這份索引依目前程式碼整理。點選行號可查看實作，日後行號變動時可搜尋表內的函式名稱或欄位。文末附有對應的自動化測試。

## 先看一個例子：學生查詢成績

學生開啟成績頁時，後端依序完成以下檢查。

1. [app.js 333–335](backend/app.js#L333-L335) 將 `/api/grading` 等三組 API 掛上 `requireUser`。
2. [app.js 207–240](backend/app.js#L207-L240) 的 `requireSession` 用 Cookie 查詢登入紀錄，接著從資料庫讀取帳號及角色，建立 `req.user`。`requireUser` 會擋下尚未完成密碼重設的使用者。
3. [grading.js 122–126](backend/grading.js#L122-L126) 先套用 [grading.js 9–14](backend/grading.js#L9-L14) 的 `requireRole("student")`，再用 `studentIds: req.user.id` 確認本人在修課名單內。
4. [grading.js 128–135](backend/grading.js#L128-L135) 將查詢限定在該課程的作業，繳交紀錄與成績都用 `studentId: req.user.id` 篩選。這個 ID 來自第 2 步查到的登入帳號。

## 1. 註冊、密碼與登入限制

| 已實施功能 | 程式位置 | 具體行為 |
|---|---|---|
| 密碼格式 | [app.js 46–48](backend/app.js#L46-L48)、[app.js 92–97](backend/app.js#L92-L97)、[app.js 282–288](backend/app.js#L282-L288) | `validPassword` 用於註冊與設定新密碼，限制 8～128 字元且不能全為空白。登入時的格式檢查另見 [app.js 159–164](backend/app.js#L159-L164)。 |
| scrypt 加鹽雜湊 | [password.js 3–10](backend/password.js#L3-L10)、[app.js 107–118](backend/app.js#L107-L118) | `hashPassword` 產生 16 位元組隨機鹽值，用 scrypt 衍生 64 位元組，將鹽值與結果一起存入 `passwordHash`。 |
| 密碼比對 | [password.js 12–17](backend/password.js#L12-L17)、[app.js 166–172](backend/app.js#L166-L172) | `verifyPassword` 重新計算後使用 `timingSafeEqual` 比對。查無帳號時也會執行密碼計算。 |
| 學生、教師人工審核 | [app.js 98–118](backend/app.js#L98-L118)、[app.js 174–180](backend/app.js#L174-L180)、[user-cli.js 82–109](backend/user-cli.js#L82-L109)、[user-cli.js 201–213](backend/user-cli.js#L201-L213) | 自行註冊時檢查學號或教職員編號，建立 `pending`、`disabled: true` 的帳號。管理員用 `approve` 或 `reject` 確認處理，待審期間無法登入。 |
| 申請期限與唯一性 | [review.js 3–8](backend/review.js#L3-L8)、[user-cli.js 43–50](backend/user-cli.js#L43-L50)、[database.js 61–73](backend/database.js#L61-L73) | 審核期限 7 天。Email、帳號 ID、學號、教職員編號各有唯一索引。待審申請由 TTL 索引清理，核准時也會判斷期限。 |
| 同一 Email 連錯 5 次暫停 15 分鐘 | [limits.js 4–11](backend/limits.js#L4-L11)、[limits.js 43–67](backend/limits.js#L43-L67)、[app.js 166–172](backend/app.js#L166-L172)、[app.js 197–203](backend/app.js#L197-L203) | `failureKey` 統一 Email 大小寫後雜湊。`recordFailure` 將計數寫入 MongoDB，`loginBlocked` 達門檻時回傳 429 和 `Retry-After`。登入成功後清除紀錄。 |
| 來源 IP 限流 | [app.js 69](backend/app.js#L69)、[limits.js 15–41](backend/limits.js#L15-L41) | `ipLimit` 以 `req.ip` 在單一程序記憶體計數。每分鐘 API 合計 180 次，登入另限每分鐘 20 次，註冊另限每 10 分鐘 10 次。 |
| 範例帳號隨機密碼 | [seed.js 10–22](backend/seed.js#L10-L22)、[seed.js 45–47](backend/seed.js#L45-L47) | `seedUsers` 用 `randomBytes(12)` 產生密碼，只在新建帳號時印出一次。`$setOnInsert` 保留既有帳號的密碼。 |

## 2. 登入憑證、續期與撤銷

| 已實施功能 | 程式位置 | 具體行為 |
|---|---|---|
| Session 憑證雜湊 | [app.js 20–27](backend/app.js#L20-L27)、[app.js 131–140](backend/app.js#L131-L140) | `issueSession` 產生 32 位元組隨機憑證。MongoDB 的 `sessions._id` 存放 SHA-256 雜湊值。`currentSession` 將收到的憑證做相同處理以供查詢。 |
| Cookie 保護 | [app.js 15–18](backend/app.js#L15-L18)、[app.js 149–153](backend/app.js#L149-L153) | `sendSession` 將 `miniclass_sid` 限定在 `/api`，設定 `HttpOnly`、`SameSite=Strict`。當 Express 判定連線為 HTTPS 時才加上 `Secure`。 |
| 1 小時有效、最長 8 小時 | [app.js 16–17](backend/app.js#L16-L17)、[app.js 131–146](backend/app.js#L131-L146)、[app.js 207–213](backend/app.js#L207-L213)、[app.js 248–260](backend/app.js#L248-L260) | 一般登入建立 `expiresAt` 和 `absoluteExpiresAt`。主動續期取「現在加 1 小時」與「總期限」兩者較早者。每次驗證都檢查期限。 |
| 前端到期提醒 | [auth.js 104–114](frontend/js/auth.js#L104-L114)、[auth.js 129–150](frontend/js/auth.js#L129-L150)、[auth.js 204–208](frontend/js/auth.js#L204-L208) | `checkSession` 在符合顯示條件時每 30 秒查詢狀態。剩餘 5 分鐘內提醒，按下續期按鈕才送出 `renew`。 |
| 登出及到期清理 | [app.js 326–331](backend/app.js#L326-L331)、[database.js 74–76](backend/database.js#L74-L76) | 登出時刪除當前 Session 並清除 Cookie。MongoDB TTL 索引負責背景清理到期的 Session 和失敗計數。 |
| 改密碼後撤銷舊登入 | [app.js 276–300](backend/app.js#L276-L300)、[app.js 301–324](backend/app.js#L301-L324)、[app.js 220–226](backend/app.js#L220-L226) | 一般改密碼先驗證目前密碼。交易中更新雜湊、遞增 `passwordVersion`、標記舊憑證失效，再給當前瀏覽器新憑證。後續請求會核對版本。 |
| 管理員停用與強制登出 | [user-cli.js 112–151](backend/user-cli.js#L112-L151)、[app.js 210–226](backend/app.js#L210-L226) | `execute` 處理停用、強制登出或重設密碼，更新版本與撤銷原因。`requireSession` 會拒絕已撤銷的登入。 |
| 臨時密碼限 30 分鐘、一次使用 | [user-cli.js 112–114](backend/user-cli.js#L112-L114)、[user-cli.js 133–137](backend/user-cli.js#L133-L137)、[app.js 182–200](backend/app.js#L182-L200)、[app.js 233–240](backend/app.js#L233-L240) | 重設時產生隨機密碼及期限。登入交易要求尚未過期且沒有 `temporaryUsedAt`，使用後立即記錄時間。受限憑證帶有 `resetOnly`，完成改密碼前不能進入課程、作業、批改或續期。 |

## 3. 課程、作業、成績與附件權限

[共用登入檢查](backend/app.js#L207-L240) 取得身分後，各路由再核對角色、授課關係、修課名單或資料擁有者。

| 已實施功能 | 程式位置 | 關鍵條件 |
|---|---|---|
| 課程詳情與名單 | [courses.js 12–22](backend/courses.js#L12-L22)、[courses.js 167–173](backend/courses.js#L167-L173)、[courses.js 175–213](backend/courses.js#L175-L213) | `myCourses` 依身分比對 `teacherId` 或 `studentIds`。編輯、刪除及查看名單另要求是授課教師。 |
| 學生登記與取消 | [courses.js 120–143](backend/courses.js#L120-L143)、[courses.js 150–158](backend/courses.js#L150-L158) | 以登入學生的 `req.user.id` 加入或移除待分發名單。 |
| 作業所屬課程 | [assignments.js 120–134](backend/assignments.js#L120-L134)、[assignments.js 174–192](backend/assignments.js#L174-L192)、[assignments.js 405–423](backend/assignments.js#L405-L423) | `getAccessibleAssignment` 透過 `getAccessibleCourse` 確認授課或修課關係。學生讀取繳交紀錄時限定本人。 |
| 教師查看待批改資料 | [grading.js 9–14](backend/grading.js#L9-L14)、[grading.js 32–44](backend/grading.js#L32-L44)、[grading.js 57–68](backend/grading.js#L57-L68) | `requireRole("teacher")` 確認角色，再比對 `teacherId`。查詢排除草稿繳交，回傳檔案時也過濾草稿。 |
| 教師登錄分數 | [grading.js 85–118](backend/grading.js#L85-L118) | 確認授課教師、作業、分數範圍及非草稿繳交紀錄，再以 `gradedBy: req.user.id` 記錄評分者。 |
| 學生查詢本人成績 | [grading.js 121–135](backend/grading.js#L121-L135) | 同時確認學生身分、修課名單及繳交與成績紀錄的 `studentId`。 |
| 上傳大小、名稱與副檔名 | [assignments.js 8–22](backend/assignments.js#L8-L22)、[assignments.js 28–39](backend/assignments.js#L28-L39)、[assignments.js 118](backend/assignments.js#L118)、[assignments.js 136–147](backend/assignments.js#L136-L147) | `express.raw` 限制單檔 10 MiB。`fileDetails` 整理檔名、檢查長度與控制字元，依副檔名白名單判別格式。這裡未實作檔案內容掃描或累計容量配額。 |
| 附件下載保護 | [assignments.js 449–472](backend/assignments.js#L449-L472) | 先查作業與課程權限。學生只能下載自己的繳交檔案，教師不能下載學生草稿。回應設定 `Content-Disposition: attachment` 與 `X-Content-Type-Options: nosniff`。 |

## 4. HTTP 保護與檔案公開範圍

| 已實施功能 | 程式位置 | 具體行為 |
|---|---|---|
| Helmet、CSP 與 HSTS | [app.js 56–64](backend/app.js#L56-L64)、[auth.test.js 44–54](test/auth.test.js#L44-L54) | `helmet()` 套用預設標頭，專案指定樣式與字型為同源。測試驗證同源腳本限制、`nosniff`、`SAMEORIGIN`。只有 `req.secure` 成立時才送出 HSTS。 |
| 代理與 HTTPS | [server.js 8–20](backend/server.js#L8-L20)、[app.js 50–71](backend/app.js#L50-L71) | 預設忽略轉送標頭。設 `TRUST_PROXY=1` 時信任最近一跳。代理模式、非本機監聽或 `NODE_ENV=production` 時，API 只接受判定為 HTTPS 的請求。 |
| API 禁止快取 | [app.js 65–68](backend/app.js#L65-L68) | 對 `/api` 設定 `Cache-Control: no-store`。 |
| 請求格式及大小 | [app.js 73–81](backend/app.js#L73-L81)、[app.js 337–342](backend/app.js#L337-L342) | 一般 POST、PATCH 要求 JSON，指定附件上傳接受二進位資料。JSON 解析器上限為 8 KB，格式錯誤或過大時回傳統一訊息。 |
| 監聽位址與靜態目錄 | [server.js 8–27](backend/server.js#L8-L27)、[app.js 343–345](backend/app.js#L343-L345) | `listen` 預設綁定 `127.0.0.1`，由 `HOST` 與 `PORT` 指定雲端監聽位址，`express.static` 只提供 `frontend` 目錄。 |
| Git 忽略本機設定與展示文件 | [.gitignore 1–6](.gitignore#L1-L6) | 忽略 `.env`、`.env.*` 和 `DEMO.md`，保留 `.env.example` 例外。Git 忽略規則與網站的靜態目錄設定分開生效。 |

## 5. 對應自動化測試

在專案根目錄執行 `npm.cmd test`。測試使用獨立的本機暫存 MongoDB。

| 要核對的行為 | 測試位置 |
|---|---|
| 監聽設定、代理 IP、HTTPS、Cookie | [auth.test.js 464–540](test/auth.test.js#L464-L540) |
| 安全標頭、IP 限流、靜態目錄 | [auth.test.js 44–76](test/auth.test.js#L44-L76) |
| 待審、核准、退回及過期 | [auth.test.js 104](test/auth.test.js#L104)、[auth.test.js 147](test/auth.test.js#L147)、[auth.test.js 167](test/auth.test.js#L167)、[auth.test.js 189](test/auth.test.js#L189) |
| Cookie、改密碼與舊憑證撤銷 | [auth.test.js 221–232](test/auth.test.js#L221-L232)、[auth.test.js 279](test/auth.test.js#L279) |
| 登入鎖定、8 小時上限與主動續期 | [auth.test.js 327](test/auth.test.js#L327)、[auth.test.js 348](test/auth.test.js#L348)、[auth.test.js 366](test/auth.test.js#L366) |
| 主控停用、強制登出、一次性臨時密碼 | [auth.test.js 386](test/auth.test.js#L386)、[auth.test.js 423](test/auth.test.js#L423) |
| 課程、作業與批改權限 | [courses.test.js 74](test/courses.test.js#L74)、[courses.test.js 110](test/courses.test.js#L110)、[assignments.test.js 91–109](test/assignments.test.js#L91-L109)、[grading.test.js 64](test/grading.test.js#L64)、[grading.test.js 78](test/grading.test.js#L78)、[grading.test.js 93](test/grading.test.js#L93) |
