import { useCallback, useEffect, useRef, useState } from 'react';
import {
  getCurrentPlaybackState,
  getSpotifyDevices,
  pauseSpotifyPlayback,
  playTrackUriOnSpotify,
  resumeSpotifyPlayback,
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
    };
    previous_tracks?: { id: string }[];
  };
}

interface SpotifyPlayerInstance {
  connect: () => Promise<boolean>;
  disconnect: () => void;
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
  }>({ paused: true, position: 0, duration: 0, trackId: null });

  const lastEndedGuardRef = useRef<string>('');
  const activeTrackIdRef = useRef(activeTrackId);
  activeTrackIdRef.current = activeTrackId;

  const refreshDevices = useCallback(async () => {
    if (!isAuthenticated) return;
    try {
      const list = await getSpotifyDevices();
      setDevices(list);
      if (isIos && !selectedDeviceId && list.length > 0) {
        const activeDev = list.find((d) => d.is_active) || list[0];
        setSelectedDeviceId(activeDev.id);
      }
    } catch {
      // ignore transient device lookup error
    }
  }, [isAuthenticated, isIos, selectedDeviceId]);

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
        const currentTrackId = state.track_window?.current_track?.id ?? null;
        const prev = prevStateRef.current;

        setIsPlaying(!state.paused);
        setPositionMs(state.position ?? 0);
        setDurationMs(state.duration ?? 0);

        // Accurate end-of-track detection:
        // Previous frame was playing near the end, and now paused at position 0 for same track.
        const wasPlaying = !prev.paused && prev.position > 0;
        const nearEnd = prev.duration > 0 && prev.duration - prev.position < 5000;
        const stoppedAtStart = state.paused && state.position === 0 && !state.loading;
        const sameTrackEnded =
          currentTrackId &&
          prev.trackId === currentTrackId &&
          currentTrackId === activeTrackIdRef.current;

        if (wasPlaying && stoppedAtStart && (nearEnd || sameTrackEnded)) {
          const guardKey = `${currentTrackId}:${Math.floor(Date.now() / 3000)}`;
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

  // Smooth local progress ticker while SDK is playing
  useEffect(() => {
    if (!isPlaying || durationMs <= 0) return;
    const timer = window.setInterval(() => {
      setPositionMs((prev) => Math.min(durationMs, prev + 500));
    }, 500);
    return () => window.clearInterval(timer);
  }, [isPlaying, durationMs]);

  // iOS Connect polling fallback for auto-advancing queue on external Spotify App
  useEffect(() => {
    if (!isAuthenticated || !isIos || !isPlaying || forceEmbedFallback) return;
    const interval = window.setInterval(async () => {
      const state = await getCurrentPlaybackState();
      if (!state) return;
      const curId = state.item?.id ?? null;
      const dur = state.item?.duration_ms ?? 0;
      const prog = state.progress_ms ?? 0;
      setPositionMs(prog);
      setDurationMs(dur);
      setIsPlaying(state.is_playing);

      if (
        activeTrackIdRef.current &&
        curId === activeTrackIdRef.current &&
        !state.is_playing &&
        prog === 0 &&
        dur > 0
      ) {
        const guardKey = `ios:${curId}:${Math.floor(Date.now() / 4000)}`;
        if (lastEndedGuardRef.current !== guardKey) {
          lastEndedGuardRef.current = guardKey;
          onTrackEndedRef.current();
        }
      }
    }, 3000);
    return () => window.clearInterval(interval);
  }, [isAuthenticated, isIos, isPlaying, forceEmbedFallback]);

  const targetDeviceId = selectedDeviceId || sdkDeviceId;

  const playUri = useCallback(
    async (uri: string) => {
      if (!isAuthenticated || forceEmbedFallback) return false;
      try {
        setPlayerError(null);
        await playTrackUriOnSpotify(uri, targetDeviceId);
        setIsPlaying(true);
        return true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : '播放失敗';
        setPlayerError(msg);
        return false;
      }
    },
    [isAuthenticated, forceEmbedFallback, targetDeviceId]
  );

  const togglePlay = useCallback(async () => {
    if (!isAuthenticated || forceEmbedFallback) return;
    try {
      if (!isIos && playerRef.current && targetDeviceId === sdkDeviceId) {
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
      setPlayerError(err instanceof Error ? err.message : '無法切換播放狀態');
    }
  }, [
    isAuthenticated,
    forceEmbedFallback,
    isIos,
    targetDeviceId,
    sdkDeviceId,
    isPlaying,
    positionMs,
    activeTrackUri,
  ]);

  const seekTo = useCallback(
    async (ms: number) => {
      setPositionMs(ms);
      if (playerRef.current && targetDeviceId === sdkDeviceId) {
        try {
          await playerRef.current.seek(ms);
        } catch {
          // ignore seek errors
        }
      }
    },
    [targetDeviceId, sdkDeviceId]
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
