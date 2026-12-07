import { useEffect, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Compass,
  ExternalLink,
  Headphones,
  KeyRound,
  ListEnd,
  ListMusic,
  ListPlus,
  Loader2,
  Play,
  RefreshCw,
  Sparkles,
  Wand2,
  X,
} from 'lucide-react';
import {
  DEFAULT_MODELS_BY_PROVIDER,
  discoverNewTracksWithAI,
  generateLibraryPlaylistWithAI,
  getDailyAiUsage,
  getSelectedAiModel,
  identifySongWithAI,
  listAvailableAiModels,
  setSelectedAiModel,
  type AiUsageMeta,
  type DailyAiUsage,
} from '../services/geminiApi';
import { searchSpotifyTrack } from '../services/spotifyApi';
import {
  getAiApiKey,
  getAiProvider,
  setAiApiKey,
  setAiProvider,
  type AiProvider,
} from '../services/spotifyAuth';
import {
  CULTURE_CATEGORIES,
  MOOD_CATEGORIES,
  type CultureCategory,
  type MoodCategory,
  type TrackMaster,
} from '../types/music';
import type { PoolTrackEntry } from '../utils/filterEngine';
import { TrackCover } from './TrackCover';

interface SmartRecommendTabProps {
  poolEntries: PoolTrackEntry[];
  trackMap: Map<string, TrackMaster>;
  activeTrack: TrackMaster | null;
  isDark: boolean;
  isAuthenticated: boolean;
  onPlayNext: (trackId: string) => void;
  onAddToQueue: (trackIds: string[], replace?: boolean, autoPlay?: boolean) => void;
  onExportToSpotify: (trackIds: string[], label: string) => void;
  onRegisterDiscoveredTracks: (tracks: TrackMaster[]) => Promise<void>;
}

interface LocalMixCard {
  id: string;
  title: string;
  subtitle: string;
  tracks: TrackMaster[];
}

interface ResolvedAiTrack {
  key: string;
  track: TrackMaster | null;
  name: string;
  artist: string;
  reason: string;
  badge?: string;
  matchedLyric?: string;
}

const PROMPT_SUGGESTIONS = [
  '下雨天晚上開車聽的微憂鬱歌曲，節奏不要太快，順暢編排',
  '從中速暖身一路爬升到高燃衝刺的漸進式運動歌單',
  '適合深夜專注工作與閱讀、不干擾思緒的舒服歌單',
  '依據我勾選的本地標籤，推薦同氛圍但帶點新鮮感的組合',
];

const PROVIDER_META: Record<
  AiProvider,
  {
    label: string;
    placeholder: string;
    keyUrl: string;
    keyLinkText: string;
    usageUrl: string;
  }
> = {
  gemini: {
    label: 'Google Gemini',
    placeholder: '貼上你的 Gemini API Key（AIza...）',
    keyUrl: 'https://aistudio.google.com/apikey',
    keyLinkText: '取得 Gemini Key',
    usageUrl: 'https://aistudio.google.com/usage',
  },
  claude: {
    label: 'Anthropic Claude',
    placeholder: '貼上你的 Claude API Key（sk-ant-...）',
    keyUrl: 'https://console.anthropic.com/settings/keys',
    keyLinkText: '取得 Claude Key',
    usageUrl: 'https://console.anthropic.com/settings/billing',
  },
  openai: {
    label: 'OpenAI',
    placeholder: '貼上你的 OpenAI API Key（sk-...）',
    keyUrl: 'https://platform.openai.com/api-keys',
    keyLinkText: '取得 OpenAI Key',
    usageUrl: 'https://platform.openai.com/usage',
  },
};

const IDENTIFY_SUGGESTIONS = [
  '副歌空耳聽起來像「阿姨洗鐵路」的日文歌',
  '前奏鋼琴很紅、動漫《我推的孩子》主題曲',
  '男生唱的英文歌，副歌一直重複像「撒拉嘿喲」或節奏很洗腦',
];

function getTrackTagList(t: TrackMaster): string[] {
  const set = new Set<string>();
  for (const g of t.rawGenres || []) {
    const clean = g.trim().toLowerCase();
    if (clean) set.add(clean);
  }
  for (const ct of t.customTags || []) {
    const clean = ct.trim();
    if (clean) set.add(`#${clean}`);
  }
  return Array.from(set);
}

