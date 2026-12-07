// Dedicated ES Module Web Worker for CrateFlow 3-Stage Enrichment & Checkpoint Pipeline
// Pipeline:
//   Stage 1: Spotify Artists batch (50 IDs/batch) -> genres
//   Stage 2: ReccoBeats Audio Features batch (30 IDs/batch, max 3 concurrent) -> energy, tempo, valence, etc.
//   Stage 3: MusicBrainz (free, keyless, 1 req/1.1s) OR Last.fm (optional key, concurrency 3, 300ms) -> supplementary tags
// Checkpoint writes directly to IndexedDB & supports pause/resume across reloads.

const DB_NAME = 'crateflow_spotify_db';
const DB_VERSION = 1;
const TRACKS_STORE = 'tracks_master';

const NOISY_LASTFM_TAGS = new Set([
  'seen live',
  'favorites',
  'favourite',
  'favourites',
  'favorite',
  'my top songs',
  'awesome',
  'love',
  'loved',
  'good',
  'beautiful',
  'amazing',
  'best',
  'spotify',
  'under 2000 listeners',
  'my favorites',
  'great',
  'cool',
]);

const INSTRUMENTAL_TITLE_RE =
  /\b(instrumental|off vocal|ost|bgm|soundtrack|score|karaoke|ver\.?\s*inst)\b|純音樂|演奏版|配樂/i;
const CALM_TITLE_RE = /\b(acoustic|piano|unplugged|lullaby|ambient|ballad)\b|鋼琴|木吉他|不插電/i;
const KANA_RE = /[\u3040-\u309F\u30A0-\u30FF]/;
const HANGUL_RE = /[\uAC00-\uD7AF\u1100-\u11FF]/;
const CJK_RE = /[\u4E00-\u9FFF]/;

const JAPANESE_KW = [
  'j-pop',
  'j-rock',
  'japanese',
  'anime',
  'vocaloid',
  'shibuya',
  'city pop',
  'visual kei',
  'j-rap',
  'j-indie',
  'utaite',
  'kayokyoku',
  'otacore',
  'anisong',
];
const KOREAN_KW = ['k-pop', 'k-rock', 'k-indie', 'k-rap', 'korean', 'k-r&b', 'krnb', 'kpop'];
const MANDOPOP_KW = [
  'mandopop',
  'cantopop',
  'c-pop',
  'taiwan',
  'chinese',
  'hong kong',
  'zhongguo',
  'taiwanese',
  'cpop',
];
const INSTRUMENTAL_KW = [
  'soundtrack',
  'orchestral',
  'classical',
  'piano',
  'instrumental',
  'lo-fi',
  'lofi',
  'ambient',
  'post-rock',
  'video game music',
  'score',
  'neoclassical',
];

function classifyMood(audio, trackName, albumName) {
  const titleAndAlbum = `${trackName || ''} ${albumName || ''}`;
  if ((audio && audio.instrumentalness > 0.5) || INSTRUMENTAL_TITLE_RE.test(titleAndAlbum)) {
    return '專注 / 純音樂';
  }
  if (audio) {
    if (audio.energy > 0.78) return '高燃 / 運動';
    if (audio.energy < 0.42 || audio.acousticness > 0.65 || CALM_TITLE_RE.test(trackName || '')) {
      return '深夜 / 舒緩';
    }
    if (audio.energy >= 0.55 && audio.energy <= 0.78 && audio.danceability > 0.6) {
      return '輕快 / 律動';
    }
    if (audio.energy >= 0.62 || audio.tempo >= 122) return '輕快 / 律動';
    return '深夜 / 舒緩';
  }
  if (CALM_TITLE_RE.test(trackName || '')) return '深夜 / 舒緩';
  return '輕快 / 律動';
}

