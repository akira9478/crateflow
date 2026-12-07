import { useState } from 'react';
import { Check, ChevronDown, ChevronUp, Copy, ExternalLink, HelpCircle, LogOut, X } from 'lucide-react';
import {
  getLastFmApiKey,
  getRedirectUri,
  getSpotifyClientId,
  getTagEnrichProvider,
  setLastFmApiKey,
  setSpotifyClientId,
  setTagEnrichProvider,
  SPOTIFY_SCOPES,
} from '../services/spotifyAuth';
import type { SpotifyUserProfile, TagEnrichProvider } from '../types/music';

interface SpotifySettingsModalProps {
  open: boolean;
  onClose: () => void;
  isAuthenticated: boolean;
  userProfile: SpotifyUserProfile | null;
  onStartLogin: (clientId: string, preferRedirect: boolean) => Promise<void>;
  onLogout: () => void;
  onSavedKeys: () => void;
}

export function SpotifySettingsModal({
  open,
  onClose,
  isAuthenticated,
  userProfile,
  onStartLogin,
  onLogout,
  onSavedKeys,
}: SpotifySettingsModalProps) {
  const [clientId, setClientId] = useState(() => getSpotifyClientId());
  const [tagProvider, setTagProvider] = useState<TagEnrichProvider>(() => getTagEnrichProvider());
  const [lastFmKey, setLastFmKey] = useState(() => getLastFmApiKey());
  const [copied, setCopied] = useState(false);
  const [showGuide, setShowGuide] = useState(() => !isAuthenticated && !getSpotifyClientId());
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (!open) return null;

  const redirectUri = getRedirectUri();

  const handleCopyUri = async () => {
    try {
      await navigator.clipboard.writeText(redirectUri);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleSaveOnly = () => {
    setSpotifyClientId(clientId);
    setTagEnrichProvider(tagProvider);
    setLastFmApiKey(lastFmKey);
    onSavedKeys();
    onClose();
  };

  const handleConnect = async (preferRedirect: boolean) => {
    setError(null);
    if (!clientId.trim()) {
      setError('請先填入 Spotify Developer App 的 Client ID');
      return;
    }
    setSpotifyClientId(clientId);
    setTagEnrichProvider(tagProvider);
    setLastFmApiKey(lastFmKey);
    setSubmitting(true);
    try {
      await onStartLogin(clientId.trim(), preferRedirect);
    } catch (err) {
      setError(err instanceof Error ? err.message : '啟動 Spotify 授權失敗');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="spotify-settings-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#13171D] shadow-xl overflow-hidden"
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <h2
            id="spotify-settings-title"
            className="text-base font-semibold text-slate-900 dark:text-slate-100"
          >
            Spotify OAuth 2.0 PKCE 與 API 設定
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="關閉設定視窗"
            className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs max-h-[75vh] overflow-y-auto">
          {/* Collapsible First-Time User Guide */}
          <div className="rounded-md border border-slate-200 dark:border-slate-800 bg-[#F6F7F9] dark:bg-[#0B0E11] overflow-hidden">
            <button
              type="button"
              onClick={() => setShowGuide((v) => !v)}
              className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left text-xs font-medium text-slate-800 dark:text-slate-100 hover:text-emerald-700 dark:hover:text-emerald-400 transition-colors cursor-pointer"
            >
              <span className="inline-flex items-center gap-1.5">
                <HelpCircle className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                第一次使用？點我看 4 步驟取得免費 Spotify Client ID
              </span>
              {showGuide ? (
                <ChevronUp className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              )}
            </button>

            {showGuide && (
              <div className="px-3.5 pb-3 pt-1 border-t border-slate-200/80 dark:border-slate-800/80 space-y-2 text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
                <ol className="list-decimal list-inside space-y-1.5">
                  <li>
                    先點下方第 1 欄的「<strong className="text-slate-800 dark:text-slate-100">複製</strong>」取得你的 Redirect URI（結尾 <code className="px-1 rounded bg-slate-200/70 dark:bg-slate-800">/</code> 不可省略）。
                  </li>
                  <li>
                    前往{' '}
                    <a
                      href="https://developer.spotify.com/dashboard"
                      target="_blank"
                      rel="noreferrer"
                      className="text-emerald-700 dark:text-emerald-400 underline"
                    >
                      Spotify Developer Dashboard
                    </a>{' '}
                    登入後按 <strong className="text-slate-800 dark:text-slate-100">Create app</strong>，名稱隨填、貼上 Redirect URI 按 <strong className="text-slate-800 dark:text-slate-100">Add</strong>，勾選 <strong className="text-slate-800 dark:text-slate-100">Web API</strong> 與 <strong className="text-slate-800 dark:text-slate-100">Web Playback SDK</strong>，最後捲到最底下按 <strong className="text-slate-800 dark:text-slate-100">Save</strong>。
                  </li>
                  <li>
                    進入該 App 的 <strong className="text-slate-800 dark:text-slate-100">Settings</strong>，複製 <strong className="text-slate-800 dark:text-slate-100">Client ID</strong>（不需 Client Secret），貼回下方第 2 欄。
                  </li>
                  <li>
                    點右下角「<strong className="text-slate-800 dark:text-slate-100">彈窗登入 Spotify</strong>」（若彈窗被擋改點「整頁導向登入」）並同意授權即可。
                  </li>
                </ol>
                <div className="pt-1.5 border-t border-slate-200/70 dark:border-slate-800/70 text-[11px] text-slate-500 dark:text-slate-400 space-y-0.5">
                  <p>• 免費版帳號可同步曲庫、篩選與試聽；Spotify Premium 支援完整連播與卡拉 OK 即時歌詞。</p>
                  <p>• 若出現 <code className="px-1 rounded bg-slate-200/70 dark:bg-slate-800">Not matching configuration</code>，請確認 Dashboard 的 Redirect URI 與下方完全一致且已按最底部的 Save。</p>
                  <p>• iPhone / iPad 請先打開手機 Spotify App，再點右側播放器的裝置重新整理即可遙控連播。</p>
                </div>
              </div>
            )}
          </div>

          {/* Current Auth Status */}
          {isAuthenticated && (
            <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-md bg-emerald-500/10 border border-emerald-500/30">
              <div>
                <p className="font-semibold text-emerald-700 dark:text-emerald-400">
                  已透過 PKCE 連線 Spotify
                </p>
                <p className="text-slate-600 dark:text-slate-300 mt-0.5">
                  {userProfile
                    ? `${userProfile.display_name} (${userProfile.product || 'account'})`
                    : 'Token 已儲存於本機 localStorage，呼叫 API 前將自動檢查並換發。'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  onLogout();
                  onClose();
                }}
                className="px-2.5 py-1.5 inline-flex items-center gap-1 rounded border border-red-500/40 text-red-600 dark:text-red-400 hover:bg-red-500/10 whitespace-nowrap cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                登出
              </button>
            </div>
          )}

          {/* Redirect URI Copy Box */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="font-medium text-slate-700 dark:text-slate-200">
                1. 將以下 Redirect URI 加入 Spotify Developer Dashboard
              </label>
              <a
                href="https://developer.spotify.com/dashboard"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 hover:underline"
              >
                開啟 Dashboard
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                readOnly
                value={redirectUri}
                className="flex-1 h-8 px-2.5 font-mono-nums text-[11px] rounded border border-slate-200 dark:border-slate-800 bg-[#F6F7F9] dark:bg-[#0B0E11] text-slate-700 dark:text-slate-300"
              />
              <button
                type="button"
                onClick={handleCopyUri}
                className="h-8 px-2.5 inline-flex items-center gap-1 rounded border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:border-emerald-500 whitespace-nowrap cursor-pointer"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? '已複製' : '複製'}
              </button>
            </div>
          </div>

          {/* Client ID */}
          <div className="space-y-1.5">
            <label
              htmlFor="spotify-client-id"
              className="block font-medium text-slate-700 dark:text-slate-200"
            >
              2. Spotify Client ID（純前端 PKCE，無需 Client Secret）
            </label>
            <input
              id="spotify-client-id"
              type="text"
              value={clientId}
              onChange={(e) => setClientId(e.target.value)}
              placeholder="例如：8f3e9b1a2c4d5e6f7a8b9c0d1e2f3a4b"
              className="w-full h-9 px-3 font-mono-nums text-xs rounded-md border border-slate-200 dark:border-slate-800 bg-[#F6F7F9] dark:bg-[#0B0E11] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-500"
            />
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              請求權限：{SPOTIFY_SCOPES}
            </p>
          </div>

          {/* Stage 3 Tag Enrichment Provider (MusicBrainz free / Last.fm / Off) */}
          <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
            <span className="block font-medium text-slate-700 dark:text-slate-200">
              3. 第三層曲風標籤來源（背景分析補強）
            </span>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: 'musicbrainz', label: 'MusicBrainz (免費)' },
                  { id: 'lastfm', label: 'Last.fm (需 Key)' },
                  { id: 'none', label: '關閉' },
                ] as { id: TagEnrichProvider; label: string }[]
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setTagProvider(opt.id)}
                  className={`h-8 px-2 text-[11px] font-medium rounded-md border transition-colors cursor-pointer ${
                    tagProvider === opt.id
                      ? 'bg-emerald-700 dark:bg-emerald-600 text-white border-emerald-700 dark:border-emerald-600'
                      : 'bg-[#F6F7F9] dark:bg-[#0B0E11] text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-emerald-500'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {tagProvider === 'musicbrainz' && (
              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                使用開源免費的 MusicBrainz API，無需申請 API Key；背景分析將依規範以每秒 1 次請求補齊無曲風歌曲並自動寫入斷點。
              </p>
            )}

            {tagProvider === 'lastfm' && (
              <input
                id="lastfm-api-key"
                type="text"
                value={lastFmKey}
                onChange={(e) => setLastFmKey(e.target.value)}
                placeholder="貼上 Last.fm API Key（未填時將僅執行 Spotify 與 ReccoBeats）"
                className="w-full h-9 px-3 font-mono-nums text-xs rounded-md border border-slate-200 dark:border-slate-800 bg-[#F6F7F9] dark:bg-[#0B0E11] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-500"
              />
            )}

            {tagProvider === 'none' && (
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                關閉第三層查詢，背景分析僅執行 Spotify 歌手曲風與 ReccoBeats 音訊特徵（速度最快）。
              </p>
            )}
          </div>

          {error && (
            <div className="px-3 py-2 rounded-md bg-red-500/10 border border-red-500/30 text-red-600 dark:text-red-400">
              {error}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-[#F6F7F9] dark:bg-[#0B0E11]">
          <button
            type="button"
            onClick={handleSaveOnly}
            className="h-9 px-3.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-slate-400 cursor-pointer"
          >
            僅儲存設定
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => handleConnect(true)}
            className="h-9 px-3.5 text-xs font-medium rounded-md border border-emerald-600/60 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/10 cursor-pointer disabled:opacity-50"
          >
            整頁導向登入
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => handleConnect(false)}
            className="h-9 px-4 text-xs font-medium rounded-md bg-emerald-700 dark:bg-emerald-600 text-white hover:bg-emerald-600 dark:hover:bg-emerald-500 cursor-pointer disabled:opacity-50"
          >
            {submitting ? '開啟授權中...' : '彈窗登入 Spotify'}
          </button>
        </div>
      </div>
    </div>
  );
}
