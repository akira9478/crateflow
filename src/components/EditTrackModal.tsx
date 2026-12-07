import { useState } from 'react';
import { Plus, X } from 'lucide-react';
import {
  CULTURE_CATEGORIES,
  MOOD_CATEGORIES,
  type CultureCategory,
  type MoodCategory,
  type TrackMaster,
} from '../types/music';
import { TrackCover } from './TrackCover';

interface EditTrackModalProps {
  track: TrackMaster | null;
  onClose: () => void;
  onSave: (updated: TrackMaster) => void;
}

export function EditTrackModal({ track, onClose, onSave }: EditTrackModalProps) {
  const [culture, setCulture] = useState<CultureCategory>(track?.normalizedCulture ?? '未分類');
  const [mood, setMood] = useState<MoodCategory>(track?.moodCategory ?? '輕快 / 律動');
  const [customTags, setCustomTags] = useState<string[]>(track?.customTags ?? []);
  const [tagInput, setTagInput] = useState('');

  if (!track) return null;

  const handleAddTag = () => {
    const trimmed = tagInput.trim().replace(/^#/, '');
    if (!trimmed || customTags.includes(trimmed)) {
      setTagInput('');
      return;
    }
    setCustomTags([...customTags, trimmed]);
    setTagInput('');
  };

  const handleSave = () => {
    onSave({
      ...track,
      normalizedCulture: culture,
      moodCategory: mood,
      customTags,
      enrichStatus: 2,
      updatedAt: Date.now(),
    });
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="edit-track-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#13171D] shadow-xl overflow-hidden"
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <h2
            id="edit-track-title"
            className="text-base font-semibold text-slate-900 dark:text-slate-100"
          >
            微調單曲分類與標籤
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="關閉編輯視窗"
            className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs">
          {/* Track Summary */}
          <div className="flex items-center gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
            <TrackCover
              src={track.cover}
              title={track.name}
              culture={culture}
              size="lg"
            />
            <div className="min-w-0">
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                {track.name}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {track.artists.join(', ')} · {track.albumName}
              </p>
            </div>
          </div>

          {/* Audio Feature Snapshot */}
          {track.audio && (
            <div className="grid grid-cols-3 gap-2 p-2.5 rounded-md bg-[#F6F7F9] dark:bg-[#0B0E11] border border-slate-200 dark:border-slate-800 font-mono-nums text-[11px]">
              <div>
                <span className="text-slate-400 block">BPM</span>
                <span className="text-slate-800 dark:text-slate-200 font-medium">
                  {track.audio.tempo.toFixed(1)}
                </span>
              </div>
              <div>
                <span className="text-slate-400 block">Energy</span>
                <span className="text-slate-800 dark:text-slate-200 font-medium">
                  {track.audio.energy.toFixed(2)}
                </span>
              </div>
              <div>
                <span className="text-slate-400 block">Danceability</span>
                <span className="text-slate-800 dark:text-slate-200 font-medium">
                  {track.audio.danceability.toFixed(2)}
                </span>
              </div>
              <div>
                <span className="text-slate-400 block">Valence</span>
                <span className="text-slate-800 dark:text-slate-200 font-medium">
                  {track.audio.valence.toFixed(2)}
                </span>
              </div>
              <div>
                <span className="text-slate-400 block">Acoustic</span>
                <span className="text-slate-800 dark:text-slate-200 font-medium">
                  {track.audio.acousticness.toFixed(2)}
                </span>
              </div>
              <div>
                <span className="text-slate-400 block">Instrumental</span>
                <span className="text-slate-800 dark:text-slate-200 font-medium">
                  {track.audio.instrumentalness.toFixed(2)}
                </span>
              </div>
            </div>
          )}

          {/* Culture Selector */}
          <div className="space-y-1.5">
            <span className="block font-medium text-slate-700 dark:text-slate-200">文化圈</span>
            <div className="flex flex-wrap gap-1.5">
              {CULTURE_CATEGORIES.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setCulture(c)}
                  className={`px-3 py-1.5 rounded-md border font-medium transition-colors cursor-pointer ${
                    culture === c
                      ? 'bg-emerald-700 dark:bg-emerald-600 text-white border-emerald-700 dark:border-emerald-600'
                      : 'bg-[#F6F7F9] dark:bg-[#0B0E11] text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-emerald-500'
                  }`}
                >
                  {c}
                </button>
              ))}
            </div>
          </div>

          {/* Mood Selector */}
          <div className="space-y-1.5">
            <span className="block font-medium text-slate-700 dark:text-slate-200">狀態 / 能量</span>
            <div className="flex flex-wrap gap-1.5">
              {MOOD_CATEGORIES.map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setMood(m)}
                  className={`px-3 py-1.5 rounded-md border font-medium transition-colors cursor-pointer ${
                    mood === m
                      ? 'bg-emerald-700 dark:bg-emerald-600 text-white border-emerald-700 dark:border-emerald-600'
                      : 'bg-[#F6F7F9] dark:bg-[#0B0E11] text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-emerald-500'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>

          {/* Raw Genres fetched from Spotify / MusicBrainz / Last.fm */}
          <div className="space-y-1.5">
            <span className="block font-medium text-slate-700 dark:text-slate-200">
              已擷取曲風標籤（Spotify / MusicBrainz）
            </span>
            {track.rawGenres && track.rawGenres.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {track.rawGenres.map((genre) => (
                  <span
                    key={genre}
                    className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 text-[11px]"
                  >
                    {genre}
                  </span>
                ))}
              </div>
            ) : (
              <p className="text-[11px] text-slate-400">尚未取得外部曲風標籤</p>
            )}
          </div>

          {/* Custom Tags */}
          <div className="space-y-1.5">
            <span className="block font-medium text-slate-700 dark:text-slate-200">自訂標籤</span>
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                value={tagInput}
                onChange={(e) => setTagInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddTag();
                  }
                }}
                placeholder="輸入標籤後按 Enter，如：重訓、通勤..."
                className="flex-1 h-8 px-2.5 rounded-md border border-slate-200 dark:border-slate-800 bg-[#F6F7F9] dark:bg-[#0B0E11] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-500"
              />
              <button
                type="button"
                onClick={handleAddTag}
                className="h-8 px-2.5 inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:border-emerald-500 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                新增
              </button>
            </div>
            {customTags.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {customTags.map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => setCustomTags(customTags.filter((t) => t !== tag))}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-200 dark:border-slate-800 bg-[#F6F7F9] dark:bg-[#0B0E11] text-slate-700 dark:text-slate-200 hover:border-red-500/60 hover:text-red-500 cursor-pointer"
                  >
                    #{tag}
                    <X className="w-3 h-3" />
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-[#F6F7F9] dark:bg-[#0B0E11]">
          <button
            type="button"
            onClick={onClose}
            className="h-9 px-3.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 cursor-pointer"
          >
            取消
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="h-9 px-4 text-xs font-medium rounded-md bg-emerald-700 dark:bg-emerald-600 text-white hover:bg-emerald-600 cursor-pointer"
          >
            儲存至本地資料庫
          </button>
        </div>
      </div>
    </div>
  );
}