const WESTERN_EXPLICIT_KW = [
  'western',
  'american',
  'british',
  'uk pop',
  'uk rock',
  'uk hip hop',
  'canadian',
  'australian',
  'european',
  'french',
  'german',
  'swedish',
  'latin',
  'britpop',
];
const WESTERN_GENRE_KW = [
  'pop',
  'rock',
  'hip hop',
  'rap',
  'r&b',
  'soul',
  'country',
  'folk',
  'metal',
  'punk',
  'indie',
  'alternative',
  'electronic',
  'edm',
  'house',
  'techno',
  'synthwave',
  'jazz',
  'blues',
  'disco',
  'funk',
  'reggae',
  'grunge',
  'shoegaze',
  'singer-songwriter',
];
const WESTERN_COUNTRY_CODES = new Set([
  'US', 'GB', 'CA', 'AU', 'NZ', 'IE', 'SE', 'NO', 'DK', 'FI',
  'DE', 'FR', 'NL', 'BE', 'IT', 'ES', 'PT', 'AT', 'CH', 'BR',
  'MX', 'AR', 'CO', 'PR', 'JM', 'ZA', 'IS', 'PL',
]);
const MANDOPOP_COUNTRY_CODES = new Set(['TW', 'HK', 'CN', 'MO', 'SG']);

function classifyCulture(rawGenres, artists, trackName, albumName, audio) {
  const joinedTags = (rawGenres || []).map((g) => String(g).toLowerCase()).join(' | ');
  const textSample = `${(artists || []).join(' ')} ${trackName || ''} ${albumName || ''}`;

  if (
    (audio && audio.instrumentalness > 0.65) ||
    INSTRUMENTAL_KW.some((kw) => joinedTags.includes(kw)) ||
    INSTRUMENTAL_TITLE_RE.test(`${trackName || ''} ${albumName || ''}`)
  ) {
    const isAnimeVocal =
      (joinedTags.includes('j-pop') || joinedTags.includes('j-rock')) &&
      (!audio || audio.instrumentalness < 0.45);
    if (!isAnimeVocal) return '純器樂';
  }
  if (JAPANESE_KW.some((kw) => joinedTags.includes(kw)) || KANA_RE.test(textSample)) {
    return '日系';
  }
  if (KOREAN_KW.some((kw) => joinedTags.includes(kw)) || HANGUL_RE.test(textSample)) {
    return '韓系';
  }
  if (MANDOPOP_KW.some((kw) => joinedTags.includes(kw))) {
    return '華語';
  }
  if (WESTERN_EXPLICIT_KW.some((kw) => joinedTags.includes(kw))) {
    return '歐美';
  }
  if (
    (rawGenres || []).length > 0 &&
    !CJK_RE.test(textSample) &&
    WESTERN_GENRE_KW.some((kw) => joinedTags.includes(kw))
  ) {
    return '歐美';
  }
  return '未分類';
}

// --- Worker IndexedDB Access ---

function openWorkerDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Worker failed to open IndexedDB'));
  });
}

function getPendingTracksFromDB(db) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(TRACKS_STORE, 'readonly');
    const req = tx.objectStore(TRACKS_STORE).getAll();
    req.onsuccess = () => {
      const all = req.result || [];
      resolve(all.filter((t) => (t.enrichStatus ?? 0) < 2));
    };
    req.onerror = () => reject(req.error);
  });
}

