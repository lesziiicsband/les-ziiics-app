import React from 'react';
import { Loader2, Play, Square, Volume2, X } from 'lucide-react';
import { formatAudioTime, useBandAudio } from '../lib/useBandAudio';

interface AudioPlayButtonProps {
  pieceId: string;
  numero?: number;
  title: string;
  audioUrl?: string;
  variant?: 'icon' | 'compact' | 'dark' | 'dark-compact' | 'pill';
  className?: string;
}

export const AudioPlayButton: React.FC<AudioPlayButtonProps> = ({
  pieceId,
  numero,
  title,
  audioUrl,
  variant = 'icon',
  className = '',
}) => {
  const { getTrackStatus, toggleTrack } = useBandAudio();
  const cleanUrl = (audioUrl || '').trim();
  if (!cleanUrl) return null;

  const trackStatus = getTrackStatus(pieceId, cleanUrl);
  const isPlaying = trackStatus === 'playing';
  const isLoading = trackStatus === 'loading';
  const isError = trackStatus === 'error';

  const handleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    toggleTrack({ pieceId, numero, title, url: cleanUrl });
  };

  const label = isLoading
    ? 'Chargement audio...'
    : isPlaying
    ? `Arrêter l’audio de ${title}`
    : isError
    ? `Réessayer l’audio de ${title}`
    : `Écouter l’audio de ${title}`;

  const shortTitle = isLoading ? 'Chargement' : isPlaying ? 'Stop' : 'Audio';

  const iconEl = isLoading ? (
    <Loader2 className="w-4 h-4 animate-spin shrink-0" />
  ) : isPlaying ? (
    <Square className="w-3.5 h-3.5 fill-current shrink-0" />
  ) : (
    <Play className="w-3.5 h-3.5 fill-current shrink-0" />
  );

  if (variant === 'dark' || variant === 'dark-compact') {
    const isCompact = variant === 'dark-compact';
    return (
      <button
        type="button"
        onClick={handleClick}
        aria-pressed={isPlaying}
        aria-label={label}
        title={label}
        className={`${
          isCompact ? 'min-h-[34px] px-2.5 text-xs rounded-lg' : 'min-h-[38px] sm:min-h-[42px] px-2 sm:px-2.5 text-xs rounded-xl'
        } inline-flex items-center justify-center gap-1.5 font-bold transition shrink-0 ${
          isPlaying
            ? 'bg-[#facc15] text-[#0a0a0b] hover:bg-[#eab308]'
            : isLoading
            ? 'bg-neutral-800 text-[#facc15] border border-[#facc15]/40'
            : isError
            ? 'bg-rose-950/80 text-rose-200 border border-rose-500/50 hover:bg-rose-900'
            : 'text-neutral-100 bg-neutral-900/90 border border-white/10 hover:text-[#facc15] hover:border-[#facc15]/40'
        } ${className}`}
      >
        {iconEl}
        <span className={isCompact ? 'inline whitespace-nowrap' : 'hidden sm:inline whitespace-nowrap'}>
          {shortTitle}
        </span>
      </button>
    );
  }

  if (variant === 'pill') {
    return (
      <button
        type="button"
        onClick={handleClick}
        aria-pressed={isPlaying}
        aria-label={label}
        title={label}
        className={`min-h-[46px] px-4 rounded-2xl text-sm font-bold inline-flex items-center justify-center gap-2 transition active:scale-[0.98] ${
          isPlaying
            ? 'bg-rose-600 text-white hover:bg-rose-700'
            : isLoading
            ? 'bg-[#0a0a0b] text-[#facc15] dark:bg-[#1b1b1f] border border-[#facc15]/60'
            : isError
            ? 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-200 border border-rose-300 dark:border-rose-700'
            : 'bg-neutral-100 dark:bg-[#1b1b1f] text-neutral-950 dark:text-[#facc15] border border-neutral-300 dark:border-neutral-700 hover:border-[#eab308]'
        } ${className}`}
      >
        {iconEl}
        <span>
          {isLoading ? 'Chargement audio…' : isPlaying ? 'Arrêter l’audio' : isError ? 'Réessayer l’audio' : 'Écouter l’audio'}
        </span>
      </button>
    );
  }

  if (variant === 'compact') {
    return (
      <button
        type="button"
        onClick={handleClick}
        aria-pressed={isPlaying}
        aria-label={label}
        title={label}
        className={`w-8 h-8 flex items-center justify-center rounded-lg transition shrink-0 ${
          isPlaying
            ? 'bg-[#facc15] text-[#0a0a0b] shadow-xs'
            : isLoading
            ? 'bg-neutral-200 dark:bg-neutral-800 text-[#ca8a04] dark:text-[#facc15]'
            : isError
            ? 'text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40'
            : 'text-neutral-700 dark:text-neutral-200 hover:text-[#ca8a04] dark:hover:text-[#facc15] hover:bg-black/5 dark:hover:bg-neutral-800'
        } ${className}`}
      >
        {iconEl}
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={handleClick}
      aria-pressed={isPlaying}
      aria-label={label}
      title={label}
      className={`min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg transition shrink-0 ${
        isPlaying
          ? 'bg-[#facc15] text-[#0a0a0b] shadow-xs'
          : isLoading
          ? 'bg-neutral-200 dark:bg-neutral-800 text-[#ca8a04] dark:text-[#facc15]'
          : isError
          ? 'text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40'
          : 'text-neutral-700 dark:text-neutral-200 hover:text-[#ca8a04] dark:hover:text-[#facc15] hover:bg-black/5 dark:hover:bg-neutral-800'
      } ${className}`}
    >
      {iconEl}
    </button>
  );
};

