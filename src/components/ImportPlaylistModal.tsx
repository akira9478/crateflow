import { useState } from 'react';
import { Loader2, Plus, X } from 'lucide-react';

interface ImportPlaylistModalProps {
  open: boolean;
  onClose: () => void;
  isAuthenticated: boolean;
  onOpenSettings: () => void;
  onImport: (
    urlOrId: string,
    onProgress: (info: { fetched: number; total: number }) => void
  ) => Promise<void>;
}

export function ImportPlaylistModal({
  open,
  onClose,
  isAuthenticated,
  onOpenSettings,
  onImport,
}: ImportPlaylistModalProps) {
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState<{ fetched: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim()) return;
    setError(null);
    setLoading(true);
    setProgress(null);
    try {
      await onImport(input.trim(), (info) => setProgress(info));
      setInput('');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '匯入歌單失敗');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="import-playlist-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#13171D] shadow-xl overflow-hidden"
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <h2
            id="import-playlist-title"
            className="text-base font-semibold text-slate-900 dark:text-slate-100"
          >
            匯入 Spotify 公開或個人歌單
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="關閉匯入視窗"
            className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {!isAuthenticated ? (
          <div className="p-5 space-y-4 text-xs">
            <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
              Spotify Web API 讀取歌單曲目需要先完成 PKCE 登入。登入後即可貼上任意公開、私人或協作歌單連結並與您的曲庫解耦混搭。
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="h-8 px-3 rounded-md border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 cursor-pointer"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenSettings();
                }}
                className="h-8 px-3.5 rounded-md bg-emerald-700 dark:bg-emerald-600 text-white font-medium hover:bg-emerald-600 cursor-pointer"
              >
                前往 Spotify 登入
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="p-5 space-y-4 text-xs">
            <div className="space-y-1.5">
              <label
                htmlFor="playlist-url-input"
                className="block font-medium text-slate-700 dark:text-slate-200"
              >
                貼上 Spotify 歌單連結、URI 或 Playlist ID
              </label>
              <input
                id="playlist-url-input"
                type="text"
                autoFocus
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="https://open.spotify.com/playlist/37i9dQZF1DX..."
                className="w-full h-9 px-3 rounded-md border border-slate-200 dark:border-slate-800 bg-[#F6F7F9] dark:bg-[#0B0E11] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-500"
              />
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                已存在於曲庫的歌曲將共用既有標籤與音訊分析，不會重複呼叫外部 API。
              </p>
            </div>

            {progress && (
              <p className="font-mono-nums text-emerald-700 dark:text-emerald-400">
                讀取曲目進度：{progress.fetched} / {progress.total}
              </p>
            )}

            {error && (
              <div className="px-3 py-2 rounded-md bg-red-500/10 border border-red-500/30 text-red-600 dark:text-red-400">
                {error}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={loading}
                onClick={onClose}
                className="h-9 px-3.5 rounded-md border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 cursor-pointer"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={loading || !input.trim()}
                className="h-9 px-4 inline-flex items-center gap-1.5 rounded-md bg-emerald-700 dark:bg-emerald-600 text-white font-medium hover:bg-emerald-600 cursor-pointer disabled:opacity-50"
              >
                {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                {loading ? '匯入中...' : '開始匯入歌單'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
