import type {
  SourceIndex,
  SpotifyDevice,
  SpotifyUserProfile,
  TopTrackRange,
  TrackMaster,
} from '../types/music';
import { classifyCulture, classifyMood } from '../utils/classifier';
import { getValidAccessToken, refreshSpotifyToken } from './spotifyAuth';

const SPOTIFY_API_BASE = 'https://api.spotify.com/v1';

interface RawSpotifyArtist {
  id: string;
  name: string;
}

interface RawSpotifyTrack {
  id: string;
  uri: string;
  name: string;
  artists: RawSpotifyArtist[];
  album?: {
    name?: string;
    release_date?: string;
    images?: { url: string; width?: number }[];
  };
  popularity?: number;
  duration_ms?: number;
  is_local?: boolean;
}

async function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function spotifyFetch<T>(
  endpoint: string,
  options: RequestInit = {},
  retryAttempt = 0
): Promise<T> {
  const token = await getValidAccessToken();
  const url = endpoint.startsWith('http') ? endpoint : `${SPOTIFY_API_BASE}${endpoint}`;

  const res = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });

  if (res.status === 401 && retryAttempt === 0) {
    await refreshSpotifyToken();
    return spotifyFetch<T>(endpoint, options, 1);
  }

  if (res.status === 429 && retryAttempt < 3) {
    const retryAfterSec = Number(res.headers.get('Retry-After') || '2');
    await sleep(Math.min(retryAfterSec, 10) * 1000);
    return spotifyFetch<T>(endpoint, options, retryAttempt + 1);
  }

  if (res.status === 204) {
    return undefined as T;
  }

  const text = await res.text();
  if (!res.ok) {
    let message = `Spotify API 錯誤 (${res.status})`;
    try {
      const parsed = JSON.parse(text);
      if (parsed?.error?.message) {
        message = parsed.error.message;
      }
    } catch {
      // ignore parse error
    }
    throw new Error(message);
  }

  return (text ? JSON.parse(text) : undefined) as T;
}

function parseReleaseYear(releaseDate?: string): number {
  if (!releaseDate) return 0;
  const year = Number(releaseDate.slice(0, 4));
  return Number.isFinite(year) ? year : 0;
}

function mapRawTrackToMaster(
  raw: RawSpotifyTrack,
  existing?: TrackMaster
): TrackMaster {
  const artists = (raw.artists || []).map((a) => a.name).filter(Boolean);
  const artistIds = (raw.artists || []).map((a) => a.id).filter(Boolean);
  const albumName = raw.album?.name || '';
  const images = raw.album?.images || [];
  const cover = images[1]?.url || images[0]?.url || existing?.cover || '';
  const releaseYear = parseReleaseYear(raw.album?.release_date) || existing?.releaseYear || 0;

  if (existing) {
    // Preserve enriched audio, genres, manual tags, and enrichStatus (data-source decoupling)
    return {
      ...existing,
      name: raw.name || existing.name,
      artists: artists.length ? artists : existing.artists,
      artistIds: artistIds.length ? artistIds : existing.artistIds,
      albumName: albumName || existing.albumName,
      cover,
      releaseYear,
      popularity: raw.popularity ?? existing.popularity,
      durationMs: raw.duration_ms ?? existing.durationMs,
    };
  }

  return {
    id: raw.id,
    uri: raw.uri || `spotify:track:${raw.id}`,
    name: raw.name,
    artists,
    artistIds,
    albumName,
    cover,
    releaseYear,
    popularity: raw.popularity ?? 0,
    durationMs: raw.duration_ms,
    audio: null,
    rawGenres: [],
    normalizedCulture: classifyCulture([], artists, raw.name, albumName, null),
    moodCategory: classifyMood(null, raw.name, albumName),
    customTags: [],
    enrichStatus: 0,
    updatedAt: Date.now(),
  };
}

export async function fetchCurrentUserProfile(): Promise<SpotifyUserProfile> {
  return spotifyFetch<SpotifyUserProfile>('/me');
}

