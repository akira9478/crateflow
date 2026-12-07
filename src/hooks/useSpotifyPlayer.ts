import { useCallback, useEffect, useRef, useState } from 'react';
import {
  getCurrentPlaybackState,
  getSpotifyDevices,
  pauseSpotifyPlayback,
  playTrackUrisOnSpotify,
  resumeSpotifyPlayback,
  seekSpotifyPlayback,
} from '../services/spotifyApi';
import { getValidAccessToken } from '../services/spotifyAuth';
import type { SpotifyDevice } from '../types/music';

interface SpotifyWebPlaybackState {
  paused: boolean;
  position: number;
  duration: number;
  loading?: boolean;
  track_window?: {
    current_track?: {
      id: string;
      uri: string;
      name: string;
      linked_from?: {
        id?: string;
        uri?: string;
      };
    };
    previous_tracks?: { id: string; uri?: string }[];
  };
}

interface SpotifyPlayerInstance {
  connect: () => Promise<boolean>;
  disconnect: () => void;
  activateElement?: () => Promise<void>;
  addListener: (event: string, cb: (payload: unknown) => void) => void;
  togglePlay: () => Promise<void>;
  seek: (positionMs: number) => Promise<void>;
  pause: () => Promise<void>;
  resume: () => Promise<void>;
}

declare global {
  interface Window {
    Spotify?: {
      Player: new (options: {
        name: string;
        getOAuthToken: (cb: (token: string) => void) => void;
        volume?: number;
      }) => SpotifyPlayerInstance;
    };
    onSpotifyWebPlaybackSDKReady?: () => void;
  }
}

export function detectIsIosDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  if (/iPad|iPhone|iPod/.test(ua)) return true;
  if (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) return true;
  return false;
}

interface UseSpotifyPlayerOptions {
  isAuthenticated: boolean;
  upcomingUris: string[];
  activeTrackId: string | null;
  onTrackEnded: () => void;
  onSpotifyTrackChanged: (trackId: string, linkedFromId?: string | null) => void;
}

