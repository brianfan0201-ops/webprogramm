# 此為所有的ai prompt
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

# MiniClass MVP — 成員 A (01457146)第二階段開發任務

## 一、專案背景

我們正在開發一套名為 MiniClass 的輕量化數位教學管理平台，功能參考 TronClass。

專案由三人共同開發：

- 成員 A：帳號系統、個人首頁、課程管理。
- 成員 B：作業發布、作業管理、學生繳交作業。
- 成員 C：教師批改、評分、學生成績查詢。

目前成員 A 已進入第二階段開發，第一階段的目標為建立以下三個純 HTML 頁面：

- login.html
- index.html
- course.html

本次目標為實作 JavaScript 頁面跳轉、模擬登入、登入狀態管理及教師／學生身分辨識。

暫時使用本機 JSON 檔案模擬使用者資料庫，後續才會串接 Express.js 與 MongoDB Atlas。

## 二、開發前置要求

開始開發前：

1. 檢查目前專案的資料夾結構。
2. 閱讀既有的 login.html、index.html、course.html。
3. 確認現有表單、按鈕、ID、Class 與 data-role 屬性。
4. 優先沿用目前的 HTML 結構與命名。
5. 不要為了實作 JavaScript 而重新撰寫整個 HTML 頁面。
6. 如果缺少必要的 ID 或 data-* 屬性，可以進行最小程度的 HTML 修改。
7. 不修改其他成員負責的檔案。

若實際資料夾結構或元素名稱與本 Prompt 不同，應依照現有專案調整，並在完成報告中說明。

## 三、本次開發範圍

本階段實作：

- 使用 Fetch 讀取本機 JSON。
- 模擬帳號登入。
- Email 與密碼比對。
- 登入失敗提示。
- 登入狀態儲存。
- 登入狀態檢查。
- 教師與學生身分辨識。
- 根據身分顯示或隱藏 HTML 元素。
- 顯示使用者姓名與身分。
- 頁面跳轉。
- 登出功能。
- 登入與註冊表單的介面切換。
- 密碼顯示與隱藏。

本階段不實作：

- CSS 樣式。
- 動畫及響應式排版。
- 真正的帳號註冊。
- 忘記密碼。
- 課程 CRUD。
- 課程建立與加入。
- 作業發布與繳交。
- 教師批改與評分。
- Express.js。
- MongoDB。
- JWT 驗證。
- 真正的後端權限管理。

CSS 將於所有成員完成 HTML 後，由團隊共同討論。因此不得建立、引用或修改 CSS 樣式。

## 四、建議資料夾結構

frontend/
├── login.html
├── index.html
├── course.html
├── data/
│   └── users.json
└── js/
    ├── auth.js
    └── pages/
        ├── login.js
        ├── dashboard.js
        └── course.js

依照現有專案結構調整路徑，不需要強制重新整理其他成員的資料夾。

## 五、建立範例帳號 JSON

建立 data/users.json，包含以下兩組測試帳號：

```json
[
    {
        "id": "user001",
        "name": "王老師",
        "email": "teacher@example.com",
        "password": "123456",
        "role": "teacher"
    },
    {
        "id": "user002",
        "name": "陳同學",
        "email": "student@example.com",
        "password": "123456",
        "role": "student"
    }
]
```

規範：

1. 教師的 role 固定為 teacher。
2. 學生的 role 固定為 student。
3. 不使用其他方式，例如數字 0 或 1 代表身分。
4. 使用者 ID 必須唯一。
5. 不在 JavaScript 中重複寫死範例帳號。
6. 所有登入比對資料應來自 users.json。
7. JSON 必須符合標準 JSON 語法。

上述帳號僅供前端模擬測試，不是真正的使用者資料。

## 六、共用登入模組 auth.js

auth.js 負責所有頁面共用的登入狀態與身分管理。

建議建立以下函式：

### 1. login(email, password)

功能：