/**
 * Incremental Sync of Spotify Liked Songs (GET /v1/me/tracks?limit=50).
 * Stops pagination as soon as an already-synced track.id in liked_songs is encountered.
 */
export async function syncLikedSongsIncremental(
  existingSource: SourceIndex | undefined,
  existingTrackMap: Map<string, TrackMaster>,
  options: {
    fullResync?: boolean;
    onProgress?: (info: { fetched: number; total: number; newlyAdded: number }) => void;
  } = {}
): Promise<{
  source: SourceIndex;
  upsertedTracks: TrackMaster[];
  newlyAddedCount: number;
  stoppedEarly: boolean;
}> {
  const existingSet = new Set(existingSource?.trackIds ?? []);
  const newOrderedIds: string[] = [];
  const addedDates: Record<string, string> = { ...(existingSource?.addedDates ?? {}) };
  const upsertedMap = new Map<string, TrackMaster>();

  let offset = 0;
  const limit = 50;
  let total = 0;
  let stoppedEarly = false;
  let newlyAddedCount = 0;

  while (true) {
    const page = await spotifyFetch<{
      items: { added_at: string; track: RawSpotifyTrack | null }[];
      total: number;
      next: string | null;
    }>(`/me/tracks?limit=${limit}&offset=${offset}`);

    total = page.total;
    if (!page.items || page.items.length === 0) break;

    let hitExisting = false;
    for (const item of page.items) {
      const raw = item.track;
      if (!raw || !raw.id || raw.is_local) continue;

      if (!options.fullResync && existingSet.has(raw.id)) {
        hitExisting = true;
        stoppedEarly = true;
        break;
      }

      newOrderedIds.push(raw.id);
      if (item.added_at) {
        addedDates[raw.id] = item.added_at;
      }
      const mapped = mapRawTrackToMaster(raw, existingTrackMap.get(raw.id));
      upsertedMap.set(mapped.id, mapped);
      if (!existingSet.has(raw.id)) {
        newlyAddedCount++;
      }
    }

    options.onProgress?.({
      fetched: offset + page.items.length,
      total,
      newlyAdded: newlyAddedCount,
    });

    if (hitExisting || !page.next) break;
    offset += limit;
  }

  // Merge newly synced IDs in front of preserved historical IDs (deduped)
  const mergedIds: string[] = [];
  const seen = new Set<string>();
  const combinedList = options.fullResync
    ? newOrderedIds
    : [...newOrderedIds, ...(existingSource?.trackIds ?? [])];

  for (const id of combinedList) {
    if (!seen.has(id)) {
      seen.add(id);
      mergedIds.push(id);
    }
  }

  const source: SourceIndex = {
    sourceId: 'liked_songs',
    name: '我的已按讚歌曲',
    type: 'liked',
    trackIds: mergedIds,
    addedDates,
    lastSyncedAt: Date.now(),
  };

  return {
    source,
    upsertedTracks: Array.from(upsertedMap.values()),
    newlyAddedCount,
    stoppedEarly,
  };
}

/**
 * Extracts Spotify Playlist ID from URL, URI, or bare ID.
 */
export function parseSpotifyPlaylistId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  const urlMatch = trimmed.match(/playlist\/([A-Za-z0-9]+)/);
  if (urlMatch) return urlMatch[1];

  const uriMatch = trimmed.match(/spotify:playlist:([A-Za-z0-9]+)/);
  if (uriMatch) return uriMatch[1];

  if (/^[A-Za-z0-9]{15,32}$/.test(trimmed)) {
    return trimmed;
  }

  return null;
}

export interface SpotifyPlaylistSummary {
  id: string;
  name: string;
  tracksTotal: number;
  ownerName: string;
  isPublic: boolean | null;
}

/**
 * Fetches the authenticated user's own & followed Spotify playlists for easy 1-click import.
 */