/** Compact floating mini-bar shown while audio is playing, loading, or showing an error */
export const MiniAudioBar: React.FC = () => {
  const {
    activeTrack,
    loadingTrack,
    loadingProgress,
    status,
    error,
    currentTime,
    duration,
    stop,
    seek,
    clearError,
  } = useBandAudio();

  if (!activeTrack && !loadingTrack && !error) return null;
  if (!activeTrack && status === 'idle' && !loadingTrack) return null;

  const progress = duration > 0 ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 0;
  const displayTrack = activeTrack || loadingTrack;
  const progressSuffix =
    loadingProgress && loadingProgress.loaded > 0
      ? loadingProgress.total
        ? ` (${loadingProgress.loaded}/${loadingProgress.total})`
        : ` (${loadingProgress.loaded})`
      : '';
  const isTransitioning = Boolean(
    activeTrack && loadingTrack && status === 'playing' && loadingTrack.pieceId !== activeTrack.pieceId
  );
  const isErrorBanner = status === 'error' || Boolean(error && status === 'playing');

  if (!displayTrack) return null;

  return (
    <div
      role="region"
      aria-label="Lecteur audio actif"
      className={`fixed bottom-[70px] lg:bottom-4 left-3 right-3 sm:left-auto sm:right-6 sm:w-[360px] z-[45] rounded-2xl border shadow-2xl px-3.5 py-2.5 flex flex-col gap-2 ${
        status === 'error'
          ? 'bg-rose-950 border-rose-700 text-rose-100'
          : 'bg-[#0a0a0b]/95 border-[#facc15]/40 text-white backdrop-blur-md'
      }`}
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <div
          className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
            status === 'error' ? 'bg-rose-800 text-rose-100' : 'bg-[#facc15] text-[#0a0a0b]'
          }`}
        >
          {status === 'loading' || isTransitioning ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <Volume2 className="w-4 h-4" />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 text-xs font-bold truncate">
            {displayTrack.numero !== undefined && (
              <span className="font-mono-num text-[#facc15] shrink-0">#{displayTrack.numero}</span>
            )}
            <span className="truncate">{displayTrack.title}</span>
          </div>
          {status === 'error' && error ? (
            <p className="text-[11px] leading-snug text-rose-200 mt-0.5">{error}</p>
          ) : (
            <>
              <div className="text-[11px] font-mono-num text-neutral-300 mt-0.5">
                {status === 'loading'
                  ? `Chargement du fichier audio…${progressSuffix}`
                  : `${formatAudioTime(currentTime)}${duration > 0 ? ` / ${formatAudioTime(duration)}` : ''}`}
              </div>
              {isTransitioning && loadingTrack && (
                <div className="text-[10px] text-[#facc15] truncate mt-0.5">
                  Préparation : {loadingTrack.title}…{progressSuffix}
                </div>
              )}
              {isErrorBanner && status === 'playing' && error && (
                <div className="text-[10px] leading-snug text-rose-300 mt-0.5 flex items-start justify-between gap-1.5">
                  <span className="flex-1 min-w-0">{error}</span>
                  <button
                    type="button"
                    onClick={clearError}
                    aria-label="Fermer le message audio"
                    className="shrink-0 px-1 rounded hover:bg-white/10 text-rose-200"
                  >
                    ✕
                  </button>
                </div>
              )}
            </>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={status === 'error' ? clearError : stop}
            aria-label={status === 'error' ? 'Fermer le message audio' : 'Arrêter la lecture audio'}
            title={status === 'error' ? 'Fermer' : 'Arrêter'}
            className={`min-h-[34px] min-w-[34px] rounded-lg flex items-center justify-center transition ${
              status === 'error'
                ? 'bg-white/10 hover:bg-white/20 text-white'
                : 'bg-neutral-800 hover:bg-[#facc15] hover:text-[#0a0a0b] text-white'
            }`}
          >
            {status === 'error' ? (
              <X className="w-4 h-4" />
            ) : (
              <Square className="w-3.5 h-3.5 fill-current" />
            )}
          </button>
        </div>
      </div>

      {status === 'playing' && duration > 0 && (
        <div
          className="h-1.5 w-full rounded-full bg-white/15 overflow-hidden cursor-pointer"
          onClick={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
            seek(ratio * duration);
          }}
        >
          <div className="h-full bg-[#facc15] transition-all duration-150" style={{ width: `${progress}%` }} />
        </div>
      )}
    </div>
  );
};
