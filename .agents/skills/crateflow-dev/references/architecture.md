# CrateFlow Architecture & Domain Reference

## 1. IndexedDB Schema (`src/db/indexedDb.ts`)

Database: `crateflow_spotify_db` (Version `1`)

| Object Store | `keyPath` | Indexes / Purpose |
| :--- | :--- | :--- |
| `tracks_master` | `id` | Indexes: `enrichStatus`, `normalizedCulture`, `moodCategory`. Stores deduplicated `TrackMaster` records (`audio`, `rawGenres`, `customTags`, `enrichStatus`: `0 \| 1 \| 2`). |
| `sources_index` | `sourceId` | Stores `liked_songs`, imported Spotify playlists (`playlistId`), and seeded demo sources (`demo_pool`, `demo_workout_mix`) with `trackIds[]` and `addedDates`. |
| `saved_views` | `viewId` | Stores user-saved `FilterRules` presets (`快捷組合`), seeded with 4 default presets on empty DB. |
| `custom_queues` | `queueId` | Stores active playback queue (`active_queue`: `trackIds[]`, `currentIndex`). |

On first load when empty, `initializeLocalFirstStore()` seeds 20 cross-cultural tracks from `src/data/demo-tracks.json`, 2 demo sources, 4 presets, and a 5-track initial queue.

## 2. Three-Stage Background Enrichment Worker (`src/workers/enrich.worker.js`)

Instantiated in `src/App.tsx` via `new Worker(new URL('./workers/enrich.worker.js', import.meta.url), { type: 'module' })`. Writes checkpoints directly to IndexedDB `tracks_master` every 12–15 tracks and supports `START`, `PAUSE`, and `UPDATE_TOKEN` messages:

1. **Stage 1 (`spotify_artists`)**: Batches unique `artistIds` (50/request) against `GET https://api.spotify.com/v1/artists` (handles `429 Retry-After`) to populate `rawGenres`.
2. **Stage 2 (`reccobeats`)**: Batches `track.id`s (30/request, concurrency 3) against keyless `GET https://api.reccobeats.com/v1/audio-features` to populate `energy`, `tempo`, `valence`, `instrumentalness`, `acousticness`, `danceability`. Advances `enrichStatus` to `1` (if Last.fm needed) or `2`.
3. **Stage 3 (`musicbrainz` / `lastfm`)**: Configurable via `crateflow_tag_provider` (`musicbrainz` default free keyless, `lastfm`, or `none`). For `musicbrainz`, sequentially queries `https://musicbrainz.org/ws/2/recording` (with in-memory cached `artist` fallback) at 1 req / 1.1s with `503` backoff and checkpoints every 5 tracks. For `lastfm` (when `lastFmApiKey` is set), queries `https://ws.audioscrobbler.com/2.0/?method=track.getTopTags` (concurrency 3, min 300ms interval). Filters noisy tags, runs `classifyMood` + `classifyCulture` (`5` cultures: `日系 | 華語 | 韓系 | 歐美 | 純器樂`; `4` moods: `高燃 / 運動 | 輕快 / 律動 | 專注 / 純音樂 | 深夜 / 舒緩`), and sets `enrichStatus = 2`.

## 3. Faceted Intersection Filter Engine (`src/utils/filterEngine.ts`)

- Builds deduplicated `poolEntries` from selected `rules.sourceIds` (optionally excluding `liked_songs` when `excludeLiked` is enabled for crate-digging).
- Applies base filters (`bpmRange` 50–210, `dateRange`, `searchQuery` matching name/album/artists/customTags/rawGenres).
- Computes cross-dimension facet counts (`cultureFacets`, `moodFacets`, `artistFacets`) **excluding each facet's own dimension** so multi-select within a dimension acts as **OR** while cross-dimension filters act as **AND**.
- `FilterMixTab.tsx` renders filtered tracks in a custom 60px fixed-row virtual scroll container (`ROW_HEIGHT = 60`, `OVERSCAN = 6`).

## 4. Tri-Mode Player & Spotify OAuth PKCE

- **Auth (`src/services/spotifyAuth.ts`)**:
  - Scopes: `user-library-read playlist-read-private user-top-read streaming user-read-playback-state user-modify-playback-state`.
  - `getRedirectUri()` computes `${window.location.origin}${window.location.pathname}` dynamically.
  - Supports popup login (`window.opener.postMessage`) with automatic fallback to full-page redirect, plus mutex-guarded proactive token refresh (`60s` margin).
- **Playback (`src/hooks/useSpotifyPlayer.ts` & `src/components/QueuePlayerPanel.tsx`)**:
  - `embed`: Unauthenticated / Spotify Free / manual fallback using `https://open.spotify.com/embed/track/{id}`.
  - `sdk`: Desktop/Android Spotify Premium via `https://sdk.scdn.co/spotify-player.js`, detecting track completion (`wasPlaying && stoppedAtStart && (nearEnd || sameTrackEnded)`) to auto-advance `active_queue`.
  - `ios_connect`: iOS devices (`detectIsIosDevice()`) where Web Playback SDK is unsupported by WebKit EME; polls `GET /v1/me/player` every 3s to remote-control and auto-advance playback on the external iOS Spotify App.