export async function fetchUserPlaylists(): Promise<SpotifyPlaylistSummary[]> {
  const res = await spotifyFetch<{
    items: {
      id: string;
      name: string;
      public?: boolean | null;
      owner?: { display_name?: string; id?: string };
      tracks?: { total?: number };
      items?: { total?: number };
    }[];
  }>('/me/playlists?limit=50');

  return (res?.items || [])
    .filter((p) => p && p.id)
    .map((p) => ({
      id: p.id,
      name: p.name || '未命名歌單',
      tracksTotal: p.tracks?.total ?? p.items?.total ?? 0,
      ownerName: p.owner?.display_name || p.owner?.id || '',
      isPublic: p.public ?? null,
    }));
}

/**
 * Imports any public or private Spotify playlist into tracks_master & sources_index.
 * Supports both legacy /tracks and newer /items endpoints and provides clear error guidance on 404.
 */
export async function importSpotifyPlaylist(
  urlOrId: string,
  existingTrackMap: Map<string, TrackMaster>,
  onProgress?: (info: { fetched: number; total: number }) => void
): Promise<{
  source: SourceIndex;
  upsertedTracks: TrackMaster[];
}> {
  const playlistId = parseSpotifyPlaylistId(urlOrId);
  if (!playlistId) {
    throw new Error('無法辨識歌單連結或 ID，請貼上完整的 Spotify 歌單 URL');
  }

  let meta: { id: string; name: string };
  try {
    meta = await spotifyFetch<{ id: string; name: string }>(
      `/playlists/${playlistId}?fields=id,name`
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (/403|forbidden/i.test(msg)) {
      throw new Error(
        'Spotify 回傳 403 Forbidden。請先點右上角設定「登出」再重新登入以套用最新權限（user-read-private）；另依 Spotify 2026 開發模式新規，僅能匯入「你自己建立或協作」的歌單。'
      );
    }
    if (/404|not found/i.test(msg)) {
      throw new Error(
        'Spotify 回傳找不到此歌單 (Resource not found)。Spotify 開發模式無法讀取官方精選／演算法歌單或無權限的私人歌單，請改匯入你自己建立的歌單。'
      );
    }
    throw err;
  }

  const trackIds: string[] = [];
  const seen = new Set<string>();
  const addedDates: Record<string, string> = {};
  const upsertedMap = new Map<string, TrackMaster>();

  let offset = 0;
  const limit = 100;
  // Spotify 2026 Web API replaced /playlists/{id}/tracks with /playlists/{id}/items
  let useLegacyTracksEndpoint = false;

  while (true) {
    type PageShape = {
      items: {
        added_at?: string;
        track?: RawSpotifyTrack | null;
        item?: RawSpotifyTrack | null;
      }[];
      total: number;
      next: string | null;
    };

    let page: PageShape;
    try {
      const path = useLegacyTracksEndpoint
        ? `/playlists/${playlistId}/tracks?limit=${limit}&offset=${offset}&additional_types=track`
        : `/playlists/${playlistId}/items?limit=${limit}&offset=${offset}&additional_types=track`;
      page = await spotifyFetch<PageShape>(path);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (!useLegacyTracksEndpoint && /404|not found/i.test(msg)) {
        useLegacyTracksEndpoint = true;
        page = await spotifyFetch<PageShape>(
          `/playlists/${playlistId}/tracks?limit=${limit}&offset=${offset}&additional_types=track`
        );
      } else if (/403|forbidden/i.test(msg)) {
        throw new Error(
          'Spotify 回傳 403 Forbidden：1) 若剛更新網頁，請先「登出」再重新登入以取得最新 user-read-private 權限；2) Spotify 2026 開發模式僅允許讀取「你自己建立或具協作權限」的歌單（無法讀取他人或 Spotify 官方歌單）。'
        );
      } else {
        throw err;
      }
    }

    if (!page.items || page.items.length === 0) break;

    for (const entry of page.items) {
      const raw = entry.track ?? entry.item;
      if (!raw || !raw.id || raw.is_local) continue;

      if (!seen.has(raw.id)) {
        seen.add(raw.id);
        trackIds.push(raw.id);
      }
      if (entry.added_at) {
        addedDates[raw.id] = entry.added_at;
      }
      const mapped = mapRawTrackToMaster(raw, existingTrackMap.get(raw.id));
      upsertedMap.set(mapped.id, mapped);
    }

    onProgress?.({
      fetched: Math.min(offset + page.items.length, page.total),
      total: page.total,
    });

    if (!page.next) break;
    offset += limit;
  }

  const source: SourceIndex = {
    sourceId: playlistId,
    name: meta.name || `匯入歌單 (${playlistId.slice(0, 6)})`,
    type: 'playlist',
    trackIds,
    addedDates,
    lastSyncedAt: Date.now(),
  };

  return {
    source,
    upsertedTracks: Array.from(upsertedMap.values()),
  };
}

/**
 * Creates a new Spotify playlist and adds track URIs in batches of 100.
 * Uses Spotify 2026 POST /me/playlists and POST /playlists/{id}/items (with legacy fallback).
 */
export async function exportTracksToSpotifyPlaylist(options: {
  name: string;
  description?: string;
  isPublic?: boolean;
  trackUris: string[];
  onProgress?: (info: { added: number; total: number }) => void;
}): Promise<{ id: string; name: string; url: string; addedCount: number }> {
  const uris = options.trackUris.filter((u) => u && u.startsWith('spotify:track:'));
  if (uris.length === 0) {
    throw new Error('沒有可匯出的 Spotify 曲目');
  }

  const payload = {
    name: options.name.trim() || `CrateFlow 歌單 (${new Date().toISOString().slice(0, 10)})`,
    description:
      options.description?.trim() || '由 CrateFlow 建立，支援 Android Auto 與 Spotify App 直接連播。',
    public: Boolean(options.isPublic),
  };

  type CreatedPlaylist = {
    id: string;
    name: string;
    external_urls?: { spotify?: string };
  };

  let created: CreatedPlaylist;
  try {
    created = await spotifyFetch<CreatedPlaylist>('/me/playlists', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (/403|forbidden|insufficient/i.test(msg)) {
      throw new Error(
        '缺少建立歌單權限 (403)。請先點右上角設定「登出」再重新登入一次 Spotify，以授權 playlist-modify 寫入權限。'
      );
    }
    if (/404|not found/i.test(msg)) {
      const me = await fetchCurrentUserProfile();
      created = await spotifyFetch<CreatedPlaylist>(
        `/users/${encodeURIComponent(me.id)}/playlists`,
        {
          method: 'POST',
          body: JSON.stringify(payload),
        }
      );
    } else {
      throw err;
    }
  }

  let useLegacyTracksEndpoint = false;
  let added = 0;

  for (let i = 0; i < uris.length; i += 100) {
    const batch = uris.slice(i, i + 100);
    try {
      const path = useLegacyTracksEndpoint
        ? `/playlists/${created.id}/tracks`
        : `/playlists/${created.id}/items`;
      await spotifyFetch(path, {
        method: 'POST',
        body: JSON.stringify({ uris: batch }),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (!useLegacyTracksEndpoint && /404|not found/i.test(msg)) {
        useLegacyTracksEndpoint = true;
        await spotifyFetch(`/playlists/${created.id}/tracks`, {
          method: 'POST',
          body: JSON.stringify({ uris: batch }),
        });
      } else {
        throw err;
      }
    }
    added += batch.length;
    options.onProgress?.({ added, total: uris.length });
  }

  return {
    id: created.id,
    name: created.name || payload.name,
    url: created.external_urls?.spotify || `https://open.spotify.com/playlist/${created.id}`,
    addedCount: added,
  };
}

/**
 * Searches Spotify for a single track by name & artist (used to resolve AI-discovered tracks).
 */
export async function searchSpotifyTrack(
  trackName: string,
  artistName: string,
  existingTrackMap?: Map<string, TrackMaster>
): Promise<TrackMaster | null> {
  const cleanTrack = trackName.trim();
  const cleanArtist = artistName.trim();
  if (!cleanTrack) return null;

  const q = cleanArtist ? `track:${cleanTrack} artist:${cleanArtist}` : cleanTrack;
  try {
    const res = await spotifyFetch<{ tracks?: { items?: RawSpotifyTrack[] } }>(
      `/search?q=${encodeURIComponent(q)}&type=track&limit=3`
    );
    let candidate = (res?.tracks?.items || []).find((t) => t && t.id && !t.is_local);
    if (!candidate && cleanArtist) {
      const fallback = await spotifyFetch<{ tracks?: { items?: RawSpotifyTrack[] } }>(
        `/search?q=${encodeURIComponent(`${cleanTrack} ${cleanArtist}`)}&type=track&limit=3`
      );
      candidate = (fallback?.tracks?.items || []).find((t) => t && t.id && !t.is_local);
    }
    if (!candidate) return null;
    return mapRawTrackToMaster(candidate, existingTrackMap?.get(candidate.id));
  } catch {
    return null;
  }
}

/**
 * Fetches personal top tracks for short_term (4 weeks), medium_term (6 months), or long_term (all time).
 */
export async function fetchUserTopTracks(
  timeRange: TopTrackRange,
  existingTrackMap: Map<string, TrackMaster>
): Promise<TrackMaster[]> {
  const res = await spotifyFetch<{ items: RawSpotifyTrack[] }>(
    `/me/top/tracks?time_range=${timeRange}&limit=50`
  );
  return (res.items || [])
    .filter((t) => t && t.id && !t.is_local)
    .map((raw) => mapRawTrackToMaster(raw, existingTrackMap.get(raw.id)));
}

// --- Playback / Connect Controls ---

export async function getSpotifyDevices(): Promise<SpotifyDevice[]> {
  const res = await spotifyFetch<{ devices: SpotifyDevice[] }>('/me/player/devices');
  return res.devices || [];
}

export async function playTrackUrisOnSpotify(
  trackUris: string[],
  deviceId?: string | null
): Promise<void> {
  const uris = trackUris.filter(Boolean).slice(0, 50);
  if (uris.length === 0) return;
  const qs = deviceId ? `?device_id=${encodeURIComponent(deviceId)}` : '';
  await spotifyFetch(`/me/player/play${qs}`, {
    method: 'PUT',
    body: JSON.stringify({ uris }),
  });
}

export async function playTrackUriOnSpotify(
  trackUri: string,
  deviceId?: string | null
): Promise<void> {
  await playTrackUrisOnSpotify([trackUri], deviceId);
}

export async function pauseSpotifyPlayback(deviceId?: string | null): Promise<void> {
  const qs = deviceId ? `?device_id=${encodeURIComponent(deviceId)}` : '';
  await spotifyFetch(`/me/player/pause${qs}`, { method: 'PUT' });
}

export async function resumeSpotifyPlayback(deviceId?: string | null): Promise<void> {
  const qs = deviceId ? `?device_id=${encodeURIComponent(deviceId)}` : '';
  await spotifyFetch(`/me/player/play${qs}`, { method: 'PUT' });
}

export async function seekSpotifyPlayback(
  positionMs: number,
  deviceId?: string | null
): Promise<void> {
  const params = new URLSearchParams({
    position_ms: String(Math.max(0, Math.round(positionMs))),
  });
  if (deviceId) {
    params.set('device_id', deviceId);
  }
  await spotifyFetch(`/me/player/seek?${params.toString()}`, { method: 'PUT' });
}

export async function getCurrentPlaybackState(): Promise<{
  is_playing: boolean;
  progress_ms: number | null;
  item: { id: string; name?: string; duration_ms: number; linked_from?: { id?: string } } | null;
  device?: SpotifyDevice;
} | null> {
  try {
    const res = await spotifyFetch<{
      is_playing: boolean;
      progress_ms: number | null;
      item: { id: string; name?: string; duration_ms: number; linked_from?: { id?: string } } | null;
      device?: SpotifyDevice;
    }>('/me/player');
    return res ?? null;
  } catch {
    return null;
  }
}
