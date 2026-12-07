import { useState } from 'react';
import {
  GripVertical,
  ListEnd,
  ListMusic,
  Pause,
  Play,
  RefreshCw,
  Shuffle,
  SkipBack,
  SkipForward,
  Smartphone,
  Trash2,
  X,
} from 'lucide-react';
import type { CustomQueue, SpotifyDevice, TrackMaster } from '../types/music';
import { TrackCover } from './TrackCover';

interface QueuePlayerPanelProps {
  queue: CustomQueue;
  trackMap: Map<string, TrackMaster>;
  isDark: boolean;
  isAuthenticated: boolean;
  playerMode: 'embed' | 'sdk' | 'ios_connect';
  sdkReady: boolean;
  sdkDeviceId: string | null;
  isPlaying: boolean;
  positionMs: number;
  durationMs: number;
  playerError: string | null;
  devices: SpotifyDevice[];
  targetDeviceId: string | null;
  forceEmbedFallback: boolean;
  onToggleEmbedFallback: () => void;
  onSelectDevice: (deviceId: string) => void;
  onRefreshDevices: () => void;
  onTogglePlay: () => void;
  onSeek: (ms: number) => void;
  onJumpToIndex: (index: number) => void;
  onPrev: () => void;
  onNext: () => void;
  onReorder: (fromIndex: number, toIndex: number) => void;
  onMoveToNext: (index: number) => void;
  onRemoveAt: (index: number) => void;
  onShuffle: () => void;
  onClear: () => void;
  onExportPlaylist: () => void;
}

function formatMs(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  return `${min}:${sec.toString().padStart(2, '0')}`;
}

