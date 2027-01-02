import React, { useEffect, useState } from 'react';
import { ArrowLeft, ExternalLink, FileMusic, Minus, Plus, ScrollText, X } from 'lucide-react';
import { useBandAudio } from '../lib/useBandAudio';
import { useWakeLock } from '../lib/useWakeLock';
import { AudioPlayButton } from './AudioPlayButton';

interface LyricsViewerModalProps {
  pieceId?: string;
  title: string;
  numero: number;
  paroles: string;
  audioUrl?: string;
  onOpenPartition?: () => void;
  onClose: () => void;
}

const FONT_SIZES = [
  'text-base leading-relaxed',
  'text-lg leading-relaxed',
  'text-xl sm:text-2xl leading-relaxed',
  'text-2xl sm:text-3xl leading-snug',
  'text-3xl sm:text-4xl leading-snug',
] as const;

export const LyricsViewerModal: React.FC<LyricsViewerModalProps> = ({
  pieceId,
  title,
  numero,
  paroles,
  audioUrl = '',
  onOpenPartition,
  onClose,
}) => {
  const [sizeIdx, setSizeIdx] = useState(2);
  const { activeTrack, status: audioStatus, error: audioError, errorExternalUrl: audioErrorUrl, clearError: clearAudioError } =
    useBandAudio();
  const audioKeyId = pieceId || `lyrics-${numero}`;
  const cleanAudioUrl = audioUrl.trim();
  const showInlineAudioError =
    Boolean(cleanAudioUrl) &&
    audioStatus === 'error' &&
    Boolean(audioError) &&
    (activeTrack?.pieceId === audioKeyId || activeTrack?.url === cleanAudioUrl);

  // Keep screen awake while lyrics are displayed (especially useful in Stage Mode)
  useWakeLock(true);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const cleanLyrics = paroles.replace(/\r\n/g, '\n');

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Paroles : ${title}`}
      className="fixed inset-0 z-[80] flex flex-col w-screen h-[100dvh] min-h-[100dvh] bg-[#0a0a0b] text-white overflow-hidden"
    >
      {/* Always-visible Safe-Area Top Bar */}
      <header className="flex items-center justify-between gap-2 px-3 sm:px-5 pt-[max(env(safe-area-inset-top),12px)] pb-3 border-b border-neutral-800 bg-[#0a0a0b] shrink-0 z-20">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <button
            type="button"
            onClick={onClose}
            aria-label="Retour"
            title="Retour"
            className="min-h-[40px] min-w-[40px] sm:px-2.5 rounded-xl border border-neutral-800 bg-neutral-900 text-neutral-100 hover:bg-neutral-800 hover:text-[#facc15] inline-flex items-center justify-center gap-1.5 shrink-0 transition"
          >
            <ArrowLeft className="w-4 h-4 shrink-0" />
            <span className="hidden sm:inline text-xs font-semibold">Retour</span>
          </button>

          <span className="w-9 h-9 rounded-xl bg-[#facc15] text-[#0a0a0b] font-mono-num text-sm font-extrabold flex items-center justify-center shrink-0">
            {numero}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-[#facc15] leading-none">
              <ScrollText className="w-3 h-3 shrink-0" />
              <span>Paroles</span>
            </div>
            <h2 className="font-display text-base sm:text-xl font-extrabold leading-tight truncate text-white mt-0.5">
              {title}
            </h2>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {cleanAudioUrl && (
            <AudioPlayButton
              pieceId={audioKeyId}
              numero={numero}
              title={title}
              audioUrl={cleanAudioUrl}
              variant="dark"
            />
          )}
          {onOpenPartition && (
            <button
              type="button"
              onClick={onOpenPartition}
              aria-label="Ouvrir la partition"
              title="Partition"
              className="min-h-[40px] px-2.5 rounded-xl bg-[#facc15] text-[#0a0a0b] hover:bg-[#eab308] inline-flex items-center gap-1.5 text-xs font-bold shrink-0 transition"
            >
              <FileMusic className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">Partition</span>
            </button>
          )}

          <div className="flex items-center rounded-xl border border-neutral-700 bg-neutral-900 overflow-hidden">
            <button
              type="button"
              onClick={() => setSizeIdx((i) => Math.max(0, i - 1))}
              disabled={sizeIdx === 0}
              aria-label="Réduire la taille du texte"
              title="Réduire la taille du texte"
              className="min-h-[40px] min-w-[34px] sm:min-w-[38px] flex items-center justify-center text-neutral-200 hover:bg-neutral-800 disabled:opacity-35 transition"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
            <span className="text-[11px] font-bold text-neutral-400 px-0.5 select-none">A</span>
            <button
              type="button"
              onClick={() => setSizeIdx((i) => Math.min(FONT_SIZES.length - 1, i + 1))}
              disabled={sizeIdx === FONT_SIZES.length - 1}
              aria-label="Agrandir la taille du texte"
              title="Agrandir la taille du texte"
              className="min-h-[40px] min-w-[34px] sm:min-w-[38px] flex items-center justify-center text-neutral-200 hover:bg-neutral-800 disabled:opacity-35 transition"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer les paroles"
            title="Fermer"
            className="min-h-[40px] min-w-[40px] rounded-xl bg-neutral-800 text-white hover:bg-[#facc15] hover:text-[#0a0a0b] flex items-center justify-center shrink-0 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </header>

      {showInlineAudioError && (
        <div
          role="alert"
          className="px-3 sm:px-5 py-2 bg-rose-950/95 border-b border-rose-700/80 text-rose-100 text-xs flex items-center justify-between gap-2 shrink-0 z-20"
        >
          <span className="leading-snug flex-1 min-w-0">{audioError}</span>
          <div className="flex items-center gap-1.5 shrink-0">
            {audioErrorUrl && (
              <a
                href={audioErrorUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="px-2 py-1 rounded-md bg-white/10 hover:bg-white/20 text-white font-semibold inline-flex items-center gap-1 whitespace-nowrap"
              >
                <ExternalLink className="w-3 h-3" />
                <span>Drive</span>
              </a>
            )}
            <button
              type="button"
              onClick={clearAudioError}
              aria-label="Fermer le message audio"
              className="p-1 rounded-md hover:bg-white/10"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Scrollable High-Contrast Lyrics Content */}
      <div className="flex-1 min-h-0 overflow-y-auto px-5 sm:px-8 py-6 sm:py-8 pb-[max(env(safe-area-inset-bottom),24px)]">
        <div className="max-w-3xl mx-auto">
          {cleanLyrics.trim() ? (
            <p
              className={`whitespace-pre-wrap break-words font-medium text-neutral-50 tracking-[0.01em] ${FONT_SIZES[sizeIdx]}`}
            >
              {cleanLyrics}
            </p>
          ) : (
            <p className="text-center text-neutral-400 py-16 text-base">
              Aucune parole enregistrée pour ce morceau.
            </p>
          )}
        </div>
      </div>
    </div>
  );
};
