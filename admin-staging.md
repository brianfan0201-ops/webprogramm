# MiniClass 雲端測試環境管理指令

在 VS Code 開啟專案根目錄，用 PowerShell 執行。指令從本機直接連到 MongoDB Atlas，Render 休眠時也能操作。請先確認 Render 和本機 `.env.staging` 指向同一個 Atlas 叢集與資料庫。

## 先確認目標

```powershell
npm.cmd run db:check:staging
```

看到「已確認可讀取 miniclass_staging.users」再操作。這一步只測試連線和讀取權限，無法確認 Render 的實際設定。

- [package-staging.json](package-staging.json) 定義指令和目標資料庫。[package.json](package.json) 提供 npm 入口。帳密只放在本機 `.env.staging`，不要提交到 Git。
- `:staging` 指令只使用 `.env.staging` 的 `MONGODB_URI` 和 `MONGODB_DB`。檔案缺失或資料庫名稱不符就會停止，不會改讀 `.env`。請另外核對 URI 中的叢集主機名稱。
- [原版指令](ADMIN.md) 預設使用 `.env`。操作雲端時請保留 `:staging`，以及參數前的 `--`。
- 首次使用請安裝 Node.js 22.9 以上並執行 `npm.cmd ci`。若連線失敗，確認 Atlas 的 IP Access List 包含管理電腦目前的對外 IP。

## 審核新帳號

先列出申請，輸入表格中的使用者 ID，預覽申請人資料。

```powershell
npm.cmd run user:staging -- pending
$userId = Read-Host '請輸入使用者 ID'
npm.cmd run user:staging -- approve $userId
```

確認姓名、學號或教職員編號及 Email 後，再單獨執行核准。

```powershell
npm.cmd run user:staging -- approve $userId --confirm
```

## 帳號查詢與管理

以下指令中的「使用者ID」、「學生ID」、「課號」和「關鍵字」請換成實際值。帳號異動與名單異動預設只預覽，核對後在同一行末尾加上 ` --confirm` 才會寫入。

| 操作 | 查詢或預覽指令 |
| --- | --- |
| 查看用法 | `npm.cmd run user:staging -- help` |
| 列出所有帳號及狀態 | `npm.cmd run user:staging -- list` |
| 搜尋姓名、編號、Email 或 ID | `npm.cmd run user:staging -- search "關鍵字"` |
| 查看帳號管理紀錄 | `npm.cmd run user:staging -- history 使用者ID` |
| 查看待審申請與期限 | `npm.cmd run user:staging -- pending` |
| 核准申請 | `npm.cmd run user:staging -- approve 使用者ID` |
| 退回申請並釋出編號與 Email | `npm.cmd run user:staging -- reject 使用者ID` |
| 清除所有逾期待審申請 | `npm.cmd run user:staging -- cleanup-expired` |
| 停用帳號、撤銷登入及取消待分發登記 | `npm.cmd run user:staging -- disable 使用者ID` |
| 恢復帳號 | `npm.cmd run user:staging -- enable 使用者ID` |
| 強制登出所有裝置 | `npm.cmd run user:staging -- logout 使用者ID` |
| 重設密碼並撤銷登入 | `npm.cmd run user:staging -- reset-password 使用者ID` |

重設密碼後，臨時密碼只顯示一次，限 30 分鐘內使用一次。請核實身分後私下交付。

## 開課與選課時段

**時段變更會直接生效，不需要 `--confirm`。** 手動開關會取代原排程。`select close` 會立即截止並分發，超額時抽籤。查詢狀態時也會補結算已截止的時段。

| 操作 | 指令 |
| --- | --- |
| 查看開課與選課狀態 | `npm.cmd run period:staging -- status` |
| 開放教師開課和調整名額 | `npm.cmd run period:staging -- create open` |
| 關閉教師開課和調整名額 | `npm.cmd run period:staging -- create close` |
| 開放學生登記和取消 | `npm.cmd run period:staging -- select open` |
| **截止選課並分發** | `npm.cmd run period:staging -- select close` |

排程使用台灣時間（GMT+8）。請將範例日期換成預計的起訖時間，保留雙引號。最後的數字表示每隔幾天重複，省略就只執行一次。

| 排程範例 | 指令 |
| --- | --- |
| 單次開課 | `npm.cmd run period:staging -- create schedule "2027-03-01 09:00" "2027-03-01 17:00"` |
| 每週選課 | `npm.cmd run period:staging -- select schedule "2027-03-02 09:00" "2027-03-02 17:00" 7` |

## 課程名單

| 操作 | 查詢或預覽指令 |
| --- | --- |
| 查看用法 | `npm.cmd run roster:staging -- help` |
| 列出課號、課名與修課人數 | `npm.cmd run roster:staging -- courses` |
| 查看正式名單與學生 ID | `npm.cmd run roster:staging -- list 課號` |
| 代辦退選，記錄為「已退選」 | `npm.cmd run roster:staging -- withdraw 課號 學生ID` |
| 管理移除，記錄為「已移除」 | `npm.cmd run roster:staging -- remove 課號 學生ID` |

核對課號及學生身分後，加上 `--confirm` 才會執行，例如 `npm.cmd run roster:staging -- withdraw 課號 學生ID --confirm`。

## 初始化範例資料

以下指令會直接寫入測試庫。只在需要示範資料時手動執行，請勿放進 Render 的建置或啟動指令。

| 操作 | 指令 |
| --- | --- |
| 補齊範例師生與課程，保留既有帳號密碼 | `npm.cmd run db:seed:staging` |
| 已有範例師生時，僅補齊範例課程 | `npm.cmd run db:seed:courses:staging` |

新帳號的隨機密碼只在終端機顯示一次。請在私人環境操作，避免分享含密碼的畫面。