export function QueuePlayerPanel({
  queue,
  trackMap,
  isDark,
  isAuthenticated,
  playerMode,
  sdkReady,
  sdkDeviceId,
  isPlaying,
  positionMs,
  durationMs,
  playerError,
  devices,
  targetDeviceId,
  forceEmbedFallback,
  onToggleEmbedFallback,
  onSelectDevice,
  onRefreshDevices,
  onTogglePlay,
  onSeek,
  onJumpToIndex,
  onPrev,
  onNext,
  onReorder,
  onMoveToNext,
  onRemoveAt,
  onShuffle,
  onClear,
  onExportPlaylist,
}: QueuePlayerPanelProps) {
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const [seekingMs, setSeekingMs] = useState<number | null>(null);

  const activeTrackId = queue.trackIds[queue.currentIndex] ?? null;
  const activeTrack = activeTrackId ? trackMap.get(activeTrackId) ?? null : null;
  const effectiveDurationMs = Math.max(1, durationMs || activeTrack?.durationMs || 1);
  const displayedPositionMs =
    seekingMs !== null ? seekingMs : Math.min(positionMs, effectiveDurationMs);

  const commitSeek = (ms: number) => {
    if (seekingMs === null) return;
    setSeekingMs(null);
    onSeek(ms);
  };

  const handleDragStart = (e: React.DragEvent, index: number) => {
    setDragIndex(index);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', String(index));
  };

  const handleDragOver = (e: React.DragEvent, index: number) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (dragOverIndex !== index) {
      setDragOverIndex(index);
    }
  };

  const handleDrop = (e: React.DragEvent, targetIndex: number) => {
    e.preventDefault();
    const sourceIdx = dragIndex ?? Number(e.dataTransfer.getData('text/plain'));
    if (Number.isInteger(sourceIdx) && sourceIdx >= 0 && sourceIdx !== targetIndex) {
      onReorder(sourceIdx, targetIndex);
    }
    setDragIndex(null);
    setDragOverIndex(null);
  };

  const handleDragEnd = () => {
    setDragIndex(null);
    setDragOverIndex(null);
  };

  const hasPrev = queue.currentIndex > 0;
  const hasNext = queue.currentIndex < queue.trackIds.length - 1;

  return (
    <aside className="flex flex-col h-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#13171D] overflow-hidden">
      {/* Player Section */}
      <div className="p-4 border-b border-slate-200 dark:border-slate-800 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            {playerMode === 'embed'
              ? 'Spotify 試聽播放器'
              : playerMode === 'ios_connect'
                ? 'Spotify App 連播（本機 / 跨裝置）'
                : 'Web Playback SDK 連播'}
          </h2>

          {isAuthenticated && (
            <button
              type="button"
              onClick={onToggleEmbedFallback}
              className="text-[11px] font-medium text-slate-500 dark:text-slate-400 hover:text-emerald-600 dark:hover:text-emerald-400 whitespace-nowrap cursor-pointer"
            >
              {forceEmbedFallback ? '切回 SDK 連播' : '改用 Embed 試聽'}
            </button>
          )}
        </div>

        {playerError && (
          <div className="px-3 py-2 rounded-md bg-amber-500/10 border border-amber-500/30 text-xs text-amber-700 dark:text-amber-300">
            {playerError}
          </div>
        )}

        {/* Dual-Mode Player Body */}
        {!activeTrack ? (
          <div className="py-8 px-4 rounded-md bg-[#F6F7F9] dark:bg-[#0B0E11] border border-dashed border-slate-200 dark:border-slate-800 text-center">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              佇列目前為空，請從左側點擊曲目或加入篩選結果開始播放。
            </p>
          </div>
        ) : playerMode === 'embed' ? (
          /* Mode 1: Unauthenticated / Demo Spotify Embed <iframe> */
          <div className="space-y-2.5">
            <iframe
              key={`${activeTrack.id}-${isDark ? 'dark' : 'light'}`}
              title={`Spotify Embed - ${activeTrack.name}`}
              src={`https://open.spotify.com/embed/track/${activeTrack.id}?utm_source=generator&theme=${isDark ? '0' : '1'}`}
              width="100%"
              height="152"
              allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
              loading="lazy"
              className="rounded-lg border-0 bg-transparent"
            />
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-mono-nums text-slate-500 dark:text-slate-400">
                第 {queue.currentIndex + 1} / {queue.trackIds.length} 首
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={!hasPrev}
                  onClick={onPrev}
                  className="h-7 px-2.5 inline-flex items-center gap-1 rounded border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:border-emerald-500 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <SkipBack className="w-3.5 h-3.5" />
                  上一首
                </button>
                <button
                  type="button"
                  disabled={!hasNext}
                  onClick={onNext}
                  className="h-7 px-2.5 inline-flex items-center gap-1 rounded border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:border-emerald-500 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  下一首
                  <SkipForward className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        ) : (
          /* Mode 2: Authenticated Premium Web Playback SDK / iOS Connect Remote */
          <div className="rounded-lg bg-[#F6F7F9] dark:bg-[#0B0E11] border border-slate-200 dark:border-slate-800 p-3.5 space-y-3">
            <div className="flex items-center gap-3">
              <TrackCover
                src={activeTrack.cover}
                title={activeTrack.name}
                culture={activeTrack.normalizedCulture}
                size="lg"
              />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {activeTrack.name}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                  {activeTrack.artists.join(', ')}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  {activeTrack.normalizedCulture} · {activeTrack.moodCategory}
                  {activeTrack.audio ? ` · ${Math.round(activeTrack.audio.tempo)} BPM` : ''}
                </p>
              </div>
            </div>

            {/* Seekable Progress Bar (buffered drag to avoid ticker/event jitter) */}
            <div className="space-y-1">
              <input
                type="range"
                aria-label="播放進度"
                min={0}
                max={effectiveDurationMs}
                value={displayedPositionMs}
                onChange={(e) => setSeekingMs(Number(e.target.value))}
                onPointerUp={(e) => commitSeek(Number(e.currentTarget.value))}
                onKeyUp={(e) => commitSeek(Number(e.currentTarget.value))}
                className="w-full accent-emerald-600 h-1.5 cursor-pointer"
              />
              <div className="flex items-center justify-between text-[11px] font-mono-nums text-slate-500 dark:text-slate-400">
                <span>{formatMs(displayedPositionMs)}</span>
                <span>{formatMs(durationMs || activeTrack.durationMs || 0)}</span>
              </div>
            </div>

            {/* Transport Controls */}
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-mono-nums text-slate-500 dark:text-slate-400">
                {queue.currentIndex + 1} / {queue.trackIds.length}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={!hasPrev}
                  onClick={onPrev}
                  aria-label="上一首"
                  className="p-2 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-40"
                >
                  <SkipBack className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={onTogglePlay}
                  aria-label={isPlaying ? '暫停' : '播放'}
                  className="w-9 h-9 rounded-full bg-emerald-700 dark:bg-emerald-500 text-white dark:text-slate-950 flex items-center justify-center hover:opacity-90 transition-opacity cursor-pointer"
                >
                  {isPlaying ? (
                    <Pause className="w-4 h-4 fill-current" />
                  ) : (
                    <Play className="w-4 h-4 fill-current ml-0.5" />
                  )}
                </button>
                <button
                  type="button"
                  disabled={!hasNext}
                  onClick={onNext}
                  aria-label="下一首"
                  className="p-2 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-40"
                >
                  <SkipForward className="w-4 h-4" />
                </button>
              </div>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                {playerMode === 'sdk'
                  ? sdkReady
                    ? '自動連播就緒'
                    : '連線 SDK 中...'
                  : 'App 遙控'}
              </span>
            </div>

            {/* Device Selector (Essential for iOS Connect & multi-device control) */}
            <div className="flex items-center gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <Smartphone className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <select
                aria-label="選擇播放裝置"
                value={targetDeviceId || ''}
                onChange={(e) => onSelectDevice(e.target.value)}
                className="flex-1 h-7 px-2 text-xs rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#13171D] text-slate-700 dark:text-slate-200 truncate"
              >
                {playerMode === 'sdk' && sdkReady && sdkDeviceId && (
                  <option value={sdkDeviceId}>CrateFlow Web Player (本瀏覽器)</option>
                )}
                {devices
                  .filter((d) => d.id !== sdkDeviceId)
                  .map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name} ({d.type})
                    </option>
                  ))}
                {!sdkReady && devices.length === 0 && (
                  <option value="">
                    {playerMode === 'ios_connect'
                      ? '先開啟本機 Spotify App 再點重新整理'
                      : '正在連線播放器，或開啟 Spotify App 後點重新整理'}
                  </option>
                )}
              </select>
              {playerMode === 'ios_connect' && (
                <a
                  href="spotify://"
                  title="開啟這台 iPad / iPhone 上的 Spotify App 以喚醒本機播放裝置"
                  className="h-7 px-2 inline-flex items-center text-[11px] font-medium rounded border border-emerald-600/50 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/10 whitespace-nowrap shrink-0"
                >
                  開 Spotify
                </a>
              )}
              <button
                type="button"
                onClick={onRefreshDevices}
                title="重新掃描 Spotify 裝置"
                aria-label="重新掃描裝置"
                className="p-1.5 rounded border border-slate-200 dark:border-slate-800 text-slate-500 hover:text-emerald-600 dark:hover:text-emerald-400 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Queue Controls Header */}
      <div className="flex items-center justify-between gap-2 px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-[#F6F7F9]/60 dark:bg-[#0B0E11]/40">
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
            自訂播放佇列
          </span>
          <span className="text-xs font-mono-nums text-slate-500 dark:text-slate-400">
            ({queue.trackIds.length})
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={queue.trackIds.length === 0}
            onClick={onExportPlaylist}
            title="將目前自訂佇列存成 Spotify 歌單（支援 Android Auto 直接播放）"
            className="h-7 px-2 inline-flex items-center gap-1 text-xs font-medium rounded border border-emerald-600/50 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/10 whitespace-nowrap cursor-pointer disabled:opacity-40"
          >
            <ListMusic className="w-3 h-3" />
            存成歌單
          </button>
          <button
            type="button"
            disabled={queue.trackIds.length < 2}
            onClick={onShuffle}
            className="h-7 px-2 inline-flex items-center gap-1 text-xs font-medium rounded border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-emerald-500 hover:text-emerald-700 dark:hover:text-emerald-400 whitespace-nowrap cursor-pointer disabled:opacity-40"
          >
            <Shuffle className="w-3 h-3" />
            洗牌
          </button>
          <button
            type="button"
            disabled={queue.trackIds.length === 0}
            onClick={onClear}
            className="h-7 px-2 inline-flex items-center gap-1 text-xs font-medium rounded border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-red-500/70 hover:text-red-600 dark:hover:text-red-400 whitespace-nowrap cursor-pointer disabled:opacity-40"
          >
            <Trash2 className="w-3 h-3" />
            清空
          </button>
        </div>
      </div>

      {/* Draggable Queue List */}
      <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/70 min-h-[260px]">
        {queue.trackIds.length === 0 ? (
          <div className="py-12 px-4 text-center text-xs text-slate-500 dark:text-slate-400">
            尚無排程曲目。拖曳排序與插播功能將於加入曲目後啟用。
          </div>
        ) : (
          queue.trackIds.map((id, index) => {
            const track = trackMap.get(id);
            if (!track) return null;
            const isCurrent = index === queue.currentIndex;
            const isDragTarget = dragOverIndex === index && dragIndex !== index;

            return (
              <div
                key={`${id}-${index}`}
                draggable
                onDragStart={(e) => handleDragStart(e, index)}
                onDragOver={(e) => handleDragOver(e, index)}
                onDrop={(e) => handleDrop(e, index)}
                onDragEnd={handleDragEnd}
                className={`group flex items-center gap-2 px-3 py-2 transition-colors select-none ${
                  isCurrent
                    ? 'bg-emerald-500/10 dark:bg-emerald-500/15'
                    : 'hover:bg-slate-50 dark:hover:bg-[#1A2029]'
                } ${isDragTarget ? 'border-t-2 border-t-emerald-500' : ''} ${
                  dragIndex === index ? 'opacity-45' : ''
                }`}
              >
                <span
                  title="拖曳排序"
                  className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 cursor-grab active:cursor-grabbing shrink-0"
                >
                  <GripVertical className="w-3.5 h-3.5" />
                </span>

                <button
                  type="button"
                  onClick={() => onJumpToIndex(index)}
                  className="w-5 text-[11px] font-mono-nums text-right shrink-0 cursor-pointer text-slate-400"
                >
                  {isCurrent ? (
                    <Play className="w-3 h-3 text-emerald-600 dark:text-emerald-400 fill-current ml-auto" />
                  ) : (
                    index + 1
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => onJumpToIndex(index)}
                  className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
                >
                  <TrackCover
                    src={track.cover}
                    title={track.name}
                    culture={track.normalizedCulture}
                    size="sm"
                  />
                  <div className="min-w-0 flex-1">
                    <p
                      className={`text-xs font-medium truncate ${
                        isCurrent
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-slate-900 dark:text-slate-100'
                      }`}
                    >
                      {track.name}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {track.artists.join(', ')}
                      {track.audio ? ` · ${Math.round(track.audio.tempo)} BPM` : ''}
                    </p>
                  </div>
                </button>

                {/* Queue Row Actions: Move to Next / Remove */}
                <div className="flex items-center gap-0.5 shrink-0 opacity-80 group-hover:opacity-100">
                  {!isCurrent && index !== queue.currentIndex + 1 && (
                    <button
                      type="button"
                      onClick={() => onMoveToNext(index)}
                      title="移至下一首插播"
                      aria-label={`將 ${track.name} 移至下一首`}
                      className="p-1 rounded text-slate-400 hover:text-emerald-600 dark:hover:text-emerald-400 cursor-pointer"
                    >
                      <ListEnd className="w-3.5 h-3.5" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onRemoveAt(index)}
                    title="從佇列移除"
                    aria-label={`從佇列移除 ${track.name}`}
                    className="p-1 rounded text-slate-400 hover:text-red-500 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
}
