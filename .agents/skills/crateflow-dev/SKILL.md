---
name: crateflow-dev
description: >-
  Develops, configures, debugs, and validates the CrateFlow local-first Spotify
  library analyzer, multi-condition intersection filter, and custom queue player.
  Use this skill whenever implementing features, fixing bugs, configuring Spotify
  OAuth PKCE, Last.fm, ReccoBeats, or GitHub Pages deployment, or running builds
  and checks in the CrateFlow workspace.
---

# CrateFlow Development Skill

CrateFlow (`zh-Hant`) is a **pure-frontend, Local-First** React 19 + TypeScript + Vite 8 application for Spotify dynamic library analysis, multi-criteria intersection filtering, and custom queue continuous playback.

## 1. Pre-Flight Workspace Check

Before starting feature work, building, or debugging issues, run the workspace diagnostic script:

- Run [check-env.sh](./scripts/check-env.sh):
  `bash .agents/skills/crateflow-dev/scripts/check-env.sh`

## 2. Core Guardrails & Codebase Conventions

Follow these project-specific rules on every change (see [architecture.md](./references/architecture.md) for full store schemas, worker stages, and playback specs):

1. **Local-First IndexedDB & Decoupled Data Model**:
   - All persistent data lives in IndexedDB (`crateflow_spotify_db` v1: `tracks_master`, `sources_index`, `saved_views`, `custom_queues`) via `src/db/indexedDb.ts`.
   - Keep track metadata/enrichment (`tracks_master`) decoupled from playlist membership (`sources_index`). Re-syncing or removing a playlist must preserve `audio`, `rawGenres`, `customTags`, and `enrichStatus` on existing tracks.
   - Never auto-fetch Spotify APIs on page mount; all Spotify sync/import/top-track actions are explicitly user-triggered.
2. **Zero-Secret Auth & Public Deployment Safety**:
   - Spotify auth (`src/services/spotifyAuth.ts`) uses **OAuth 2.0 PKCE** (`S256`) with both popup `postMessage` and full-page redirect support. Never add a `client_secret`.
   - Resolve `Spotify Client ID` and `Last.fm API Key` from `localStorage` first (`crateflow_spotify_client_id`, `crateflow_lastfm_api_key`), falling back to `import.meta.env.VITE_*`.
   - For public static hosts (like GitHub Pages), remind users NOT to bake private keys (`VITE_LASTFM_API_KEY`) into public JS bundles; use the runtime Settings modal instead.
3. **Classifier & Worker Parity**:
   - Classification logic exists in both `src/utils/classifier.ts` (TypeScript, used on initial sync) and `src/workers/enrich.worker.js` (plain ES module worker, used during 3-stage background enrichment). **Whenever modifying culture/mood classification rules, update both files in lockstep.**
4. **Build, Alias & GitHub Pages Subpath Rules**:
   - `@/*` resolves to the **repository root** (`./*`), though `src/` internally uses clean relative imports.
   - In `vite.config.ts`, preserve the `copy-unbundled-src-assets` plugin and `DISABLE_HMR` server settings.
   - When configuring for GitHub Pages (`/crateflow/` subpath), ensure Vite `base` is set appropriately so bundled assets and `new Worker(new URL('./workers/enrich.worker.js', import.meta.url), { type: 'module' })` resolve under the subpath, and ensure `getRedirectUri()` normalizes any trailing `/index.html` to `/`.
5. **UI, Locale & Styling**:
   - UI copy is **Traditional Chinese (`zh-Hant`)**; dark mode is default (`crateflow_theme` in `localStorage` toggling `.dark` on `<html>` via Tailwind v4 `@custom-variant dark`).
   - Preserve surface tokens (`#0B0E11` / `#13171D` dark, `#F6F7F9` / `#FFFFFF` light, `emerald` accent) and `.font-mono-nums` (`JetBrains Mono` tabular numerals) for BPM, durations, and counts.

## 3. Standard Verification Workflow

1. **Install dependencies** (if `node_modules/` is absent; requires network access):
   `npm install`
2. **Type-check** after code edits:
   `npm run lint` (`tsc --noEmit`)
3. **Production build verification**:
   `npm run build`
4. **Dev server** (runs on `0.0.0.0:3000`; use `http://127.0.0.1:3000/` for Spotify loopback Redirect URI):
   `npm run dev`