function saveTracksCheckpoint(db, tracks) {
  if (!tracks.length) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(TRACKS_STORE, 'readwrite');
    const store = tx.objectStore(TRACKS_STORE);
    for (const track of tracks) {
      store.put(track);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

// --- Pipeline State ---

let paused = false;
let running = false;
let spotifyAccessToken = '';
let lastFmApiKey = '';
let tagProvider = 'musicbrainz';
const musicBrainzArtistTagCache = new Map();

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function chunkArray(arr, size) {
  const chunks = [];
  for (let i = 0; i < arr.length; i += size) {
    chunks.push(arr.slice(i, i + size));
  }
  return chunks;
}

function postProgress(payload) {
  self.postMessage({ type: 'PROGRESS', ...payload });
}

// --- Stage 1: Spotify Artists Genres (50 / batch) ---

async function fetchSpotifyArtistsBatch(artistIds) {
  if (!spotifyAccessToken || !artistIds.length) return new Map();
  const genreMap = new Map();
  const batches = chunkArray(artistIds, 50);

  for (const batch of batches) {
    if (paused) break;
    try {
      const url = `https://api.spotify.com/v1/artists?ids=${encodeURIComponent(batch.join(','))}`;
      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${spotifyAccessToken}` },
      });
      if (res.status === 429) {
        const waitSec = Number(res.headers.get('Retry-After') || '2');
        await sleep(Math.min(waitSec, 8) * 1000);
        continue;
      }
      if (!res.ok) continue;
      const data = await res.json();
      for (const artist of data.artists || []) {
        if (artist && artist.id && Array.isArray(artist.genres)) {
          genreMap.set(artist.id, artist.genres);
        }
      }
    } catch {
      // Non-fatal network error; proceed to next batch
    }
  }
  return genreMap;
}

// --- Stage 2: ReccoBeats Audio Features (30 / batch, max 3 concurrent) ---

function extractSpotifyIdFromReccoItem(item) {
  if (!item || typeof item !== 'object') return null;
  if (typeof item.href === 'string') {
    const m = item.href.match(/track\/([A-Za-z0-9]+)/);
    if (m) return m[1];
  }
  if (typeof item.spotifyId === 'string') return item.spotifyId;
  if (typeof item.id === 'string' && /^[A-Za-z0-9]{22}$/.test(item.id)) return item.id;
  return null;
}

async function fetchReccoBeatsBatch(trackIds) {
  const featureMap = new Map();
  if (!trackIds.length) return featureMap;
  try {
    const url = `https://api.reccobeats.com/v1/audio-features?ids=${encodeURIComponent(trackIds.join(','))}`;
    const res = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!res.ok) return featureMap;
    const data = await res.json();
    const list = Array.isArray(data)
      ? data
      : Array.isArray(data?.content)
        ? data.content
        : Array.isArray(data?.audio_features)
          ? data.audio_features
          : [];

    for (const item of list) {
      const spotifyId = extractSpotifyIdFromReccoItem(item);
      if (!spotifyId) continue;
      if (typeof item.energy === 'number' && typeof item.tempo === 'number') {
        featureMap.set(spotifyId, {
          energy: Number(item.energy),
          tempo: Number(item.tempo),
          valence: Number(item.valence ?? 0.5),
          instrumentalness: Number(item.instrumentalness ?? 0),
          acousticness: Number(item.acousticness ?? 0.2),
          danceability: Number(item.danceability ?? 0.5),
        });
      }
    }
  } catch {
    // ReccoBeats optional fallback on network error
  }
  return featureMap;
}

// --- Stage 3A: MusicBrainz Recording & Artist Tags (Free, Keyless, 1 req / 1.1s) ---

function sanitizeLuceneTerm(str) {
  return String(str || '')
    .replace(/[+\-&|!(){}[\]^"~*?:\\/]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeTagList(rawTags) {
  if (!Array.isArray(rawTags)) return [];
  return [...rawTags]
    .sort((a, b) => Number(b?.count || 0) - Number(a?.count || 0))
    .slice(0, 8)
    .map((t) => String(t?.name || '').trim().toLowerCase())
    .filter((t) => t.length >= 2 && t.length <= 32 && !NOISY_LASTFM_TAGS.has(t));
}

async function fetchMusicBrainzJson(url) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await fetch(url, {
      headers: { Accept: 'application/json' },
    });
    if (res.status === 503 && attempt === 0) {
      await sleep(1600);
      continue;
    }
    if (!res.ok) return null;
    return res.json();
  }
  return null;
}

function countryToCultureTag(countryCode, areaName) {
  const code = String(countryCode || '').toUpperCase();
  const area = String(areaName || '').toLowerCase();
  if (code === 'JP' || area.includes('japan')) return 'japanese';
  if (code === 'KR' || area.includes('korea')) return 'korean';
  if (
    MANDOPOP_COUNTRY_CODES.has(code) ||
    area.includes('taiwan') ||
    area.includes('hong kong') ||
    area.includes('china')
  ) {
    return 'mandopop';
  }
  if (WESTERN_COUNTRY_CODES.has(code)) return 'western';
  return '';
}

async function fetchMusicBrainzTags(artist, trackName) {
  const cleanArtist = sanitizeLuceneTerm(artist);
  const cleanTrack = sanitizeLuceneTerm(trackName);
  if (!cleanArtist && !cleanTrack) return { tags: [], madeNetworkCall: false };

  let madeNetworkCall = false;
  try {
    // 1. Artist-first lookup (supports localized aliases like 愛謬 -> あいみょん, returns country + tags, cached per artist)
    if (cleanArtist) {
      const cacheKey = cleanArtist.toLowerCase();
      if (musicBrainzArtistTagCache.has(cacheKey)) {
        const cached = musicBrainzArtistTagCache.get(cacheKey);
        if (cached.length > 0) return { tags: cached, madeNetworkCall: false };
      } else {
        madeNetworkCall = true;
        const artQuery = `artist:"${cleanArtist}" OR alias:"${cleanArtist}"`;
        const artUrl = `https://musicbrainz.org/ws/2/artist?query=${encodeURIComponent(
          artQuery
        )}&fmt=json&limit=3`;
        const artData = await fetchMusicBrainzJson(artUrl);
        const topArtist = Array.isArray(artData?.artists) ? artData.artists[0] : null;
        const artTags = normalizeTagList(topArtist?.tags);
        const countryTag = countryToCultureTag(topArtist?.country, topArtist?.area?.name);
        const combined = countryTag
          ? Array.from(new Set([countryTag, ...artTags]))
          : artTags;
        musicBrainzArtistTagCache.set(cacheKey, combined);
        if (combined.length > 0) return { tags: combined, madeNetworkCall: true };
      }
    }

    // 2. Fallback to recording-level tags when artist query yielded nothing
    if (cleanTrack) {
      if (madeNetworkCall) await sleep(1100);
      madeNetworkCall = true;
      const queryParts = [`recording:"${cleanTrack}"`];
      if (cleanArtist) queryParts.push(`artist:"${cleanArtist}"`);
      const recUrl = `https://musicbrainz.org/ws/2/recording?query=${encodeURIComponent(
        queryParts.join(' AND ')
      )}&fmt=json&limit=3`;
      const recData = await fetchMusicBrainzJson(recUrl);
      const recordings = Array.isArray(recData?.recordings) ? recData.recordings : [];
      const gathered = [];
      for (const rec of recordings) {
        if (Array.isArray(rec?.tags)) {
          gathered.push(...rec.tags);
        }
      }
      return { tags: normalizeTagList(gathered), madeNetworkCall: true };
    }

    return { tags: [], madeNetworkCall };
  } catch {
    return { tags: [], madeNetworkCall };
  }
}

// --- Stage 3B: Last.fm Track Top Tags (Concurrency = 3, Interval = 300ms) ---

async function fetchLastFmTags(artist, trackName) {
  if (!lastFmApiKey || !artist || !trackName) return [];
  try {
    const params = new URLSearchParams({
      method: 'track.getTopTags',
      artist,
      track: trackName,
      api_key: lastFmApiKey,
      format: 'json',
    });
    const res = await fetch(`https://ws.audioscrobbler.com/2.0/?${params.toString()}`);
    if (!res.ok) return [];
    const data = await res.json();
    const rawTags = data?.toptags?.tag;
    if (!Array.isArray(rawTags)) return [];
    return rawTags
      .slice(0, 8)
      .map((t) => String(t?.name || '').trim().toLowerCase())
      .filter((t) => t.length >= 2 && t.length <= 32 && !NOISY_LASTFM_TAGS.has(t));
  } catch {
    return [];
  }
}

// --- Main Orchestrator ---

async function runEnrichmentPipeline() {
  if (running) return;
  running = true;
  paused = false;

  let db;
  try {
    db = await openWorkerDB();
    const pendingTracks = await getPendingTracksFromDB(db);
    const total = pendingTracks.length;

    if (total === 0) {
      postProgress({
        stage: 'done',
        processed: 0,
        total: 0,
        message: '所有曲目皆已完成分析',
        updatedTracks: [],
      });
      running = false;
      return;
    }

    let processedCount = 0;

    // ---------------------------------------------------------
    // STAGE 1: Spotify Artists Genres (50 / batch)
    // ---------------------------------------------------------
    if (spotifyAccessToken) {
      postProgress({
        stage: 'spotify_artists',
        processed: 0,
        total,
        message: '階段 1/3：批次查詢 Spotify 歌手曲風...',
        updatedTracks: [],
      });

      const uniqueArtistIds = Array.from(
        new Set(
          pendingTracks
            .filter((t) => !t.rawGenres || t.rawGenres.length === 0)
            .flatMap((t) => t.artistIds || [])
            .filter(Boolean)
        )
      );

      if (uniqueArtistIds.length > 0 && !paused) {
        const artistGenresMap = await fetchSpotifyArtistsBatch(uniqueArtistIds);
        const stage1Updated = [];

        for (const track of pendingTracks) {
          if (paused) break;
          const gathered = new Set(track.rawGenres || []);
          for (const aid of track.artistIds || []) {
            const gList = artistGenresMap.get(aid);
            if (gList) gList.forEach((g) => gathered.add(g));
          }
          if (gathered.size > (track.rawGenres || []).length) {
            track.rawGenres = Array.from(gathered);
            track.normalizedCulture = classifyCulture(
              track.rawGenres,
              track.artists,
              track.name,
              track.albumName,
              track.audio
            );
            track.updatedAt = Date.now();
            stage1Updated.push(track);
          }

          if (stage1Updated.length >= 15) {
            await saveTracksCheckpoint(db, stage1Updated);
            postProgress({
              stage: 'spotify_artists',
              processed: processedCount,
              total,
              message: `階段 1/3：已更新歌手曲風（批次寫入 ${stage1Updated.length} 首）`,
              updatedTracks: [...stage1Updated],
            });
            stage1Updated.length = 0;
          }
        }

        if (stage1Updated.length > 0) {
          await saveTracksCheckpoint(db, stage1Updated);
          postProgress({
            stage: 'spotify_artists',
            processed: processedCount,
            total,
            message: '階段 1/3：歌手曲風批次更新完成',
            updatedTracks: [...stage1Updated],
          });
        }
      }
    }

    if (paused) {
      postProgress({
        stage: 'idle',
        processed: processedCount,
        total,
        message: '已暫停分析（斷點已儲存）',
        updatedTracks: [],
      });
      running = false;
      return;
    }

    // ---------------------------------------------------------
    // STAGE 2: ReccoBeats Audio Features (30 / batch, concurrency 3)
    // ---------------------------------------------------------
    const needAudioTracks = pendingTracks.filter((t) => (t.enrichStatus ?? 0) < 1 || !t.audio);
    const reccoBatches = chunkArray(needAudioTracks, 30);

    postProgress({
      stage: 'reccobeats',
      processed: processedCount,
      total,
      message: `階段 2/3：補齊 ReccoBeats 音訊特徵（共 ${needAudioTracks.length} 首）...`,
      updatedTracks: [],
    });

    for (let i = 0; i < reccoBatches.length; i += 3) {
      if (paused) break;
      const concurrentGroup = reccoBatches.slice(i, i + 3);
      const groupResults = await Promise.all(
        concurrentGroup.map((batch) => fetchReccoBeatsBatch(batch.map((t) => t.id)))
      );

      const checkpointBuffer = [];
      concurrentGroup.forEach((batch, idx) => {
        const featureMap = groupResults[idx];
        for (const track of batch) {
          const features = featureMap.get(track.id);
          if (features) {
            track.audio = features;
          }
          track.moodCategory = classifyMood(track.audio, track.name, track.albumName);
          track.normalizedCulture = classifyCulture(
            track.rawGenres,
            track.artists,
            track.name,
            track.albumName,
            track.audio
          );
          const stage3Enabled =
            tagProvider === 'musicbrainz' ||
            (tagProvider === 'lastfm' && Boolean(lastFmApiKey));
          const needsStage3 = stage3Enabled && (track.rawGenres || []).length === 0;
          track.enrichStatus = needsStage3 ? 1 : 2;
          track.updatedAt = Date.now();
          checkpointBuffer.push(track);
          if (track.enrichStatus === 2) {
            processedCount++;
          }
        }
      });

      // Write checkpoints in chunks of 15
      for (const saveChunk of chunkArray(checkpointBuffer, 15)) {
        await saveTracksCheckpoint(db, saveChunk);
        postProgress({
          stage: 'reccobeats',
          processed: processedCount,
          total,
          message: `階段 2/3：音訊特徵寫入斷點（${processedCount}/${total}）`,
          updatedTracks: saveChunk,
        });
      }
    }

    if (paused) {
      postProgress({
        stage: 'idle',
        processed: processedCount,
        total,
        message: `已暫停分析，斷點已保存於 ${processedCount}/${total}`,
        updatedTracks: [],
      });
      running = false;
      return;
    }

    // ---------------------------------------------------------
    // STAGE 3: Community Tags (MusicBrainz 1 req/1.1s OR Last.fm 3 req/300ms)
    // ---------------------------------------------------------
    const needStage3Tracks = pendingTracks.filter((t) => (t.enrichStatus ?? 0) < 2);

    if (needStage3Tracks.length > 0) {
      const useMusicBrainz = tagProvider === 'musicbrainz';
      const useLastFm = tagProvider === 'lastfm' && Boolean(lastFmApiKey);
      const stageName = useMusicBrainz ? 'musicbrainz' : 'lastfm';

      postProgress({
        stage: stageName,
        processed: processedCount,
        total,
        message: useMusicBrainz
          ? `階段 3/3：查詢 MusicBrainz 免費曲風標籤（1 次/秒，待補 ${needStage3Tracks.length} 首）...`
          : useLastFm
            ? `階段 3/3：查詢 Last.fm 社群標籤（限流 3/秒，待補 ${needStage3Tracks.length} 首）...`
            : '階段 3/3：完成最終規則分類寫入...',
        updatedTracks: [],
      });

      const checkpointBuffer = [];

      if (useMusicBrainz) {
        for (let i = 0; i < needStage3Tracks.length; i++) {
          if (paused) break;
          const track = needStage3Tracks[i];
          const startTs = Date.now();
          let madeNetworkCall = false;

          const currentCulture = classifyCulture(
            track.rawGenres,
            track.artists,
            track.name,
            track.albumName,
            track.audio
          );
          if ((track.rawGenres || []).length === 0 || currentCulture === '未分類') {
            const mbRes = await fetchMusicBrainzTags(track.artists?.[0] || '', track.name);
            madeNetworkCall = mbRes.madeNetworkCall;
            if (mbRes.tags.length > 0) {
              track.rawGenres = Array.from(new Set([...(track.rawGenres || []), ...mbRes.tags]));
            }
          }
          track.moodCategory = classifyMood(track.audio, track.name, track.albumName);
          track.normalizedCulture = classifyCulture(
            track.rawGenres,
            track.artists,
            track.name,
            track.albumName,
            track.audio
          );
          track.enrichStatus = 2;
          track.updatedAt = Date.now();
          checkpointBuffer.push(track);
          processedCount++;

          if (checkpointBuffer.length >= 5 || i + 1 >= needStage3Tracks.length) {
            const toSave = checkpointBuffer.splice(0, checkpointBuffer.length);
            await saveTracksCheckpoint(db, toSave);
            postProgress({
              stage: 'musicbrainz',
              processed: processedCount,
              total,
              message: `階段 3/3：MusicBrainz 標籤寫入進度（${processedCount}/${total}）`,
              updatedTracks: toSave,
            });
          }

          if (madeNetworkCall && i + 1 < needStage3Tracks.length && !paused) {
            const elapsed = Date.now() - startTs;
            if (elapsed < 1100) {
              await sleep(1100 - elapsed);
            }
          }
        }
      } else {
        for (let i = 0; i < needStage3Tracks.length; i += 3) {
          if (paused) break;
          const slice = needStage3Tracks.slice(i, i + 3);
          const startTs = Date.now();

          const tagLists = useLastFm
            ? await Promise.all(slice.map((t) => fetchLastFmTags(t.artists?.[0] || '', t.name)))
            : slice.map(() => []);

          slice.forEach((track, idx) => {
            const newTags = tagLists[idx] || [];
            if (newTags.length > 0) {
              track.rawGenres = Array.from(new Set([...(track.rawGenres || []), ...newTags]));
            }
            track.moodCategory = classifyMood(track.audio, track.name, track.albumName);
            track.normalizedCulture = classifyCulture(
              track.rawGenres,
              track.artists,
              track.name,
              track.albumName,
              track.audio
            );
            track.enrichStatus = 2;
            track.updatedAt = Date.now();
            checkpointBuffer.push(track);
            processedCount++;
          });

          if (checkpointBuffer.length >= 12 || i + 3 >= needStage3Tracks.length) {
            const toSave = checkpointBuffer.splice(0, checkpointBuffer.length);
            await saveTracksCheckpoint(db, toSave);
            postProgress({
              stage: 'lastfm',
              processed: processedCount,
              total,
              message: `階段 3/3：社群標籤與分類進度（${processedCount}/${total}）`,
              updatedTracks: toSave,
            });
          }

          // Strict rate-limit: max 3 requests per 300ms interval when calling Last.fm
          if (useLastFm && i + 3 < needStage3Tracks.length) {
            const elapsed = Date.now() - startTs;
            if (elapsed < 300) {
              await sleep(300 - elapsed);
            }
          }
        }
      }
    }

    postProgress({
      stage: paused ? 'idle' : 'done',
      processed: processedCount,
      total,
      message: paused
        ? `已暫停分析，斷點保存於 ${processedCount}/${total}`
        : `分析完成，共完成 ${processedCount} 首曲目標籤分類`,
      updatedTracks: [],
    });
  } catch (err) {
    postProgress({
      stage: 'error',
      processed: 0,
      total: 0,
      message: err instanceof Error ? err.message : '背景分析發生錯誤',
      updatedTracks: [],
    });
  } finally {
    if (db) db.close();
    running = false;
  }
}

self.onmessage = (event) => {
  const msg = event.data || {};
  if (msg.type === 'START') {
    spotifyAccessToken = msg.accessToken || '';
    lastFmApiKey = msg.lastFmApiKey || '';
    tagProvider = msg.tagProvider || (lastFmApiKey ? 'lastfm' : 'musicbrainz');
    paused = false;
    runEnrichmentPipeline();
  } else if (msg.type === 'PAUSE') {
    paused = true;
  } else if (msg.type === 'UPDATE_TOKEN') {
    spotifyAccessToken = msg.accessToken || '';
  }
};
