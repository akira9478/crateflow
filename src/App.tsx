import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  Check,
  Download,
  Heart,
  ListFilter,
  Loader2,
  Mic2,
  Moon,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Settings,
  Sparkles,
  Sun,
  Trash2,
  Upload,
} from 'lucide-react';
import { ChartsInsightsTab } from './components/ChartsInsightsTab';
import { EditTrackModal } from './components/EditTrackModal';
import { ExportPlaylistModal } from './components/ExportPlaylistModal';
import { FilterMixTab } from './components/FilterMixTab';
import { ImportPlaylistModal } from './components/ImportPlaylistModal';
import { KaraokeLyricsBar } from './components/KaraokeLyricsBar';
import { QueuePlayerPanel } from './components/QueuePlayerPanel';
import { SmartRecommendTab } from './components/SmartRecommendTab';
import { SpotifySettingsModal } from './components/SpotifySettingsModal';
import {
  deleteSavedView,
  deleteSource,
  exportFullBackup,
  getAllSavedViews,
  getAllSources,
  getAllTracks,
  getQueue,
  importFullBackup,
  initializeLocalFirstStore,
  saveQueue,
  upsertSavedView,
  upsertSource,
  upsertTrack,
  upsertTracks,
} from './db/indexedDb';
import { useSpotifyPlayer } from './hooks/useSpotifyPlayer';
import {
  fetchCurrentUserProfile,
  fetchUserTopTracks,
  importSpotifyPlaylist,
  syncLikedSongsIncremental,
} from './services/spotifyApi';
import {
  clearSpotifyAuth,
  exchangeCodeForTokens,
  getLastFmApiKey,
  getStoredTokens,
  getTagEnrichProvider,
  getValidAccessToken,
  handleOAuthCallbackIfPresent,
  PKCE_CALLBACK_MSG_TYPE,
  startSpotifyPkceLogin,
} from './services/spotifyAuth';
import type {
  CustomQueue,
  EnrichProgress,
  FilterRules,
  SavedView,
  SourceIndex,
  SpotifyUserProfile,
  TopTrackRange,
  TrackMaster,
} from './types/music';
import { classifyCulture } from './utils/classifier';
import { computeFilteredLibrary, createDefaultFilterRules } from './utils/filterEngine';

interface ToastMessage {
  id: number;
  text: string;
  tone: 'info' | 'success' | 'error';
}

