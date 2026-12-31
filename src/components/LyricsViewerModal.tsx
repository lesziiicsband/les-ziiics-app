import React, { useEffect, useState } from 'react';
import { Minus, Plus, ScrollText, X } from 'lucide-react';
import { useWakeLock } from '../lib/useWakeLock';

interface LyricsViewerModalProps {
  title: string;
  numero: number;
  paroles: string;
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
  title,
  numero,
  paroles,
  onClose,
}) => {
  const [sizeIdx, setSizeIdx] = useState(2);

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
      className="fixed inset-0 z-[80] flex flex-col bg-[#0a0a0b] text-white"
    >
      {/* Top Bar */}
      <header className="flex items-center justify-between gap-2 px-3 sm:px-5 py-3 border-b border-neutral-800 bg-[#0a0a0b]/95 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <span className="w-10 h-10 rounded-xl bg-[#facc15] text-[#0a0a0b] font-mono-num text-base font-extrabold flex items-center justify-center shrink-0">
            {numero}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-[#facc15]">
              <ScrollText className="w-3.5 h-3.5 shrink-0" />
              <span>Paroles</span>
            </div>
            <h2 className="font-display text-lg sm:text-xl font-extrabold leading-tight truncate text-white">
              {title}
            </h2>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <div className="flex items-center rounded-xl border border-neutral-700 bg-neutral-900 overflow-hidden">
            <button
              type="button"
              onClick={() => setSizeIdx((i) => Math.max(0, i - 1))}
              disabled={sizeIdx === 0}
              aria-label="Réduire la taille du texte"
              title="Réduire la taille du texte"
              className="min-h-[42px] min-w-[40px] flex items-center justify-center text-neutral-200 hover:bg-neutral-800 disabled:opacity-35 transition"
            >
              <Minus className="w-4 h-4" />
            </button>
            <span className="text-[11px] font-bold text-neutral-400 px-1 select-none">A</span>
            <button
              type="button"
              onClick={() => setSizeIdx((i) => Math.min(FONT_SIZES.length - 1, i + 1))}
              disabled={sizeIdx === FONT_SIZES.length - 1}
              aria-label="Agrandir la taille du texte"
              title="Agrandir la taille du texte"
              className="min-h-[42px] min-w-[40px] flex items-center justify-center text-neutral-200 hover:bg-neutral-800 disabled:opacity-35 transition"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer les paroles"
            title="Fermer"
            className="min-h-[44px] min-w-[44px] rounded-xl bg-neutral-800 text-white hover:bg-neutral-700 flex items-center justify-center shrink-0 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </header>

      {/* Scrollable High-Contrast Lyrics Content */}
      <div className="flex-1 overflow-y-auto px-5 sm:px-8 py-6 sm:py-8">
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