export function SmartRecommendTab({
  poolEntries,
  trackMap,
  activeTrack,
  isDark,
  isAuthenticated,
  onPlayNext,
  onAddToQueue,
  onExportToSpotify,
  onRegisterDiscoveredTracks,
}: SmartRecommendTabProps) {
  const [section, setSection] = useState<'local' | 'ai'>('local');
  const [previewTrack, setPreviewTrack] = useState<{ id: string; name: string } | null>(null);

  // AI Configuration & Input State
  const [aiProvider, setAiProviderState] = useState<AiProvider>(() => getAiProvider());
  const [apiKey, setApiKeyState] = useState(() => getAiApiKey(getAiProvider()));
  const [showKeyBox, setShowKeyBox] = useState(() => !getAiApiKey(getAiProvider()));
  const [selectedModel, setSelectedModel] = useState(() => getSelectedAiModel(getAiProvider()));
  const [availableModels, setAvailableModels] = useState<string[]>(
    () => DEFAULT_MODELS_BY_PROVIDER[getAiProvider()]
  );
  const [loadingModels, setLoadingModels] = useState(false);
  const [modelsLoadedToken, setModelsLoadedToken] = useState('');

  // Auto-load available models when entering AI tab or switching provider with a saved key
  useEffect(() => {
    const key = apiKey.trim();
    const token = `${aiProvider}:${key}`;
    if (section !== 'ai' || !key || modelsLoadedToken === token) return;
    let cancelled = false;
    setLoadingModels(true);
    listAvailableAiModels(aiProvider, key)
      .then((list) => {
        if (!cancelled) {
          setAvailableModels(list);
          setModelsLoadedToken(token);
        }
      })
      .catch(() => {
        // Keep default fallback list silently on transient error
      })
      .finally(() => {
        if (!cancelled) setLoadingModels(false);
      });
    return () => {
      cancelled = true;
    };
  }, [section, aiProvider, apiKey, modelsLoadedToken]);

  const handleSwitchProvider = (next: AiProvider) => {
    setAiProvider(next);
    setAiProviderState(next);
    const nextKey = getAiApiKey(next);
    setApiKeyState(nextKey);
    setShowKeyBox(!nextKey);
    setSelectedModel(getSelectedAiModel(next));
    setAvailableModels(DEFAULT_MODELS_BY_PROVIDER[next]);
    setModelsLoadedToken('');
    setAiError(null);
  };
  const [aiMode, setAiMode] = useState<'library' | 'discover' | 'identify'>('library');
  const [prompt, setPrompt] = useState('');
  const [targetCount, setTargetCount] = useState<number>(15);
  const [selectedCultures, setSelectedCultures] = useState<CultureCategory[]>([]);
  const [selectedMoods, setSelectedMoods] = useState<MoodCategory[]>([]);
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [showAllLocalTags, setShowAllLocalTags] = useState(false);

  // AI Output State
  const [dailyUsage, setDailyUsage] = useState<DailyAiUsage>(() => getDailyAiUsage());
  const [aiLoading, setAiLoading] = useState(false);
  const [aiStatusText, setAiStatusText] = useState('');
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiResult, setAiResult] = useState<{
    mode: 'library' | 'discover' | 'identify';
    playlistName: string;
    summary: string;
    usage: AiUsageMeta;
    items: ResolvedAiTrack[];
  } | null>(null);

  const poolTracks = useMemo(() => poolEntries.map((e) => e.track), [poolEntries]);

  // Available local tags from current source pool for user to pick as AI anchors
  const availableLocalTags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const t of poolTracks) {
      for (const tag of getTrackTagList(t)) {
        counts.set(tag, (counts.get(tag) ?? 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .map(([tag, count]) => ({ tag, count }))
      .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
  }, [poolTracks]);

  const availableCultures = useMemo(() => {
    const counts = new Map<CultureCategory, number>();
    for (const t of poolTracks) {
      counts.set(t.normalizedCulture, (counts.get(t.normalizedCulture) ?? 0) + 1);
    }
    return CULTURE_CATEGORIES.filter((c) => (counts.get(c) ?? 0) > 0).map((c) => ({
      value: c,
      count: counts.get(c) ?? 0,
    }));
  }, [poolTracks]);

  const availableMoods = useMemo(() => {
    const counts = new Map<MoodCategory, number>();
    for (const t of poolTracks) {
      counts.set(t.moodCategory, (counts.get(t.moodCategory) ?? 0) + 1);
    }
    return MOOD_CATEGORIES.filter((m) => (counts.get(m) ?? 0) > 0).map((m) => ({
      value: m,
      count: counts.get(m) ?? 0,
    }));
  }, [poolTracks]);

  // --- Local Algorithmic Mixes (Zero API Key Needed) ---
  const localMixes = useMemo<LocalMixCard[]>(() => {
    const mixes: LocalMixCard[] = [];

    // 1. Similar-vibe radio based on currently active track
    if (activeTrack) {
      const seedTags = new Set(getTrackTagList(activeTrack));
      const similar = poolTracks
        .filter((t) => t.id !== activeTrack.id)
        .map((t) => {
          let score = 0;
          if (t.normalizedCulture === activeTrack.normalizedCulture) score += 2.2;
          if (t.moodCategory === activeTrack.moodCategory) score += 2.0;
          if (t.audio && activeTrack.audio) {
            const bpmDiff = Math.abs(t.audio.tempo - activeTrack.audio.tempo);
            const energyDiff = Math.abs(t.audio.energy - activeTrack.audio.energy);
            const valenceDiff = Math.abs(t.audio.valence - activeTrack.audio.valence);
            score += Math.max(0, 2.5 - bpmDiff / 16);
            score += Math.max(0, 2.5 - energyDiff * 5);
            score += Math.max(0, 1.5 - valenceDiff * 3);
          }
          for (const tag of getTrackTagList(t)) {
            if (seedTags.has(tag)) score += 1.6;
          }
          return { track: t, score };
        })
        .sort((a, b) => b.score - a.score)
        .slice(0, 16)
        .map((x) => x.track);

      if (similar.length > 0) {
        mixes.push({
          id: 'local_similar_active',
          title: `相似延伸：${activeTrack.name}`,
          subtitle: `依據目前播放曲目的 BPM、能量與共同標籤自動配對最順耳的接歌清單`,
          tracks: similar,
        });
      }
    }

    // 2. Progressive Workout Ramp (Warmup -> Sprint sorted by BPM)
    const workoutRamp = poolTracks
      .filter((t) => t.audio && t.audio.energy >= 0.55 && t.audio.tempo >= 95)
      .sort((a, b) => (a.audio?.tempo ?? 0) - (b.audio?.tempo ?? 0))
      .slice(0, 18);
    if (workoutRamp.length > 0) {
      mixes.push({
        id: 'local_workout_ramp',
        title: '漸進加速運動組（暖身 → 高燃）',
        subtitle: '挑選高能量曲目並依 BPM 由低至高漸進排序，適合跑步與訓練暖身銜接衝刺',
        tracks: workoutRamp,
      });
    }

    // 3. Midnight Chill / Low-Energy
    const midnightChill = poolTracks
      .filter(
        (t) =>
          t.moodCategory === '深夜 / 舒緩' ||
          (t.audio && (t.audio.energy < 0.48 || t.audio.acousticness > 0.55))
      )
      .sort((a, b) => (a.audio?.energy ?? 0.5) - (b.audio?.energy ?? 0.5))
      .slice(0, 18);
    if (midnightChill.length > 0) {
      mixes.push({
        id: 'local_midnight_chill',
        title: '深夜舒緩低能量組',
        subtitle: '過濾出柔和木吉他、低能量與深夜氛圍曲目，適合睡前、雨天或放空',
        tracks: midnightChill,
      });
    }

    // 4. Hidden Gems Discovery (Lower popularity tracks)
    const hiddenGems = [...poolTracks]
      .sort((a, b) => a.popularity - b.popularity)
      .slice(0, 18);
    if (hiddenGems.length > 0) {
      mixes.push({
        id: 'local_hidden_gems',
        title: '冷門遺珠挖寶組',
        subtitle: '從目前來源池挑出熱門度最低、最容易被演算法忽略的個人私藏寶藏',
        tracks: hiddenGems,
      });
    }

    // 5. Deep Focus / Groove Fallback
    const grooveTracks = poolTracks
      .filter((t) => t.audio && t.audio.danceability >= 0.62)
      .sort((a, b) => (b.audio?.danceability ?? 0) - (a.audio?.danceability ?? 0))
      .slice(0, 18);
    if (grooveTracks.length > 0) {
      mixes.push({
        id: 'local_groove_drive',
        title: '高律動兜風組',
        subtitle: '精選高 Danceability 律動感曲目，適合通勤、開車與提神連播',
        tracks: grooveTracks,
      });
    }

    return mixes;
  }, [poolTracks, activeTrack]);

  const toggleCulture = (c: CultureCategory) => {
    setSelectedCultures((prev) =>
      prev.includes(c) ? prev.filter((x) => x !== c) : [...prev, c]
    );
  };

  const toggleMood = (m: MoodCategory) => {
    setSelectedMoods((prev) =>
      prev.includes(m) ? prev.filter((x) => x !== m) : [...prev, m]
    );
  };

  const toggleTag = (tag: string) => {
    setSelectedTags((prev) =>
      prev.includes(tag) ? prev.filter((x) => x !== tag) : [...prev, tag]
    );
  };

  const handleSaveApiKey = () => {
    const trimmed = apiKey.trim();
    setAiApiKey(aiProvider, trimmed);
    if (trimmed) {
      setShowKeyBox(false);
      setModelsLoadedToken('');
    }
  };

  const handleLoadModels = async () => {
    const key = apiKey.trim();
    if (!key) {
      setShowKeyBox(true);
      setAiError(`請先填入 ${PROVIDER_META[aiProvider].label} API Key 再載入可用模型清單`);
      return;
    }
    setLoadingModels(true);
    setAiError(null);
    try {
      const list = await listAvailableAiModels(aiProvider, key);
      setAvailableModels(list);
      setModelsLoadedToken(`${aiProvider}:${key}`);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : '無法載入模型清單');
    } finally {
      setLoadingModels(false);
    }
  };

  const handleRunAiRecommend = async (e: React.FormEvent) => {
    e.preventDefault();
    const key = apiKey.trim();
    if (!key) {
      setShowKeyBox(true);
      setAiError(`請先填入 ${PROVIDER_META[aiProvider].label} API Key 才能使用 AI 組合推薦`);
      return;
    }
    setAiApiKey(aiProvider, key);
    setAiError(null);
    setAiLoading(true);

    try {
      if (aiMode === 'library') {
        setAiStatusText('AI 正在分析你的曲庫與指定標籤...');
        const res = await generateLibraryPlaylistWithAI({
          provider: aiProvider,
          apiKey: key,
          model: selectedModel,
          prompt,
          selectedCultures,
          selectedMoods,
          selectedTags,
          candidateTracks: poolTracks,
          count: targetCount,
        });

        const items: ResolvedAiTrack[] = [];
        for (const p of res.picks) {
          const t = trackMap.get(p.id);
          if (!t) continue;
          items.push({
            key: t.id,
            track: t,
            name: t.name,
            artist: t.artists.join(', '),
            reason: p.reason,
          });
        }

        setAiResult({
          mode: 'library',
          playlistName: res.playlistName,
          summary: res.summary,
          usage: res.usage,
          items,
        });
        setDailyUsage(getDailyAiUsage());
      } else if (aiMode === 'identify') {
        setAiStatusText('AI 正在比對空耳發音與歌曲線索...');
        const res = await identifySongWithAI({
          provider: aiProvider,
          apiKey: key,
          model: selectedModel,
          clue: prompt,
        });

        const resolvedItems: ResolvedAiTrack[] = [];
        const newlyFoundTracks: TrackMaster[] = [];

        if (isAuthenticated && res.candidates.length > 0) {
          setAiStatusText('正在透過 Spotify 搜尋配對候選曲目...');
          for (let i = 0; i < res.candidates.length; i++) {
            const c = res.candidates[i];
            const found = await searchSpotifyTrack(c.name, c.artist, trackMap);
            if (found) {
              newlyFoundTracks.push(found);
            }
            resolvedItems.push({
              key: found?.id || `id-${i}-${c.name}`,
              track: found,
              name: found?.name || c.name,
              artist: found?.artists.join(', ') || c.artist,
              reason: c.reason,
              badge: i === 0 ? `最可能命中 · 信心${c.confidence}` : `備選 · 信心${c.confidence}`,
              matchedLyric: c.matchedLyric,
            });
          }
          if (newlyFoundTracks.length > 0) {
            await onRegisterDiscoveredTracks(newlyFoundTracks);
          }
        } else {
          res.candidates.forEach((c, i) => {
            resolvedItems.push({
              key: `id-${i}-${c.name}`,
              track: null,
              name: c.name,
              artist: c.artist,
              reason: c.reason,
              badge: i === 0 ? `最可能命中 · 信心${c.confidence}` : `備選 · 信心${c.confidence}`,
              matchedLyric: c.matchedLyric,
            });
          });
        }

        setAiResult({
          mode: 'identify',
          playlistName:
            resolvedItems[0]
              ? `找歌結果：${resolvedItems[0].name}`
              : '空耳／線索找歌結果',
          summary: res.summary,
          usage: res.usage,
          items: resolvedItems,
        });
        setDailyUsage(getDailyAiUsage());
      } else {
        setAiStatusText('AI 正在依據你的本地標籤探索新歌...');
        const res = await discoverNewTracksWithAI({
          provider: aiProvider,
          apiKey: key,
          model: selectedModel,
          prompt,
          selectedCultures,
          selectedMoods,
          selectedTags,
          existingTracks: poolTracks,
          count: targetCount,
        });

        const resolvedItems: ResolvedAiTrack[] = [];
        const newlyFoundTracks: TrackMaster[] = [];

        if (isAuthenticated) {
          setAiStatusText(`正在透過 Spotify 搜尋配對 ${res.picks.length} 首推薦新歌...`);
          for (let i = 0; i < res.picks.length; i++) {
            const p = res.picks[i];
            const found = await searchSpotifyTrack(p.name, p.artist, trackMap);
            if (found) {
              newlyFoundTracks.push(found);
            }
            resolvedItems.push({
              key: found?.id || `ai-${i}-${p.name}`,
              track: found,
              name: found?.name || p.name,
              artist: found?.artists.join(', ') || p.artist,
              reason: p.reason,
            });
          }
          if (newlyFoundTracks.length > 0) {
            await onRegisterDiscoveredTracks(newlyFoundTracks);
          }
        } else {
          res.picks.forEach((p, i) => {
            resolvedItems.push({
              key: `ai-${i}-${p.name}`,
              track: null,
              name: p.name,
              artist: p.artist,
              reason: p.reason,
            });
          });
        }

        setAiResult({
          mode: 'discover',
          playlistName: res.playlistName,
          summary: res.summary,
          usage: res.usage,
          items: resolvedItems,
        });
        setDailyUsage(getDailyAiUsage());
      }
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'AI 推薦發生錯誤');
    } finally {
      setAiLoading(false);
      setAiStatusText('');
    }
  };

  const aiPlayableIds = useMemo(
    () =>
      (aiResult?.items || [])
        .map((i) => i.track?.id)
        .filter((id): id is string => Boolean(id)),
    [aiResult]
  );

  return (
    <div className="space-y-5">
      {/* Sub-view Segmented Control */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center p-1 rounded-lg bg-slate-200/70 dark:bg-[#13171D] border border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={() => setSection('local')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              section === 'local'
                ? 'bg-white dark:bg-[#1A2029] text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            <Compass className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            本地組合
          </button>
          <button
            type="button"
            onClick={() => setSection('ai')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              section === 'ai'
                ? 'bg-white dark:bg-[#1A2029] text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            AI 組合
          </button>
        </div>

        <span className="text-xs text-slate-500 dark:text-slate-400 font-mono-nums">
          候選曲庫：{poolTracks.length.toLocaleString()} 首
        </span>
      </div>

      {/* Non-Disruptive Inline Spotify Preview Bar (does not touch active playback queue) */}
      {previewTrack && (
        <div className="rounded-lg border border-emerald-500/40 bg-white dark:bg-[#13171D] p-3 space-y-2 shadow-sm">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700 dark:text-emerald-400 truncate">
              <Headphones className="w-3.5 h-3.5 shrink-0" />
              試聽模式（不影響目前播放佇列）：{previewTrack.name}
            </span>
            <button
              type="button"
              onClick={() => setPreviewTrack(null)}
              aria-label="關閉試聽"
              className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <iframe
            key={`${previewTrack.id}-${isDark ? 'dark' : 'light'}`}
            title={`Spotify Preview - ${previewTrack.name}`}
            src={`https://open.spotify.com/embed/track/${previewTrack.id}?utm_source=generator&theme=${isDark ? '0' : '1'}`}
            width="100%"
            height="80"
            allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
            loading="lazy"
            className="rounded-md border-0 bg-transparent"
          />
        </div>
      )}

      {section === 'local' ? (
        /* ==================== LOCAL MIXES ==================== */
        localMixes.length === 0 ? (
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#13171D] p-10 text-center text-xs text-slate-500">
            目前來源池沒有曲目，請先同步或勾選至少一個來源清單。
          </div>
        ) : (
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            {localMixes.map((mix) => {
              const ids = mix.tracks.map((t) => t.id);
              const withBpm = mix.tracks.filter((t) => t.audio?.tempo);
              const avgBpm =
                withBpm.length > 0
                  ? Math.round(
                      withBpm.reduce((sum, t) => sum + (t.audio?.tempo ?? 0), 0) / withBpm.length
                    )
                  : null;

              return (
                <div
                  key={mix.id}
                  className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#13171D] p-4 flex flex-col justify-between gap-3.5"
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {mix.title}
                        </h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                          {mix.subtitle}
                        </p>
                      </div>
                      <span className="text-[11px] font-mono-nums text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">
                        {mix.tracks.length} 首{avgBpm ? ` · ~${avgBpm} BPM` : ''}
                      </span>
                    </div>

                    {/* Preview top 4 tracks */}
                    <div className="divide-y divide-slate-100 dark:divide-slate-800/70 rounded-md border border-slate-100 dark:border-slate-800/80 bg-[#F6F7F9]/60 dark:bg-[#0B0E11]/60 px-2.5">
                      {mix.tracks.slice(0, 4).map((t) => (
                        <div key={t.id} className="flex items-center gap-2.5 py-2">
                          <TrackCover
                            src={t.cover}
                            title={t.name}
                            culture={t.normalizedCulture}
                            size="sm"
                          />
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-medium text-slate-800 dark:text-slate-100 truncate">
                              {t.name}
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                              {t.artists.join(', ')}
                              {t.audio ? ` · ${Math.round(t.audio.tempo)} BPM` : ''}
                            </p>
                          </div>
                          <div className="flex items-center gap-0.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => setPreviewTrack({ id: t.id, name: t.name })}
                              title="獨立試聽（不影響目前佇列）"
                              aria-label={`試聽 ${t.name}`}
                              className="p-1 text-slate-400 hover:text-emerald-600 dark:hover:text-emerald-400 cursor-pointer"
                            >
                              <Headphones className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onPlayNext(t.id)}
                              title="插播下一首"
                              aria-label={`插播下一首 ${t.name}`}
                              className="p-1 text-slate-400 hover:text-emerald-600 dark:hover:text-emerald-400 cursor-pointer"
                            >
                              <ListEnd className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Card Actions */}
                  <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => onExportToSpotify(ids, mix.title)}
                      className="h-8 px-2.5 inline-flex items-center gap-1 text-xs font-medium rounded-md border border-emerald-600/50 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/10 whitespace-nowrap cursor-pointer"
                    >
                      <ListMusic className="w-3.5 h-3.5" />
                      存成歌單
                    </button>
                    <button
                      type="button"
                      onClick={() => onAddToQueue(ids, false)}
                      className="h-8 px-2.5 inline-flex items-center gap-1 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-emerald-500 whitespace-nowrap cursor-pointer"
                    >
                      <ListPlus className="w-3.5 h-3.5" />
                      加入佇列
                    </button>
                    <button
                      type="button"
                      onClick={() => onAddToQueue(ids, true, true)}
                      className="h-8 px-3 inline-flex items-center gap-1 text-xs font-medium rounded-md bg-emerald-700 dark:bg-emerald-600 text-white hover:bg-emerald-600 whitespace-nowrap cursor-pointer"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      立即連播
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )
      ) : (
        /* ==================== AI CURATION ==================== */
        <div className="space-y-4">
          {/* Collapsible AI Provider & API Key Bar (stored locally in browser localStorage only) */}
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#13171D] overflow-hidden text-xs">
            <div className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex items-center gap-1 p-0.5 rounded-md bg-[#F6F7F9] dark:bg-[#0B0E11] border border-slate-200 dark:border-slate-800">
                {(['gemini', 'claude', 'openai'] as AiProvider[]).map((prov) => (
                  <button
                    key={prov}
                    type="button"
                    onClick={() => handleSwitchProvider(prov)}
                    className={`px-2.5 py-1 rounded text-[11px] font-medium transition-colors cursor-pointer ${
                      aiProvider === prov
                        ? 'bg-emerald-700 dark:bg-emerald-600 text-white'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    {PROVIDER_META[prov].label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() => setShowKeyBox((v) => !v)}
                className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:text-emerald-700 dark:hover:text-emerald-400 cursor-pointer"
              >
                <KeyRound className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                {apiKey.trim() ? 'API Key 已儲存（修改）' : `設定 ${PROVIDER_META[aiProvider].label} Key`}
                {showKeyBox ? (
                  <ChevronUp className="w-3.5 h-3.5 text-slate-400" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
                )}
              </button>
            </div>

            {showKeyBox && (
              <div className="px-4 pb-3.5 pt-2 border-t border-slate-200/80 dark:border-slate-800/80 space-y-2 bg-[#F6F7F9]/60 dark:bg-[#0B0E11]/60">
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="password"
                    value={apiKey}
                    onChange={(e) => setApiKeyState(e.target.value)}
                    placeholder={PROVIDER_META[aiProvider].placeholder}
                    className="flex-1 min-w-[200px] h-8 px-2.5 font-mono-nums text-xs rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#13171D] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-500"
                  />
                  <button
                    type="button"
                    onClick={handleSaveApiKey}
                    className="h-8 px-3 rounded-md bg-emerald-700 dark:bg-emerald-600 text-white font-medium hover:bg-emerald-600 cursor-pointer"
                  >
                    儲存 Key
                  </button>
                  <a
                    href={PROVIDER_META[aiProvider].keyUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 hover:underline whitespace-nowrap"
                  >
                    {PROVIDER_META[aiProvider].keyLinkText}
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  各家 API Key 分開保存在你自己的瀏覽器 localStorage，請求直接送往官方 API，不經過任何第三方伺服器。
                </p>
              </div>
            )}

            <div className="px-4 py-2 border-t border-slate-100 dark:border-slate-800/70 bg-[#F6F7F9]/50 dark:bg-[#0B0E11]/50 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
              <span className="font-mono-nums">
                今日已呼叫 {dailyUsage.requests} 次 · 累積 {dailyUsage.totalTokens.toLocaleString()} tokens
                {dailyUsage.lastModel ? ` · 最近模型 ${dailyUsage.lastModel}` : ''}
              </span>
              <a
                href={PROVIDER_META[aiProvider].usageUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 hover:underline whitespace-nowrap"
              >
                查看官方用量與額度
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          </div>

          {/* AI Prompt + Local Tag Picker Form */}
          <form
            onSubmit={handleRunAiRecommend}
            className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#13171D] p-4 space-y-4 text-xs"
          >
            {/* Mode Switcher: From My Library vs Discover New Tracks vs Identify Single Song */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex flex-wrap items-center gap-1 p-0.5 rounded-md bg-[#F6F7F9] dark:bg-[#0B0E11] border border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setAiMode('library')}
                  className={`px-2.5 py-1.5 rounded font-medium transition-colors cursor-pointer ${
                    aiMode === 'library'
                      ? 'bg-emerald-700 dark:bg-emerald-600 text-white'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  從我的曲庫組歌單
                </button>
                <button
                  type="button"
                  onClick={() => setAiMode('discover')}
                  className={`px-2.5 py-1.5 rounded font-medium transition-colors cursor-pointer ${
                    aiMode === 'discover'
                      ? 'bg-emerald-700 dark:bg-emerald-600 text-white'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  探索曲庫外新歌
                </button>
                <button
                  type="button"
                  onClick={() => setAiMode('identify')}
                  className={`px-2.5 py-1.5 rounded font-medium transition-colors cursor-pointer ${
                    aiMode === 'identify'
                      ? 'bg-emerald-700 dark:bg-emerald-600 text-white'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  空耳／線索找歌
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300">
                  <span>模型</span>
                  <select
                    aria-label="選擇 AI 模型"
                    value={selectedModel}
                    onChange={(e) => {
                      setSelectedModel(e.target.value);
                      setSelectedAiModel(aiProvider, e.target.value);
                    }}
                    className="h-7 px-2 rounded border border-slate-200 dark:border-slate-800 bg-[#F6F7F9] dark:bg-[#0B0E11] font-mono-nums text-[11px] max-w-[170px]"
                  >
                    <option value="auto">自動（預設推薦）</option>
                    {availableModels.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={loadingModels}
                    onClick={handleLoadModels}
                    title={`向 ${PROVIDER_META[aiProvider].label} 讀取可用的最新模型清單`}
                    aria-label="重新載入可用模型"
                    className="h-7 px-1.5 rounded border border-slate-200 dark:border-slate-800 text-slate-500 hover:text-emerald-600 dark:hover:text-emerald-400 cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3 h-3 ${loadingModels ? 'animate-spin' : ''}`} />
                  </button>
                </div>

                {aiMode !== 'identify' && (
                  <label className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                    <span>首數</span>
                    <select
                      value={targetCount}
                      onChange={(e) => setTargetCount(Number(e.target.value))}
                      className="h-7 px-2 rounded border border-slate-200 dark:border-slate-800 bg-[#F6F7F9] dark:bg-[#0B0E11] font-mono-nums"
                    >
                      <option value={10}>10 首</option>
                      <option value={15}>15 首</option>
                      <option value={20}>20 首</option>
                    </select>
                  </label>
                )}
              </div>
            </div>

            {/* Step 1: Pick Local Tags to Combine (hidden in single-song identify mode) */}
            {aiMode !== 'identify' && (
            <div className="space-y-3 pt-2 border-t border-slate-200/80 dark:border-slate-800/80">
              <div className="flex items-center justify-between">
                <span className="font-medium text-slate-700 dark:text-slate-200">
                  1. 選擇想搭配的本地標籤（可多選或不選）
                </span>
                {(selectedCultures.length > 0 ||
                  selectedMoods.length > 0 ||
                  selectedTags.length > 0) && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedCultures([]);
                      setSelectedMoods([]);
                      setSelectedTags([]);
                    }}
                    className="text-[11px] text-slate-500 hover:text-emerald-600 dark:hover:text-emerald-400 cursor-pointer"
                  >
                    清除已選標籤
                  </button>
                )}
              </div>

              {/* Culture & Mood chips */}
              <div className="flex flex-wrap gap-1.5">
                {availableCultures.map((item) => {
                  const active = selectedCultures.includes(item.value);
                  return (
                    <button
                      key={`c-${item.value}`}
                      type="button"
                      onClick={() => toggleCulture(item.value)}
                      className={`px-2.5 py-1 rounded-md border font-medium transition-colors cursor-pointer ${
                        active
                          ? 'bg-emerald-700 dark:bg-emerald-600 text-white border-emerald-700 dark:border-emerald-600'
                          : 'bg-[#F6F7F9] dark:bg-[#0B0E11] text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-800 hover:border-emerald-500/70'
                      }`}
                    >
                      {item.value}{' '}
                      <span className="font-mono-nums opacity-70">({item.count})</span>
                    </button>
                  );
                })}
                {availableMoods.map((item) => {
                  const active = selectedMoods.includes(item.value);
                  return (
                    <button
                      key={`m-${item.value}`}
                      type="button"
                      onClick={() => toggleMood(item.value)}
                      className={`px-2.5 py-1 rounded-md border font-medium transition-colors cursor-pointer ${
                        active
                          ? 'bg-emerald-700 dark:bg-emerald-600 text-white border-emerald-700 dark:border-emerald-600'
                          : 'bg-[#F6F7F9] dark:bg-[#0B0E11] text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-800 hover:border-emerald-500/70'
                      }`}
                    >
                      {item.value}{' '}
                      <span className="font-mono-nums opacity-70">({item.count})</span>
                    </button>
                  );
                })}
              </div>

              {/* Genre / MusicBrainz / Custom Tag chips */}
              {availableLocalTags.length > 0 && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                    <span>曲風與自訂標籤（Spotify · MusicBrainz · #自訂）</span>
                    {availableLocalTags.length > 14 && (
                      <button
                        type="button"
                        onClick={() => setShowAllLocalTags((v) => !v)}
                        className="hover:text-emerald-600 dark:hover:text-emerald-400 cursor-pointer"
                      >
                        {showAllLocalTags
                          ? '收合標籤'
                          : `展開全部 (+${availableLocalTags.length - 14})`}
                      </button>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto pr-1">
                    {(showAllLocalTags
                      ? availableLocalTags
                      : availableLocalTags.slice(0, 14)
                    ).map((item) => {
                      const active = selectedTags.includes(item.tag);
                      return (
                        <button
                          key={`t-${item.tag}`}
                          type="button"
                          onClick={() => toggleTag(item.tag)}
                          className={`px-2 py-0.5 rounded border text-[11px] font-medium transition-colors cursor-pointer ${
                            active
                              ? 'bg-emerald-700 dark:bg-emerald-600 text-white border-emerald-700 dark:border-emerald-600'
                              : 'bg-[#F6F7F9] dark:bg-[#0B0E11] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-emerald-500/70'
                          }`}
                        >
                          {item.tag} <span className="font-mono-nums opacity-70">({item.count})</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
            )}

            {/* Step 2: Ask AI in Natural Language */}
            <div className="space-y-2 pt-2 border-t border-slate-200/80 dark:border-slate-800/80">
              <label
                htmlFor="ai-recommend-prompt"
                className="block font-medium text-slate-700 dark:text-slate-200"
              >
                {aiMode === 'identify'
                  ? '輸入空耳諧音、片段歌詞或歌曲線索（只找這首歌）'
                  : '2. 詢問 AI 想聽的情境、氛圍或組合條件'}
              </label>
              <textarea
                id="ai-recommend-prompt"
                rows={2}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder={
                  aiMode === 'identify'
                    ? '貼上網路看到的空耳歌詞、諧音發音、MV 畫面或出處線索...'
                    : '例如：下雨天晚上開車聽的微憂鬱歌曲，前幾首舒緩、後面慢慢變輕快...'
                }
                className="w-full p-2.5 text-xs rounded-md border border-slate-200 dark:border-slate-800 bg-[#F6F7F9] dark:bg-[#0B0E11] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-500 resize-none"
              />
              <div className="flex flex-wrap gap-1.5">
                {(aiMode === 'identify' ? IDENTIFY_SUGGESTIONS : PROMPT_SUGGESTIONS).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setPrompt(s)}
                    className="px-2 py-1 text-[11px] rounded border border-slate-200/80 dark:border-slate-800 text-slate-500 dark:text-slate-400 hover:border-emerald-500/60 hover:text-emerald-700 dark:hover:text-emerald-400 cursor-pointer"
                  >
                    {s}
                  </button>
                ))}
              </div>
              {aiMode === 'identify' && (
                <p className="text-[11px] text-amber-700/90 dark:text-amber-400/90 leading-relaxed">
                  說明：若你的 Gemini API Key 為免費方案（未綁定帳單），Google 連網搜尋功能可能會受限而改以純模型語音推論，對近期網路空耳梗準確度會降低；建議多補充前後句、曲風或出處線索。
                </p>
              )}
            </div>

            {aiError && (
              <div className="px-3 py-2 rounded-md bg-red-500/10 border border-red-500/30 text-red-600 dark:text-red-400">
                {aiError}
              </div>
            )}

            <div className="flex items-center justify-between gap-2 pt-1">
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                {aiLoading
                  ? aiStatusText
                  : aiMode === 'discover' && !isAuthenticated
                    ? '提示：登入 Spotify 後可自動配對 AI 推薦新歌的封面並直接播放'
                    : 'AI 會同時參考你勾選的本地標籤與文字描述'}
              </span>
              <button
                type="submit"
                disabled={aiLoading}
                className="h-9 px-4 inline-flex items-center gap-1.5 rounded-md bg-emerald-700 dark:bg-emerald-600 text-white font-medium hover:bg-emerald-600 cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {aiLoading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Wand2 className="w-3.5 h-3.5" />
                )}
                {aiLoading
                  ? aiMode === 'identify'
                    ? '辨識歌曲中...'
                    : 'AI 策展中...'
                  : aiMode === 'identify'
                    ? '幫我找這首歌'
                    : '生成 AI 推薦'}
              </button>
            </div>
          </form>

          {/* AI Recommendation Results */}
          {aiResult && (
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#13171D] overflow-hidden">
              <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1 min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {aiResult.playlistName}
                    </h3>
                    <span className="text-[11px] font-mono-nums text-slate-400">
                      ({aiResult.items.length} 首)
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                    {aiResult.summary}
                  </p>
                  <p className="text-[11px] font-mono-nums text-slate-400 dark:text-slate-500">
                    模型：{aiResult.usage.model} · 本次消耗 {aiResult.usage.totalTokens.toLocaleString()} tokens
                    {aiResult.mode === 'identify' && (
                      <>
                        {' · '}
                        {aiResult.usage.usedWebSearch
                          ? `已連網查證${
                              aiResult.usage.searchQueries?.length
                                ? ` (${aiResult.usage.searchQueries.slice(0, 2).join(' / ')})`
                                : ''
                            }`
                          : aiResult.usage.searchFallbackReason
                            ? `純模型推理（${aiResult.usage.searchFallbackReason}）`
                            : '純模型推理（未觸發連網搜尋）'}
                      </>
                    )}
                  </p>
                  {aiResult.mode === 'identify' && !aiResult.usage.usedWebSearch && (
                    <div className="mt-2 px-3 py-2 rounded-md bg-amber-500/10 border border-amber-500/30 flex flex-wrap items-center justify-between gap-2 text-[11px] text-amber-800 dark:text-amber-300">
                      <span>
                        本次未啟用連網搜尋（例如免費方案未綁定帳單或模型不支援），純語音推論對網路空耳梗可能不夠準確。
                      </span>
                      {prompt.trim() && (
                        <a
                          href={`https://www.google.com/search?q=${encodeURIComponent(
                            `${prompt.trim()} 空耳 歌`
                          )}`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 font-medium underline whitespace-nowrap shrink-0"
                        >
                          用 Google 搜這句空耳
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>
                  )}
                </div>

                {aiPlayableIds.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onExportToSpotify(aiPlayableIds, aiResult.playlistName)}
                      className="h-8 px-2.5 inline-flex items-center gap-1 text-xs font-medium rounded-md border border-emerald-600/50 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/10 whitespace-nowrap cursor-pointer"
                    >
                      <ListMusic className="w-3.5 h-3.5" />
                      存成歌單
                    </button>
                    <button
                      type="button"
                      onClick={() => onAddToQueue(aiPlayableIds, false)}
                      className="h-8 px-2.5 inline-flex items-center gap-1 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-emerald-500 whitespace-nowrap cursor-pointer"
                    >
                      <ListPlus className="w-3.5 h-3.5" />
                      加入佇列
                    </button>
                    <button
                      type="button"
                      onClick={() => onAddToQueue(aiPlayableIds, true, true)}
                      className="h-8 px-3 inline-flex items-center gap-1 text-xs font-medium rounded-md bg-emerald-700 dark:bg-emerald-600 text-white hover:bg-emerald-600 whitespace-nowrap cursor-pointer"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      立即連播
                    </button>
                  </div>
                )}
              </div>

              <div className="divide-y divide-slate-100 dark:divide-slate-800/70 max-h-[480px] overflow-y-auto">
                {aiResult.items.map((item, idx) => (
                  <div key={item.key} className="flex items-center gap-3 px-4 py-2.5">
                    <span className="w-5 text-xs font-mono-nums text-slate-400 text-right shrink-0">
                      {idx + 1}
                    </span>
                    <TrackCover
                      src={item.track?.cover}
                      title={item.name}
                      culture={item.track?.normalizedCulture ?? '未分類'}
                      size="sm"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                          {item.name}{' '}
                          <span className="font-normal text-slate-500 dark:text-slate-400">
                            — {item.artist}
                          </span>
                        </p>
                        {item.badge && (
                          <span className="px-1.5 py-0.5 text-[10px] font-medium rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 shrink-0">
                            {item.badge}
                          </span>
                        )}
                      </div>
                      {item.matchedLyric && (
                        <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">
                          對應原文：{item.matchedLyric}
                        </p>
                      )}
                      <p className="text-[11px] text-emerald-700/90 dark:text-emerald-400/90 mt-0.5 leading-snug">
                        {item.reason}
                      </p>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {item.track ? (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              setPreviewTrack({ id: item.track!.id, name: item.name })
                            }
                            title="獨立試聽（不影響目前佇列）"
                            aria-label={`試聽 ${item.name}`}
                            className="p-1.5 text-slate-400 hover:text-emerald-600 dark:hover:text-emerald-400 cursor-pointer"
                          >
                            <Headphones className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onPlayNext(item.track!.id)}
                            title="插播下一首"
                            aria-label={`插播下一首 ${item.name}`}
                            className="p-1.5 text-slate-400 hover:text-emerald-600 dark:hover:text-emerald-400 cursor-pointer"
                          >
                            <ListEnd className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onAddToQueue([item.track!.id], false)}
                            title="加入佇列尾端"
                            aria-label={`將 ${item.name} 加入佇列`}
                            className="p-1.5 text-slate-400 hover:text-emerald-600 dark:hover:text-emerald-400 cursor-pointer"
                          >
                            <ListPlus className="w-3.5 h-3.5" />
                          </button>
                        </>
                      ) : (
                        <a
                          href={`https://open.spotify.com/search/${encodeURIComponent(
                            `${item.name} ${item.artist}`
                          )}`}
                          target="_blank"
                          rel="noreferrer"
                          title="在 Spotify 搜尋此曲"
                          className="p-1.5 text-slate-400 hover:text-emerald-600 dark:hover:text-emerald-400"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
