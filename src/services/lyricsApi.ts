export interface LyricLine {
  timeMs: number;
  text: string;
}

export interface LyricsResult {
  trackId: string;
  synced: LyricLine[];
  plain: string[];
  instrumental: boolean;
  source: 'lrclib' | 'none';
}

interface LrcLibItem {
  id?: number;
  trackName?: string;
  artistName?: string;
  albumName?: string;
  duration?: number;
  instrumental?: boolean;
  plainLyrics?: string | null;
  syncedLyrics?: string | null;
}

const lyricsCache = new Map<string, LyricsResult>();

/**
 * Parses standard LRC format ([mm:ss.xx] or [mm:ss.xxx], including multi-timestamp lines).
 */
export function parseLrc(lrc: string): LyricLine[] {
  const lines: LyricLine[] = [];
  const rawLines = lrc.split(/\r?\n/);
  const timeTagRe = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g;

  for (const raw of rawLines) {
    const timestamps: number[] = [];
    let match: RegExpExecArray | null;
    timeTagRe.lastIndex = 0;

    while ((match = timeTagRe.exec(raw)) !== null) {
      const min = Number(match[1]);
      const sec = Number(match[2]);
      const fracRaw = match[3] || '0';
      const fracMs =
        fracRaw.length === 1
          ? Number(fracRaw) * 100
          : fracRaw.length === 2
            ? Number(fracRaw) * 10
            : Number(fracRaw);
      timestamps.push(min * 60_000 + sec * 1000 + fracMs);
    }

    if (timestamps.length === 0) continue;
    // Preserve empty timestamp lines (e.g. "[01:41.00]") as explicit instrumental break markers
    const text = raw.replace(timeTagRe, '').trim();

    for (const timeMs of timestamps) {
      lines.push({ timeMs, text });
    }
  }

  const sorted = lines.sort((a, b) => a.timeMs - b.timeMs);
  // Collapse consecutive empty break markers into a single break point
  return sorted.filter((line, idx) => {
    if (line.text !== '') return true;
    if (idx === 0) return false;
    return sorted[idx - 1].text !== '';
  });
}

function cleanTrackTitle(title: string): string {
  return title
    .replace(/\s*\((?:feat\.?|ft\.?|with|remaster(?:ed)?|live|ver\.?|version|radio edit)[^)]*\)/gi, '')
    .replace(/\s*\[[^\]]*\]/g, '')
    .replace(/\s*-\s*(?:remaster(?:ed)?|single version|radio edit|live|acoustic).*$/i, '')
    .trim();
}

function toLyricsResult(trackId: string, item: LrcLibItem | null): LyricsResult {
  if (!item) {
    return { trackId, synced: [], plain: [], instrumental: false, source: 'none' };
  }
  const synced = item.syncedLyrics ? parseLrc(item.syncedLyrics) : [];
  const plain = item.plainLyrics
    ? item.plainLyrics
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)
    : [];
  return {
    trackId,
    synced,
    plain,
    instrumental: Boolean(item.instrumental),
    source: synced.length > 0 || plain.length > 0 || item.instrumental ? 'lrclib' : 'none',
  };
}

/**
 * Fetches synced LRC lyrics from LRCLIB (free, keyless, HTTPS + CORS enabled) with local cache.
 */
export async function fetchTrackLyrics(params: {
  trackId: string;
  trackName: string;
  artistName: string;
  albumName?: string;
  durationMs?: number;
}): Promise<LyricsResult> {
  const cached = lyricsCache.get(params.trackId);
  if (cached) return cached;

  const durationSec = params.durationMs ? Math.round(params.durationMs / 1000) : undefined;
  let bestItem: LrcLibItem | null = null;

  // 1. Exact lookup via /api/get
  try {
    const qs = new URLSearchParams({
      track_name: params.trackName,
      artist_name: params.artistName,
    });
    if (params.albumName) qs.set('album_name', params.albumName);
    if (durationSec) qs.set('duration', String(durationSec));

    const res = await fetch(`https://lrclib.net/api/get?${qs.toString()}`, {
      headers: { Accept: 'application/json' },
    });
    if (res.ok) {
      const data = (await res.json()) as LrcLibItem;
      if (data.syncedLyrics || data.plainLyrics || data.instrumental) {
        bestItem = data;
      }
    }
  } catch {
    // Fall through to search
  }

  // 2. Fallback fuzzy search if exact match missed or lacked synced timestamps
  if (!bestItem?.syncedLyrics) {
    try {
      const cleaned = cleanTrackTitle(params.trackName);
      const q = `${params.artistName} ${cleaned || params.trackName}`.trim();
      const res = await fetch(
        `https://lrclib.net/api/search?q=${encodeURIComponent(q)}`,
        { headers: { Accept: 'application/json' } }
      );
      if (res.ok) {
        const list = (await res.json()) as LrcLibItem[];
        if (Array.isArray(list) && list.length > 0) {
          const scored = list
            .filter((item) => item.syncedLyrics || item.plainLyrics)
            .sort((a, b) => {
              const aSynced = a.syncedLyrics ? 1 : 0;
              const bSynced = b.syncedLyrics ? 1 : 0;
              if (bSynced !== aSynced) return bSynced - aSynced;
              if (durationSec) {
                const aDiff = Math.abs((a.duration ?? durationSec) - durationSec);
                const bDiff = Math.abs((b.duration ?? durationSec) - durationSec);
                return aDiff - bDiff;
              }
              return 0;
            });

          const candidate = scored[0] ?? null;
          if (candidate && (candidate.syncedLyrics || !bestItem)) {
            bestItem = candidate;
          }
        }
      }
    } catch {
      // Ignore network errors
    }
  }

  const result = toLyricsResult(params.trackId, bestItem);
  lyricsCache.set(params.trackId, result);
  return result;
}
