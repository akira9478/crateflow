<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://ai.google.dev/static/site-assets/images/share-ais-513315318.png" />

# CrateFlow

**純前端 Local-First Spotify 動態曲庫分析、多條件交集篩選與自訂佇列連播播放器**

[在 Google AI Studio 檢視應用程式](https://ai.studio/apps/19fe427c-d87d-48a1-abf6-9d4a907c2c9a)
</div>

---

## 專案簡介

**CrateFlow** 是一款採用 **Local-First（本地優先）** 架構設計的純前端 Spotify 曲庫管理工具與自訂佇列播放器。透過瀏覽器端直接與 Spotify Web API / Playback 互動，無需自建後端伺服器儲存使用者資料，即可進行動態曲庫分析、多維度標籤與條件交集篩選，並建立流暢的自訂連播佇列。

### 核心特色

- **Local-First 純前端架構**：曲庫快取、篩選條件與自訂播放清單優先保存於瀏覽器本地端，兼顧隱私與回應速度。
- **Spotify OAuth 2.0 PKCE 安全授權**：採用公開 SPA 標準授權流程，**無需 `Client Secret`**；支援透過環境變數預設或直接在應用程式內的「設定（Settings）」介面動態填入 Client ID。
- **動態曲庫分析與多條件交集篩選**：針對龐大歌單與收藏曲目進行多條件交集過濾，快速挖掘符合情境的曲目（Crate Digging）。
- **Last.fm 社群標籤補充（選配）**：可串接免費 Last.fm API 取得社群曲目標籤（Community Track Tags），豐富曲風與情緒篩選維度。
- **自訂佇列連播體驗**：支援自由編排播放佇列與連續播放控制，搭配深色優先（Dark-First）與等寬數據字體介面設計。

---

## 技術棧

| 類別 | 技術 / 套件 |
| :--- | :--- |
| **前端框架** | React 19、TypeScript 7 |
| **建置工具** | Vite 8 (`@vitejs/plugin-react`) |
| **樣式與動畫** | Tailwind CSS v4 (`@tailwindcss/vite`)、Motion (`motion`)、Lucide Icons (`lucide-react`) |
| **字體配置** | Plus Jakarta Sans、Noto Sans TC（繁體中文）、JetBrains Mono（數據與時間軸） |
| **外部串接** | Spotify OAuth 2.0 PKCE、Last.fm API（選配）、Google GenAI SDK (`@google/genai`) |

---

## 快速開始

### 1. 環境需求

- **Node.js** `>= 20.x`（建議使用 LTS 版本）
- **npm** `>= 10.x`
- **Spotify 帳號**（若需使用完整串流連播控制，建議具備 Spotify Premium 權限）

> [!WARNING]
> **原始碼目錄檢查**：本專案入口 [`index.html`](./index.html) 指向 `/src/main.tsx`。若你剛從儲存庫 Clone 下來且目錄中尚未包含 `src/` 資料夾，請先從 [Google AI Studio 專案頁面](https://ai.studio/apps/19fe427c-d87d-48a1-abf6-9d4a907c2c9a) 匯出完整 `src/` 原始碼並放入專案根目錄後再啟動。

### 2. 安裝依賴套件

```bash
npm install
```

### 3. 設定環境變數

複製環境變數範本建立 `.env.local`：

```bash
cp .env.example .env.local
```

可依需求編輯 `.env.local`（所有前端環境變數皆為選配，未設定時亦可於執行階段調整或降級運作）：

| 變數名稱 | 必填 | 說明 |
| :--- | :---: | :--- |
| `VITE_SPOTIFY_CLIENT_ID` | 選配 | Spotify Developer App 的 Client ID（採用 OAuth 2.0 PKCE，不需 Secret）。若留空，啟動後可直接於 CrateFlow 的 **Settings UI** 中設定。 |
| `VITE_LASTFM_API_KEY` | 選配 | Last.fm 免費 API Key，用於補充曲目的社群標籤（Community Tags）。 |
| `GEMINI_API_KEY` | 選配 | Google Gemini API Key（供 AI Studio 整合或智慧曲庫輔助功能使用）。 |

#### Spotify Developer Dashboard 設定步驟

1. 前往 [Spotify Developer Dashboard](https://developer.spotify.com/dashboard) 建立一個新 App。
2. 在 App 設定的 **Redirect URIs** 新增本地開發網址（依實際啟動網址設定，例如 `http://localhost:3000` 或 `http://127.0.0.1:3000/`）。
3. 複製 **Client ID**，填入 `.env.local` 的 `VITE_SPOTIFY_CLIENT_ID`，或啟動網頁後於設定頁面貼上。

### 4. 啟動開發伺服器

```bash
npm run dev
```

啟動後預設監聽 `http://localhost:3000`（`0.0.0.0:3000`），於瀏覽器開啟即可使用。

---

## 常用指令

| 指令 | 說明 |
| :--- | :--- |
| `npm run dev` | 啟動本地 Vite 開發伺服器（預設埠號 `3000`，綁定 `0.0.0.0`） |
| `npm run lint` | 執行 TypeScript 靜態型別檢查（`tsc --noEmit`） |
| `npm run build` | 打包正式環境前端靜態檔案至 `dist/`（並自動同步 `src/assets`） |
| `npm run preview` | 於本地預覽 `dist/` 打包結果 |
| `npm run clean` | 清除建置產物（`dist/` 與 `server.js`） |

---

## 專案結構

```text
crateflow/
├── .agents/
│   └── skills/
│       └── crateflow-dev/    # Antigravity Agent 開發與維運輔助技能
├── src/                      # 前端應用程式原始碼（入口為 src/main.tsx）
│   └── assets/               # 靜態資源（建置時會保留路徑複製至 dist/src/assets）
├── .env.example              # 環境變數設定範本
├── index.html                # HTML 入口檔案（預設繁體中文與深色主題樣式）
├── metadata.json             # AI Studio 專案中繼資料描述
├── package.json              # 套件依賴與指令腳本
├── tsconfig.json             # TypeScript 編譯設定（支援 @/* 根目錄別名）
└── vite.config.ts            # Vite、Tailwind CSS v4 與靜態資源打包設定
```