- 使用 Fetch 讀取 data/users.json。
- 使用 async/await 等待資料回傳。
- 將回傳資料轉換為 JavaScript 物件。
- 使用容易理解的迴圈尋找符合 Email 與密碼的使用者。
- 找到符合帳號時，建立登入狀態。
- 登入失敗時，回傳失敗結果。
- 處理 JSON 讀取失敗及網路錯誤。

成功登入後，只將以下資訊儲存至 sessionStorage：

```json
{
    "id": "user001",
    "name": "王老師",
    "email": "teacher@example.com",
    "role": "teacher"
}
```

統一使用 currentUser 作為 sessionStorage 的 Key。

不得將密碼儲存至 sessionStorage 或 localStorage。

### 2. getCurrentUser()

功能：

- 從 sessionStorage 取得 currentUser。
- 使用 JSON.parse() 將資料轉換為物件。
- 如果沒有登入資料，回傳 null。
- 如果資料格式錯誤，清除無效資料並回傳 null。
- 檢查必要欄位及 role 是否有效。

### 3. isLoggedIn()

功能：

- 判斷目前是否存在有效的登入狀態。
- 已登入時回傳 true。
- 未登入時回傳 false。

### 4. requireLogin()

功能：

- 檢查使用者是否已登入。
- 若尚未登入，跳轉至 login.html，並回傳 null。
- 若已登入，回傳目前的使用者資料。

其他頁面若取得 null，應停止後續的頁面初始化。

### 5. logout()

功能：

- 移除 sessionStorage 中的 currentUser。
- 跳轉至 login.html。
- 不清除其他不相關的 Session 資料。

### 6. applyRoleVisibility(role)

功能：

- 尋找所有具有 data-role 屬性的 HTML 元素。
- 根據使用者的 role 決定哪些區塊應顯示或隱藏。
- 使用 HTML 原生 hidden 屬性。
- 不透過 CSS display 屬性控制。
- 不移除原始 HTML 元素。

例如：

```html
<section data-role="teacher">
    <button type="button">建立課程</button>
</section>

<section data-role="student">
    <button type="button">加入課程</button>
</section>
```

教師登入後：

- 顯示 teacher 區塊。
- 隱藏 student 區塊。

學生登入後：

- 顯示 student 區塊。
- 隱藏 teacher 區塊。

沒有 data-role 的共用區塊不受影響。

### 7. displayCurrentUser(user)

功能：

- 將使用者姓名顯示於對應的 HTML 元素。
- 將 teacher 轉換為「教師」。
- 將 student 轉換為「學生」。
- 使用 textContent 更新文字。
- 不使用 innerHTML 插入使用者資料。

優先沿用既有 HTML 的 ID。

## 七、登入頁面 login.js

login.js 負責 login.html 的專屬操作。

### 1. 登入表單

使用 addEventListener 監聽表單的 submit 事件。

登入流程：

1. 使用 event.preventDefault() 阻止表單預設送出。
2. 取得 Email 與密碼輸入值。
3. 執行基本表單驗證。
4. 呼叫 auth.js 的 login()。
5. 等待登入結果。
6. 成功時跳轉至 index.html。
7. 失敗時顯示錯誤訊息。
8. JSON 讀取失敗時顯示適當的系統錯誤訊息。

不要透過 URL Query Parameters 傳送密碼。

登入請求處理期間應暫時停用登入按鈕，避免重複提交。

### 2. 已登入使用者

如果使用者已有有效的登入狀態，再次進入 login.html 時，應直接跳轉至 index.html。

### 3. 登入與註冊切換

使用 JavaScript 操作 HTML 原生 hidden 屬性。

預設顯示登入表單。

按下註冊入口時：

- 隱藏登入表單。
- 顯示註冊表單。

按下返回登入時：

- 隱藏註冊表單。
- 顯示登入表單。

註冊功能本身暫不實作。

若使用者嘗試提交註冊表單，應阻止送出並提示「註冊功能尚未開放」，不得將使用者資料加入 JSON 或模擬註冊成功。

