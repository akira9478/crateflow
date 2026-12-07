# CrateFlow Architecture & Domain Reference

## Product Scope

CrateFlow is designed for **Crate Digging** and uninterrupted queue playback over a user's Spotify library:

1. **Dynamic Library Analysis**:
   - Syncs user saved tracks, playlists, artist genres, release years, popularity, and track metadata via Spotify Web API.
   - Stores normalized track/artist/tag records locally (`IndexedDB` recommended for large libraries; `localStorage` for lightweight settings, OAuth PKCE verifier/tokens, and UI state).
2. **Multi-Condition Intersection Filtering**:
   - Combines multiple filter facets with **AND (intersection)** semantics across facets (and configurable AND/OR within tag/genre groups), such as:
     - Genres / Last.fm community tags
     - Release decade / year range
     - Duration / tempo / energy or popularity ranges
     - Source playlists / Liked Songs inclusion or exclusion
     - Keyword search across track, artist, and album names
3. **Custom Queue Continuous Player**:
   - Builds a decoupled local queue from filtered results (shuffle, reorder, pin next, deduplicate).
   - Drives playback via Spotify Web Playback SDK (for Spotify Premium browsers) and/or Spotify Connect Web API (`PUT /v1/me/player/play`) with preview/URI fallback.

## Integration Specifications

### Spotify OAuth 2.0 PKCE Flow
- **Grant Type**: Authorization Code with PKCE (`S256` code challenge).
- **Client ID Resolution Priority**:
  1. User-configured override in `localStorage` (editable via Settings modal/drawer).
  2. `import.meta.env.VITE_SPOTIFY_CLIENT_ID`.
- **Scopes** (request only what features need):
  - Library & Playlists: `user-library-read`, `playlist-read-private`, `playlist-read-collaborative`
  - Playback Control & Web Playback SDK: `streaming`, `user-read-email`, `user-read-private`, `user-read-playback-state`, `user-modify-playback-state`
- **Token Refresh**: Persist `refresh_token` and `expires_at` locally and refresh proactively before expiry to avoid interrupting active queue transitions.

### Last.fm Tag Enrichment (Optional)
- Endpoint: `https://ws.audioscrobbler.com/2.0/?method=track.getTopTags&format=json` (or `artist.getTopTags` fallback).
- Resolution: Read key from user settings override or `import.meta.env.VITE_LASTFM_API_KEY`.
- Rate Limiting & Caching: Cache fetched tags per track/artist in local storage/IndexedDB so repeat filter sessions incur zero redundant API requests.
