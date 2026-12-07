import { useMemo, useRef, useState } from 'react';
import {
  BookmarkPlus,
  ChevronDown,
  ChevronUp,
  ListEnd,
  ListMusic,
  ListPlus,
  Pencil,
  Play,
  RotateCcw,
  Search,
  Shuffle,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import type {
  CultureCategory,
  FacetItem,
  FilterRules,
  MoodCategory,
  SavedView,
  TrackMaster,
} from '../types/music';
import {
  DEFAULT_BPM_MAX,
  DEFAULT_BPM_MIN,
  sampleRandomIds,
  type FilterComputationResult,
  type PoolTrackEntry,
} from '../utils/filterEngine';
import { TrackCover } from './TrackCover';

interface FilterMixTabProps {
  rules: FilterRules;
  onChangeRules: (next: FilterRules) => void;
  onResetRules: () => void;
  result: FilterComputationResult;
  savedViews: SavedView[];
  onApplyView: (view: SavedView) => void;
  onSaveCurrentView: (name: string) => void;
  onDeleteView: (viewId: string) => void;
  activeTrackId: string | null;
  hasLikedSource: boolean;
  categoryThreshold: number;
  artistThreshold: number;
  onChangeThresholds: (cat: number, art: number) => void;
  onPlayNow: (trackId: string) => void;
  onPlayNext: (trackId: string) => void;
  onAddToQueue: (trackIds: string[], replace?: boolean) => void;
  onExportToSpotify: (trackIds: string[]) => void;
  onEditTrack: (track: TrackMaster) => void;
}

type SortKey = 'added_desc' | 'bpm_desc' | 'bpm_asc' | 'energy_desc' | 'popularity_desc' | 'hidden_gems';

const ROW_HEIGHT = 60;
const OVERSCAN = 6;

export function FilterMixTab({
  rules,
  onChangeRules,
  onResetRules,
  result,
  savedViews,
  onApplyView,
  onSaveCurrentView,
  onDeleteView,
  activeTrackId,
  hasLikedSource,
  categoryThreshold,
  artistThreshold,
  onChangeThresholds,
  onPlayNow,
  onPlayNext,
  onAddToQueue,
  onExportToSpotify,
  onEditTrack,
}: FilterMixTabProps) {
  const [sortBy, setSortBy] = useState<SortKey>('added_desc');
  const [showMoreCategories, setShowMoreCategories] = useState(false);
  const [showMoreArtists, setShowMoreArtists] = useState(false);
  const [showMoreTags, setShowMoreTags] = useState(false);
  const [showCustomDate, setShowCustomDate] = useState(false);
  const [showThresholdPanel, setShowThresholdPanel] = useState(false);
  const [savingPreset, setSavingPreset] = useState(false);
  const [presetName, setPresetName] = useState('');

  // Virtual scroll state
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const viewportHeight = 460;

  const sortedEntries = useMemo<PoolTrackEntry[]>(() => {
    const list = [...result.filteredEntries];
    switch (sortBy) {
      case 'bpm_desc':
        return list.sort((a, b) => (b.track.audio?.tempo ?? 0) - (a.track.audio?.tempo ?? 0));
      case 'bpm_asc':
        return list.sort(
          (a, b) => (a.track.audio?.tempo ?? 999) - (b.track.audio?.tempo ?? 999)
        );
      case 'energy_desc':
        return list.sort((a, b) => (b.track.audio?.energy ?? -1) - (a.track.audio?.energy ?? -1));
      case 'popularity_desc':
        return list.sort((a, b) => b.track.popularity - a.track.popularity);
      case 'hidden_gems':
        return list.sort((a, b) => a.track.popularity - b.track.popularity);
      case 'added_desc':
      default:
        return list.sort((a, b) => b.addedTimestamp - a.addedTimestamp);
    }
  }, [result.filteredEntries, sortBy]);

  // Split facets by threshold, auto-revealing when small pools (e.g. demo 20 tracks) have none above threshold
  const splitFacets = <T extends string>(facets: FacetItem<T>[], threshold: number) => {
    const primary = facets.filter((f) => f.totalInPool >= threshold || f.selected);
    const overflow = facets.filter((f) => f.totalInPool < threshold && !f.selected);
    if (primary.length === 0 && overflow.length > 0) {
      // Auto-surface facets in small demo pools while keeping threshold editable
      return { primary: overflow, overflow: [] as FacetItem<T>[], autoExpanded: true };
    }
    return { primary, overflow, autoExpanded: false };
  };

  const moodSplit = splitFacets(result.moodFacets, categoryThreshold);
  const cultureSplit = splitFacets(result.cultureFacets, categoryThreshold);
  const artistSplit = splitFacets(result.artistFacets, artistThreshold);

  const toggleMood = (mood: MoodCategory) => {
    const exists = rules.moods.includes(mood);
    onChangeRules({
      ...rules,
      moods: exists ? rules.moods.filter((m) => m !== mood) : [...rules.moods, mood],
    });
  };

  const toggleCulture = (culture: CultureCategory) => {
    const exists = rules.cultures.includes(culture);
    onChangeRules({
      ...rules,
      cultures: exists
        ? rules.cultures.filter((c) => c !== culture)
        : [...rules.cultures, culture],
    });
  };

  const toggleArtist = (artist: string) => {
    const exists = rules.artists.includes(artist);
    onChangeRules({
      ...rules,
      artists: exists ? rules.artists.filter((a) => a !== artist) : [...rules.artists, artist],
    });
  };

  const toggleTag = (tag: string) => {
    const current = rules.tags ?? [];
    const exists = current.includes(tag);
    onChangeRules({
      ...rules,
      tags: exists ? current.filter((t) => t !== tag) : [...current, tag],
    });
  };

  const handleSavePresetSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = presetName.trim();
    if (!trimmed) return;
    onSaveCurrentView(trimmed);
    setPresetName('');
    setSavingPreset(false);
  };

  const formatIsoDate = (d: Date): string => {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  };

  const applyRelativeDays = (days: number) => {
    const now = new Date();
    const from = new Date(now.getTime() - days * 86_400_000);
    onChangeRules({
      ...rules,
      dateRange: { from: formatIsoDate(from), to: '' },
    });
  };

  const applyYearFilter = (year: number) => {
    onChangeRules({
      ...rules,
      dateRange: { from: `${year}-01-01`, to: `${year}-12-31` },
    });
  };

  const clearDateRange = () => {
    onChangeRules({
      ...rules,
      dateRange: { from: '', to: '' },
    });
  };

  // Extract up to 3 most recent years present in current pool for 1-tap year filtering
  const availableAddedYears = useMemo(() => {
    const years = new Set<number>();
    for (const e of result.poolEntries) {
      if (e.addedTimestamp > 0) {
        const y = new Date(e.addedTimestamp).getFullYear();
        if (y >= 2008 && y <= 2100) years.add(y);
      }
    }
    return Array.from(years)
      .sort((a, b) => b - a)
      .slice(0, 3);
  }, [result.poolEntries]);

  const activeDatePresetKey = useMemo(() => {
    const { from, to } = rules.dateRange;
    if (!from && !to) return 'all';
    if (!to) {
      const now = Date.now();
      for (const days of [7, 30, 90, 365]) {
        const expected = formatIsoDate(new Date(now - days * 86_400_000));
        if (from === expected) return `days_${days}`;
      }
    }
    const yearMatch = from.match(/^(\d{4})-01-01$/);
    if (yearMatch && to === `${yearMatch[1]}-12-31`) {
      return `year_${yearMatch[1]}`;
    }
    return 'custom';
  }, [rules.dateRange]);

  const hasActiveFilter =
    rules.cultures.length > 0 ||
    rules.moods.length > 0 ||
    rules.artists.length > 0 ||
    (rules.tags?.length ?? 0) > 0 ||
    rules.excludeLiked ||
    rules.searchQuery.trim().length > 0 ||
    rules.bpmRange[0] > DEFAULT_BPM_MIN ||
    rules.bpmRange[1] < DEFAULT_BPM_MAX ||
    Boolean(rules.dateRange.from) ||
    Boolean(rules.dateRange.to);

  // Virtual window math
  const totalHeight = sortedEntries.length * ROW_HEIGHT;
  const startIndex = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN);
  const visibleCount = Math.ceil(viewportHeight / ROW_HEIGHT) + OVERSCAN * 2;
  const endIndex = Math.min(sortedEntries.length, startIndex + visibleCount);
  const visibleRows = sortedEntries.slice(startIndex, endIndex);

  const handleQueueAll = () => {
    const ids = sortedEntries.map((e) => e.track.id);
    if (ids.length > 0) onAddToQueue(ids, false);
  };

  const handleQueueRandom20 = () => {
    const ids = sampleRandomIds(
      sortedEntries.map((e) => e.track.id),
      20
    );
    if (ids.length > 0) onAddToQueue(ids, false);
  };

  const bpmMinPct =
    ((rules.bpmRange[0] - DEFAULT_BPM_MIN) / (DEFAULT_BPM_MAX - DEFAULT_BPM_MIN)) * 100;
  const bpmMaxPct =
    ((rules.bpmRange[1] - DEFAULT_BPM_MIN) / (DEFAULT_BPM_MAX - DEFAULT_BPM_MIN)) * 100;

  return (
    <div className="flex flex-col gap-5">
      {/* Smart Presets Strip */}
      <section className="flex flex-wrap items-center gap-2 pb-4 border-b border-slate-200 dark:border-slate-800/90">
        <span className="text-xs font-medium text-slate-500 dark:text-slate-400 mr-1 whitespace-nowrap shrink-0">
          快捷組合
        </span>
        {savedViews.map((view) => (
          <div
            key={view.viewId}
            className="inline-flex items-center rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#13171D] hover:border-emerald-600/60 dark:hover:border-emerald-500/60 transition-colors"
          >
            <button
              type="button"
              onClick={() => onApplyView(view)}
              className="px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:text-emerald-700 dark:hover:text-emerald-400 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {view.name}
            </button>
            <button
              type="button"
              onClick={() => onDeleteView(view.viewId)}
              title="刪除此快捷組合"
              aria-label={`刪除 ${view.name}`}
              className="pr-2 pl-0.5 py-1.5 text-slate-400 hover:text-red-500 transition-colors cursor-pointer"
            >
              <Trash2 className="w-3 h-3" />
            </button>
          </div>
        ))}

        {savingPreset ? (
          <form onSubmit={handleSavePresetSubmit} className="inline-flex items-center gap-1.5">
            <input
              type="text"
              value={presetName}
              onChange={(e) => setPresetName(e.target.value)}
              placeholder="輸入組合名稱，如重訓日系..."
              autoFocus
              className="h-7 px-2.5 text-xs rounded-md border border-emerald-500 bg-white dark:bg-[#0B0E11] text-slate-900 dark:text-slate-100 focus:outline-none w-44"
            />
            <button
              type="submit"
              className="h-7 px-2.5 text-xs font-medium rounded-md bg-emerald-700 dark:bg-emerald-600 text-white hover:bg-emerald-600 dark:hover:bg-emerald-500 whitespace-nowrap shrink-0 cursor-pointer"
            >
              儲存
            </button>
            <button
              type="button"
              onClick={() => {
                setSavingPreset(false);
                setPresetName('');
              }}
              className="h-7 px-2 text-xs text-slate-500 hover:text-slate-700 dark:hover:text-slate-300 cursor-pointer"
            >
              取消
            </button>
          </form>
        ) : (
          <button
            type="button"
            onClick={() => setSavingPreset(true)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-dashed border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-emerald-600 hover:text-emerald-700 dark:hover:text-emerald-400 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <BookmarkPlus className="w-3.5 h-3.5" />
            儲存目前篩選
          </button>
        )}
      </section>

      {/* Dynamic Facet Filter Panel (Flat single elevation) */}
      <section className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#13171D] p-4 space-y-4">
        {/* Search + Exclude Liked + Threshold + Reset */}
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={rules.searchQuery}
              onChange={(e) => onChangeRules({ ...rules, searchQuery: e.target.value })}
              placeholder="搜尋歌名、歌手、專輯或自訂標籤..."
              className="w-full h-9 pl-8 pr-3 text-xs rounded-md border border-slate-200 dark:border-slate-800 bg-[#F6F7F9] dark:bg-[#0B0E11] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-emerald-500"
            />
          </div>

          <button
            type="button"
            onClick={() => onChangeRules({ ...rules, excludeLiked: !rules.excludeLiked })}
            disabled={!hasLikedSource}
            title={
              hasLikedSource
                ? '排除已存在於「我的已按讚歌曲」中的曲目，適合從匯入歌單挖寶'
                : '同步「我的已按讚歌曲」後即可啟用新歌挖寶排除功能'
            }
            className={`h-9 px-3 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
              rules.excludeLiked
                ? 'bg-emerald-700 dark:bg-emerald-600 text-white border-emerald-700 dark:border-emerald-600'
                : 'bg-transparent text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-slate-400 dark:hover:border-slate-600'
            }`}
          >
            排除已按讚（挖寶）
          </button>

          <button
            type="button"
            onClick={() => setShowThresholdPanel((v) => !v)}
            className={`h-9 px-3 inline-flex items-center gap-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              showThresholdPanel
                ? 'border-emerald-500 text-emerald-700 dark:text-emerald-400 bg-emerald-500/5'
                : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-slate-400 dark:hover:border-slate-600'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            數量門檻
          </button>

          {hasActiveFilter && (
            <button
              type="button"
              onClick={onResetRules}
              className="h-9 px-3 inline-flex items-center gap-1.5 text-xs font-medium rounded-md text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              重置
            </button>
          )}
        </div>

        {/* Configurable Facet Threshold Drawer */}
        {showThresholdPanel && (
          <div className="flex flex-wrap items-center gap-6 px-3.5 py-2.5 rounded-md bg-[#F6F7F9] dark:bg-[#0B0E11] border border-slate-200 dark:border-slate-800 text-xs">
            <label className="flex items-center gap-2 text-slate-700 dark:text-slate-300">
              <span>分類快捷門檻（預設 ≥ 10 首）</span>
              <input
                type="number"
                min={1}
                max={200}
                value={categoryThreshold}
                onChange={(e) =>
                  onChangeThresholds(Math.max(1, Number(e.target.value) || 1), artistThreshold)
                }
                className="w-16 h-7 px-2 font-mono-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#13171D] text-slate-900 dark:text-slate-100"
              />
            </label>
            <label className="flex items-center gap-2 text-slate-700 dark:text-slate-300">
              <span>本命歌手門檻（預設 ≥ 5 首）</span>
              <input
                type="number"
                min={1}
                max={100}
                value={artistThreshold}
                onChange={(e) =>
                  onChangeThresholds(categoryThreshold, Math.max(1, Number(e.target.value) || 1))
                }
                className="w-16 h-7 px-2 font-mono-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#13171D] text-slate-900 dark:text-slate-100"
              />
            </label>
            {(moodSplit.autoExpanded || cultureSplit.autoExpanded || artistSplit.autoExpanded) && (
              <span className="text-slate-500 dark:text-slate-400">
                目前來源池曲數較少，已自動展開全部非零分類以便直接操作。
              </span>
            )}
          </div>
        )}

        {/* Mood & Culture Facet Rows */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-1">
          {/* Mood / Energy */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                狀態 / 能量
              </span>
              {moodSplit.overflow.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowMoreCategories((v) => !v)}
                  className="text-xs text-slate-500 hover:text-emerald-600 dark:hover:text-emerald-400 inline-flex items-center gap-0.5 cursor-pointer"
                >
                  更多 ({moodSplit.overflow.length})
                  {showMoreCategories ? (
                    <ChevronUp className="w-3 h-3" />
                  ) : (
                    <ChevronDown className="w-3 h-3" />
                  )}
                </button>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {[...moodSplit.primary, ...(showMoreCategories ? moodSplit.overflow : [])].map(
                (facet) => (
                  <button
                    key={facet.value}
                    type="button"
                    disabled={facet.disabled}
                    onClick={() => toggleMood(facet.value)}
                    className={`px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 ${
                      facet.selected
                        ? 'bg-emerald-700 dark:bg-emerald-600 text-white border-emerald-700 dark:border-emerald-600 cursor-pointer'
                        : facet.disabled
                          ? 'bg-slate-50 dark:bg-[#0B0E11] text-slate-400 dark:text-slate-600 border-slate-200/70 dark:border-slate-800/70 opacity-45 cursor-not-allowed'
                          : 'bg-[#F6F7F9] dark:bg-[#0B0E11] text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-800 hover:border-emerald-500/70 cursor-pointer'
                    }`}
                  >
                    <span>{facet.value}</span>
                    <span
                      className={`font-mono-nums text-[11px] ${
                        facet.selected ? 'text-emerald-100' : 'text-slate-400 dark:text-slate-500'
                      }`}
                    >
                      ({facet.count.toLocaleString()})
                    </span>
                  </button>
                )
              )}
            </div>
          </div>

          {/* Culture */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                文化圈正規化
              </span>
              {cultureSplit.overflow.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowMoreCategories((v) => !v)}
                  className="text-xs text-slate-500 hover:text-emerald-600 dark:hover:text-emerald-400 inline-flex items-center gap-0.5 cursor-pointer"
                >
                  更多 ({cultureSplit.overflow.length})
                  {showMoreCategories ? (
                    <ChevronUp className="w-3 h-3" />
                  ) : (
                    <ChevronDown className="w-3 h-3" />
                  )}
                </button>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {[...cultureSplit.primary, ...(showMoreCategories ? cultureSplit.overflow : [])].map(
                (facet) => (
                  <button
                    key={facet.value}
                    type="button"
                    disabled={facet.disabled}
                    onClick={() => toggleCulture(facet.value)}
                    className={`px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 ${
                      facet.selected
                        ? 'bg-emerald-700 dark:bg-emerald-600 text-white border-emerald-700 dark:border-emerald-600 cursor-pointer'
                        : facet.disabled
                          ? 'bg-slate-50 dark:bg-[#0B0E11] text-slate-400 dark:text-slate-600 border-slate-200/70 dark:border-slate-800/70 opacity-45 cursor-not-allowed'
                          : 'bg-[#F6F7F9] dark:bg-[#0B0E11] text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-800 hover:border-emerald-500/70 cursor-pointer'
                    }`}
                  >
                    <span>{facet.value}</span>
                    <span
                      className={`font-mono-nums text-[11px] ${
                        facet.selected ? 'text-emerald-100' : 'text-slate-400 dark:text-slate-500'
                      }`}
                    >
                      ({facet.count.toLocaleString()})
                    </span>
                  </button>
                )
              )}
            </div>
          </div>
        </div>

        {/* BPM Dual Range + Date Range */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-3 border-t border-slate-200/80 dark:border-slate-800/80">
          {/* BPM Dual Slider */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-slate-500 dark:text-slate-400">BPM 節奏區間</span>
              <span className="font-mono-nums text-slate-700 dark:text-slate-200 font-medium">
                {rules.bpmRange[0]} – {rules.bpmRange[1]} BPM
              </span>
            </div>
            <div className="relative h-6 flex items-center">
              <div className="w-full h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 relative">
                <div
                  className="absolute top-0 bottom-0 rounded-full bg-emerald-600 dark:bg-emerald-500"
                  style={{
                    left: `${bpmMinPct}%`,
                    right: `${100 - bpmMaxPct}%`,
                  }}
                />
              </div>
              <input
                type="range"
                aria-label="最低 BPM"
                min={DEFAULT_BPM_MIN}
                max={DEFAULT_BPM_MAX}
                value={rules.bpmRange[0]}
                onChange={(e) => {
                  const val = Math.min(Number(e.target.value), rules.bpmRange[1] - 5);
                  onChangeRules({ ...rules, bpmRange: [val, rules.bpmRange[1]] });
                }}
                className="cf-range absolute inset-0 w-full"
              />
              <input
                type="range"
                aria-label="最高 BPM"
                min={DEFAULT_BPM_MIN}
                max={DEFAULT_BPM_MAX}
                value={rules.bpmRange[1]}
                onChange={(e) => {
                  const val = Math.max(Number(e.target.value), rules.bpmRange[0] + 5);
                  onChangeRules({ ...rules, bpmRange: [rules.bpmRange[0], val] });
                }}
                className="cf-range absolute inset-0 w-full"
              />
            </div>
          </div>

          {/* Liked / Added Date Range (1-Tap Presets + Optional Custom Range) */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                按讚 / 加入日期區間
              </span>
              <div className="flex items-center gap-2">
                {(rules.dateRange.from || rules.dateRange.to) && (
                  <button
                    type="button"
                    onClick={clearDateRange}
                    className="text-[11px] text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                  >
                    清除日期
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowCustomDate((v) => !v)}
                  className="text-[11px] text-slate-500 hover:text-emerald-600 dark:hover:text-emerald-400 cursor-pointer"
                >
                  {showCustomDate ? '收合自訂' : '自訂區間'}
                </button>
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={clearDateRange}
                className={`px-2.5 py-1 text-xs font-medium rounded-md border transition-colors cursor-pointer ${
                  activeDatePresetKey === 'all'
                    ? 'bg-emerald-700 dark:bg-emerald-600 text-white border-emerald-700 dark:border-emerald-600'
                    : 'bg-[#F6F7F9] dark:bg-[#0B0E11] text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-800 hover:border-emerald-500/70'
                }`}
              >
                全部
              </button>
              {(
                [
                  { key: 'days_7', label: '近 7 天', days: 7 },
                  { key: 'days_30', label: '近 30 天', days: 30 },
                  { key: 'days_90', label: '近 3 個月', days: 90 },
                  { key: 'days_365', label: '近 1 年', days: 365 },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => applyRelativeDays(opt.days)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md border transition-colors cursor-pointer ${
                    activeDatePresetKey === opt.key
                      ? 'bg-emerald-700 dark:bg-emerald-600 text-white border-emerald-700 dark:border-emerald-600'
                      : 'bg-[#F6F7F9] dark:bg-[#0B0E11] text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-800 hover:border-emerald-500/70'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
              {availableAddedYears.map((yr) => (
                <button
                  key={yr}
                  type="button"
                  onClick={() => applyYearFilter(yr)}
                  className={`px-2.5 py-1 text-xs font-medium font-mono-nums rounded-md border transition-colors cursor-pointer ${
                    activeDatePresetKey === `year_${yr}`
                      ? 'bg-emerald-700 dark:bg-emerald-600 text-white border-emerald-700 dark:border-emerald-600'
                      : 'bg-[#F6F7F9] dark:bg-[#0B0E11] text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-800 hover:border-emerald-500/70'
                  }`}
                >
                  {yr}
                </button>
              ))}
            </div>

            {(showCustomDate || activeDatePresetKey === 'custom') && (
              <div className="flex items-center gap-2 pt-1">
                <input
                  type="date"
                  aria-label="起始日期"
                  value={rules.dateRange.from}
                  onChange={(e) =>
                    onChangeRules({
                      ...rules,
                      dateRange: { ...rules.dateRange, from: e.target.value },
                    })
                  }
                  className="flex-1 h-8 px-2 text-xs font-mono-nums rounded-md border border-slate-200 dark:border-slate-800 bg-[#F6F7F9] dark:bg-[#0B0E11] text-slate-800 dark:text-slate-200 focus:outline-none focus:border-emerald-500"
                />
                <span className="text-xs text-slate-400">至</span>
                <input
                  type="date"
                  aria-label="結束日期"
                  value={rules.dateRange.to}
                  onChange={(e) =>
                    onChangeRules({
                      ...rules,
                      dateRange: { ...rules.dateRange, to: e.target.value },
                    })
                  }
                  className="flex-1 h-8 px-2 text-xs font-mono-nums rounded-md border border-slate-200 dark:border-slate-800 bg-[#F6F7F9] dark:bg-[#0B0E11] text-slate-800 dark:text-slate-200 focus:outline-none focus:border-emerald-500"
                />
              </div>
            )}
          </div>
        </div>

        {/* Dynamic Genre & Tag Facets (Spotify + MusicBrainz + Custom Tags) */}
        {result.tagFacets.length > 0 && (
          <div className="space-y-2 pt-3 border-t border-slate-200/80 dark:border-slate-800/80">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                曲風與標籤（Spotify · MusicBrainz · 自訂，共 {result.tagFacets.length} 種）
              </span>
              {result.tagFacets.length > 14 && (
                <button
                  type="button"
                  onClick={() => setShowMoreTags((v) => !v)}
                  className="text-xs text-slate-500 hover:text-emerald-600 dark:hover:text-emerald-400 inline-flex items-center gap-0.5 whitespace-nowrap cursor-pointer"
                >
                  {showMoreTags
                    ? '收合標籤清單'
                    : `展開全部標籤 (+${result.tagFacets.length - 14})`}
                  {showMoreTags ? (
                    <ChevronUp className="w-3 h-3" />
                  ) : (
                    <ChevronDown className="w-3 h-3" />
                  )}
                </button>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5 max-h-48 overflow-y-auto pr-1">
              {(showMoreTags ? result.tagFacets : result.tagFacets.slice(0, 14)).map((facet) => (
                <button
                  key={facet.value}
                  type="button"
                  disabled={facet.disabled}
                  onClick={() => toggleTag(facet.value)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 flex items-center gap-1 ${
                    facet.selected
                      ? 'bg-emerald-700 dark:bg-emerald-600 text-white border-emerald-700 dark:border-emerald-600 cursor-pointer'
                      : facet.disabled
                        ? 'bg-slate-50 dark:bg-[#0B0E11] text-slate-400 dark:text-slate-600 border-slate-200/70 dark:border-slate-800/70 opacity-45 cursor-not-allowed'
                        : 'bg-[#F6F7F9] dark:bg-[#0B0E11] text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-800 hover:border-emerald-500/70 cursor-pointer'
                  }`}
                >
                  <span className="max-w-[160px] truncate">{facet.value}</span>
                  <span
                    className={`font-mono-nums text-[11px] ${
                      facet.selected ? 'text-emerald-100' : 'text-slate-400 dark:text-slate-500'
                    }`}
                  >
                    ({facet.count})
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Favorite Artists Row */}
        {result.artistFacets.length > 0 && (
          <div className="space-y-2 pt-3 border-t border-slate-200/80 dark:border-slate-800/80">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                本命歌手
              </span>
              {(artistSplit.overflow.length > 0 || artistSplit.primary.length > 10) && (
                <button
                  type="button"
                  onClick={() => setShowMoreArtists((v) => !v)}
                  className="text-xs text-slate-500 hover:text-emerald-600 dark:hover:text-emerald-400 inline-flex items-center gap-0.5 cursor-pointer"
                >
                  {showMoreArtists
                    ? '收合歌手清單'
                    : `展開更多歌手 (${Math.max(artistSplit.overflow.length, artistSplit.primary.length - 10)})`}
                  {showMoreArtists ? (
                    <ChevronUp className="w-3 h-3" />
                  ) : (
                    <ChevronDown className="w-3 h-3" />
                  )}
                </button>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(showMoreArtists
                ? [...artistSplit.primary, ...artistSplit.overflow]
                : artistSplit.primary.slice(0, 10)
              ).map((facet) => (
                <button
                  key={facet.value}
                  type="button"
                  disabled={facet.disabled}
                  onClick={() => toggleArtist(facet.value)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 flex items-center gap-1 ${
                    facet.selected
                      ? 'bg-emerald-700 dark:bg-emerald-600 text-white border-emerald-700 dark:border-emerald-600 cursor-pointer'
                      : facet.disabled
                        ? 'bg-slate-50 dark:bg-[#0B0E11] text-slate-400 dark:text-slate-600 border-slate-200/70 dark:border-slate-800/70 opacity-45 cursor-not-allowed'
                        : 'bg-[#F6F7F9] dark:bg-[#0B0E11] text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-800 hover:border-emerald-500/70 cursor-pointer'
                  }`}
                >
                  <span className="max-w-[140px] truncate">{facet.value}</span>
                  <span
                    className={`font-mono-nums text-[11px] ${
                      facet.selected ? 'text-emerald-100' : 'text-slate-400 dark:text-slate-500'
                    }`}
                  >
                    ({facet.count})
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Filtered Track Results Header & Virtualized List */}
      <section className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#13171D] overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
            <span className="font-semibold text-slate-900 dark:text-slate-100 font-mono-nums">
              {sortedEntries.length.toLocaleString()}
            </span>
            <span>首符合條件</span>
            <span aria-hidden="true" className="text-slate-400">
              /
            </span>
            <span className="font-mono-nums text-slate-500 dark:text-slate-400">
              來源池共 {result.poolEntries.length.toLocaleString()} 首
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="排序方式"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortKey)}
              className="h-8 px-2.5 text-xs rounded-md border border-slate-200 dark:border-slate-800 bg-[#F6F7F9] dark:bg-[#0B0E11] text-slate-700 dark:text-slate-200 focus:outline-none focus:border-emerald-500"
            >
              <option value="added_desc">排序：最新加入</option>
              <option value="bpm_desc">排序：BPM 高 → 低</option>
              <option value="bpm_asc">排序：BPM 低 → 高</option>
              <option value="energy_desc">排序：能量高 → 低</option>
              <option value="popularity_desc">排序：大眾熱門</option>
              <option value="hidden_gems">排序：冷門寶藏</option>
            </select>

            <button
              type="button"
              disabled={sortedEntries.length === 0}
              onClick={handleQueueRandom20}
              className="h-8 px-3 inline-flex items-center gap-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-emerald-500 hover:text-emerald-700 dark:hover:text-emerald-400 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Shuffle className="w-3.5 h-3.5" />
              隨機抽 20 首
            </button>

            <button
              type="button"
              disabled={sortedEntries.length === 0}
              onClick={() => onExportToSpotify(sortedEntries.map((e) => e.track.id))}
              title="將目前篩選結果直接存成 Spotify 歌單（支援 Android Auto 直接播放）"
              className="h-8 px-3 inline-flex items-center gap-1.5 text-xs font-medium rounded-md border border-emerald-600/50 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/10 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <ListMusic className="w-3.5 h-3.5" />
              存成歌單
            </button>

            <button
              type="button"
              disabled={sortedEntries.length === 0}
              onClick={handleQueueAll}
              className="h-8 px-3 inline-flex items-center gap-1.5 text-xs font-medium rounded-md bg-emerald-700 dark:bg-emerald-600 text-white hover:bg-emerald-600 dark:hover:bg-emerald-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <ListPlus className="w-3.5 h-3.5" />
              全部加入佇列
            </button>
          </div>
        </div>

        {/* Empty State */}
        {sortedEntries.length === 0 ? (
          <div className="py-14 px-6 text-center space-y-3">
            <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
              目前篩選條件下沒有符合的歌曲
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              請嘗試放寬 BPM 範圍、取消部分多選條件，或於上方勾選更多來源歌單。
            </p>
            {hasActiveFilter && (
              <button
                type="button"
                onClick={onResetRules}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                重置全部篩選條件
              </button>
            )}
          </div>
        ) : (
          /* Virtualized Track Viewport (handles 2,000+ rows at 60fps) */
          <div
            ref={scrollRef}
            onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
            style={{ height: Math.min(viewportHeight, Math.max(180, totalHeight)) }}
            className="overflow-y-auto relative"
          >
            <div style={{ height: totalHeight, position: 'relative' }}>
              {visibleRows.map((entry, idx) => {
                const absoluteIndex = startIndex + idx;
                const { track } = entry;
                const isActive = activeTrackId === track.id;

                return (
                  <div
                    key={track.id}
                    style={{
                      position: 'absolute',
                      top: absoluteIndex * ROW_HEIGHT,
                      left: 0,
                      right: 0,
                      height: ROW_HEIGHT,
                    }}
                    className={`group flex items-center gap-3 px-4 border-b border-slate-100 dark:border-slate-800/70 transition-colors ${
                      isActive
                        ? 'bg-emerald-500/8 dark:bg-emerald-500/12'
                        : 'hover:bg-slate-50 dark:hover:bg-[#1A2029]'
                    }`}
                  >
                    {/* Play & Cover */}
                    <button
                      type="button"
                      onClick={() => onPlayNow(track.id)}
                      aria-label={`播放 ${track.name}`}
                      className="relative shrink-0 cursor-pointer"
                    >
                      <TrackCover
                        src={track.cover}
                        title={track.name}
                        culture={track.normalizedCulture}
                        size="md"
                      />
                      <span className="absolute inset-0 rounded-md bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white">
                        <Play className="w-4 h-4 fill-current" />
                      </span>
                    </button>

                    {/* Title + Artist + Clean Unboxed Metadata */}
                    <div
                      onClick={() => onPlayNow(track.id)}
                      className="min-w-0 flex-1 cursor-pointer"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <p
                          className={`text-sm font-medium truncate ${
                            isActive
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-slate-900 dark:text-slate-100'
                          }`}
                        >
                          {track.name}
                        </p>
                        {track.enrichStatus < 2 && (
                          <span className="text-[11px] text-amber-600 dark:text-amber-400 shrink-0">
                            待分析
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                        <span className="truncate max-w-[160px] text-slate-600 dark:text-slate-300">
                          {track.artists.join(', ')}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="shrink-0">{track.normalizedCulture}</span>
                        <span aria-hidden="true">·</span>
                        <span className="shrink-0">{track.moodCategory}</span>
                        {track.customTags.length > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="truncate text-emerald-700 dark:text-emerald-400">
                              #{track.customTags.join(' #')}
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    {/* Tabular Audio Telemetry */}
                    <div className="hidden sm:flex items-center gap-4 text-xs font-mono-nums text-slate-500 dark:text-slate-400 shrink-0">
                      <span className="w-16 text-right" title="節奏 BPM">
                        {track.audio ? `${Math.round(track.audio.tempo)} BPM` : '—'}
                      </span>
                      <span className="w-12 text-right" title="能量值 (0~1)">
                        {track.audio ? `E ${track.audio.energy.toFixed(2)}` : '—'}
                      </span>
                      <span className="w-10 text-right hidden md:inline" title="熱門度">
                        {track.popularity}
                      </span>
                    </div>

                    {/* Row Action Affordances */}
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => onPlayNext(track.id)}
                        title="插播下一首"
                        aria-label={`插播 ${track.name}`}
                        className="p-1.5 rounded text-slate-400 hover:text-emerald-700 dark:hover:text-emerald-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                      >
                        <ListEnd className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onAddToQueue([track.id], false)}
                        title="加入佇列尾端"
                        aria-label={`將 ${track.name} 加入佇列`}
                        className="p-1.5 rounded text-slate-400 hover:text-emerald-700 dark:hover:text-emerald-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                      >
                        <ListPlus className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onEditTrack(track)}
                        title="微調單曲標籤"
                        aria-label={`編輯 ${track.name} 標籤`}
                        className="p-1.5 rounded text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
