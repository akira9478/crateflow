import { useMemo, useState } from 'react';
import { ListPlus, Play, RefreshCw, Shuffle } from 'lucide-react';
import {
  CULTURE_CATEGORIES,
  MOOD_CATEGORIES,
  type CultureCategory,
  type MoodCategory,
  type TopTrackRange,
  type TrackMaster,
} from '../types/music';
import { sampleRandomIds, type PoolTrackEntry } from '../utils/filterEngine';
import { TrackCover } from './TrackCover';

interface ChartsInsightsTabProps {
  poolEntries: PoolTrackEntry[];
  isAuthenticated: boolean;
  topTracksByRange: Record<TopTrackRange, TrackMaster[]>;
  loadingTopRange: TopTrackRange | null;
  onFetchTopTracks: (range: TopTrackRange) => void;
  onOpenSpotifySettings: () => void;
  onPlayNow: (trackId: string) => void;
  onAddToQueue: (trackIds: string[], replace?: boolean) => void;
}

const RANGE_LABELS: Record<TopTrackRange, string> = {
  short_term: '最近 4 週',
  medium_term: '最近 6 個月',
  long_term: '歷年總榜',
};

export function ChartsInsightsTab({
  poolEntries,
  isAuthenticated,
  topTracksByRange,
  loadingTopRange,
  onFetchTopTracks,
  onOpenSpotifySettings,
  onPlayNow,
  onAddToQueue,
}: ChartsInsightsTabProps) {
  const [section, setSection] = useState<'local' | 'api'>('local');
  const [popularityMode, setPopularityMode] = useState<'popular' | 'hidden'>('popular');
  const [apiRange, setApiRange] = useState<TopTrackRange>('short_term');
  const [apiCultureFilter, setApiCultureFilter] = useState<CultureCategory | 'ALL'>('ALL');
  const [apiMoodFilter, setApiMoodFilter] = useState<MoodCategory | 'ALL'>('ALL');
  const [apiTagFilter, setApiTagFilter] = useState<string>('ALL');
  const [showAllTagRanks, setShowAllTagRanks] = useState(false);

  // 1. Favorite Artists Ranking
  const artistRanking = useMemo(() => {
    const map = new Map<string, { artist: string; trackIds: string[] }>();
    for (const entry of poolEntries) {
      for (const artist of entry.track.artists) {
        const cur = map.get(artist);
        if (cur) {
          cur.trackIds.push(entry.track.id);
        } else {
          map.set(artist, { artist, trackIds: [entry.track.id] });
        }
      }
    }
    return Array.from(map.values())
      .sort((a, b) => b.trackIds.length - a.trackIds.length)
      .slice(0, 12);
  }, [poolEntries]);

  // 2. Culture & Mood Breakdown
  const cultureBreakdown = useMemo(() => {
    const map = new Map<CultureCategory, string[]>();
    CULTURE_CATEGORIES.forEach((c) => map.set(c, []));
    for (const entry of poolEntries) {
      map.get(entry.track.normalizedCulture)?.push(entry.track.id);
    }
    return Array.from(map.entries())
      .map(([label, trackIds]) => ({ label, trackIds, count: trackIds.length }))
      .filter((x) => x.count > 0)
      .sort((a, b) => b.count - a.count);
  }, [poolEntries]);

  const moodBreakdown = useMemo(() => {
    const map = new Map<MoodCategory, string[]>();
    MOOD_CATEGORIES.forEach((m) => map.set(m, []));
    for (const entry of poolEntries) {
      map.get(entry.track.moodCategory)?.push(entry.track.id);
    }
    return Array.from(map.entries())
      .map(([label, trackIds]) => ({ label, trackIds, count: trackIds.length }))
      .filter((x) => x.count > 0)
      .sort((a, b) => b.count - a.count);
  }, [poolEntries]);

  // 2B. Genre & Tag Breakdown (Spotify + MusicBrainz + Custom Tags)
  const tagRanking = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const entry of poolEntries) {
      const unique = new Set<string>();
      for (const g of entry.track.rawGenres || []) {
        const clean = g.trim().toLowerCase();
        if (clean) unique.add(clean);
      }
      for (const ct of entry.track.customTags || []) {
        const clean = ct.trim();
        if (clean) unique.add(`#${clean}`);
      }
      for (const tag of unique) {
        const list = map.get(tag);
        if (list) {
          list.push(entry.track.id);
        } else {
          map.set(tag, [entry.track.id]);
        }
      }
    }
    return Array.from(map.entries())
      .map(([tag, trackIds]) => ({ tag, trackIds, count: trackIds.length }))
      .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
  }, [poolEntries]);

  // 3. Cross-Playlist Overlap Champions
  const overlapChampions = useMemo(() => {
    return poolEntries
      .filter((e) => e.sourceCount >= 2)
      .sort((a, b) => b.sourceCount - a.sourceCount || b.track.popularity - a.track.popularity)
      .slice(0, 20);
  }, [poolEntries]);

  // 4. Mainstream Popular vs Hidden Gems
  const popularityTracks = useMemo(() => {
    const list = [...poolEntries];
    if (popularityMode === 'popular') {
      return list.sort((a, b) => b.track.popularity - a.track.popularity).slice(0, 20);
    }
    return list.sort((a, b) => a.track.popularity - b.track.popularity).slice(0, 20);
  }, [poolEntries, popularityMode]);

  // API Top Tracks with local culture/mood/tag cross-filtering
  const rawApiTracks = topTracksByRange[apiRange] || [];
  const apiAvailableTags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const t of rawApiTracks) {
      const unique = new Set<string>();
      for (const g of t.rawGenres || []) {
        const clean = g.trim().toLowerCase();
        if (clean) unique.add(clean);
      }
      for (const ct of t.customTags || []) {
        const clean = ct.trim();
        if (clean) unique.add(`#${clean}`);
      }
      for (const tag of unique) {
        counts.set(tag, (counts.get(tag) ?? 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([tag, count]) => ({ tag, count }));
  }, [rawApiTracks]);

  const filteredApiTracks = useMemo(() => {
    return rawApiTracks.filter((t) => {
      if (apiCultureFilter !== 'ALL' && t.normalizedCulture !== apiCultureFilter) return false;
      if (apiMoodFilter !== 'ALL' && t.moodCategory !== apiMoodFilter) return false;
      if (apiTagFilter !== 'ALL') {
        const rawMatches = (t.rawGenres || []).some(
          (g) => g.trim().toLowerCase() === apiTagFilter
        );
        const customMatches = (t.customTags || []).some((ct) => `#${ct.trim()}` === apiTagFilter);
        if (!rawMatches && !customMatches) return false;
      }
      return true;
    });
  }, [rawApiTracks, apiCultureFilter, apiMoodFilter, apiTagFilter]);

  const queueAll = (ids: string[]) => {
    if (ids.length > 0) onAddToQueue(ids, false);
  };

  const queueRandom15 = (ids: string[]) => {
    const sampled = sampleRandomIds(ids, 15);
    if (sampled.length > 0) onAddToQueue(sampled, false);
  };

  const totalPool = Math.max(1, poolEntries.length);

  return (
    <div className="space-y-5">
      {/* Sub-view Segmented Control */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center p-1 rounded-lg bg-slate-200/70 dark:bg-[#13171D] border border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={() => setSection('local')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              section === 'local'
                ? 'bg-white dark:bg-[#1A2029] text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            本地曲庫統計榜
          </button>
          <button
            type="button"
            onClick={() => setSection('api')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              section === 'api'
                ? 'bg-white dark:bg-[#1A2029] text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            Spotify API 循環榜
          </button>
        </div>

        <span className="text-xs text-slate-500 dark:text-slate-400 font-mono-nums">
          統計範圍：{poolEntries.length.toLocaleString()} 首來源池曲目
        </span>
      </div>

      {section === 'local' ? (
        <div className="space-y-5">
          {/* Row 1: Culture & Mood Distributions */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Culture Breakdown */}
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#13171D] p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  文化圈佔比榜
                </h3>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => queueRandom15(poolEntries.map((e) => e.track.id))}
                    className="px-2 py-1 text-[11px] font-medium rounded border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-emerald-500 whitespace-nowrap cursor-pointer"
                  >
                    隨機抽 15 首
                  </button>
                </div>
              </div>
              <div className="space-y-2.5">
                {cultureBreakdown.map((item) => {
                  const pct = Math.round((item.count / totalPool) * 100);
                  return (
                    <div key={item.label} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <button
                          type="button"
                          onClick={() => queueAll(item.trackIds)}
                          className="font-medium text-slate-700 dark:text-slate-200 hover:text-emerald-700 dark:hover:text-emerald-400 cursor-pointer"
                          title="點擊將此分類全部加入佇列"
                        >
                          {item.label}
                        </button>
                        <span className="font-mono-nums text-slate-500 dark:text-slate-400">
                          {item.count} 首 ({pct}%)
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-emerald-600 dark:bg-emerald-500"
                          style={{ width: `${Math.max(4, pct)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Mood Breakdown */}
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#13171D] p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  能量情境佔比榜
                </h3>
                <button
                  type="button"
                  onClick={() => queueAll(moodBreakdown[0]?.trackIds ?? [])}
                  disabled={!moodBreakdown.length}
                  className="px-2 py-1 text-[11px] font-medium rounded border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-emerald-500 whitespace-nowrap cursor-pointer disabled:opacity-40"
                >
                  首選情境入佇列
                </button>
              </div>
              <div className="space-y-2.5">
                {moodBreakdown.map((item) => {
                  const pct = Math.round((item.count / totalPool) * 100);
                  return (
                    <div key={item.label} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <button
                          type="button"
                          onClick={() => queueAll(item.trackIds)}
                          className="font-medium text-slate-700 dark:text-slate-200 hover:text-emerald-700 dark:hover:text-emerald-400 cursor-pointer"
                          title="點擊將此情境全部加入佇列"
                        >
                          {item.label}
                        </button>
                        <span className="font-mono-nums text-slate-500 dark:text-slate-400">
                          {item.count} 首 ({pct}%)
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-slate-700 dark:bg-slate-300"
                          style={{ width: `${Math.max(4, pct)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Row 1B: Genre & Tag Analytics (Spotify + MusicBrainz + Custom Tags) */}
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#13171D] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  熱門曲風與標籤榜（Spotify · MusicBrainz · 自訂）
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  目前來源池共統計 {tagRanking.length} 種曲風與自訂標籤，點擊標籤可直接將該分類加入佇列
                </p>
              </div>
              <div className="flex items-center gap-2">
                {tagRanking.length > 16 && (
                  <button
                    type="button"
                    onClick={() => setShowAllTagRanks((v) => !v)}
                    className="px-2.5 py-1 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-emerald-500 whitespace-nowrap cursor-pointer"
                  >
                    {showAllTagRanks ? '收合為前 16 名' : `展開全部 (${tagRanking.length})`}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() =>
                    queueRandom15(
                      Array.from(new Set(tagRanking.slice(0, 10).flatMap((t) => t.trackIds)))
                    )
                  }
                  disabled={tagRanking.length === 0}
                  className="px-2.5 py-1 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-emerald-500 inline-flex items-center gap-1 whitespace-nowrap cursor-pointer disabled:opacity-40"
                >
                  <Shuffle className="w-3 h-3" />
                  前 10 標籤抽 15 首
                </button>
              </div>
            </div>

            {tagRanking.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 py-6 text-center">
                尚未取得外部曲風標籤，請先點擊上方「背景分析」或「補跑缺標籤」透過 Spotify / MusicBrainz 補齊。
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 max-h-80 overflow-y-auto pr-1">
                {(showAllTagRanks ? tagRanking : tagRanking.slice(0, 16)).map((item, idx) => {
                  const maxCount = tagRanking[0]?.count || 1;
                  const widthPct = Math.round((item.count / maxCount) * 100);
                  const pctOfPool = Math.round((item.count / totalPool) * 100);
                  return (
                    <button
                      key={item.tag}
                      type="button"
                      onClick={() => queueAll(item.trackIds)}
                      title={`點擊將「${item.tag}」全部 ${item.count} 首加入佇列`}
                      className="text-left p-2.5 rounded-md border border-slate-200/80 dark:border-slate-800 bg-[#F6F7F9]/70 dark:bg-[#0B0E11]/70 hover:border-emerald-500/70 transition-colors space-y-1.5 cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-medium text-slate-800 dark:text-slate-100 truncate">
                          <span className="font-mono-nums text-slate-400 mr-1.5">
                            {idx + 1}.
                          </span>
                          {item.tag}
                        </span>
                        <span className="font-mono-nums text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
                          {item.count} ({pctOfPool}%)
                        </span>
                      </div>
                      <div className="h-1.5 rounded-full bg-slate-200/80 dark:bg-slate-800 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-emerald-600/85 dark:bg-emerald-500/85"
                          style={{ width: `${Math.max(6, widthPct)}%` }}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Row 2: Favorite Artists Chart */}
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#13171D] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                本命歌手總榜
              </h3>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    queueRandom15(Array.from(new Set(artistRanking.flatMap((a) => a.trackIds))))
                  }
                  disabled={artistRanking.length === 0}
                  className="px-2.5 py-1 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-emerald-500 inline-flex items-center gap-1 whitespace-nowrap cursor-pointer disabled:opacity-40"
                >
                  <Shuffle className="w-3 h-3" />
                  隨機抽 15 首
                </button>
                <button
                  type="button"
                  onClick={() =>
                    queueAll(Array.from(new Set(artistRanking.flatMap((a) => a.trackIds))))
                  }
                  disabled={artistRanking.length === 0}
                  className="px-2.5 py-1 text-xs font-medium rounded-md bg-emerald-700 dark:bg-emerald-600 text-white hover:bg-emerald-600 inline-flex items-center gap-1 whitespace-nowrap cursor-pointer disabled:opacity-40"
                >
                  <ListPlus className="w-3 h-3" />
                  整榜加入佇列
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2">
              {artistRanking.map((item, idx) => {
                const maxCount = artistRanking[0]?.trackIds.length || 1;
                const widthPct = Math.round((item.trackIds.length / maxCount) * 100);
                return (
                  <div
                    key={item.artist}
                    className="flex items-center gap-3 py-1.5 border-b border-slate-100 dark:border-slate-800/60 last:border-b-0"
                  >
                    <span className="w-5 text-xs font-mono-nums text-slate-400 text-right shrink-0">
                      {idx + 1}
                    </span>
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-medium text-slate-800 dark:text-slate-100 truncate">
                          {item.artist}
                        </span>
                        <span className="font-mono-nums text-slate-500 dark:text-slate-400 shrink-0">
                          {item.trackIds.length} 首
                        </span>
                      </div>
                      <div className="h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-emerald-600/85 dark:bg-emerald-500/85"
                          style={{ width: `${Math.max(8, widthPct)}%` }}
                        />
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => queueAll(item.trackIds)}
                      title={`將 ${item.artist} 的曲目加入佇列`}
                      className="p-1 text-slate-400 hover:text-emerald-600 dark:hover:text-emerald-400 cursor-pointer"
                    >
                      <ListPlus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Row 3: Cross-Playlist Overlap + Popular vs Hidden Gems */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            {/* Cross-Playlist Overlap Champions */}
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#13171D] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    跨歌單重複霸榜
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    同時收錄於 2 個以上來源清單的真愛曲目
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={overlapChampions.length === 0}
                    onClick={() => queueRandom15(overlapChampions.map((e) => e.track.id))}
                    className="px-2 py-1 text-[11px] font-medium rounded border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-emerald-500 whitespace-nowrap cursor-pointer disabled:opacity-40"
                  >
                    隨機抽 15 首
                  </button>
                  <button
                    type="button"
                    disabled={overlapChampions.length === 0}
                    onClick={() => queueAll(overlapChampions.map((e) => e.track.id))}
                    className="px-2 py-1 text-[11px] font-medium rounded bg-emerald-700 dark:bg-emerald-600 text-white hover:bg-emerald-600 whitespace-nowrap cursor-pointer disabled:opacity-40"
                  >
                    整榜加入
                  </button>
                </div>
              </div>

              {overlapChampions.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400 py-6 text-center">
                  匯入多張歌單後，這裡將自動統計跨清單重複出現的愛歌。
                </p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800/70 max-h-72 overflow-y-auto">
                  {overlapChampions.map((entry, idx) => (
                    <div key={entry.track.id} className="flex items-center gap-2.5 py-2">
                      <span className="w-5 text-xs font-mono-nums text-slate-400 text-right shrink-0">
                        {idx + 1}
                      </span>
                      <TrackCover
                        src={entry.track.cover}
                        title={entry.track.name}
                        culture={entry.track.normalizedCulture}
                        size="sm"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                          {entry.track.name}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {entry.track.artists.join(', ')} · 出現於 {entry.sourceCount} 個來源
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => onPlayNow(entry.track.id)}
                        aria-label={`播放 ${entry.track.name}`}
                        className="p-1.5 text-slate-400 hover:text-emerald-600 dark:hover:text-emerald-400 cursor-pointer"
                      >
                        <Play className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Mainstream Popular vs Hidden Gems */}
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#13171D] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex items-center p-0.5 rounded-md bg-slate-100 dark:bg-[#0B0E11] border border-slate-200 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => setPopularityMode('popular')}
                    className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer ${
                      popularityMode === 'popular'
                        ? 'bg-white dark:bg-[#1A2029] text-slate-900 dark:text-slate-100'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    大眾熱門榜
                  </button>
                  <button
                    type="button"
                    onClick={() => setPopularityMode('hidden')}
                    className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer ${
                      popularityMode === 'hidden'
                        ? 'bg-white dark:bg-[#1A2029] text-slate-900 dark:text-slate-100'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    冷門寶藏榜
                  </button>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={popularityTracks.length === 0}
                    onClick={() => queueRandom15(popularityTracks.map((e) => e.track.id))}
                    className="px-2 py-1 text-[11px] font-medium rounded border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-emerald-500 whitespace-nowrap cursor-pointer disabled:opacity-40"
                  >
                    隨機抽 15 首
                  </button>
                  <button
                    type="button"
                    disabled={popularityTracks.length === 0}
                    onClick={() => queueAll(popularityTracks.map((e) => e.track.id))}
                    className="px-2 py-1 text-[11px] font-medium rounded bg-emerald-700 dark:bg-emerald-600 text-white hover:bg-emerald-600 whitespace-nowrap cursor-pointer disabled:opacity-40"
                  >
                    整榜加入
                  </button>
                </div>
              </div>

              <div className="divide-y divide-slate-100 dark:divide-slate-800/70 max-h-72 overflow-y-auto">
                {popularityTracks.map((entry, idx) => (
                  <div key={entry.track.id} className="flex items-center gap-2.5 py-2">
                    <span className="w-5 text-xs font-mono-nums text-slate-400 text-right shrink-0">
                      {idx + 1}
                    </span>
                    <TrackCover
                      src={entry.track.cover}
                      title={entry.track.name}
                      culture={entry.track.normalizedCulture}
                      size="sm"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                        {entry.track.name}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {entry.track.artists.join(', ')} · {entry.track.normalizedCulture}
                      </p>
                    </div>
                    <span className="text-xs font-mono-nums text-slate-500 dark:text-slate-400 shrink-0">
                      POP {entry.track.popularity}
                    </span>
                    <button
                      type="button"
                      onClick={() => onPlayNow(entry.track.id)}
                      aria-label={`播放 ${entry.track.name}`}
                      className="p-1.5 text-slate-400 hover:text-emerald-600 dark:hover:text-emerald-400 cursor-pointer"
                    >
                      <Play className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      ) : (
        /* Spotify API Personal Top Tracks Section */
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#13171D] p-4 space-y-4">
          {!isAuthenticated ? (
            <div className="py-12 text-center space-y-3">
              <p className="text-sm font-medium text-slate-800 dark:text-slate-100">
                登入 Spotify 後即可手動拉取個人循環榜
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                支援拉取「最近 4 週」、「最近 6 個月」與「歷年總榜」前 50 首，並與本地分析的文化圈與能量情境標籤即時交叉過濾。
              </p>
              <button
                type="button"
                onClick={onOpenSpotifySettings}
                className="px-4 py-2 text-xs font-medium rounded-md bg-emerald-700 dark:bg-emerald-600 text-white hover:bg-emerald-600 cursor-pointer"
              >
                前往 Spotify 登入設定
              </button>
            </div>
          ) : (
            <>
              {/* Range selector + manual pull button */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="inline-flex items-center gap-1 p-1 rounded-md bg-[#F6F7F9] dark:bg-[#0B0E11] border border-slate-200 dark:border-slate-800">
                  {(['short_term', 'medium_term', 'long_term'] as TopTrackRange[]).map((range) => (
                    <button
                      key={range}
                      type="button"
                      onClick={() => setApiRange(range)}
                      className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        apiRange === range
                          ? 'bg-white dark:bg-[#1A2029] text-slate-900 dark:text-slate-100 shadow-xs'
                          : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                    >
                      {RANGE_LABELS[range]}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={loadingTopRange !== null}
                    onClick={() => onFetchTopTracks(apiRange)}
                    className="h-8 px-3 inline-flex items-center gap-1.5 text-xs font-medium rounded-md border border-emerald-600/60 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/10 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${loadingTopRange === apiRange ? 'animate-spin' : ''}`}
                    />
                    {loadingTopRange === apiRange
                      ? '拉取中...'
                      : `手動拉取${RANGE_LABELS[apiRange]}`}
                  </button>

                  <button
                    type="button"
                    disabled={filteredApiTracks.length === 0}
                    onClick={() => queueRandom15(filteredApiTracks.map((t) => t.id))}
                    className="h-8 px-3 inline-flex items-center gap-1 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:border-emerald-500 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40"
                  >
                    <Shuffle className="w-3.5 h-3.5" />
                    隨機抽 15 首
                  </button>

                  <button
                    type="button"
                    disabled={filteredApiTracks.length === 0}
                    onClick={() => queueAll(filteredApiTracks.map((t) => t.id))}
                    className="h-8 px-3 inline-flex items-center gap-1 text-xs font-medium rounded-md bg-emerald-700 dark:bg-emerald-600 text-white hover:bg-emerald-600 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40"
                  >
                    <ListPlus className="w-3.5 h-3.5" />
                    整榜加入佇列
                  </button>
                </div>
              </div>

              {/* Cross-filter with Local Culture & Mood Tags */}
              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-200/80 dark:border-slate-800/80">
                <span className="text-xs text-slate-500 dark:text-slate-400">本地標籤交叉過濾：</span>
                <select
                  aria-label="文化圈過濾"
                  value={apiCultureFilter}
                  onChange={(e) => setApiCultureFilter(e.target.value as CultureCategory | 'ALL')}
                  className="h-7 px-2 text-xs rounded border border-slate-200 dark:border-slate-800 bg-[#F6F7F9] dark:bg-[#0B0E11] text-slate-800 dark:text-slate-200"
                >
                  <option value="ALL">全部文化圈</option>
                  {CULTURE_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="能量狀態過濾"
                  value={apiMoodFilter}
                  onChange={(e) => setApiMoodFilter(e.target.value as MoodCategory | 'ALL')}
                  className="h-7 px-2 text-xs rounded border border-slate-200 dark:border-slate-800 bg-[#F6F7F9] dark:bg-[#0B0E11] text-slate-800 dark:text-slate-200"
                >
                  <option value="ALL">全部能量情境</option>
                  {MOOD_CATEGORIES.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
                {apiAvailableTags.length > 0 && (
                  <select
                    aria-label="曲風標籤過濾"
                    value={apiTagFilter}
                    onChange={(e) => setApiTagFilter(e.target.value)}
                    className="h-7 px-2 text-xs rounded border border-slate-200 dark:border-slate-800 bg-[#F6F7F9] dark:bg-[#0B0E11] text-slate-800 dark:text-slate-200 max-w-[160px]"
                  >
                    <option value="ALL">全部曲風標籤</option>
                    {apiAvailableTags.map((item) => (
                      <option key={item.tag} value={item.tag}>
                        {item.tag} ({item.count})
                      </option>
                    ))}
                  </select>
                )}
                <span className="text-xs font-mono-nums text-slate-500 dark:text-slate-400 ml-auto">
                  顯示 {filteredApiTracks.length} / {rawApiTracks.length} 首
                </span>
              </div>

              {rawApiTracks.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                  尚未拉取「{RANGE_LABELS[apiRange]}」資料，請點擊上方「手動拉取」按鈕從 Spotify API 載入。
                </div>
              ) : filteredApiTracks.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                  此交叉過濾條件下無符合歌曲，請調整文化圈或能量篩選。
                </div>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800/70 max-h-[420px] overflow-y-auto">
                  {filteredApiTracks.map((track, idx) => (
                    <div key={track.id} className="flex items-center gap-3 py-2.5 px-1">
                      <span className="w-6 text-xs font-mono-nums text-slate-400 text-right shrink-0">
                        {idx + 1}
                      </span>
                      <TrackCover
                        src={track.cover}
                        title={track.name}
                        culture={track.normalizedCulture}
                        size="sm"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                          {track.name}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {track.artists.join(', ')} · {track.normalizedCulture} · {track.moodCategory}
                        </p>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => onPlayNow(track.id)}
                          aria-label={`播放 ${track.name}`}
                          className="p-1.5 text-slate-400 hover:text-emerald-600 dark:hover:text-emerald-400 cursor-pointer"
                        >
                          <Play className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onAddToQueue([track.id], false)}
                          aria-label={`將 ${track.name} 加入佇列`}
                          className="p-1.5 text-slate-400 hover:text-emerald-600 dark:hover:text-emerald-400 cursor-pointer"
                        >
                          <ListPlus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
