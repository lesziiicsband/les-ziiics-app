import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowDown, CheckCircle2, Download, PlusSquare, Share, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'compact' | 'full';
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ variant = 'full' }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  useEffect(() => {
    if (!showIOSGuide) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowIOSGuide(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showIOSGuide]);

  if (isInstalled) {
    if (variant === 'compact') return null;
    return (
      <div className="flex items-center gap-2.5 text-sm text-neutral-600 dark:text-neutral-300">
        <CheckCircle2 className="w-4 h-4 text-[#ca8a04] dark:text-[#facc15] shrink-0" />
        <span>Application déjà installée sur cet appareil</span>
      </div>
    );
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className={
          variant === 'compact'
            ? 'inline-flex items-center gap-1.5 min-h-[40px] px-3 py-1.5 rounded-lg bg-[#facc15] text-[#0a0a0b] text-xs font-bold hover:bg-[#eab308] active:scale-[0.98] transition whitespace-nowrap shrink-0'
            : 'w-full min-h-[48px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#facc15] text-[#0a0a0b] text-sm font-bold px-4 hover:bg-[#eab308] active:scale-[0.99] transition'
        }
      >
        <Download className="w-4 h-4 shrink-0" />
        <span>{variant === 'compact' ? 'Installer' : 'Installer l’application'}</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={
            variant === 'compact'
              ? 'inline-flex items-center gap-1.5 min-h-[40px] px-3 py-1.5 rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs font-semibold text-neutral-900 dark:text-neutral-100 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition whitespace-nowrap shrink-0'
              : 'w-full min-h-[48px] inline-flex items-center justify-center gap-2 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#1b1b1f] text-sm font-semibold text-neutral-900 dark:text-neutral-100 px-4 hover:border-[#eab308] transition'
          }
        >
          <Share className="w-4 h-4 shrink-0" />
          <span>{variant === 'compact' ? 'iOS' : 'Installer sur iPhone / iPad'}</span>
        </button>

        {showIOSGuide &&
          typeof document !== 'undefined' &&
          createPortal(
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Installer sur iPhone / iPad"
              className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 pt-[calc(env(safe-area-inset-top)+16px)] pb-[calc(env(safe-area-inset-bottom)+16px)]"
              onClick={() => setShowIOSGuide(false)}
            >
              <div
                className="w-full max-w-sm max-h-[82dvh] rounded-2xl bg-white dark:bg-[#121215] border border-neutral-200 dark:border-neutral-800 shadow-2xl flex flex-col overflow-hidden"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="shrink-0 flex items-center justify-between gap-3 px-5 pt-4 pb-3 border-b border-neutral-100 dark:border-neutral-800">
                  <h3 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-neutral-950 dark:text-white leading-tight">
                    Installer sur iPhone / iPad
                  </h3>
                  <button
                    type="button"
                    onClick={() => setShowIOSGuide(false)}
                    aria-label="Fermer"
                    className="min-h-[40px] min-w-[40px] -mr-2 flex items-center justify-center rounded-xl text-neutral-500 hover:text-neutral-900 hover:bg-neutral-100 dark:hover:text-white dark:hover:bg-neutral-800 shrink-0 transition"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-3">
                  <ol className="space-y-3 text-sm text-neutral-700 dark:text-neutral-300">
                    <li className="flex items-start gap-3">
                      <span className="font-mono-num text-xs font-bold text-[#0a0a0b] bg-[#facc15] w-6 h-6 rounded-md flex items-center justify-center shrink-0 mt-0.5">
                        1
                      </span>
                      <span className="leading-snug">
                        Appuyez sur{' '}
                        <strong className="inline-flex items-center gap-1 align-middle text-neutral-950 dark:text-white">
                          <Share className="w-3.5 h-3.5 text-[#ca8a04] dark:text-[#facc15]" />
                          Partager
                        </strong>{' '}
                        dans la barre de Safari.
                      </span>
                    </li>
                    <li className="flex items-start gap-3">
                      <span className="font-mono-num text-xs font-bold text-[#0a0a0b] bg-[#facc15] w-6 h-6 rounded-md flex items-center justify-center shrink-0 mt-0.5">
                        2
                      </span>
                      <span className="leading-snug">
                        Choisissez{' '}
                        <strong className="inline-flex items-center gap-1 align-middle text-neutral-950 dark:text-white">
                          <PlusSquare className="w-3.5 h-3.5 text-[#ca8a04] dark:text-[#facc15]" />
                          Sur l’écran d’accueil
                        </strong>
                        .
                      </span>
                    </li>
                    <li className="flex items-start gap-3">
                      <span className="font-mono-num text-xs font-bold text-[#0a0a0b] bg-[#facc15] w-6 h-6 rounded-md flex items-center justify-center shrink-0 mt-0.5">
                        3
                      </span>
                      <span className="leading-snug">
                        Confirmez avec <strong className="text-neutral-950 dark:text-white">Ajouter</strong> pour utiliser Les Ziiics en plein écran et hors ligne.
                      </span>
                    </li>
                  </ol>

                  <div className="rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-900/60 px-3 py-2 flex items-center gap-2 text-xs font-medium text-amber-900 dark:text-amber-200">
                    <ArrowDown className="w-4 h-4 shrink-0 text-[#ca8a04] dark:text-[#facc15]" />
                    <span>Sur iPhone, le bouton Partager se trouve en bas du navigateur.</span>
                  </div>
                </div>

                <div className="shrink-0 px-5 pt-2 pb-4 border-t border-neutral-100 dark:border-neutral-800">
                  <button
                    type="button"
                    onClick={() => setShowIOSGuide(false)}
                    className="w-full min-h-[46px] rounded-xl bg-[#facc15] text-[#0a0a0b] text-sm font-bold hover:bg-[#eab308] active:scale-[0.99] transition"
                  >
                    Compris
                  </button>
                </div>
              </div>
            </div>,
            document.body
          )}
      </>
    );
  }

  return null;
};