### 4. 密碼顯示與隱藏

按下對應按鈕後：

- 將 input 的 type 在 password 與 text 之間切換。
- 同步更新按鈕文字。
- 不使用外部圖示或套件。

## 八、個人首頁 dashboard.js

dashboard.js 負責 index.html 的初始化。

頁面載入後：

1. 呼叫 requireLogin()。
2. 如果未登入，跳轉至登入頁並停止初始化。
3. 取得目前的使用者資料。
4. 顯示使用者姓名。
5. 顯示使用者身分。
6. 呼叫 applyRoleVisibility()。
7. 綁定登出按鈕。
8. 保留既有的課程頁面跳轉連結。

教師模式應顯示：

- 教師歡迎訊息。
- 建立課程按鈕。
- 教師課程列表。
- 教師專屬功能。

學生模式應顯示：

- 學生歡迎訊息。
- 加入課程按鈕。
- 學生課程列表。
- 學生專屬功能。

課程資料暫時沿用原本 HTML 中的靜態範例。

不實作課程建立、加入、搜尋、修改或刪除功能。

對尚未完成的操作，應阻止表單送出，並適當標記為尚未實作。

## 九、課程詳細頁 course.js

course.js 負責 course.html 的初始化。

頁面載入後：

1. 呼叫 requireLogin()。
2. 如果未登入，跳轉至登入頁並停止初始化。
3. 取得目前的使用者資料。
4. 顯示使用者姓名及身分。
5. 呼叫 applyRoleVisibility()。
6. 綁定登出按鈕。
7. 保留返回首頁的連結。

教師模式應顯示：

- 課程代碼。
- 編輯課程入口。
- 刪除課程入口。
- 班級成員列表。
- 發布作業入口。
- 作業管理功能。

學生模式應顯示：

- 課程資訊。
- 授課教師。
- 作業列表。
- 作業繳交狀態。
- 個人成績資訊。

教師專屬元素不得在學生模式顯示。

學生專屬元素不得在教師模式顯示。

暫時不實作真正的課程資料讀取、課程歸屬判斷或作業操作。

可以保留以下頁面連結：

course.html?id=course001

assignment.html?courseId=course001

assignment.html?id=assignment001

若其他成員的頁面尚未存在，應標記為待整合，不自行建立或修改其頁面。

## 十、HTML 與 JavaScript 引入規範

各頁面分別載入共用模組及自己的 JavaScript。

login.html：

```html
<script src="js/auth.js" defer></script>
<script src="js/pages/login.js" defer></script>
```

index.html：

```html
<script src="js/auth.js" defer></script>
<script src="js/pages/dashboard.js" defer></script>
```

course.html：

```html
<script src="js/auth.js" defer></script>
<script src="js/pages/course.js" defer></script>
```

規範：

- 共用模組應先於頁面專屬 JS 載入。
- 使用 defer 確保 HTML 解析完成後再執行。
- 不在 HTML 中使用 onclick 等 inline event。
- 統一使用 addEventListener。
- 不使用 inline script。
- 不新增 CSS。
- 教師與學生專屬區塊可以預先設定 hidden，避免初始化前同時顯示兩種介面。

本階段使用一般 script 引入方式，不額外導入 JavaScript 模組打包工具。

## 十一、程式碼撰寫規範

本專案為大學課程實作，程式碼應以容易閱讀、理解及維護為優先。

要求：

1. 優先使用一般 function 宣告。
2. 優先使用容易理解的 if、else、for 迴圈。
3. 使用 async/await 處理 Fetch。
4. 使用 try/catch 處理非同步錯誤。
5. 函式名稱必須能反映其功能。
6. 適當使用 const 與 let。
7. 不為了減少行數而使用複雜語法。
8. 不使用不必要的高階函式、Class 或設計模式。
9. 不重複撰寫登入及身分辨識邏輯。
10. 共用功能集中於 auth.js。
11. 各頁面的事件處理集中於對應的頁面 JS。
12. 在重要函式及容易混淆的地方加入繁體中文註解。
13. 不使用任何第三方 JavaScript 套件。

