# MiniClass 主控指令速查表

本頁指令預設讀取 `.env`。管理 Render 使用的測試資料庫時，請改用 [雲端測試環境管理指令](admin-staging.md)。

在專案根目錄使用 PowerShell。請替換 `使用者ID`、`學生ID`、`課號`、關鍵字與範例日期。課號使用 `CS310` 這類編號。

## 帳號查詢與註冊審核

| 功能 | 指令 |
| --- | --- |
| 查看帳號指令說明 | `npm.cmd run user -- help` |
| 列出所有帳號及狀態 | `npm.cmd run user -- list` |
| 搜尋學號、教職員編號、姓名、Email 或 ID | `npm.cmd run user -- search "關鍵字"` |
| 查看帳號管理紀錄 | `npm.cmd run user -- history 使用者ID` |
| 列出師生待審申請與期限 | `npm.cmd run user -- pending` |
| 預覽核准申請 | `npm.cmd run user -- approve 使用者ID` |
| 核准申請並開放登入 | `npm.cmd run user -- approve 使用者ID --confirm` |
| 預覽退回申請 | `npm.cmd run user -- reject 使用者ID` |
| 退回申請並釋出編號和 Email | `npm.cmd run user -- reject 使用者ID --confirm` |
| 預覽過期的待審申請 | `npm.cmd run user -- cleanup-expired` |
| 清除所有過期的待審申請 | `npm.cmd run user -- cleanup-expired --confirm` |

## 帳號管理

| 功能 | 指令 |
| --- | --- |
| 預覽停用帳號 | `npm.cmd run user -- disable 使用者ID` |
| 停用帳號並撤銷登入，取消學生待分發登記 | `npm.cmd run user -- disable 使用者ID --confirm` |
| 預覽恢復帳號 | `npm.cmd run user -- enable 使用者ID` |
| 恢復帳號 | `npm.cmd run user -- enable 使用者ID --confirm` |
| 預覽強制登出 | `npm.cmd run user -- logout 使用者ID` |
| 強制該帳號從所有裝置登出 | `npm.cmd run user -- logout 使用者ID --confirm` |
| 預覽重設密碼 | `npm.cmd run user -- reset-password 使用者ID` |
| 撤銷登入並核發 30 分鐘內有效的一次性臨時密碼 | `npm.cmd run user -- reset-password 使用者ID --confirm` |

## 開課與選課時段（GMT+8）

手動開關會取代原排程。排程最後的數字為重複間隔天數，省略時只執行一次。

| 功能 | 指令 |
| --- | --- |
| 查看開課與選課時段 | `npm.cmd run period -- status` 或 `npm.cmd run period` |
| 立即開放教師開課及調整名額 | `npm.cmd run period -- create open` |
| 立即關閉教師開課及調整名額 | `npm.cmd run period -- create close` |
| 設定單次開課時段 | `npm.cmd run period -- create schedule "2027-03-01 09:00" "2027-03-01 17:00"` |
| 設定每 7 天重複開課 | `npm.cmd run period -- create schedule "2027-03-01 09:00" "2027-03-01 17:00" 7` |
| 立即開放學生登記與取消 | `npm.cmd run period -- select open` |
| **立即截止並分發，超額時抽籤** | `npm.cmd run period -- select close` |
| 設定單次選課時段 | `npm.cmd run period -- select schedule "2027-03-02 09:00" "2027-03-02 17:00"` |
| 設定每 7 天重複選課 | `npm.cmd run period -- select schedule "2027-03-02 09:00" "2027-03-02 17:00" 7` |

## 課程名單管理

| 功能 | 指令 |
| --- | --- |
| 查看名單指令說明 | `npm.cmd run roster -- help` |
| 列出課號、課名及修課人數 | `npm.cmd run roster -- courses` |
| 查看正式修課名單及學生 ID | `npm.cmd run roster -- list 課號` |
| 預覽代辦退選 | `npm.cmd run roster -- withdraw 課號 學生ID` |
| 代辦學生退選，記錄為「已退選」 | `npm.cmd run roster -- withdraw 課號 學生ID --confirm` |
| 預覽管理移除 | `npm.cmd run roster -- remove 課號 學生ID` |
| 從正式名單移除學生，記錄為「已移除」 | `npm.cmd run roster -- remove 課號 學生ID --confirm` |

## 資料庫、伺服器與測試

| 功能 | 指令 |
| --- | --- |
| 依鎖定檔安裝相依套件 | `npm.cmd ci` |
| 檢查 MongoDB 連線及讀取權限 | `npm.cmd run db:check` |
| 建立索引，補齊範例帳號與課程 | `npm.cmd run db:seed` |
| 使用既有範例帳號補齊範例課程 | `npm.cmd run db:seed:courses` |
| 啟動本機伺服器 | `npm.cmd start` |
| 停止本機伺服器 | 在伺服器視窗按 `Ctrl+C` |
| 使用獨立臨時 MongoDB 執行自動測試 | `npm.cmd test` |
