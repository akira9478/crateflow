---
name: crateflow-dev
description: >-
  Develops, configures, debugs, and validates the CrateFlow local-first Spotify
  library analyzer, multi-condition intersection filter, floating karaoke lyrics
  bar, and custom queue player. Use this skill whenever implementing features,
  fixing bugs, configuring Spotify OAuth PKCE, MusicBrainz, ReccoBeats, LRCLIB,
  or GitHub Pages deployment, or running builds and checks in the CrateFlow workspace.
---

# CrateFlow Development Skill

CrateFlow (`zh-Hant`) is a **pure-frontend, Local-First** React 19 + TypeScript + Vite 8 application for Spotify dynamic library analysis, multi-criteria intersection filtering, floating karaoke synced lyrics, and custom queue continuous playback.

## 1. Pre-Flight Workspace Check

Before starting feature work, building, or debugging issues, run the workspace diagnostic script:

- Run [check-env.sh](./scripts/check-env.sh):
  `bash .agents/skills/crateflow-dev/scripts/check-env.sh`

## 2. Core Guardrails & Codebase Conventions

Follow these project-specific rules on every change (see [architecture.md](./references/architecture.md) for full schemas, worker stages, Spotify 2026 API notes, and playback specs):

1. **Local-First IndexedDB & Decoupled Data Model**:
   - All persistent data lives in IndexedDB (`crateflow_spotify_db` v1: `tracks_master`, `sources_index`, `saved_views`, `custom_queues`) via `src/db/indexedDb.ts`.
   - Keep track metadata/enrichment (`tracks_master`) decoupled from playlist membership (`sources_index`). Removing any source (including demo sources, which sets `crateflow_demo_dismissed=1`) must preserve `tracks_master` data.
   - Never auto-fetch Spotify APIs on page mount; all sync/import/top-track actions are user-triggered.
2. **Spotify 2026 OAuth PKCE & API Rules**:
   - Spotify auth (`src/services/spotifyAuth.ts`) uses **OAuth 2.0 PKCE** (`S256`, no `client_secret`) with `user-read-private`, `playlist-read-private`, `playlist-read-collaborative`, `user-library-read`, `user-top-read`, `streaming`, `user-read-playback-state`, `user-modify-playback-state`.
   - Playlist import (`src/services/spotifyApi.ts`) MUST target **`GET /v1/playlists/{id}/items?additional_types=track`** (Spotify's 2026 endpoint; `/tracks` returns `403` in Development Mode) and read `entry.track ?? entry.item`.
   - `getRedirectUri()` normalizes trailing `/index.html` to `/` for GitHub Pages compatibility.
3. **Strict Non-Guessing Classifier & Worker Parity**:
   - `CultureCategory` includes `'未分類'`. Never force-guess bare CJK Hanzi/Kanji as `'華語'` or untagged tracks as `'歐美'`.
   - Classification logic exists in both `src/utils/classifier.ts` and `src/workers/enrich.worker.js`. **Update both files in lockstep.**
   - Default Stage 3 tag provider is **MusicBrainz** (free, keyless, artist+alias lookup with `country`/`area` mapping, 1 req / 1.1s).
4. **Native Multi-URI Playback & Karaoke Lyrics**:
   - Send up to 50 upcoming queue URIs via `playTrackUrisOnSpotify` (`PUT /v1/me/player/play`) so Spotify handles continuous playback natively, while `useSpotifyPlayer` syncs `currentIndex` and handles `stopPlayback()` on queue clear.
   - `src/services/lyricsApi.ts` preserves empty LRC timestamps (`[mm:ss.xx]`) as interlude break markers for `KaraokeLyricsBar.tsx`.
5. **Build & GitHub Pages Subpath**:
   - `vite.config.ts` sets `base: process.env.GITHUB_ACTIONS ? '/crateflow/' : '/'` for `https://akira9478.github.io/crateflow/`.
   - UI copy is **Traditional Chinese (`zh-Hant`)**, dark-first (`#0B0E11` / `#13171D`, emerald accent, `.font-mono-nums`).

## 3. Standard Verification Workflow

1. **Install dependencies** (if `node_modules/` is absent): `npm install`
2. **Type-check**: `npm run lint` (`tsc --noEmit`)
3. **Production build**: `npm run build`
4. **Dev server** (`0.0.0.0:3000`; use `http://127.0.0.1:3000/` for Spotify loopback): `npm run dev`
