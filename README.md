# CrateFlow

**純前端 Local-First Spotify 動態曲庫分析、多條件交集篩選、卡拉 OK 同步歌詞與自訂佇列連播播放器**

- **線上使用（GitHub Pages）**：https://akira9478.github.io/crateflow/

---

## 專案簡介

**CrateFlow** 是一款採用 **Local-First（本地優先）** 架構設計的純前端 Spotify 曲庫分析與自訂佇列播放器。所有曲庫、歌單索引、標籤與播放佇列皆儲存於使用者瀏覽器的 IndexedDB，無需自建後端伺服器，也不會要求輸入 Spotify Client Secret。

### 核心功能

- **Local-First IndexedDB 四表解耦儲存**：
  - 將歌曲本體（`tracks_master`）與來源清單（`sources_index`）、快捷篩選組合（`saved_views`）、自訂播放佇列（`custom_queues`）分離儲存；同一首歌跨歌單共用音訊特徵與自訂標籤，支援移除任意來源（含示範清單）與完整 **JSON 備份匯出／還原**。
- **三階段背景 Web Worker 斷點分析管線**（`src/workers/enrich.worker.js`）：
  1. **Spotify Artists 批次曲風查詢**（50 首/批）
  2. **ReccoBeats 免費音訊特徵補齊**（BPM 節奏、Energy 能量、Danceability、Valence、Acousticness、Instrumentalness，免金鑰）
  3. **MusicBrainz 免費免 Key 標籤與國籍碼補強**（預設啟用，支援別名查詢與 1 req/秒自動限流；亦可切換為 Last.fm 或關閉），嚴謹歸類為 **6 大文化圈**（日系、華語、韓系、歐美、純器樂、未分類——無足夠依據絕不硬猜）與 **4 大能量情境**，支援隨時暫停、斷點續跑與「**補跑缺標籤**」。
- **多維度交集篩選與細分標籤列表**：
  - 支援多來源清單池聯集、動態計算各維度剩餘曲數、**曲風與標籤動態多選列（完整並列 Spotify · MusicBrainz · `#自訂標籤`）**、文化圈、能量情境、BPM 雙滑桿區間、加入日期區間、本命歌手、關鍵字搜尋與「**排除已按讚（新歌挖寶）**」，搭配 60fps 虛擬捲動清單。
- **個人排行榜與洞察分析**：
  - 提供本地曲庫統計（文化圈佔比、能量情境佔比、**熱門曲風與標籤榜**、本命歌手總榜、跨歌單重複霸榜、大眾熱門 vs 冷門寶藏榜）以及手動拉取 Spotify API 個人循環榜（近 4 週 / 6 個月 / 歷年總榜）並依文化圈、能量與曲風標籤交叉過濾。
- **Spotify 原生多曲目佇列連播 ＋ 底部浮動卡拉 OK 歌詞**：
  - 播放時直接將接下來最多 50 首自訂佇列送入 Spotify 原生連播，切背景分頁或用手機 App 皆不斷線；支援桌面瀏覽器 **Web Playback SDK**、**iOS Spotify Connect 遙控** 與未登入／Free 帳號 **Embed 試聽模式**，並提供拖曳排序、洗牌與插播下一首。
  - 串接開源免費 **LRCLIB API**，在畫面下方浮動顯示雙行 KTV 風格卡拉 OK 字幕（即時掃色高亮、間奏斷點偵測、點擊下一句跳轉與 `±0.5s` 時間軸微調）。

---

## 技術棧

| 類別 | 技術 / 套件 |
| :--- | :--- |
| **前端框架** | React 19、TypeScript 7 |
| **建置工具** | Vite 8 (`@vitejs/plugin-react`)、ES Module Web Worker |
| **樣式與圖示** | Tailwind CSS v4 (`@tailwindcss/vite`)、Lucide Icons (`lucide-react`) |
| **本地儲存** | 瀏覽器原生 IndexedDB (`crateflow_spotify_db`) + `localStorage` |
| **外部串接** | Spotify Web API & Web Playback SDK (OAuth 2.0 PKCE)、ReccoBeats API、MusicBrainz API（免費免 Key）、LRCLIB 同步歌詞 API、Last.fm API（選配） |

---

## 使用者連線 Spotify 步驟

> - **Spotify Free**：可同步按讚歌曲、匯入個人歌單、分析曲風與 BPM、多條件篩選與 Embed 單曲試聽。
> - **Spotify Premium**：完整解鎖瀏覽器內建連播、進度條拖曳、跨裝置遙控與卡拉 OK 即時對軸歌詞。

