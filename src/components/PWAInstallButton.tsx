import React, { useState } from 'react';
import { Download, Share, X, CheckCircle2 } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'compact' | 'full';
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ variant = 'full' }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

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

        {showIOSGuide && (
          <div
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-xs p-0 sm:p-4"
            onClick={() => setShowIOSGuide(false)}
          >
            <div
              className="w-full sm:max-w-sm rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#121215] border border-neutral-200 dark:border-neutral-800 p-6 pb-8 sm:pb-6 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-4">
                <h3 className="font-display text-2xl font-bold tracking-tight text-neutral-950 dark:text-white">
                  Installer sur iPhone / iPad
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Fermer"
                  className="min-h-[44px] min-w-[44px] -mt-2 -mr-2 flex items-center justify-center rounded-xl text-neutral-500 hover:text-neutral-900 dark:hover:text-white"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <ol className="mt-4 space-y-3 text-sm text-neutral-700 dark:text-neutral-300">
                <li className="flex items-start gap-3">
                  <span className="font-mono-num text-xs font-bold text-[#0a0a0b] bg-[#facc15] w-6 h-6 rounded-md flex items-center justify-center shrink-0 mt-0.5">
                    1
                  </span>
                  <span>
                    Appuyez sur le bouton <strong>Partager</strong> dans la barre de Safari.
                  </span>
                </li>
                <li className="flex items-start gap-3">
                  <span className="font-mono-num text-xs font-bold text-[#0a0a0b] bg-[#facc15] w-6 h-6 rounded-md flex items-center justify-center shrink-0 mt-0.5">
                    2
                  </span>
                  <span>
                    Faites défiler et choisissez <strong>Sur l’écran d’accueil</strong>.
                  </span>
                </li>
                <li className="flex items-start gap-3">
                  <span className="font-mono-num text-xs font-bold text-[#0a0a0b] bg-[#facc15] w-6 h-6 rounded-md flex items-center justify-center shrink-0 mt-0.5">
                    3
                  </span>
                  <span>
                    Confirmez avec <strong>Ajouter</strong> pour ouvrir Les Ziiics en plein écran et hors-ligne.
                  </span>
                </li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-6 w-full min-h-[48px] rounded-xl bg-[#facc15] text-[#0a0a0b] text-sm font-bold hover:bg-[#eab308] transition"
              >
                Compris
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
