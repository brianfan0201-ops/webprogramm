# AI PROMPT --1
# MiniClass MVP — 成員 A(01457146) 第一階段開發任務

## 一、專案背景

我們正在進行大學網頁程式設計期末專案，預計製作一套名為 MiniClass 的輕量化數位教學管理平台，功能參考 TronClass。

網站的核心使用流程為：

教師建立課程 → 學生加入課程 → 教師發布作業 → 學生繳交作業 → 教師批改 → 學生查看成績。

專案由三人共同開發：

- 成員 A：帳號系統、個人首頁、課程管理。
- 成員 B：作業發布、作業管理、學生繳交作業。
- 成員 C：教師批改、評分、學生成績查詢。

本次僅負責成員 A 的第一階段開發。

## 二、本次開發目標

本階段只製作 HTML，優先確認網站的頁面結構、功能完整性、操作流程以及各元素之間的關係。

所有成員完成各自的 HTML 後，才會共同討論並制定 CSS 設計規範。

因此，本次：

- 不建立或修改 CSS 檔案。
- 不引用既有的共用 CSS。
- 不使用 inline style。
- 不使用 style 標籤。
- 不實作 JavaScript。
- 不使用 script 標籤或 onclick 等事件屬性。
- 不實作後端及資料庫。
- 不引入任何前端框架或外部套件。
- 不處理配色、圓角、動畫、陰影及 RWD 排版。

允許使用 class、id、data-* 等屬性，作為未來 CSS 和 JavaScript 的操作依據。

不要因為目前沒有 CSS 而省略必要的 HTML 結構。

## 三、檔案結構

先檢查目前專案的資料夾結構，並在正確的位置建立以下三個 HTML 檔案：

frontend/
- login.html
- index.html
- course.html

如果專案已存在上述檔案，先閱讀其內容，再進行必要修改。

不建立其他程式檔案，不修改成員 B、C 負責的 assignment.html 與 grading.html。

## 四、頁面一：login.html

用途：提供使用者登入與註冊介面。

### 1. 網站基本資訊

- MiniClass 網站名稱。
- 簡短的網站介紹。
- 預留未來放置 Logo 的位置。

### 2. 登入表單

- Email。
- 密碼。
- 登入按鈕。
- 顯示或隱藏密碼的按鈕。
- 前往註冊區塊的連結。
- 預留登入錯誤提示區域。

### 3. 註冊表單

- 使用者姓名。
- Email。
- 密碼。
- 確認密碼。
- 教師／學生身分選擇。
- 註冊按鈕。
- 返回登入區塊的連結。
- 預留表單驗證錯誤提示區域。

教師／學生身分選擇目前僅供介面展示，正式版本的教師權限必須由後端授權。

### 4. 表單要求

使用 HTML 原生表單驗證屬性：

- required
- type="email"
- type="password"
- minlength
- maxlength（適用時）

確認密碼一致性、登入驗證及表單切換等需要 JavaScript 的功能，本階段不實作，只保留對應的 HTML 元素。

登入與註冊表單目前可以同時呈現在頁面上，方便檢查結構。

不要將登入資料提交至不存在的後端，也不要透過 GET 將密碼放入網址。

## 五、頁面二：index.html

用途：教師與學生登入後的個人首頁。

### 1. Header

- MiniClass 網站名稱。
- 預留手機版選單按鈕。
- 使用者姓名。
- 使用者身分。
- 個人帳號入口。
- 登出按鈕。

### 2. Aside

使用 aside 與 nav 標籤建立側邊導覽區。

包含：

- 個人首頁。
- 我的課程。

使用 href 進行已存在頁面的跳轉。

尚未實作的功能不要加入主要導覽列。

### 3. Main

包含以下共用功能：

- 歡迎訊息。
- 使用者姓名。
- 使用者身分。
- 課程數量。
- 課程搜尋欄位。
- 課程列表。
- 尚無課程時的空白狀態。

### 4. 教師專屬功能

- 建立課程按鈕。
- 建立課程表單。
- 課程名稱輸入欄位。
- 課程描述輸入欄位。
- 確認建立及取消按鈕。
- 已建立的課程列表。
- 每門課程的修課人數。
- 進入課程詳細頁面的連結。

### 5. 學生專屬功能

- 加入課程按鈕。
- 加入課程表單。
- 課程代碼輸入欄位。
- 確認加入及取消按鈕。
- 已加入的課程列表。
- 每門課程的授課教師名稱。
- 進入課程詳細頁面的連結。

### 6. 課程列表

使用 article 或其他適當的語意化標籤建立課程項目。

每門課程至少包含：

- 課程名稱。
- 課程描述。
- 授課教師。
- 修課人數（教師端）。
- 進入課程按鈕或連結。

暫時使用少量靜態假資料。

課程詳細頁面的連結格式暫定為：

course.html?id=course001

本階段不解析 URL 參數，也不實作真正的課程搜尋、建立及加入功能。

## 六、頁面三：course.html

用途：顯示個別課程的詳細資訊，提供教師管理課程及學生查看作業的入口。

### 1. Header 與 Aside

沿用 index.html 的 HTML 結構，保持一致的標籤及 class 命名。

### 2. 課程基本資訊

- 返回個人首頁連結。
- 課程名稱。
- 課程描述。
- 授課教師。
- 課程基本資訊。

### 3. 教師專屬功能

課程管理：

- 課程代碼。
- 複製課程代碼按鈕。
- 編輯課程按鈕。
- 刪除課程按鈕。

編輯課程表單：

- 課程名稱。
- 課程描述。
- 儲存按鈕。
- 取消按鈕。

刪除課程：

- 刪除確認區塊。
- 確認刪除按鈕。
- 取消按鈕。
- 刪除課程的警告文字。