## 十二、未來後端串接考量

目前 login() 使用 Fetch 讀取本機 JSON。

未來正式版本預計改為：

POST /api/auth/login

後續應由 Express.js：

- 接收 Email 與密碼。
- 查詢 MongoDB。
- 驗證密碼雜湊。
- 建立登入憑證。
- 驗證使用者身分及權限。

本階段應盡量將模擬登入的資料讀取及帳號比對集中在 auth.js 的 login() 中。

如此未來改為呼叫後端 API 時，不需要重新撰寫所有頁面的登入操作。

不得宣稱本階段已具備正式的安全認證機制。

前端 JSON、sessionStorage 與 hidden 屬性皆可被使用者讀取或修改，因此只能作為開發展示。

## 十三、執行與測試環境

由於 Fetch 讀取本機 JSON 時，直接透過 file:// 開啟 HTML 可能遭到瀏覽器限制，因此應使用本機 HTTP Server。

可以使用 VS Code Live Server。

或者在 frontend 資料夾執行：

```bash
python -m http.server 5500
```

再透過瀏覽器開啟：

http://localhost:5500/login.html

不需要為此額外建立 Express.js 後端。

## 十四、測試要求

完成後使用瀏覽器實際測試以下項目：

| 測試項目 | 預期結果 |
|---|---|
| 教師帳號登入 | 成功進入首頁 |
| 學生帳號登入 | 成功進入首頁 |
| 錯誤 Email | 顯示登入失敗 |
| 錯誤密碼 | 顯示登入失敗 |
| JSON 讀取失敗 | 顯示系統錯誤 |
| 教師登入首頁 | 只顯示教師及共用功能 |
| 學生登入首頁 | 只顯示學生及共用功能 |
| 首頁重新整理 | 保留登入狀態 |
| 首頁進入課程頁 | 保留使用者身分 |
| 教師進入課程頁 | 顯示教師專屬功能 |
| 學生進入課程頁 | 隱藏教師專屬功能 |
| 未登入直接開啟首頁 | 跳轉登入頁 |
| 未登入直接開啟課程頁 | 跳轉登入頁 |
| 已登入再次開啟登入頁 | 跳轉首頁 |
| 登出 | 清除登入狀態並返回登入頁 |
| 登出後返回受保護頁面 | 重新檢查登入狀態 |
| 登入與註冊切換 | 正常顯示對應表單 |
| 嘗試註冊 | 提示功能尚未開放 |
| 密碼顯示切換 | 正常切換 |
| sessionStorage 檢查 | 不包含密碼 |
| Console 檢查 | 無非預期 JavaScript 錯誤 |

應特別檢查瀏覽器上一頁、下一頁或頁面快取是否造成登出後仍顯示舊介面，必要時透過 pageshow 事件重新檢查登入狀態。

若某項測試無法執行，請標記為尚未驗證，不得直接宣稱通過。

## 十五、完成後回報

提供：

1. 最終資料夾結構。
2. 新增及修改的檔案清單。
3. 每個 JavaScript 檔案的用途。
4. auth.js 的函式列表及用途。
5. 登入、登出及頁面跳轉流程。
6. 教師與學生的身分辨識方式。
7. sessionStorage 的資料格式。
8. 兩組範例帳號。
9. 本機啟動方式。
10. 實際測試結果。
11. 尚未完成的功能。
12. 未來串接 Express API 時需要修改的部分。
13. 任何自行決定的命名、路徑或介面規格。

不要自行增加非核心功能。

不要修改共用 CSS 或其他成員的程式。

不要自行建立 Git Commit、Push 或合併至 main 分支。

請直接在目前的專案內完成上述功能，以最小程度修改既有 HTML，並確保 JavaScript 程式碼簡單、清楚且容易學習。