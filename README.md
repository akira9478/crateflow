<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://ai.google.dev/static/site-assets/images/share-ais-513315318.png" />

# CrateFlow

**純前端 Local-First Spotify 動態曲庫分析、多條件交集篩選與自訂佇列連播播放器**

[在 Google AI Studio 檢視應用程式](https://ai.studio/apps/19fe427c-d87d-48a1-abf6-9d4a907c2c9a)
</div>

---

## 專案簡介

**CrateFlow** 是一款採用 **Local-First（本地優先）** 架構設計的純前端 Spotify 曲庫管理工具與自訂佇列播放器。開箱內建 20 首跨文化示範曲庫（Demo Pool）與試聽模式，並支援透過 **Spotify OAuth 2.0 PKCE** 直接在瀏覽器端安全授權，無需任何後端伺服器即可增量同步按讚歌曲、匯入歌單、在背景執行三階段音訊與曲風分析，並進行多維度交集篩選與連播排程。

### 核心功能

- **Local-First IndexedDB 四表解耦儲存**：
  - 將歌曲本體（`tracks_master`）與來源歌單（`sources_index`）、快捷篩選組合（`saved_views`）、自訂播放佇列（`custom_queues`）分離儲存；同一首歌跨歌單共用音訊特徵與自訂標籤，並支援完整 **JSON 備份匯出 / 還原**。
- **三階段背景 Web Worker 斷點分析管線**（`enrich.worker.js`）：
  1. **Spotify Artists 批次曲風查詢**（50 首/批）
  2. **ReccoBeats 音訊特徵補齊**（BPM 節奏、Energy 能量、Danceability、Valence、Acousticness、Instrumentalness，免金鑰批次查詢）
  3. **MusicBrainz（預設免費免 Key）或 Last.fm 社群標籤補強**（自動限流與快取）與規則引擎自動歸類為 **5 大文化圈**（日系、華語、韓系、歐美、純器樂）及 **4 大能量情境**（高燃/運動、輕快/律動、專注/純音樂、深夜/舒緩），支援隨時暫停與跨重整斷點續跑。
- **多來源交集篩選與虛擬捲動清單**：
  - 支援多歌單來源池聯集、動態計算各維度剩餘曲數、BPM 雙滑桿區間、加入日期區間、關鍵字搜尋與「**排除已按讚（新歌挖寶）**」，搭配 60fps 虛擬捲動清單流暢瀏覽數千首曲目。
- **個人排行榜與洞察分析**：
  - 提供本地曲庫統計（文化圈佔比、能量情境佔比、本命歌手榜、跨歌單重複霸榜、大眾熱門 vs 冷門寶藏榜）及手動拉取 Spotify API 個人循環榜（近 4 週 / 6 個月 / 歷年總榜）交叉過濾。
- **三模式智慧佇列播放器**：
  - **Embed 試聽模式**：免登入或 Spotify Free 帳號可直接試聽，開箱即用。
  - **Web Playback SDK 連播模式**：Spotify Premium 桌面/Android 瀏覽器內建完整單曲自動無縫連播與進度拖曳。
  - **iOS Spotify Connect 遙控模式**：自動偵測 iOS 裝置並輪詢控制手機 Spotify App 自動推進自訂佇列，同時支援拖曳排序、洗牌與插播下一首。

---

## 技術棧

| 類別 | 技術 / 套件 |
| :--- | :--- |
| **前端框架** | React 19、TypeScript 7 |
| **建置工具** | Vite 8 (`@vitejs/plugin-react`)、ES Module Web Worker |
| **樣式與圖示** | Tailwind CSS v4 (`@tailwindcss/vite`)、Lucide Icons (`lucide-react`) |
| **本地儲存** | 瀏覽器原生 IndexedDB (`crateflow_spotify_db`) + `localStorage` |
| **外部串接** | Spotify Web API & Web Playback SDK (OAuth 2.0 PKCE)、ReccoBeats API、MusicBrainz API（免費免 Key）/ Last.fm API（選配） |

---

## 快速開始（本地開發）

### 1. 環境需求

- **Node.js** `>= 20.x`（建議 LTS 版本）
- **npm** `>= 10.x`
- **Spotify 帳號**（選配；未登入時仍可使用內建 Demo 曲庫與 Embed 試聽，完整連播需 Spotify Premium）

### 2. 安裝依賴套件

```bash
npm install
```

### 3. 設定環境變數（選配）

複製環境變數範本建立 `.env.local`：

```bash
cp .env.example .env.local
```

> 所有金鑰皆為選配；即使不建立 `.env.local`，啟動後也可隨時點擊畫面右上角「**登入 Spotify**」在設定視窗填入（僅儲存在瀏覽器本地 `localStorage`）。

| 變數名稱 | 必填 | 說明 |
| :--- | :---: | :--- |
| `VITE_SPOTIFY_CLIENT_ID` | 選配 | Spotify Developer App 的 Client ID（採用 PKCE 公開授權，無需 Client Secret）。 |
| `VITE_LASTFM_API_KEY` | 選配 | Last.fm 免費 API Key，用於背景分析第 3 階段補充社群標籤。 |

#### Spotify Developer Dashboard 設定步驟

1. 前往 [Spotify Developer Dashboard](https://developer.spotify.com/dashboard) 建立一個新 App。
2. 開啟 CrateFlow 點擊右上角「**登入 Spotify**」，複製視窗內自動計算的 **Redirect URI**（注意本地端依 Spotify 新規建議使用 `http://127.0.0.1:3000/`，正式環境如 GitHub Pages 則為 `https://<帳號>.github.io/crateflow/`，結尾斜線須完全一致），加入 Dashboard 的 **Redirect URIs** 並儲存。
3. 若 App 處於預設的 Development Mode，請確認登入的 Spotify 帳號已加入 Dashboard 的 **User Management** 名單。
4. 複製 **Client ID** 貼回設定視窗，點擊「彈窗登入 Spotify」或「整頁導向登入」。

### 4. 啟動開發伺服器

```bash
npm run dev
```

啟動後預設監聽 `http://127.0.0.1:3000`（`0.0.0.0:3000`）。

---

## 部署至 GitHub Pages

本專案已內建 GitHub Actions 自動部署流程（[`.github/workflows/deploy.yml`](./.github/workflows/deploy.yml)）並設定好 GitHub Pages 子路徑打包（`vite.config.ts` 於 `GITHUB_ACTIONS` 環境自動切換 `base: '/crateflow/'`）：

1. **啟用 GitHub Pages**：
   前往 GitHub Repository **Settings → Pages → Build and deployment**，將 **Source** 設為 **GitHub Actions**。
2. **推送至 `main` 分支**：
   推送後會自動執行 `npm install`、`npm run lint`、`npm run build` 並發布至 `https://<username>.github.io/crateflow/`（亦可於 Actions 分頁手動觸發 `workflow_dispatch`）。
3. **（選配）預填 Spotify Client ID**：
   可在 Repo **Settings → Secrets and variables → Actions → Variables** 新增 `VITE_SPOTIFY_CLIENT_ID`，或留空讓使用者直接於網頁右上角設定介面輸入。
4. **新增正式網址 Redirect URI**：
   將 `https://<username>.github.io/crateflow/`（含結尾 `/`）加入 [Spotify Developer Dashboard](https://developer.spotify.com/dashboard) 的 Redirect URIs。
5. **避免將私人 API Key 打包進公開前端**：
   請勿將個人的 `VITE_LASTFM_API_KEY` 設為公開建置變數（`VITE_*` 會明碼編入前端 JS），建議部署後直接在個人瀏覽器的設定介面輸入。

---

## 常用指令

| 指令 | 說明 |
| :--- | :--- |
| `npm run dev` | 啟動本地 Vite 開發伺服器（預設埠號 `3000`） |
| `npm run lint` | 執行 TypeScript 靜態型別檢查（`tsc --noEmit`） |
| `npm run build` | 打包正式環境前端靜態檔案與 Web Worker 至 `dist/` |
| `npm run preview` | 於本地預覽 `dist/` 打包結果 |
| `npm run clean` | 清除建置產物 |

---

## 專案結構

```text
crateflow/
├── .agents/
│   └── skills/
│       └── crateflow-dev/        # Antigravity Agent 專案開發與檢查技能
├── src/
│   ├── components/               # 篩選面板、統計排行榜、佇列播放器與設定視窗元件
│   ├── data/demo-tracks.json     # 開箱預設 20 首跨文化示範曲庫
│   ├── db/indexedDb.ts           # IndexedDB 四表封裝、Demo 初始化與 JSON 備份匯出入
│   ├── hooks/useSpotifyPlayer.ts # Embed / Web Playback SDK / iOS Connect 三模式播放控制
│   ├── services/                 # Spotify OAuth 2.0 PKCE 認證與 Web API 增量同步/匯入服務
│   ├── types/music.ts            # 曲目、篩選條件、佇列與認證型別定義
│   ├── utils/                    # 多維度交集篩選引擎與文化圈/能量情境分類器
│   ├── workers/enrich.worker.js  # 背景三階段曲風、ReccoBeats 音訊特徵與 Last.fm 斷點分析 Worker
│   ├── App.tsx                   # 主應用狀態整合與雙欄響應式佈局
│   ├── index.css                 # Tailwind CSS v4 設定、字體變數與雙向 Range Slider 樣式
│   └── main.tsx                  # React 應用掛載入口
├── .env.example                  # 環境變數設定範本
├── index.html                    # HTML 入口檔案
├── package.json                  # 套件依賴與指令腳本
├── tsconfig.json                 # TypeScript 編譯設定
└── vite.config.ts                # Vite 與 Tailwind CSS v4 打包設定
```