班級成員：

- 修課學生人數。
- 學生姓名。
- 學生 Email。
- 使用 table、thead、tbody、tr、th、td 建立成員表格。

作業管理：

- 發布作業入口。
- 作業列表。
- 作業名稱。
- 截止日期。
- 繳交人數。
- 進入作業管理頁面的連結。

### 4. 學生專屬功能

- 查看課程資訊。
- 查看作業列表。
- 查看作業名稱。
- 查看作業截止日期。
- 查看作業繳交狀態。
- 查看作業成績。
- 進入作業詳細頁面的連結。

### 5. 作業頁面串接

作業發布、作業繳交及批改由其他成員負責。

本次只建立作業列表及頁面入口，不實作相關業務邏輯。

預計使用以下頁面參數：

assignment.html?courseId=course001

assignment.html?id=assignment001

若其他成員的頁面尚未建立，應註明待整合，不要自行製作其頁面。

## 七、教師與學生介面處理方式

教師與學生共用相同的 HTML 頁面，不另外建立兩套 HTML。

使用 data-role 屬性區分教師與學生的專屬功能，例如：

<section data-role="teacher">
    <button type="button">建立課程</button>
</section>

<section data-role="student">
    <button type="button">加入課程</button>
</section>

由於目前尚未實作 JavaScript，因此教師與學生的功能區塊可以同時呈現，並使用清楚的標題區分。

未來由 JavaScript 根據登入身分控制區塊顯示，並由後端負責真正的權限驗證。

不要在本階段實作假登入、假權限驗證或使用者身分切換程式。

## 八、HTML 撰寫規範

1. 使用 HTML5 語法。
2. 設定 lang="zh-Hant"。
3. 設定 UTF-8。
4. 設定 viewport，為未來 RWD 預留基礎。
5. 每個頁面具有明確的 title。
6. 優先使用語意化標籤：

   - header
   - aside
   - nav
   - main
   - section
   - article
   - form
   - footer

7. 每個表單欄位應具有對應的 label、id 及 name。
8. 按鈕應明確設定 type="button" 或 type="submit"。
9. 純圖示按鈕的預留位置應具有適當的 aria-label。
10. 不使用重複的 id。
11. 使用直觀、容易理解的英文命名。
12. 使用繁體中文呈現網站介面。
13. 使用適量且有意義的註解。
14. 不使用過度複雜或不必要的巢狀結構。
15. 不使用 CSS、JavaScript 或其他外部套件。

## 九、Class 與 ID 命名規範

Class 主要用於未來共用樣式及版面設計。

建議使用以下 class：

- header
- sidebar
- nav-link
- main-content
- page-header
- section
- card
- btn
- btn-primary
- btn-secondary
- btn-danger
- form-group
- form-label
- form-control
- data-table
- empty-state
- course-card
- course-list

上述 class 目前只作為命名建議，不需要建立任何 CSS 樣式。

ID 主要用於未來 JavaScript 操作特定元素。

建議使用以下 ID：

登入與註冊：

- login-form
- register-form
- login-email
- login-password
- register-name
- register-email
- register-password
- confirm-password
- login-error

個人首頁：

- user-name
- user-role
- logout-btn
- course-list
- course-search
- create-course-btn
- create-course-form
- join-course-btn
- join-course-form

課程詳細頁：

- course-title
- course-description
- course-code
- copy-code-btn
- edit-course-btn
- edit-course-form
- delete-course-btn
- member-list
- assignment-list

命名應依照實際功能調整，但不得在不同元素上使用相同的 ID。

## 十、預留未來 API 串接位置

未來預計使用以下 RESTful API：

帳號系統：

- POST /api/auth/register
- POST /api/auth/login

課程系統：

- GET /api/courses
- POST /api/courses
- POST /api/courses/join
- GET /api/courses/:id
- PATCH /api/courses/:id
- DELETE /api/courses/:id
- GET /api/courses/:id/members
- GET /api/courses/:id/assignments

本階段不需要呼叫上述 API。

只需要確保 HTML 具備完整的表單欄位、操作按鈕、資料顯示容器以及錯誤提示區域，讓後續 JavaScript 能夠直接操作。

上述 API 路徑尚未正式定案，後續由組員共同確認。

## 十一、測試要求

完成後使用瀏覽器開啟三個 HTML 頁面，檢查：

- HTML 是否能正常呈現。
- 頁面結構是否完整。
- 各頁面的標題是否正確。
- 表單欄位是否完整。
- label 是否對應正確的輸入欄位。
- HTML 原生表單驗證屬性是否正確。
- 已存在的頁面連結是否可以正常跳轉。
- 是否有重複的 ID。
- 教師與學生專屬功能是否完整。
- 是否預留後續 JavaScript 操作位置。
- 是否包含不必要的 CSS 或 JavaScript。

本階段不需要測試 RWD、動畫、視覺樣式、真正的登入、課程管理或 API 功能。

## 十二、完成後回報

提供以下資訊：

1. 最終資料夾結構。
2. 新增及修改的 HTML 檔案。
3. 各頁面的功能與結構說明。
4. 已建立的表單及輸入欄位。
5. 預留給 JavaScript 的 ID 與 data-* 屬性。
6. 頁面之間的跳轉關係。
7. 已完成的 HTML 測試結果。
8. 尚未實作的功能。
9. 需要與其他組員確認的介面及資料格式。
10. 後續共同討論 CSS 時需要設計的共用元件。

不要自行擴充 MVP 範圍。

不要新增公告、教材、討論區、線上測驗、點名或其他非核心功能。

不要自行提交或合併至 GitHub main 分支。

請直接在目前專案中完成三份純 HTML，優先確保結構清晰、程式碼容易閱讀、功能元素完整，並方便後續團隊整合。