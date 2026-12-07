import { useEffect, useMemo, useState } from 'react';
import { Loader2, Minus, Music2, Plus, X } from 'lucide-react';
import { fetchTrackLyrics, type LyricsResult } from '../services/lyricsApi';
import type { TrackMaster } from '../types/music';

interface KaraokeLyricsBarProps {
  open: boolean;
  onClose: () => void;
  track: TrackMaster | null;
  positionMs: number;
  durationMs: number;
  isPlaying: boolean;
  playerMode: 'embed' | 'sdk' | 'ios_connect';
  onSeek: (ms: number) => void;
}

export function KaraokeLyricsBar({
  open,
  onClose,
  track,
  positionMs,
  durationMs,
  isPlaying,
  playerMode,
  onSeek,
}: KaraokeLyricsBarProps) {
  const [lyrics, setLyrics] = useState<LyricsResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [offsetMs, setOffsetMs] = useState(0);

  const trackId = track?.id ?? null;

  useEffect(() => {
    if (!open || !track) {
      setLyrics(null);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setOffsetMs(0);

    fetchTrackLyrics({
      trackId: track.id,
      trackName: track.name,
      artistName: track.artists[0] || '',
      albumName: track.albumName,
      durationMs: track.durationMs,
    })
      .then((res) => {
        if (!cancelled) setLyrics(res);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, trackId]);

  const effectivePosMs = Math.max(0, positionMs + offsetMs);

  const activeLineState = useMemo(() => {
    if (!lyrics || lyrics.synced.length === 0) {
      return { index: -1, nextLyricIndex: -1, isInterlude: false, progressPct: 0 };
    }
    const lines = lyrics.synced;
    let idx = -1;
    for (let i = 0; i < lines.length; i++) {
      if (effectivePosMs >= lines[i].timeMs) {
        idx = i;
      } else {
        break;
      }
    }

    const findNextTextIndex = (fromIdx: number) => {
      for (let j = fromIdx + 1; j < lines.length; j++) {
        if (lines[j].text.trim().length > 0) return j;
      }
      return -1;
    };

    if (idx === -1) {
      return {
        index: -1,
        nextLyricIndex: findNextTextIndex(-1),
        isInterlude: true,
        progressPct: 0,
      };
    }

    const cur = lines[idx];
    const nextLyricIndex = findNextTextIndex(idx);

    // Case 1: Explicit empty LRC break marker (e.g. "[01:41.00]") -> clean interlude
    if (!cur.text) {
      return {
        index: idx,
        nextLyricIndex,
        isInterlude: true,
        progressPct: 0,
      };
    }

    const curStart = cur.timeMs;
    const rawNextStart =
      idx + 1 < lines.length
        ? lines[idx + 1].timeMs
        : Math.max(curStart + 4500, durationMs || track?.durationMs || curStart + 4500);
    const rawSpan = Math.max(400, rawNextStart - curStart);

    // Case 2: Long gap (> 10s) without explicit break marker -> cap singing sweep to natural length
    // and transition to interlude indicator once singing finishes.
    const estimatedSingSpan = Math.min(9000, Math.max(4000, cur.text.length * 220));
    const effectiveSpan = rawSpan > 10_000 ? estimatedSingSpan : rawSpan;
    const elapsedInLine = effectivePosMs - curStart;

    if (rawSpan > 10_000 && elapsedInLine > effectiveSpan + 1200 && rawNextStart - effectivePosMs > 1500) {
      return {
        index: idx,
        nextLyricIndex,
        isInterlude: true,
        progressPct: 100,
      };
    }

    const pct = Math.min(100, Math.max(0, (elapsedInLine / effectiveSpan) * 100));
    return {
      index: idx,
      nextLyricIndex,
      isInterlude: false,
      progressPct: pct,
    };
  }, [lyrics, effectivePosMs, durationMs, track?.durationMs]);

  if (!open) return null;

  const syncedLines = lyrics?.synced ?? [];
  const hasSynced = syncedLines.some((l) => l.text.length > 0);
  const currentLine =
    !activeLineState.isInterlude && activeLineState.index >= 0
      ? syncedLines[activeLineState.index]
      : null;
  const nextLine =
    activeLineState.nextLyricIndex >= 0
      ? syncedLines[activeLineState.nextLyricIndex]
      : null;

  return (
    <div
      role="region"
      aria-label="卡拉 OK 即時歌詞"
      className="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 w-[min(94vw,860px)] pointer-events-none"
    >
      <div className="pointer-events-auto rounded-2xl border border-slate-200/80 dark:border-slate-700/80 bg-white/94 dark:bg-[#0E1319]/94 backdrop-blur-md shadow-2xl px-5 sm:px-7 py-3.5">
        {/* Top micro-header: track info + timing offset + close */}
        <div className="flex items-center justify-between gap-3 text-xs text-slate-500 dark:text-slate-400 mb-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <Music2
              className={`w-3.5 h-3.5 shrink-0 ${
                isPlaying ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'
              }`}
            />
            <span className="truncate font-medium text-slate-700 dark:text-slate-200">
              {track ? `${track.name} — ${track.artists.join(', ')}` : '尚未選擇曲目'}
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {hasSynced && playerMode !== 'embed' && (
              <div
                className="inline-flex items-center gap-0.5 rounded-md border border-slate-200 dark:border-slate-700/80 px-1 py-0.5 bg-slate-100/80 dark:bg-slate-900/70 font-mono-nums"
                title="歌詞時間軸微調（每次 ±0.5 秒）"
              >
                <button
                  type="button"
                  onClick={() => setOffsetMs((v) => v - 500)}
                  aria-label="歌詞提前 0.5 秒"
                  className="p-0.5 hover:text-emerald-600 dark:hover:text-emerald-400 cursor-pointer"
                >
                  <Minus className="w-3 h-3" />
                </button>
                <span className="px-1 text-[11px] min-w-[40px] text-center">
                  {offsetMs === 0
                    ? '0.0s'
                    : `${offsetMs > 0 ? '+' : ''}${(offsetMs / 1000).toFixed(1)}s`}
                </span>
                <button
                  type="button"
                  onClick={() => setOffsetMs((v) => v + 500)}
                  aria-label="歌詞延後 0.5 秒"
                  className="p-0.5 hover:text-emerald-600 dark:hover:text-emerald-400 cursor-pointer"
                >
                  <Plus className="w-3 h-3" />
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={onClose}
              aria-label="關閉浮動歌詞"
              className="p-1 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Karaoke Subtitle Body */}
        <div className="min-h-[72px] flex flex-col items-center justify-center text-center">
          {!track ? (
            <p className="text-sm text-slate-400">點選任一首曲目開始播放即可顯示歌詞</p>
          ) : loading ? (
            <div className="inline-flex items-center gap-2 text-sm text-slate-400">
              <Loader2 className="w-4 h-4 animate-spin text-emerald-500" />
              正在從 LRCLIB 載入同步歌詞...
            </div>
          ) : lyrics?.instrumental ? (
            <p className="text-base font-medium text-slate-500 dark:text-slate-400">
              ♪ 純音樂曲目（Instrumental）
            </p>
          ) : playerMode === 'embed' ? (
            <div className="space-y-1">
              <p className="text-base sm:text-lg font-semibold text-slate-800 dark:text-slate-100 line-clamp-1">
                {syncedLines.find((l) => l.text)?.text || lyrics?.plain[0] || '未找到此曲歌詞'}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Embed 試聽模式無法讀取即時秒數；登入 Spotify Premium 即可啟用卡拉 OK 即時對軸
              </p>
            </div>
          ) : hasSynced ? (
            <div className="w-full space-y-1.5">
              {/* Line 1: Active Karaoke Sweep Line */}
              <div className="min-h-[36px] flex items-center justify-center">
                {currentLine ? (
                  <p
                    className="text-xl sm:text-2xl md:text-[26px] font-bold tracking-wide leading-snug line-clamp-2 bg-clip-text text-transparent transition-[background-size] duration-100"
                    style={{
                      backgroundImage: `linear-gradient(90deg, #10b981 ${activeLineState.progressPct}%, rgba(148, 163, 184, 0.78) ${activeLineState.progressPct}%)`,
                    }}
                  >
                    {currentLine.text}
                  </p>
                ) : (
                  <p className="text-base sm:text-lg font-semibold text-emerald-600/85 dark:text-emerald-400/85">
                    {activeLineState.index === -1 ? '♪ 前奏中...' : '♪ 間奏中...'}
                  </p>
                )}
              </div>

              {/* Line 2: Next Upcoming Line Preview (clickable to jump) */}
              <div className="min-h-[24px] flex items-center justify-center">
                {nextLine ? (
                  <button
                    type="button"
                    onClick={() => onSeek(Math.max(0, nextLine.timeMs - offsetMs))}
                    title="點擊跳至這一句播放"
                    className="text-sm sm:text-base font-medium text-slate-500 dark:text-slate-400 hover:text-emerald-600 dark:hover:text-emerald-400 truncate max-w-full transition-colors cursor-pointer"
                  >
                    {nextLine.text}
                  </button>
                ) : (
                  <span className="text-sm text-slate-400 dark:text-slate-600">♪ —</span>
                )}
              </div>
            </div>
          ) : lyrics && lyrics.plain.length > 0 ? (
            <div className="w-full space-y-1">
              <p className="text-base sm:text-lg font-medium text-slate-700 dark:text-slate-200 line-clamp-1">
                {lyrics.plain[0]}
              </p>
              <p className="text-xs text-slate-400">
                LRCLIB 僅收錄此曲純文字歌詞（尚無時間軸）
              </p>
            </div>
          ) : (
            <p className="text-sm text-slate-400">
              目前在 LRCLIB 找不到這首歌的同步歌詞
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
