import { useState } from 'react';
import { Disc3 } from 'lucide-react';
import type { CultureCategory } from '../types/music';

interface TrackCoverProps {
  src?: string;
  title: string;
  culture?: CultureCategory;
  size?: 'sm' | 'md' | 'lg';
}

const CULTURE_ACCENT_BG: Record<CultureCategory, string> = {
  日系: 'from-rose-500/20 to-slate-800/40 text-rose-600 dark:text-rose-300',
  華語: 'from-amber-500/20 to-slate-800/40 text-amber-700 dark:text-amber-300',
  韓系: 'from-sky-500/20 to-slate-800/40 text-sky-700 dark:text-sky-300',
  歐美: 'from-emerald-500/20 to-slate-800/40 text-emerald-700 dark:text-emerald-300',
  純器樂: 'from-slate-500/25 to-slate-800/40 text-slate-700 dark:text-slate-300',
  未分類: 'from-zinc-400/20 to-slate-700/30 text-slate-600 dark:text-slate-400',
};

const SIZE_CLASS: Record<'sm' | 'md' | 'lg', string> = {
  sm: 'w-9 h-9 rounded-md',
  md: 'w-10 h-10 rounded-md',
  lg: 'w-12 h-12 rounded-lg',
};

export function TrackCover({ src, title, culture = '未分類', size = 'md' }: TrackCoverProps) {
  const [failed, setFailed] = useState(false);

  if (src && !failed) {
    return (
      <img
        src={src}
        alt={`${title} 專輯封面`}
        referrerPolicy="no-referrer"
        loading="lazy"
        onError={() => setFailed(true)}
        className={`${SIZE_CLASS[size]} object-cover shrink-0 bg-slate-200 dark:bg-slate-800`}
      />
    );
  }

  return (
    <div
      aria-label={`${title} 預設封面`}
      className={`${SIZE_CLASS[size]} shrink-0 bg-gradient-to-br ${CULTURE_ACCENT_BG[culture]} border border-slate-200/80 dark:border-slate-700/70 flex items-center justify-center`}
    >
      <Disc3 className="w-4 h-4 opacity-80" />
    </div>
  );
}