export function useSpotifyPlayer({
  isAuthenticated,
  upcomingUris,
  activeTrackId,
  onTrackEnded,
  onSpotifyTrackChanged,
}: UseSpotifyPlayerOptions) {
  const isIos = detectIsIosDevice();
  const [sdkReady, setSdkReady] = useState(false);
  const [sdkDeviceId, setSdkDeviceId] = useState<string | null>(null);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string | null>(null);
  const [devices, setDevices] = useState<SpotifyDevice[]>([]);
  const [isPlaying, setIsPlaying] = useState(false);
  const [positionMs, setPositionMs] = useState(0);
  const [durationMs, setDurationMs] = useState(0);
  const [playerError, setPlayerError] = useState<string | null>(null);
  const [forceEmbedFallback, setForceEmbedFallback] = useState(false);

  const playerRef = useRef<SpotifyPlayerInstance | null>(null);
  const onTrackEndedRef = useRef(onTrackEnded);
  onTrackEndedRef.current = onTrackEnded;
  const onSpotifyTrackChangedRef = useRef(onSpotifyTrackChanged);
  onSpotifyTrackChangedRef.current = onSpotifyTrackChanged;

  // Tracks active playback progress without being wiped by intermediate loading/paused frames
  const playbackAnchorRef = useRef<{
    hasPlayed: boolean;
    position: number;
    duration: number;
    trackId: string | null;
    timestamp: number;
  }>({ hasPlayed: false, position: 0, duration: 0, trackId: null, timestamp: 0 });

  const lastEndedGuardRef = useRef<string>('');
  const suppressSyncUntilRef = useRef<number>(0);
  const activeTrackIdRef = useRef(activeTrackId);
  activeTrackIdRef.current = activeTrackId;

  useEffect(() => {
    playbackAnchorRef.current = {
      hasPlayed: false,
      position: 0,
      duration: 0,
      trackId: activeTrackId,
      timestamp: 0,
    };
  }, [activeTrackId]);

  const pickPreferredIosDevice = useCallback((list: SpotifyDevice[]): SpotifyDevice | undefined => {
    const isIpad =
      typeof navigator !== 'undefined' &&
      (/iPad/.test(navigator.userAgent || '') ||
        (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));
    const localMobile = list.find((d) =>
      isIpad
        ? /tablet/i.test(d.type) || /ipad/i.test(d.name)
        : /smartphone/i.test(d.type) || /iphone/i.test(d.name)
    );
    if (localMobile) return localMobile;
    const anyMobile = list.find((d) => /tablet|smartphone/i.test(d.type));
    if (anyMobile) return anyMobile;
    return undefined;
  }, []);

  const refreshDevices = useCallback(async () => {
    if (!isAuthenticated) return [] as SpotifyDevice[];
    try {
      const list = await getSpotifyDevices();
      setDevices(list);
      if (list.length > 0 && (isIos || !sdkReady)) {
        const stillExists = selectedDeviceId && list.some((d) => d.id === selectedDeviceId);
        if (!stillExists) {
          if (isIos) {
            // On iPad/iPhone, strictly prefer this iOS device over any open desktop/PC Spotify
            const localDev = pickPreferredIosDevice(list);
            if (localDev) {
              setSelectedDeviceId(localDev.id);
            }
          } else {
            const activeDev = list.find((d) => d.is_active) || list[0];
            setSelectedDeviceId(activeDev.id);
          }
        }
      }
      return list;
    } catch {
      return [] as SpotifyDevice[];
    }
  }, [isAuthenticated, isIos, sdkReady, selectedDeviceId, pickPreferredIosDevice]);

  // Auto-refresh Spotify Connect devices when returning to the PWA/tab (essential on iPadOS)
  useEffect(() => {
    if (!isAuthenticated || forceEmbedFallback) return;
    if (isIos) {
      refreshDevices();
    }
    const handleResume = () => {
      if (document.visibilityState === 'visible') {
        refreshDevices();
      }
    };
    document.addEventListener('visibilitychange', handleResume);
    window.addEventListener('focus', handleResume);
    return () => {
      document.removeEventListener('visibilitychange', handleResume);
      window.removeEventListener('focus', handleResume);
    };
  }, [isAuthenticated, forceEmbedFallback, isIos, refreshDevices]);

  // Initialize Spotify Web Playback SDK (only when logged in & non-iOS)
  useEffect(() => {
    if (!isAuthenticated || isIos || forceEmbedFallback) {
      if (playerRef.current) {
        playerRef.current.disconnect();
        playerRef.current = null;
      }
      setSdkReady(false);
      setSdkDeviceId(null);
      return;
    }

    let cancelled = false;

    const initPlayer = () => {
      if (cancelled || !window.Spotify) return;
      const player = new window.Spotify.Player({
        name: 'CrateFlow Web Player',
        getOAuthToken: (cb) => {
          getValidAccessToken()
            .then((token) => cb(token))
            .catch(() => {
              setPlayerError('憑證已失效，請重新登入 Spotify');
            });
        },
        volume: 0.8,
      });

      player.addListener('ready', (payload) => {
        if (cancelled) return;
        const { device_id } = payload as { device_id: string };
        setSdkDeviceId(device_id);
        setSelectedDeviceId((prev) => prev || device_id);
        setSdkReady(true);
        setPlayerError(null);
      });

      player.addListener('not_ready', () => {
        if (cancelled) return;
        setSdkReady(false);
      });

      player.addListener('initialization_error', (payload) => {
        const { message } = payload as { message: string };
        setPlayerError(`播放器初始化失敗：${message}`);
      });

      player.addListener('authentication_error', (payload) => {
        const { message } = payload as { message: string };
        setPlayerError(`播放驗證失敗：${message}`);
      });

      player.addListener('account_error', () => {
        setPlayerError('Web Playback SDK 需要 Spotify Premium，已自動切換為 Embed 試聽模式');
        setForceEmbedFallback(true);
      });

      player.addListener('player_state_changed', (rawState) => {
        if (cancelled || !rawState) return;
        const state = rawState as SpotifyWebPlaybackState;
        const now = Date.now();
        const currentTrack = state.track_window?.current_track;
        const rawCurrentId = currentTrack?.id ?? null;
        const linkedFromId = currentTrack?.linked_from?.id ?? null;
        const activeId = activeTrackIdRef.current;

        setIsPlaying(!state.paused);
        setPositionMs(state.position ?? 0);
        setDurationMs(state.duration ?? 0);

        const matchesActive = Boolean(
          activeId && (rawCurrentId === activeId || linkedFromId === activeId)
        );

        // 1. Native Spotify multi-URI queue transition: Spotify moved to a new track
        if (matchesActive) {
          suppressSyncUntilRef.current = 0;
        } else if (
          rawCurrentId &&
          !state.loading &&
          now >= suppressSyncUntilRef.current
        ) {
          suppressSyncUntilRef.current = now + 1500;
          onSpotifyTrackChangedRef.current(rawCurrentId, linkedFromId);
          return;
        }

        const anchor = playbackAnchorRef.current;

        // 2. Record playing anchor (never cleared by intermediate loading/paused events)
        if (!state.paused) {
          playbackAnchorRef.current = {
            hasPlayed: true,
            position: state.position ?? 0,
            duration: state.duration ?? anchor.duration,
            trackId: activeId,
            timestamp: now,
          };
          return;
        }

        // 3. End-of-batch / single-track completion fallback
        if (state.paused && state.position === 0 && !state.loading && anchor.hasPlayed) {
          const elapsed = anchor.timestamp > 0 ? Math.max(0, now - anchor.timestamp) : 0;
          const estimatedPos = anchor.position + elapsed;
          const effectiveDuration = anchor.duration || state.duration || 0;
          const reachedNearEnd =
            effectiveDuration > 0 && estimatedPos >= Math.max(1500, effectiveDuration - 7000);
          const movedToPrevious = Boolean(
            activeId &&
              state.track_window?.previous_tracks?.some((t) => t.id === activeId || t.id === rawCurrentId)
          );

          if ((reachedNearEnd || movedToPrevious) && matchesActive) {
            const guardKey = `end:${activeId}:${Math.floor(now / 3000)}`;
            if (lastEndedGuardRef.current !== guardKey) {
              lastEndedGuardRef.current = guardKey;
              playbackAnchorRef.current.hasPlayed = false;
              onTrackEndedRef.current();
            }
          }
        }
      });

      player.connect();
      playerRef.current = player;
    };

    if (window.Spotify) {
      initPlayer();
    } else {
      window.onSpotifyWebPlaybackSDKReady = initPlayer;
      const existingScript = document.querySelector(
        'script[src="https://sdk.scdn.co/spotify-player.js"]'
      );
      if (!existingScript) {
        const script = document.createElement('script');
        script.src = 'https://sdk.scdn.co/spotify-player.js';
        script.async = true;
        document.body.appendChild(script);
      }
    }

    return () => {
      cancelled = true;
      if (playerRef.current) {
        playerRef.current.disconnect();
        playerRef.current = null;
      }
    };
  }, [isAuthenticated, isIos, forceEmbedFallback]);

  const targetDeviceId = selectedDeviceId || sdkDeviceId;
  const isUsingSdkDevice = Boolean(!isIos && sdkReady && sdkDeviceId && targetDeviceId === sdkDeviceId);

  // Smooth 100ms local progress ticker while playing (powers silky karaoke sweep)
  useEffect(() => {
    if (!isPlaying || durationMs <= 0) return;
    const timer = window.setInterval(() => {
      setPositionMs((prev) => Math.min(durationMs, prev + 100));
    }, 100);
    return () => window.clearInterval(timer);
  }, [isPlaying, durationMs]);

  // Spotify Connect polling: syncs track changes, progress & end-of-batch when playing on iOS / external app
  useEffect(() => {
    if (!isAuthenticated || forceEmbedFallback || isUsingSdkDevice) return;
    if (!isPlaying) return;

    let lastProgress = 0;
    let lastDuration = 0;

    const interval = window.setInterval(async () => {
      const state = await getCurrentPlaybackState();
      if (!state) return;
      const now = Date.now();
      const curId = state.item?.id ?? null;
      const linkedFromId = state.item?.linked_from?.id ?? null;
      const dur = state.item?.duration_ms ?? 0;
      const prog = state.progress_ms ?? 0;
      setPositionMs(prog);
      setDurationMs(dur);
      setIsPlaying(state.is_playing);

      // Sync if external Spotify App natively moved to another queued track
      const matchesCurrent = Boolean(
        activeTrackIdRef.current &&
          (curId === activeTrackIdRef.current || linkedFromId === activeTrackIdRef.current)
      );
      if (
        curId &&
        activeTrackIdRef.current &&
        !matchesCurrent &&
        now >= suppressSyncUntilRef.current
      ) {
        suppressSyncUntilRef.current = now + 2000;
        onSpotifyTrackChangedRef.current(curId, linkedFromId);
        lastProgress = prog;
        lastDuration = dur;
        return;
      }

      const nearEndBeforeStop =
        lastDuration > 0 && lastProgress >= Math.max(1500, lastDuration - 7000);
      if (
        activeTrackIdRef.current &&
        curId === activeTrackIdRef.current &&
        !state.is_playing &&
        prog === 0 &&
        dur > 0 &&
        nearEndBeforeStop
      ) {
        const guardKey = `connect:${curId}:${Math.floor(now / 4000)}`;
        if (lastEndedGuardRef.current !== guardKey) {
          lastEndedGuardRef.current = guardKey;
          onTrackEndedRef.current();
        }
      }

      lastProgress = prog;
      lastDuration = dur;
    }, 2500);

    return () => window.clearInterval(interval);
  }, [isAuthenticated, forceEmbedFallback, isUsingSdkDevice, isPlaying]);

  const playUris = useCallback(
    async (uris: string[]) => {
      if (!isAuthenticated || forceEmbedFallback || uris.length === 0) return false;
      setPlayerError(null);
      suppressSyncUntilRef.current = Date.now() + 2500;
      if (playerRef.current?.activateElement) {
        playerRef.current.activateElement().catch(() => {});
      }

      const attemptPlay = async (devId?: string | null) => {
        await playTrackUrisOnSpotify(uris, devId);
        setPositionMs(0);
        setIsPlaying(true);
      };

      try {
        await attemptPlay(targetDeviceId);
        return true;
      } catch (err) {
        const rawMsg = err instanceof Error ? err.message : '播放失敗';
        const isDeviceOrGatewayErr =
          /no active device|device not found|bad gateway|502|404/i.test(rawMsg);

        // Auto-recover on iPadOS/Connect when stale device_id expires or returns 502/404
        if (isDeviceOrGatewayErr) {
          try {
            const freshDevices = await refreshDevices();
            const bestDev = isIos
              ? pickPreferredIosDevice(freshDevices)
              : freshDevices.find((d) => d.is_active) || freshDevices[0];

            await new Promise((r) => setTimeout(r, 400));
            if (bestDev) {
              setSelectedDeviceId(bestDev.id);
              await attemptPlay(bestDev.id);
              return true;
            }
            // Only omit device_id on non-iOS so iPad/iPhone won't accidentally hijack a PC Spotify
            if (!isIos) {
              await attemptPlay(null);
              return true;
            }
          } catch {
            // Fall through to friendly guidance message
          }
        }

        const friendlyMsg = isDeviceOrGatewayErr
          ? isIos
            ? 'iPad 背景的 Spotify App 已休眠（裝置斷線）。請點下方「開 Spotify」按一下播放再切回來，或用 iPad 分割畫面保持 Spotify 開啟。'
            : '找不到作用中的 Spotify 播放裝置，請等待本瀏覽器播放器連線完成，或開啟任一裝置的 Spotify App 後按重新整理。'
          : rawMsg;
        setPlayerError(friendlyMsg);
        return false;
      }
    },
    [isAuthenticated, forceEmbedFallback, targetDeviceId, refreshDevices, isIos, pickPreferredIosDevice]
  );

  const playUri = useCallback((uri: string) => playUris([uri]), [playUris]);

  const togglePlay = useCallback(async () => {
    if (!isAuthenticated || forceEmbedFallback) return;
    try {
      setPlayerError(null);
      if (playerRef.current?.activateElement) {
        playerRef.current.activateElement().catch(() => {});
      }
      if (isUsingSdkDevice && playerRef.current) {
        if (!isPlaying && positionMs === 0 && upcomingUris.length > 0) {
          suppressSyncUntilRef.current = Date.now() + 2500;
          await playTrackUrisOnSpotify(upcomingUris, sdkDeviceId);
          setIsPlaying(true);
        } else {
          await playerRef.current.togglePlay();
        }
      } else {
        if (isPlaying) {
          await pauseSpotifyPlayback(targetDeviceId);
          setIsPlaying(false);
        } else if (upcomingUris.length > 0 && positionMs === 0) {
          suppressSyncUntilRef.current = Date.now() + 2500;
          await playTrackUrisOnSpotify(upcomingUris, targetDeviceId);
          setIsPlaying(true);
        } else {
          await resumeSpotifyPlayback(targetDeviceId);
          setIsPlaying(true);
        }
      }
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : '無法切換播放狀態';
      setPlayerError(
        /no active device/i.test(rawMsg)
          ? '找不到作用中的 Spotify 播放裝置，請先確認下方裝置選單已連線。'
          : rawMsg
      );
    }
  }, [
    isAuthenticated,
    forceEmbedFallback,
    isUsingSdkDevice,
    targetDeviceId,
    sdkDeviceId,
    isPlaying,
    positionMs,
    upcomingUris,
  ]);

  const stopPlayback = useCallback(async () => {
    setIsPlaying(false);
    setPositionMs(0);
    setDurationMs(0);
    playbackAnchorRef.current = {
      hasPlayed: false,
      position: 0,
      duration: 0,
      trackId: null,
      timestamp: 0,
    };
    if (!isAuthenticated || forceEmbedFallback) return;
    try {
      if (isUsingSdkDevice && playerRef.current) {
        await playerRef.current.pause();
      } else {
        await pauseSpotifyPlayback(targetDeviceId);
      }
    } catch {
      // Ignore if Spotify is already paused or no active device
    }
  }, [isAuthenticated, forceEmbedFallback, isUsingSdkDevice, targetDeviceId]);

  const seekTo = useCallback(
    async (ms: number) => {
      const clamped = Math.max(0, Math.round(ms));
      setPositionMs(clamped);
      if (!isAuthenticated || forceEmbedFallback) return;

      try {
        if (isUsingSdkDevice && playerRef.current) {
          await playerRef.current.seek(clamped);
        } else {
          await seekSpotifyPlayback(clamped, targetDeviceId);
        }
        playbackAnchorRef.current = {
          ...playbackAnchorRef.current,
          position: clamped,
          timestamp: Date.now(),
        };
      } catch {
        try {
          await seekSpotifyPlayback(clamped, targetDeviceId);
        } catch {
          setPlayerError('目前無法拖曳進度條，請先確認歌曲已開始播放且播放裝置已連線。');
        }
      }
    },
    [isAuthenticated, forceEmbedFallback, isUsingSdkDevice, targetDeviceId]
  );

  const mode: 'embed' | 'sdk' | 'ios_connect' =
    !isAuthenticated || forceEmbedFallback
      ? 'embed'
      : isIos
        ? 'ios_connect'
        : 'sdk';

  return {
    mode,
    isIos,
    sdkReady,
    sdkDeviceId,
    devices,
    targetDeviceId,
    setSelectedDeviceId,
    refreshDevices,
    isPlaying,
    positionMs,
    durationMs,
    playerError,
    forceEmbedFallback,
    setForceEmbedFallback,
    playUri,
    playUris,
    togglePlay,
    stopPlayback,
    seekTo,
  };
}
