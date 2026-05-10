# 電子簽約系統

這是一套 Node.js + Express + SQLite 版線上電子簽約系統，包含使用者前台簽約頁、管理員後台與本機 SQLite 資料庫。

## 使用方式

先安裝套件：

```bash
npm install
```

啟動本機伺服器：

```bash
npm start
```

## Docker 本機啟動

確認已安裝並開啟 Docker Desktop 後，在專案資料夾執行：

```bash
docker compose up --build
```

啟動後可開啟：

- 前台簽約：`http://localhost:3000/`
- 管理員登入：`http://localhost:3000/login.html`
- 管理後台：`http://localhost:3000/admin.html`

若要背景執行：

```bash
docker compose up -d --build
```

停止服務：

```bash
docker compose down
```

SQLite 資料會掛載到本機：

```text
data/contracts.db
```

啟動後用瀏覽器開啟：

- 前台簽約：`http://localhost:3000/`
- 管理後台：`http://localhost:3000/admin.html`
- 管理員登入：`http://localhost:3000/login.html`

本機預設登入帳密：

```text
帳號：admin
密碼：admin123
```

## 部署設定

部署到 VPS 前，請建立 `.env`，可先複製 `.env.example`：

```bash
cp .env.example .env
```

產生管理員密碼雜湊：

```bash
npm run hash-password -- your-secure-password
```

把輸出的雜湊填入 `.env`：

```text
SESSION_SECRET=請改成一串很長的隨機字串
ADMIN_USERNAME=admin
ADMIN_PASSWORD_HASH=上一步產生的bcrypt雜湊
NODE_ENV=production
PORT=3000
COOKIE_SECURE=true
COOKIE_DOMAIN=.bfcontract.site
PUBLIC_ORIGIN=https://bfcontract.site
LOGIN_ORIGIN=https://login.bfcontract.site
ADMIN_ORIGIN=https://admin.bfcontract.site
```

## 正式網域

正式部署預設三個網域：

- 前台：`https://bfcontract.site`
- 登入：`https://login.bfcontract.site`
- 後台：`https://admin.bfcontract.site`

DNS 需要設定三筆 A Record 到 VPS IP：

```text
@      -> VPS IP
login  -> VPS IP
admin  -> VPS IP
```

如果使用 Caddy，專案內的 `Caddyfile` 已包含三個網域的反向代理設定。

## 功能

- 顯示合約內容。
- 乙方可填寫姓名與身分證字號。
- 合約生效日固定為當日，合約金額固定為 `5000`，使用者不可修改。
- 支援手機觸控與滑鼠電子簽名。
- 送出前必須填寫姓名、身分證字號、完成電子簽名，並勾選完整同意聲明。
- 管理後台提供合約列表、搜尋、合約預覽與列印 HTML。
- 管理後台需登入後才能使用，合約查詢 API 也會檢查登入狀態。
- 後台提供漢堡選單，可切換簽屬紀錄、後台管理者清單與登出。
- 總權限帳號可新增員工登入帳號、刪除員工帳號與修改密碼。

## 資料存放位置

前台送出後會呼叫後端 API，合約資料會存進 SQLite 資料庫檔：

```text
data/contracts.db
```

管理員登入 session 也會存於同一個 SQLite 檔。`data/` 已加入 `.gitignore`，避免把正式資料誤傳到版本庫。若要正式上線，建議同時設定 HTTPS、反向代理、資料庫備份與合約 PDF 產生流程。