1. 開啟 CrateFlow，點擊右上角「**登入 Spotify**」開啟設定視窗（內建可摺疊 4 步驟教學），點擊第 1 欄右側「**複製**」取得 Redirect URI（例如 `https://akira9478.github.io/crateflow/`，結尾 `/` 不可省略）。
2. 前往 [Spotify Developer Dashboard](https://developer.spotify.com/dashboard) 登入並點擊 **Create app**：
   - 名稱與簡介任意填寫。
   - **Redirect URIs** 貼上剛剛複製的網址並按 **Add**。
   - 勾選 **Web API** 與 **Web Playback SDK**，捲動到最底部點擊 **Save**。
3. 進入該 App 的 **Settings**，複製 **Client ID**（不需要 Client Secret）貼回 CrateFlow 設定視窗第 2 欄。
4. 第 3 欄「曲風標籤來源」保持預設的 **MusicBrainz (免費)** 即可，最後點擊右下角「**彈窗登入 Spotify**」（或「整頁導向登入」）同意授權。

> **Spotify 2026 開發模式權限提醒**
> - 新建的 Spotify App 預設為 Development Mode，僅允許 App 擁有者（以及 Dashboard → User Management 名單中最多 25 位使用者）登入。
> - 依 Spotify 2026 Web API 規範，歌單匯入使用 `/playlists/{id}/items` 端點，開發模式下僅可讀取**你自己建立或具協作權限**的歌單；可在匯入視窗直接從「我的 Spotify 歌單」一鍵挑選。

---

## 本地開發

### 1. 環境需求

- **Node.js** `>= 20.x`（建議 LTS 版本）
- **npm** `>= 10.x`

### 2. 安裝與啟動

```bash
npm install
npm run dev
```

啟動後預設監聽 `http://127.0.0.1:3000`（本地測試 Spotify OAuth 建議使用 `http://127.0.0.1:3000/` 作為 Redirect URI）。

### 3. 環境變數（選配）

所有金鑰皆可在執行階段透過設定視窗輸入（存於瀏覽器 `localStorage`），如需透過環境變數預設，可複製範本：

```bash
cp .env.example .env.local
```

| 變數名稱 | 必填 | 說明 |
| :--- | :---: | :--- |
| `VITE_SPOTIFY_CLIENT_ID` | 選配 | Spotify Developer App 的 Client ID（公開 SPA PKCE，無需 Client Secret）。 |
| `VITE_LASTFM_API_KEY` | 選配 | 僅在改用 Last.fm 作為第三層標籤來源時需要；預設使用免費免 Key 的 MusicBrainz。 |

### 常用指令

| 指令 | 說明 |
| :--- | :--- |
| `npm run dev` | 啟動本地 Vite 開發伺服器（預設埠號 `3000`） |
| `npm run lint` | 執行 TypeScript 靜態型別檢查（`tsc --noEmit`） |
| `npm run build` | 打包正式環境前端靜態檔案與 Web Worker 至 `dist/` |
| `npm run preview` | 於本地預覽 `dist/` 打包結果 |
| `npm run clean` | 清除 `dist/` 建置產物 |

---

## 部署至 GitHub Pages

本專案已內建 GitHub Actions 自動部署流程（[`.github/workflows/deploy.yml`](./.github/workflows/deploy.yml)），`vite.config.ts` 於 `GITHUB_ACTIONS` 環境會自動切換 `base: '/crateflow/'`：

1. 前往 GitHub Repository **Settings → Pages → Build and deployment**，將 **Source** 設為 **GitHub Actions**。
2. 推送至 `main` 分支（或於 Actions 分頁手動觸發）即會自動執行 `npm install`、`npm run lint`、`npm run build` 並發布至 `https://<username>.github.io/crateflow/`。
3. （選配）可在 Repo **Settings → Secrets and variables → Actions → Variables** 設定公開的 `VITE_SPOTIFY_CLIENT_ID`；**請勿**將私人 `VITE_LASTFM_API_KEY` 設為公開建置變數。

---

## 專案結構

```text
crateflow/
├── .agents/skills/crateflow-dev/ # Workspace Agent 開發與環境檢查技能
├── .github/workflows/deploy.yml  # GitHub Pages 自動建置與部署流程
├── src/
│   ├── components/
│   │   ├── ChartsInsightsTab.tsx # 個人排行榜（含熱門曲風與標籤榜、API 循環榜）
│   │   ├── EditTrackModal.tsx    # 單曲文化圈、能量、原始曲風與自訂標籤編輯
│   │   ├── FilterMixTab.tsx      # 多維度交集篩選面板與 60fps 虛擬捲動清單
│   │   ├── ImportPlaylistModal.tsx # 個人歌單清單挑選與 URL 匯入視窗
│   │   ├── KaraokeLyricsBar.tsx  # 底部浮動卡拉 OK 同步字幕列
│   │   ├── QueuePlayerPanel.tsx  # 拖曳自訂佇列與三模式播放器面板
│   │   ├── SpotifySettingsModal.tsx # 內建 4 步驟教學的 PKCE 與標籤來源設定視窗
│   │   └── TrackCover.tsx        # 專輯封面與文化圈色塊預設封面
│   ├── data/demo-tracks.json     # 首次啟動示範曲庫（可於來源池移除）
│   ├── db/indexedDb.ts           # IndexedDB 四表封裝與完整 JSON 備份匯出入
│   ├── hooks/useSpotifyPlayer.ts # Web Playback SDK / Connect 遙控 / Embed 控制
│   ├── services/
│   │   ├── lyricsApi.ts          # LRCLIB 同步歌詞查詢與 LRC 斷點解析器
│   │   ├── spotifyApi.ts         # Spotify Web API（增量同步、/items 歌單匯入、連播控制）
│   │   └── spotifyAuth.ts        # Spotify OAuth 2.0 PKCE 授權與設定存取
│   ├── types/music.ts            # 曲目、篩選條件、佇列與認證型別定義
│   ├── utils/
│   │   ├── classifier.ts         # 嚴謹文化圈（含未分類）與能量情境分類規則
│   │   └── filterEngine.ts       # 跨維度交集計數與曲風標籤 Facet 計算引擎
│   ├── workers/enrich.worker.js  # 三階段背景分析 Worker（Spotify + ReccoBeats + MusicBrainz/Last.fm）
│   ├── App.tsx                   # 主應用狀態整合與雙欄響應式佈局
│   ├── index.css                 # Tailwind CSS v4 設定與雙向 Range Slider 樣式
│   └── main.tsx                  # React 應用掛載入口
├── .env.example                  # 環境變數設定範本
├── index.html                    # HTML 入口檔案
├── package.json                  # 套件依賴與指令腳本
├── tsconfig.json                 # TypeScript 編譯設定
└── vite.config.ts                # Vite 與 Tailwind CSS v4 打包設定
```