export default function App() {
  // Theme state (Dark default, persisted in localStorage)
  const [isDark, setIsDark] = useState<boolean>(() => {
    const saved = localStorage.getItem('crateflow_theme');
    return saved ? saved === 'dark' : true;
  });

  // Core IndexedDB-backed Local-First State
  const [dbReady, setDbReady] = useState(false);
  const [tracks, setTracks] = useState<TrackMaster[]>([]);
  const [sources, setSources] = useState<SourceIndex[]>([]);
  const [savedViews, setSavedViews] = useState<SavedView[]>([]);
  const [queue, setQueue] = useState<CustomQueue>({
    queueId: 'active_queue',
    name: '當前播放佇列',
    trackIds: [],
    currentIndex: 0,
  });

  // Workspace Navigation & Filter State
  const [activeTab, setActiveTab] = useState<'filter' | 'charts' | 'recommend'>('filter');
  const [rules, setRules] = useState<FilterRules>(() => createDefaultFilterRules([]));
  const [categoryThreshold, setCategoryThreshold] = useState<number>(() => {
    const saved = Number(localStorage.getItem('crateflow_cat_threshold'));
    return Number.isFinite(saved) && saved >= 1 ? saved : 10;
  });
  const [artistThreshold, setArtistThreshold] = useState<number>(() => {
    const saved = Number(localStorage.getItem('crateflow_art_threshold'));
    return Number.isFinite(saved) && saved >= 1 ? saved : 5;
  });

  // Spotify Auth & Manual Sync State (never auto-fetches on load)
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(() => Boolean(getStoredTokens()));
  const [userProfile, setUserProfile] = useState<SpotifyUserProfile | null>(null);
  const [syncingLiked, setSyncingLiked] = useState(false);
  const [syncProgressText, setSyncProgressText] = useState<string>('');

  // API Top Tracks (manual fetch only)
  const [topTracksByRange, setTopTracksByRange] = useState<Record<TopTrackRange, TrackMaster[]>>({
    short_term: [],
    medium_term: [],
    long_term: [],
  });
  const [loadingTopRange, setLoadingTopRange] = useState<TopTrackRange | null>(null);

  // Web Worker Enrichment State
  const workerRef = useRef<Worker | null>(null);
  const [enrichProgress, setEnrichProgress] = useState<EnrichProgress>({
    running: false,
    paused: false,
    stage: 'idle',
    processed: 0,
    total: 0,
    message: '',
  });

  // Modals & UI Feedback
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [exportModalState, setExportModalState] = useState<{
    open: boolean;
    defaultName: string;
    trackUris: string[];
  }>({ open: false, defaultName: '', trackUris: [] });
  const [editingTrack, setEditingTrack] = useState<TrackMaster | null>(null);
  const [karaokeOpen, setKaraokeOpen] = useState<boolean>(() => {
    const saved = localStorage.getItem('crateflow_karaoke_open');
    return saved ? saved === 'true' : true;
  });
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const showToast = useCallback((text: string, tone: ToastMessage['tone'] = 'info') => {
    const id = Date.now();
    setToast({ id, text, tone });
    window.setTimeout(() => {
      setToast((cur) => (cur?.id === id ? null : cur));
    }, 3600);
  }, []);

  // Sync Tailwind v4 `.dark` class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add('dark');
      localStorage.setItem('crateflow_theme', 'dark');
    } else {
      root.classList.remove('dark');
      localStorage.setItem('crateflow_theme', 'light');
    }
  }, [isDark]);

  // Reload all 4 IndexedDB stores into state
  const hydrateFromIndexedDb = useCallback(async () => {
    const { tracks: t, sources: s, savedViews: v, activeQueue: q } =
      await initializeLocalFirstStore();
    setTracks(t);
    setSources(s);
    setSavedViews(v);
    setQueue(q);
    setRules((prev) => {
      const validIds = prev.sourceIds.filter((id) => s.some((src) => src.sourceId === id));
      if (validIds.length > 0) return { ...prev, sourceIds: validIds };
      // Prefer liked_songs if present, otherwise default to demo_pool or first source
      const liked = s.find((src) => src.sourceId === 'liked_songs');
      const demo = s.find((src) => src.sourceId === 'demo_pool');
      const initialIds = liked
        ? [liked.sourceId]
        : demo
          ? [demo.sourceId]
          : s[0]
            ? [s[0].sourceId]
            : [];
      return createDefaultFilterRules(initialIds);
    });
    setDbReady(true);
  }, []);

  // Local-First mount: read IndexedDB immediately + check OAuth callback query if present
  useEffect(() => {
    let active = true;
    (async () => {
      const oauthRes = await handleOAuthCallbackIfPresent();
      if (!active || oauthRes.isPopupRelay) return;

      if (oauthRes.handled) {
        if (oauthRes.tokens) {
          setIsAuthenticated(true);
          showToast('Spotify PKCE 登入成功，您現在可手動同步曲庫或匯入歌單。', 'success');
          fetchCurrentUserProfile()
            .then((profile) => active && setUserProfile(profile))
            .catch(() => {});
        } else if (oauthRes.error) {
          showToast(oauthRes.error, 'error');
        }
      }

      await hydrateFromIndexedDb();
    })();
    return () => {
      active = false;
    };
  }, [hydrateFromIndexedDb, showToast]);

  // Listen for OAuth popup postMessage completion
  useEffect(() => {
    const handleMessage = async (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      const data = event.data;
      if (!data || data.type !== PKCE_CALLBACK_MSG_TYPE) return;

      if (data.error) {
        showToast(`Spotify 授權已取消 (${data.error})`, 'error');
        return;
      }
      if (data.code) {
        try {
          await exchangeCodeForTokens(data.code, data.state);
          setIsAuthenticated(true);
          setSettingsOpen(false);
          showToast('Spotify PKCE 登入成功！', 'success');
          fetchCurrentUserProfile()
            .then((profile) => setUserProfile(profile))
            .catch(() => {});
        } catch (err) {
          showToast(err instanceof Error ? err.message : 'Token 換發失敗', 'error');
        }
      }
    };

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [showToast]);

  // Initialize Dedicated Enrichment Web Worker
  useEffect(() => {
    const worker = new Worker(new URL('./workers/enrich.worker.js', import.meta.url), {
      type: 'module',
    });

    worker.onmessage = (event) => {
      const msg = event.data || {};
      if (msg.type !== 'PROGRESS') return;

      const updatedBatch: TrackMaster[] = Array.isArray(msg.updatedTracks)
        ? msg.updatedTracks
        : [];
      if (updatedBatch.length > 0) {
        setTracks((prev) => {
          const map = new Map(prev.map((t) => [t.id, t]));
          for (const item of updatedBatch) {
            map.set(item.id, item);
          }
          return Array.from(map.values());
        });
      }

      const isTerminal = msg.stage === 'done' || msg.stage === 'error' || msg.stage === 'idle';
      setEnrichProgress({
        running: !isTerminal,
        paused: msg.stage === 'idle',
        stage: msg.stage,
        processed: msg.processed ?? 0,
        total: msg.total ?? 0,
        message: msg.message ?? '',
      });

      if (msg.stage === 'done') {
        showToast(msg.message || '背景分析完成！', 'success');
      } else if (msg.stage === 'error') {
        showToast(msg.message || '背景分析發生錯誤', 'error');
      }
    };

    workerRef.current = worker;
    return () => {
      worker.terminate();
      workerRef.current = null;
    };
  }, [showToast]);

  // Derived Lookup Maps & Filter Computation
  const trackMap = useMemo(() => new Map(tracks.map((t) => [t.id, t])), [tracks]);
  const pendingEnrichCount = useMemo(
    () => tracks.filter((t) => (t.enrichStatus ?? 0) < 2).length,
    [tracks]
  );
  const missingTagOrAudioCount = useMemo(
    () =>
      tracks.filter(
        (t) =>
          (t.rawGenres || []).length === 0 ||
          !t.audio ||
          t.normalizedCulture === '未分類'
      ).length,
    [tracks]
  );

  const filterResult = useMemo(
    () => computeFilteredLibrary(trackMap, sources, rules),
    [trackMap, sources, rules]
  );

  const activeTrackId = queue.trackIds[queue.currentIndex] ?? null;
  const activeTrack = activeTrackId ? trackMap.get(activeTrackId) ?? null : null;

  // Queue Persistence Helper
  const updateQueueState = useCallback(
    (updater: (prev: CustomQueue) => CustomQueue) => {
      setQueue((prev) => {
        const next = updater(prev);
        saveQueue(next).catch(() => {});
        return next;
      });
    },
    []
  );

  // Advance Queue Ref for Seamless Auto-Play Callback
  const queueRef = useRef(queue);
  queueRef.current = queue;
  const trackMapRef = useRef(trackMap);
  trackMapRef.current = trackMap;
  const playerPlayUrisRef = useRef<(uris: string[]) => Promise<boolean>>(async () => false);
  // Only push a fresh queue order on track change if the user explicitly edited the queue mid-playback
  const queueOrderDirtyRef = useRef(false);

  const buildUpcomingUris = useCallback(
    (trackIds: string[], startIndex: number, map: Map<string, TrackMaster> = trackMapRef.current) => {
      return trackIds
        .slice(startIndex, startIndex + 50)
        .map((id) => map.get(id)?.uri)
        .filter((uri): uri is string => Boolean(uri));
    },
    []
  );

  const upcomingUris = useMemo(
    () => buildUpcomingUris(queue.trackIds, queue.currentIndex, trackMap),
    [buildUpcomingUris, queue.trackIds, queue.currentIndex, trackMap]
  );

  const handleTrackEndedAutoAdvance = useCallback(() => {
    const curQ = queueRef.current;
    const nextIdx = curQ.currentIndex + 1;
    if (nextIdx >= curQ.trackIds.length) return;

    updateQueueState((prev) => ({ ...prev, currentIndex: nextIdx }));
    const nextUris = buildUpcomingUris(curQ.trackIds, nextIdx);
    if (nextUris.length > 0) {
      playerPlayUrisRef.current(nextUris).catch(() => {});
    }
  }, [updateQueueState, buildUpcomingUris]);

  const handleSpotifyTrackChanged = useCallback(
    (rawTrackId: string, linkedFromId?: string | null) => {
      const curQ = queueRef.current;
      const curId = curQ.trackIds[curQ.currentIndex];
      if (rawTrackId === curId || (linkedFromId && linkedFromId === curId)) return;

      const findInQueue = (startFrom: number): number => {
        for (let i = startFrom; i < curQ.trackIds.length; i++) {
          const id = curQ.trackIds[i];
          if (id === rawTrackId || (linkedFromId && id === linkedFromId)) return i;
        }
        return -1;
      };

      const nextIdx = curQ.currentIndex + 1;
      const expectedNextId = curQ.trackIds[nextIdx];

      // Case A: User explicitly reordered / inserted Play Next / shuffled mid-playback -> enforce new next track
      if (
        queueOrderDirtyRef.current &&
        expectedNextId &&
        rawTrackId !== expectedNextId &&
        linkedFromId !== expectedNextId
      ) {
        queueOrderDirtyRef.current = false;
        updateQueueState((prev) => ({ ...prev, currentIndex: nextIdx }));
        const freshUris = buildUpcomingUris(curQ.trackIds, nextIdx);
        if (freshUris.length > 0) {
          playerPlayUrisRef.current(freshUris).catch(() => {});
        }
        return;
      }

      // Case B: Spotify natively moved ahead (even by multiple tracks while app was in background)
      // -> silently sync currentIndex to match what Spotify is actually playing without cutting playback!
      const aheadIdx = findInQueue(nextIdx);
      if (aheadIdx !== -1) {
        queueOrderDirtyRef.current = false;
        updateQueueState((prev) => ({ ...prev, currentIndex: aheadIdx }));
        return;
      }

      const anywhereIdx = findInQueue(0);
      if (anywhereIdx !== -1) {
        queueOrderDirtyRef.current = false;
        updateQueueState((prev) => ({ ...prev, currentIndex: anywhereIdx }));
      }
      // If unrecognized (e.g. relinked ID or user manually switched song in Spotify App), do NOT interrupt playback!
    },
    [updateQueueState, buildUpcomingUris]
  );

  const player = useSpotifyPlayer({
    isAuthenticated,
    upcomingUris,
    activeTrackId,
    onTrackEnded: handleTrackEndedAutoAdvance,
    onSpotifyTrackChanged: handleSpotifyTrackChanged,
  });

  playerPlayUrisRef.current = player.playUris;

  // --- Queue Interaction Handlers ---

  const triggerPlayTrack = useCallback(
    (trackId: string) => {
      const target = trackMap.get(trackId);
      if (!target) return;

      const prev = queueRef.current;
      const existingIdx = prev.trackIds.indexOf(trackId);
      let nextIds: string[];
      let nextIdx: number;

      if (existingIdx !== -1) {
        nextIds = prev.trackIds;
        nextIdx = existingIdx;
      } else {
        nextIds = [...prev.trackIds];
        nextIdx = nextIds.length === 0 ? 0 : Math.min(prev.currentIndex + 1, nextIds.length);
        nextIds.splice(nextIdx, 0, trackId);
      }

      updateQueueState((q) => ({ ...q, trackIds: nextIds, currentIndex: nextIdx }));

      if (player.mode !== 'embed') {
        queueOrderDirtyRef.current = false;
        const uris = buildUpcomingUris(nextIds, nextIdx, trackMap);
        player.playUris(uris.length > 0 ? uris : [target.uri]).catch(() => {});
      }
    },
    [trackMap, updateQueueState, player, buildUpcomingUris]
  );

  const handlePlayNextInsert = useCallback(
    (trackId: string) => {
      queueOrderDirtyRef.current = true;
      updateQueueState((prev) => {
        const nextIds = [...prev.trackIds];
        const insertAt = nextIds.length === 0 ? 0 : Math.min(prev.currentIndex + 1, nextIds.length);
        nextIds.splice(insertAt, 0, trackId);
        return { ...prev, trackIds: nextIds };
      });
      const t = trackMap.get(trackId);
      showToast(`已插播下一首：${t?.name || ''}`, 'success');
    },
    [updateQueueState, trackMap, showToast]
  );

  const handleAddToQueue = useCallback(
    (trackIds: string[], replace = false, autoPlay = false) => {
      if (trackIds.length === 0) return;
      updateQueueState((prev) => {
        if (replace || prev.trackIds.length === 0) {
          return { ...prev, trackIds: [...trackIds], currentIndex: 0 };
        }
        return { ...prev, trackIds: [...prev.trackIds, ...trackIds] };
      });
      if (autoPlay && player.mode !== 'embed') {
        const uris = buildUpcomingUris(trackIds, 0, trackMap);
        if (uris.length > 0) {
          player.playUris(uris).catch(() => {});
        }
      }
      showToast(
        autoPlay
          ? `已切換佇列並開始連播 ${trackIds.length} 首曲目`
          : `已加入 ${trackIds.length} 首曲目至播放佇列`,
        'success'
      );
    },
    [updateQueueState, showToast, player, buildUpcomingUris, trackMap]
  );

  const handleRegisterDiscoveredTracks = useCallback(async (newTracks: TrackMaster[]) => {
    if (newTracks.length === 0) return;
    await upsertTracks(newTracks);
    setTracks((prev) => {
      const map = new Map(prev.map((t) => [t.id, t]));
      for (const item of newTracks) {
        if (!map.has(item.id)) {
          map.set(item.id, item);
        }
      }
      return Array.from(map.values());
    });
  }, []);

  const handleJumpToQueueIndex = useCallback(
    (index: number) => {
      const targetId = queue.trackIds[index];
      if (!targetId) return;
      updateQueueState((prev) => ({ ...prev, currentIndex: index }));
      if (player.mode !== 'embed') {
        const uris = buildUpcomingUris(queue.trackIds, index, trackMap);
        if (uris.length > 0) {
          player.playUris(uris).catch(() => {});
        }
      }
    },
    [queue.trackIds, updateQueueState, trackMap, player, buildUpcomingUris]
  );

  const handlePrevTrack = useCallback(() => {
    if (queue.currentIndex <= 0) return;
    handleJumpToQueueIndex(queue.currentIndex - 1);
  }, [queue.currentIndex, handleJumpToQueueIndex]);

  const handleNextTrack = useCallback(() => {
    if (queue.currentIndex >= queue.trackIds.length - 1) return;
    handleJumpToQueueIndex(queue.currentIndex + 1);
  }, [queue.currentIndex, queue.trackIds.length, handleJumpToQueueIndex]);

  const handleReorderQueue = useCallback(
    (fromIndex: number, toIndex: number) => {
      queueOrderDirtyRef.current = true;
      updateQueueState((prev) => {
        const nextIds = [...prev.trackIds];
        const [moved] = nextIds.splice(fromIndex, 1);
        nextIds.splice(toIndex, 0, moved);

        let nextCurrent = prev.currentIndex;
        if (prev.currentIndex === fromIndex) {
          nextCurrent = toIndex;
        } else if (fromIndex < prev.currentIndex && toIndex >= prev.currentIndex) {
          nextCurrent = prev.currentIndex - 1;
        } else if (fromIndex > prev.currentIndex && toIndex <= prev.currentIndex) {
          nextCurrent = prev.currentIndex + 1;
        }
        return { ...prev, trackIds: nextIds, currentIndex: nextCurrent };
      });
    },
    [updateQueueState]
  );

  const handleMoveQueueItemToNext = useCallback(
    (index: number) => {
      const targetIdx =
        index < queue.currentIndex ? queue.currentIndex : Math.min(queue.currentIndex + 1, queue.trackIds.length - 1);
      handleReorderQueue(index, targetIdx);
      showToast('已移至下一首播放順序', 'info');
    },
    [queue.currentIndex, queue.trackIds.length, handleReorderQueue, showToast]
  );

  const handleRemoveQueueItem = useCallback(
    (index: number) => {
      const willBeEmpty = queueRef.current.trackIds.length <= 1;
      updateQueueState((prev) => {
        const nextIds = prev.trackIds.filter((_, i) => i !== index);
        let nextCurrent = prev.currentIndex;
        if (nextIds.length === 0) {
          nextCurrent = 0;
        } else if (index < prev.currentIndex) {
          nextCurrent = prev.currentIndex - 1;
        } else if (nextCurrent >= nextIds.length) {
          nextCurrent = nextIds.length - 1;
        }
        return { ...prev, trackIds: nextIds, currentIndex: nextCurrent };
      });
      if (willBeEmpty) {
        player.stopPlayback().catch(() => {});
      }
    },
    [updateQueueState, player]
  );

  const handleShuffleQueue = useCallback(() => {
    queueOrderDirtyRef.current = true;
    updateQueueState((prev) => {
      if (prev.trackIds.length < 2) return prev;
      const currentId = prev.trackIds[prev.currentIndex];
      const others = prev.trackIds.filter((_, i) => i !== prev.currentIndex);
      for (let i = others.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [others[i], others[j]] = [others[j], others[i]];
      }
      const nextIds = currentId ? [currentId, ...others] : others;
      return { ...prev, trackIds: nextIds, currentIndex: 0 };
    });
    showToast('已重新隨機洗牌佇列順序', 'info');
  }, [updateQueueState, showToast]);

  const handleClearQueue = useCallback(() => {
    updateQueueState((prev) => ({ ...prev, trackIds: [], currentIndex: 0 }));
    player.stopPlayback().catch(() => {});
    showToast('已清空播放佇列並停止播放', 'info');
  }, [updateQueueState, player, showToast]);

  const handleOpenExportSpotifyPlaylist = useCallback(
    (trackIds: string[], sourceLabel: string) => {
      const uris = trackIds
        .map((id) => trackMap.get(id)?.uri)
        .filter((u): u is string => Boolean(u));
      if (uris.length === 0) {
        showToast('沒有可匯出的曲目', 'info');
        return;
      }
      const dateStr = new Date().toISOString().slice(0, 10);
      setExportModalState({
        open: true,
        defaultName: `CrateFlow - ${sourceLabel} (${dateStr})`,
        trackUris: uris,
      });
    },
    [trackMap, showToast]
  );

  // --- Spotify Sync, Playlist Import & Top Tracks ---

  const handleSyncLikedSongs = async () => {
    if (!isAuthenticated) {
      setSettingsOpen(true);
      showToast('請先完成 Spotify PKCE 登入後再同步已按讚歌曲', 'info');
      return;
    }

    setSyncingLiked(true);
    setSyncProgressText('連線中...');
    try {
      const existingLiked = sources.find((s) => s.sourceId === 'liked_songs');
      const res = await syncLikedSongsIncremental(existingLiked, trackMap, {
        onProgress: ({ fetched, total, newlyAdded }) => {
          setSyncProgressText(`同步 ${fetched}/${total} (+${newlyAdded})`);
        },
      });

      if (res.upsertedTracks.length > 0) {
        await upsertTracks(res.upsertedTracks);
      }
      await upsertSource(res.source);

      const [allTracks, allSources] = await Promise.all([getAllTracks(), getAllSources()]);
      setTracks(allTracks);
      setSources(allSources);

      // Ensure liked_songs is selected in active source pool
      setRules((prev) => ({
        ...prev,
        sourceIds: prev.sourceIds.includes('liked_songs')
          ? prev.sourceIds
          : ['liked_songs', ...prev.sourceIds.filter((id) => id !== 'demo_pool')],
      }));

      showToast(
        res.stoppedEarly
          ? `增量同步完成：新增 ${res.newlyAddedCount} 首按讚歌曲（其餘已快取）`
          : `完整同步完成：共 ${res.source.trackIds.length} 首按讚歌曲`,
        'success'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : '同步已按讚歌曲失敗', 'error');
    } finally {
      setSyncingLiked(false);
      setSyncProgressText('');
    }
  };

  const handleImportPlaylist = async (
    urlOrId: string,
    onProgress: (info: { fetched: number; total: number }) => void
  ) => {
    const res = await importSpotifyPlaylist(urlOrId, trackMap, onProgress);
    if (res.upsertedTracks.length > 0) {
      await upsertTracks(res.upsertedTracks);
    }
    await upsertSource(res.source);

    const [allTracks, allSources] = await Promise.all([getAllTracks(), getAllSources()]);
    setTracks(allTracks);
    setSources(allSources);
    setRules((prev) => ({
      ...prev,
      sourceIds: prev.sourceIds.includes(res.source.sourceId)
        ? prev.sourceIds
        : [...prev.sourceIds, res.source.sourceId],
    }));

    showToast(`已匯入「${res.source.name}」（共 ${res.source.trackIds.length} 首）`, 'success');
  };

  const handleFetchTopTracks = async (range: TopTrackRange) => {
    setLoadingTopRange(range);
    try {
      const items = await fetchUserTopTracks(range, trackMap);
      // Upsert into tracks_master so they can be played & enriched seamlessly
      await upsertTracks(items);
      const refreshedTracks = await getAllTracks();
      setTracks(refreshedTracks);
      setTopTracksByRange((prev) => ({ ...prev, [range]: items }));
      showToast(`已更新個人循環榜（共 ${items.length} 首）`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '拉取個人循環榜失敗', 'error');
    } finally {
      setLoadingTopRange(null);
    }
  };

  // --- Background Enrichment Worker Controls ---

  const startEnrichWorker = async (totalToProcess: number) => {
    const worker = workerRef.current;
    if (!worker) return;

    let token = '';
    if (isAuthenticated) {
      try {
        token = await getValidAccessToken();
      } catch {
        // ReccoBeats / MusicBrainz / Last.fm can still run even if Spotify token is unavailable
      }
    }

    setEnrichProgress({
      running: true,
      paused: false,
      stage: 'spotify_artists',
      processed: 0,
      total: totalToProcess,
      message: '啟動背景分析管線...',
    });

    worker.postMessage({
      type: 'START',
      accessToken: token,
      lastFmApiKey: getLastFmApiKey(),
      tagProvider: getTagEnrichProvider(),
    });
  };

  const handleToggleEnrichWorker = async () => {
    const worker = workerRef.current;
    if (!worker) return;

    if (enrichProgress.running) {
      worker.postMessage({ type: 'PAUSE' });
      setEnrichProgress((prev) => ({ ...prev, running: false, paused: true }));
      showToast('正在暫停背景分析並保存斷點...', 'info');
      return;
    }

    if (pendingEnrichCount === 0) {
      showToast('曲庫中所有歌曲皆已完成分析（無待處理斷點）', 'info');
      return;
    }

    await startEnrichWorker(pendingEnrichCount);
  };

  const handleReEnrichIncomplete = async () => {
    if (enrichProgress.running) return;
    const toReset: TrackMaster[] = tracks
      .filter(
        (t) =>
          (t.rawGenres || []).length === 0 ||
          !t.audio ||
          t.normalizedCulture === '未分類'
      )
      .map((t) => ({
        ...t,
        // Immediately re-evaluate with strict non-guessing classifier so old forced guesses become 未分類
        normalizedCulture: classifyCulture(
          t.rawGenres || [],
          t.artists || [],
          t.name || '',
          t.albumName || '',
          t.audio
        ),
        // Keep existing audio features when only genres are missing (status 1 skips ReccoBeats)
        enrichStatus: t.audio ? 1 : 0,
      }));

    if (toReset.length === 0) {
      showToast('所有曲目皆已有曲風標籤與音訊特徵，無需補跑', 'info');
      return;
    }

    await upsertTracks(toReset);
    const resetMap = new Map(toReset.map((t) => [t.id, t]));
    setTracks((prev) => prev.map((t) => resetMap.get(t.id) ?? t));
    showToast(`已將 ${toReset.length} 首缺標籤/音訊曲目重新排入分析（保留自訂標籤）`, 'info');
    await startEnrichWorker(toReset.length);
  };

  // --- Source Pool, Views & Track Manual Edit ---

  const handleToggleSourcePool = (sourceId: string) => {
    setRules((prev) => {
      const exists = prev.sourceIds.includes(sourceId);
      if (exists && prev.sourceIds.length === 1) {
        showToast('請至少保留一個啟用的來源清單池', 'info');
        return prev;
      }
      return {
        ...prev,
        sourceIds: exists
          ? prev.sourceIds.filter((id) => id !== sourceId)
          : [...prev.sourceIds, sourceId],
      };
    });
  };

  const handleRemoveSource = async (sourceId: string, name: string) => {
    if (sourceId === 'demo_pool' || sourceId === 'demo_workout_mix') {
      localStorage.setItem('crateflow_demo_dismissed', '1');
    }
    await deleteSource(sourceId);
    const updatedSources = await getAllSources();
    setSources(updatedSources);
    setRules((prev) => {
      const remaining = prev.sourceIds.filter((id) => id !== sourceId);
      return {
        ...prev,
        sourceIds:
          remaining.length > 0 ? remaining : updatedSources[0] ? [updatedSources[0].sourceId] : [],
      };
    });
    showToast(`已移除來源清單「${name}」（歌曲本體仍保留於主曲庫）`, 'info');
  };

  const handleSaveCurrentView = async (name: string) => {
    const view: SavedView = {
      viewId: `view_${Date.now()}`,
      name,
      rules: { ...rules },
      createdAt: Date.now(),
    };
    await upsertSavedView(view);
    setSavedViews(await getAllSavedViews());
    showToast(`已儲存快捷篩選組合「${name}」`, 'success');
  };

  const handleApplyView = (view: SavedView) => {
    const validSources = view.rules.sourceIds.filter((id) =>
      sources.some((s) => s.sourceId === id)
    );
    setRules({
      ...createDefaultFilterRules(validSources.length ? validSources : rules.sourceIds),
      ...view.rules,
      sourceIds: validSources.length ? validSources : rules.sourceIds,
    });
    showToast(`已套用組合「${view.name}」`, 'info');
  };

  const handleDeleteView = async (viewId: string) => {
    await deleteSavedView(viewId);
    setSavedViews(await getAllSavedViews());
  };

  const handleSaveEditedTrack = async (updated: TrackMaster) => {
    await upsertTrack(updated);
    setTracks((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
    showToast(`已更新「${updated.name}」標籤並寫入 IndexedDB`, 'success');
  };

  const handleChangeThresholds = (cat: number, art: number) => {
    setCategoryThreshold(cat);
    setArtistThreshold(art);
    localStorage.setItem('crateflow_cat_threshold', String(cat));
    localStorage.setItem('crateflow_art_threshold', String(art));
  };

  // --- Full JSON Export / Import ---

  const handleExportJson = async () => {
    try {
      const backup = await exportFullBackup();
      const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
      a.href = url;
      a.download = `crateflow-backup-${stamp}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showToast(`已匯出完整 JSON 備份（${backup.tracks_master.length} 首曲目）`, 'success');
    } catch {
      showToast('匯出 JSON 備份失敗', 'error');
    }
  };

  const handleImportJsonFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const res = await importFullBackup(parsed);
      const [allTracks, allSources, allViews, q] = await Promise.all([
        getAllTracks(),
        getAllSources(),
        getAllSavedViews(),
        getQueue('active_queue'),
      ]);
      setTracks(allTracks);
      setSources(allSources);
      setSavedViews(allViews);
      if (q) setQueue(q);
      setRules(createDefaultFilterRules(allSources[0] ? [allSources[0].sourceId] : []));
      showToast(`已還原備份：${res.trackCount} 首曲目與 ${res.sourceCount} 個來源清單`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '匯入 JSON 備份失敗', 'error');
    }
  };

  const handleLogout = () => {
    clearSpotifyAuth();
    setIsAuthenticated(false);
    setUserProfile(null);
    showToast('已登出 Spotify，本地曲庫資料仍完整保留於瀏覽器', 'info');
  };

  const hasLikedSource = sources.some((s) => s.sourceId === 'liked_songs');
  const enrichPct =
    enrichProgress.total > 0
      ? Math.min(100, Math.round((enrichProgress.processed / enrichProgress.total) * 100))
      : 0;

  return (
    <div className="min-h-screen bg-[#F6F7F9] dark:bg-[#0B0E11] text-slate-900 dark:text-slate-100 flex flex-col">
      {/* Top Status & Control Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-[#0B0E11]/95 backdrop-blur-sm">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
          {/* Zone 1: Brand Wordmark */}
          <div className="flex items-center gap-6 shrink-0">
            <span className="text-lg font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0">
              CrateFlow
            </span>

            {/* Zone 2: Primary Workspace Tabs */}
            <nav className="hidden md:flex items-center gap-5 text-sm font-medium">
              <button
                type="button"
                onClick={() => setActiveTab('filter')}
                className={`py-4 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === 'filter'
                    ? 'border-emerald-600 dark:border-emerald-500 text-slate-900 dark:text-white'
                    : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                動態篩選與重組
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('charts')}
                className={`py-4 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === 'charts'
                    ? 'border-emerald-600 dark:border-emerald-500 text-slate-900 dark:text-white'
                    : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                個人排行榜
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('recommend')}
                className={`py-4 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center gap-1.5 ${
                  activeTab === 'recommend'
                    ? 'border-emerald-600 dark:border-emerald-500 text-slate-900 dark:text-white'
                    : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                智慧推薦
              </button>
            </nav>
          </div>

          {/* Zone 3: Karaoke Lyrics Toggle + Theme Toggle + Spotify Auth Action */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() =>
                setKaraokeOpen((prev) => {
                  const next = !prev;
                  localStorage.setItem('crateflow_karaoke_open', String(next));
                  return next;
                })
              }
              title={karaokeOpen ? '隱藏浮動卡拉 OK 歌詞' : '開啟浮動卡拉 OK 歌詞'}
              className={`h-9 px-2.5 inline-flex items-center gap-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                karaokeOpen
                  ? 'border-emerald-600/60 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                  : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-slate-400 dark:hover:border-slate-600'
              }`}
            >
              <Mic2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">歌詞</span>
            </button>

            <button
              type="button"
              onClick={() => setIsDark((d) => !d)}
              title={isDark ? '切換為亮色主題' : '切換為深色主題'}
              aria-label={isDark ? '切換為亮色主題' : '切換為深色主題'}
              className="h-9 w-9 inline-flex items-center justify-center rounded-md border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-slate-400 dark:hover:border-slate-600 transition-colors cursor-pointer"
            >
              {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className={`h-9 px-3.5 inline-flex items-center gap-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                isAuthenticated
                  ? 'border border-emerald-600/50 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/15'
                  : 'bg-emerald-700 dark:bg-emerald-600 text-white hover:bg-emerald-600 dark:hover:bg-emerald-500'
              }`}
            >
              <Settings className="w-3.5 h-3.5" />
              {isAuthenticated
                ? userProfile?.display_name || '已連線 Spotify'
                : '登入 Spotify'}
            </button>
          </div>
        </div>
      </header>

      {/* Manual Data Operations & Background Worker Toolbar */}
      <div className="border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#13171D]">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={syncingLiked}
              onClick={handleSyncLikedSongs}
              className="h-8 px-3 inline-flex items-center gap-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-800 bg-[#F6F7F9] dark:bg-[#0B0E11] text-slate-800 dark:text-slate-200 hover:border-emerald-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
            >
              {syncingLiked ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-600" />
              ) : (
                <Heart className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              )}
              {syncingLiked ? syncProgressText || '同步中...' : '同步按讚歌曲'}
            </button>

            <button
              type="button"
              onClick={() => setImportModalOpen(true)}
              className="h-8 px-3 inline-flex items-center gap-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-800 bg-[#F6F7F9] dark:bg-[#0B0E11] text-slate-800 dark:text-slate-200 hover:border-emerald-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              匯入公開歌單 URL
            </button>

            {/* Background Web Worker Enrich Progress + Start/Pause */}
            <div className="inline-flex items-center gap-2 h-8 px-2.5 rounded-md border border-slate-200 dark:border-slate-800 bg-[#F6F7F9] dark:bg-[#0B0E11]">
              <button
                type="button"
                onClick={handleToggleEnrichWorker}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-800 dark:text-slate-200 hover:text-emerald-700 dark:hover:text-emerald-400 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {enrichProgress.running ? (
                  <>
                    <Pause className="w-3.5 h-3.5 text-amber-500" />
                    暫停分析
                  </>
                ) : (
                  <>
                    <Play className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                    {enrichProgress.paused ? '繼續斷點分析' : '背景分析'}
                  </>
                )}
              </button>

              <span className="text-[11px] font-mono-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                {enrichProgress.running
                  ? `${enrichProgress.processed}/${enrichProgress.total} (${enrichPct}%)`
                  : pendingEnrichCount > 0
                    ? `待分析 ${pendingEnrichCount} 首`
                    : `已完成 ${tracks.length} 首`}
              </span>

              {enrichProgress.running && (
                <div className="w-16 h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                  <div
                    className="h-full bg-emerald-600 dark:bg-emerald-500 transition-all"
                    style={{ width: `${Math.max(6, enrichPct)}%` }}
                  />
                </div>
              )}
            </div>

            {!enrichProgress.running && missingTagOrAudioCount > 0 && (
              <button
                type="button"
                onClick={handleReEnrichIncomplete}
                title="將缺少曲風標籤或音訊特徵的舊曲目重新排入背景分析（保留既有 BPM、歌單與自訂標籤）"
                className="h-8 px-2.5 inline-flex items-center gap-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-800 bg-[#F6F7F9] dark:bg-[#0B0E11] text-slate-700 dark:text-slate-200 hover:border-emerald-500 hover:text-emerald-700 dark:hover:text-emerald-400 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                補跑缺標籤 ({missingTagOrAudioCount})
              </button>
            )}
          </div>

          {/* JSON Export / Import */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleExportJson}
              className="h-8 px-2.5 inline-flex items-center gap-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-slate-400 dark:hover:border-slate-600 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              匯出 JSON
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="h-8 px-2.5 inline-flex items-center gap-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-slate-400 dark:hover:border-slate-600 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              匯入 JSON
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              onChange={handleImportJsonFile}
              className="hidden"
            />
          </div>
        </div>
      </div>

      {/* Main 2-Column Responsive Workspace */}
      <main
        className={`flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-5 flex flex-col lg:flex-row gap-6 items-start ${
          karaokeOpen ? 'pb-32' : ''
        }`}
      >
        {/* Left Main Workspace */}
        <div className="flex-1 min-w-0 w-full space-y-4">
          {/* Mobile Tab Switcher */}
          <div className="flex md:hidden items-center gap-1 p-1 rounded-lg bg-slate-200/70 dark:bg-[#13171D] border border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setActiveTab('filter')}
              className={`flex-1 py-1.5 text-xs font-medium rounded-md inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                activeTab === 'filter'
                  ? 'bg-white dark:bg-[#1A2029] text-slate-900 dark:text-slate-100'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <ListFilter className="w-3.5 h-3.5" />
              動態篩選與重組
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('charts')}
              className={`flex-1 py-1.5 text-xs font-medium rounded-md inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                activeTab === 'charts'
                  ? 'bg-white dark:bg-[#1A2029] text-slate-900 dark:text-slate-100'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <BarChart3 className="w-3.5 h-3.5" />
              個人排行榜
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('recommend')}
              className={`flex-1 py-1.5 text-xs font-medium rounded-md inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                activeTab === 'recommend'
                  ? 'bg-white dark:bg-[#1A2029] text-slate-900 dark:text-slate-100'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              智慧推薦
            </button>
          </div>

          {/* Pinned Source Pool Multi-Select Bar */}
          <section className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#13171D] px-4 py-3 flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400 mr-1 whitespace-nowrap shrink-0">
              來源清單池
            </span>

            {sources.map((src) => {
              const checked = rules.sourceIds.includes(src.sourceId);
              return (
                <div
                  key={src.sourceId}
                  className={`inline-flex items-center rounded-md border transition-colors ${
                    checked
                      ? 'border-emerald-600/80 dark:border-emerald-500/80 bg-emerald-500/10'
                      : 'border-slate-200 dark:border-slate-800 bg-[#F6F7F9] dark:bg-[#0B0E11]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => handleToggleSourcePool(src.sourceId)}
                    className="px-2.5 py-1.5 inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap cursor-pointer"
                  >
                    <span
                      className={`w-3.5 h-3.5 rounded-[3px] flex items-center justify-center border ${
                        checked
                          ? 'bg-emerald-700 dark:bg-emerald-500 border-emerald-700 dark:border-emerald-500 text-white dark:text-slate-950'
                          : 'border-slate-400 dark:border-slate-600'
                      }`}
                    >
                      {checked && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                    </span>
                    <span
                      className={
                        checked
                          ? 'text-emerald-800 dark:text-emerald-300'
                          : 'text-slate-700 dark:text-slate-300'
                      }
                    >
                      {src.name}
                    </span>
                    <span className="font-mono-nums text-[11px] text-slate-500 dark:text-slate-400">
                      ({src.trackIds.length.toLocaleString()})
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleRemoveSource(src.sourceId, src.name)}
                    title={`移除「${src.name}」`}
                    aria-label={`移除 ${src.name}`}
                    className="pr-2 pl-0.5 py-1.5 text-slate-400 hover:text-red-500 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              );
            })}
          </section>

          {/* Active Workspace Tab */}
          {!dbReady ? (
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#13171D] p-12 text-center text-xs text-slate-500">
              正在讀取本地 IndexedDB 曲庫...
            </div>
          ) : activeTab === 'filter' ? (
            <FilterMixTab
              rules={rules}
              onChangeRules={setRules}
              onResetRules={() => setRules(createDefaultFilterRules(rules.sourceIds))}
              result={filterResult}
              savedViews={savedViews}
              onApplyView={handleApplyView}
              onSaveCurrentView={handleSaveCurrentView}
              onDeleteView={handleDeleteView}
              activeTrackId={activeTrackId}
              hasLikedSource={hasLikedSource}
              categoryThreshold={categoryThreshold}
              artistThreshold={artistThreshold}
              onChangeThresholds={handleChangeThresholds}
              onPlayNow={triggerPlayTrack}
              onPlayNext={handlePlayNextInsert}
              onAddToQueue={handleAddToQueue}
              onExportToSpotify={(ids) => {
                const labelParts = [
                  ...rules.cultures,
                  ...rules.moods,
                  ...(rules.tags ?? []).slice(0, 2),
                ];
                const label = labelParts.length > 0 ? labelParts.slice(0, 3).join(' · ') : '篩選歌單';
                handleOpenExportSpotifyPlaylist(ids, label);
              }}
              onEditTrack={setEditingTrack}
            />
          ) : activeTab === 'charts' ? (
            <ChartsInsightsTab
              poolEntries={filterResult.poolEntries}
              isAuthenticated={isAuthenticated}
              topTracksByRange={topTracksByRange}
              loadingTopRange={loadingTopRange}
              onFetchTopTracks={handleFetchTopTracks}
              onOpenSpotifySettings={() => setSettingsOpen(true)}
              onPlayNow={triggerPlayTrack}
              onAddToQueue={handleAddToQueue}
            />
          ) : (
            <SmartRecommendTab
              poolEntries={filterResult.poolEntries}
              trackMap={trackMap}
              activeTrack={activeTrack}
              isDark={isDark}
              isAuthenticated={isAuthenticated}
              onPlayNext={handlePlayNextInsert}
              onAddToQueue={handleAddToQueue}
              onExportToSpotify={handleOpenExportSpotifyPlaylist}
              onRegisterDiscoveredTracks={handleRegisterDiscoveredTracks}
            />
          )}
        </div>

        {/* Right Fixed Column: Queue & Dual-Mode Player */}
        <div className="w-full lg:w-[376px] xl:w-[404px] shrink-0 lg:sticky lg:top-[4.5rem] lg:h-[calc(100vh-5.5rem)]">
          <QueuePlayerPanel
            queue={queue}
            trackMap={trackMap}
            isDark={isDark}
            isAuthenticated={isAuthenticated}
            playerMode={player.mode}
            sdkReady={player.sdkReady}
            sdkDeviceId={player.sdkDeviceId}
            isPlaying={player.isPlaying}
            positionMs={player.positionMs}
            durationMs={player.durationMs}
            playerError={player.playerError}
            devices={player.devices}
            targetDeviceId={player.targetDeviceId}
            forceEmbedFallback={player.forceEmbedFallback}
            onToggleEmbedFallback={() => player.setForceEmbedFallback((v) => !v)}
            onSelectDevice={player.setSelectedDeviceId}
            onRefreshDevices={player.refreshDevices}
            onTogglePlay={player.togglePlay}
            onSeek={player.seekTo}
            onJumpToIndex={handleJumpToQueueIndex}
            onPrev={handlePrevTrack}
            onNext={handleNextTrack}
            onReorder={handleReorderQueue}
            onMoveToNext={handleMoveQueueItemToNext}
            onRemoveAt={handleRemoveQueueItem}
            onShuffle={handleShuffleQueue}
            onClear={handleClearQueue}
            onExportPlaylist={() =>
              handleOpenExportSpotifyPlaylist(queue.trackIds, '自訂佇列')
            }
          />
        </div>
      </main>

      {/* Modals */}
      <SpotifySettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        isAuthenticated={isAuthenticated}
        userProfile={userProfile}
        onStartLogin={async (cid, preferRedirect) => {
          const { mode } = await startSpotifyPkceLogin(cid, preferRedirect);
          if (mode === 'popup') {
            showToast('已開啟 Spotify 授權視窗，請完成授權。', 'info');
          }
        }}
        onLogout={handleLogout}
        onSavedKeys={() => showToast('已儲存 Spotify 與曲風標籤來源設定', 'success')}
      />

      <ImportPlaylistModal
        open={importModalOpen}
        onClose={() => setImportModalOpen(false)}
        isAuthenticated={isAuthenticated}
        onOpenSettings={() => setSettingsOpen(true)}
        onImport={handleImportPlaylist}
      />

      <ExportPlaylistModal
        open={exportModalState.open}
        onClose={() => setExportModalState((prev) => ({ ...prev, open: false }))}
        isAuthenticated={isAuthenticated}
        onOpenSettings={() => setSettingsOpen(true)}
        defaultName={exportModalState.defaultName}
        trackUris={exportModalState.trackUris}
        onExported={({ name, count }) =>
          showToast(`已建立 Spotify 歌單「${name}」（共 ${count} 首）`, 'success')
        }
      />

      <EditTrackModal
        key={editingTrack?.id ?? 'none'}
        track={editingTrack}
        onClose={() => setEditingTrack(null)}
        onSave={handleSaveEditedTrack}
      />

      {/* Floating Bottom Karaoke Lyrics Bar */}
      <KaraokeLyricsBar
        open={karaokeOpen}
        onClose={() => {
          setKaraokeOpen(false);
          localStorage.setItem('crateflow_karaoke_open', 'false');
        }}
        track={activeTrack}
        positionMs={player.positionMs}
        durationMs={player.durationMs}
        isPlaying={player.isPlaying}
        playerMode={player.mode}
        onSeek={player.seekTo}
      />

      {/* Non-intrusive Feedback Toast */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed ${
            karaokeOpen ? 'bottom-32' : 'bottom-5'
          } left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-lg border text-xs font-medium shadow-lg transition-all ${
            toast.tone === 'error'
              ? 'bg-red-950/95 text-red-100 border-red-800'
              : toast.tone === 'success'
                ? 'bg-emerald-950/95 text-emerald-100 border-emerald-800'
                : 'bg-slate-900/95 text-slate-100 border-slate-700'
          }`}
        >
          {toast.text}
        </div>
      )}
    </div>
  );
}
