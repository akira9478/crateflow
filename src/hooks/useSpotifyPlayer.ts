import { useCallback, useEffect, useRef, useState } from 'react';
import {
  getCurrentPlaybackState,
  getSpotifyDevices,
  pauseSpotifyPlayback,
  playTrackUriOnSpotify,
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
  activeTrackUri: string | null;
  activeTrackId: string | null;
  onTrackEnded: () => void;
}

export function useSpotifyPlayer({
  isAuthenticated,
  activeTrackUri,
  activeTrackId,
  onTrackEnded,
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

  const prevStateRef = useRef<{
    paused: boolean;
    position: number;
    duration: number;
    trackId: string | null;
    timestamp: number;
  }>({ paused: true, position: 0, duration: 0, trackId: null, timestamp: 0 });

  const lastEndedGuardRef = useRef<string>('');
  const activeTrackIdRef = useRef(activeTrackId);
  activeTrackIdRef.current = activeTrackId;

  const refreshDevices = useCallback(async () => {
    if (!isAuthenticated) return;
    try {
      const list = await getSpotifyDevices();
      setDevices(list);
      if (!selectedDeviceId && list.length > 0 && (isIos || !sdkReady)) {
        const activeDev = list.find((d) => d.is_active) || list[0];
        setSelectedDeviceId(activeDev.id);
      }
    } catch {
      // ignore transient device lookup error
    }
  }, [isAuthenticated, isIos, sdkReady, selectedDeviceId]);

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
        const currentTrackId = currentTrack?.linked_from?.id ?? currentTrack?.id ?? null;
        const rawCurrentId = currentTrack?.id ?? null;
        const prev = prevStateRef.current;

        setIsPlaying(!state.paused);
        setPositionMs(state.position ?? 0);
        setDurationMs(state.duration ?? 0);

        // Reliable end-of-track detection:
        // Spotify SDK does not emit periodic position updates during playback, so prev.position
        // can still be 0 from track start. Estimate elapsed playback time using prev.timestamp.
        const wasPlaying = !prev.paused;
        const elapsedSinceLastEvent = prev.timestamp > 0 ? Math.max(0, now - prev.timestamp) : 0;
        const estimatedPos = prev.position + elapsedSinceLastEvent;
        const effectiveDuration = prev.duration || state.duration || 0;
        const reachedNearEnd =
          effectiveDuration > 0 && estimatedPos >= Math.max(1500, effectiveDuration - 6000);
        const stoppedAtStart = state.paused && state.position === 0 && !state.loading;
        const movedToPrevious = Boolean(
          prev.trackId &&
            state.track_window?.previous_tracks?.some((t) => t.id === prev.trackId)
        );
        const matchesActiveTrack = Boolean(
          activeTrackIdRef.current &&
            (currentTrackId === activeTrackIdRef.current ||
              rawCurrentId === activeTrackIdRef.current ||
              prev.trackId === activeTrackIdRef.current)
        );

        if (wasPlaying && stoppedAtStart && (reachedNearEnd || movedToPrevious) && matchesActiveTrack) {
          const guardKey = `${activeTrackIdRef.current}:${Math.floor(now / 3000)}`;
          if (lastEndedGuardRef.current !== guardKey) {
            lastEndedGuardRef.current = guardKey;
            onTrackEndedRef.current();
          }
        }

        prevStateRef.current = {
          paused: state.paused,
          position: state.position ?? 0,
          duration: state.duration ?? 0,
          trackId: currentTrackId,
          timestamp: now,
        };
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

  // Smooth local progress ticker while playing
  useEffect(() => {
    if (!isPlaying || durationMs <= 0) return;
    const timer = window.setInterval(() => {
      setPositionMs((prev) => Math.min(durationMs, prev + 500));
    }, 500);
    return () => window.clearInterval(timer);
  }, [isPlaying, durationMs]);

  // Spotify Connect polling fallback: runs whenever playing via iOS or an external Spotify device
  // (or before the browser SDK has finished connecting), keeping progress & auto-advance working.
  useEffect(() => {
    if (!isAuthenticated || forceEmbedFallback || isUsingSdkDevice) return;
    if (!isPlaying) return;

    let lastWasPlaying = true;
    let lastProgress = 0;
    let lastDuration = 0;

    const interval = window.setInterval(async () => {
      const state = await getCurrentPlaybackState();
      if (!state) return;
      const curId = state.item?.id ?? null;
      const dur = state.item?.duration_ms ?? 0;
      const prog = state.progress_ms ?? 0;
      setPositionMs(prog);
      setDurationMs(dur);
      setIsPlaying(state.is_playing);

      const nearEndBeforeStop =
        lastWasPlaying && lastDuration > 0 && lastProgress >= Math.max(1500, lastDuration - 6000);
      const endedOnExternalDevice =
        activeTrackIdRef.current &&
        curId === activeTrackIdRef.current &&
        !state.is_playing &&
        prog === 0 &&
        dur > 0 &&
        (nearEndBeforeStop || lastProgress > 0);

      if (endedOnExternalDevice) {
        const guardKey = `connect:${curId}:${Math.floor(Date.now() / 4000)}`;
        if (lastEndedGuardRef.current !== guardKey) {
          lastEndedGuardRef.current = guardKey;
          onTrackEndedRef.current();
        }
      }

      lastWasPlaying = state.is_playing;
      lastProgress = prog;
      lastDuration = dur;
    }, 2500);

    return () => window.clearInterval(interval);
  }, [isAuthenticated, forceEmbedFallback, isUsingSdkDevice, isPlaying]);

  const playUri = useCallback(
    async (uri: string) => {
      if (!isAuthenticated || forceEmbedFallback) return false;
      try {
        setPlayerError(null);
        if (playerRef.current?.activateElement) {
          playerRef.current.activateElement().catch(() => {});
        }
        await playTrackUriOnSpotify(uri, targetDeviceId);
        setPositionMs(0);
        setIsPlaying(true);
        return true;
      } catch (err) {
        const rawMsg = err instanceof Error ? err.message : '播放失敗';
        const friendlyMsg = /no active device/i.test(rawMsg)
          ? '找不到作用中的 Spotify 播放裝置，請等待本瀏覽器播放器連線完成，或開啟任一裝置的 Spotify App 後按重新整理。'
          : rawMsg;
        setPlayerError(friendlyMsg);
        return false;
      }
    },
    [isAuthenticated, forceEmbedFallback, targetDeviceId]
  );

  const togglePlay = useCallback(async () => {
    if (!isAuthenticated || forceEmbedFallback) return;
    try {
      setPlayerError(null);
      if (playerRef.current?.activateElement) {
        playerRef.current.activateElement().catch(() => {});
      }
      if (isUsingSdkDevice && playerRef.current) {
        if (!isPlaying && positionMs === 0 && activeTrackUri) {
          await playTrackUriOnSpotify(activeTrackUri, sdkDeviceId);
          setIsPlaying(true);
        } else {
          await playerRef.current.togglePlay();
        }
      } else {
        if (isPlaying) {
          await pauseSpotifyPlayback(targetDeviceId);
          setIsPlaying(false);
        } else if (activeTrackUri && positionMs === 0) {
          await playTrackUriOnSpotify(activeTrackUri, targetDeviceId);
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
    activeTrackUri,
  ]);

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
        prevStateRef.current = {
          ...prevStateRef.current,
          position: clamped,
          timestamp: Date.now(),
        };
      } catch {
        // Fallback to Web API seek if SDK seek rejects (e.g., player not yet transferred)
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
    togglePlay,
    seekTo,
  };
}
