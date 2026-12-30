import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  ExternalLink,
  Maximize2,
  Minimize2,
  Minus,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { formatPdfEmbedUrl, isSafeHttpUrl } from '../lib/constants';

interface PdfViewerModalProps {
  title: string;
  numero?: number;
  pupitreLabel: string;
  url: string;
  initialZoom: number;
  isCached: boolean;
  onCacheToggle: (url: string, currentlyCached: boolean) => Promise<void>;
  onClose: () => void;
}

interface WebkitElement extends HTMLDivElement {
  webkitRequestFullscreen?: () => Promise<void> | void;
}

interface WebkitDocument extends Document {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
}

export const PdfViewerModal: React.FC<PdfViewerModalProps> = ({
  title,
  numero,
  pupitreLabel,
  url,
  initialZoom,
  isCached,
  onCacheToggle,
  onClose,
}) => {
  const containerRef = useRef<WebkitElement | null>(null);
  const [zoom, setZoom] = useState(initialZoom);
  const [fullscreen, setFullscreen] = useState(false);
  const [busy, setBusy] = useState(false);

  const safeUrl = isSafeHttpUrl(url) ? url : '';
  const { embedUrl, directUrl, isDrive } = formatPdfEmbedUrl(safeUrl);
  const viewerSrc = isDrive ? embedUrl : `${embedUrl}#zoom=${zoom}&toolbar=0&navpanes=0`;

  useEffect(() => {
    const doc = document as WebkitDocument;
    const handleFsChange = () => {
      const nativeFs = Boolean(doc.fullscreenElement || doc.webkitFullscreenElement);
      if (!nativeFs) {
        setFullscreen((prev) => (prev ? false : prev));
      } else {
        setFullscreen(true);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (fullscreen) {
          setFullscreen(false);
        }
      }
    };

    document.addEventListener('fullscreenchange', handleFsChange);
    document.addEventListener('webkitfullscreenchange', handleFsChange);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('fullscreenchange', handleFsChange);
      document.removeEventListener('webkitfullscreenchange', handleFsChange);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [fullscreen]);

  const toggleFullscreen = async () => {
    const el = containerRef.current;
    const doc = document as WebkitDocument;
    const isCurrentlyNativeFs = Boolean(doc.fullscreenElement || doc.webkitFullscreenElement);

    if (!fullscreen && !isCurrentlyNativeFs) {
      // Immediately switch to full-viewport CSS mode (works even on iOS Safari or restricted iframes)
      setFullscreen(true);
      try {
        if (el?.requestFullscreen) {
          await el.requestFullscreen();
        } else if (el?.webkitRequestFullscreen) {
          await el.webkitRequestFullscreen();
        }
      } catch {
        // Fallback CSS fullscreen stays active
      }
    } else {
      setFullscreen(false);
      try {
        if (isCurrentlyNativeFs) {
          if (doc.exitFullscreen) {
            await doc.exitFullscreen();
          } else if (doc.webkitExitFullscreen) {
            await doc.webkitExitFullscreen();
          }
        }
      } catch {
        // ignore
      }
    }
  };

  const handleClose = async () => {
    const doc = document as WebkitDocument;
    if (doc.fullscreenElement || doc.webkitFullscreenElement) {
      try {
        if (doc.exitFullscreen) {
          await doc.exitFullscreen();
        } else if (doc.webkitExitFullscreen) {
          await doc.webkitExitFullscreen();
        }
      } catch {
        // ignore
      }
    }
    onClose();
  };

  const handleToggleOffline = async () => {
    if (!directUrl) return;
    setBusy(true);
    try {
      await onCacheToggle(directUrl, isCached);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      ref={containerRef}
      className="fixed inset-0 z-50 flex flex-col w-screen h-[100dvh] bg-[#0a0a0b] text-white overflow-hidden"
    >
      {/* Top Toolbar (hidden during fullscreen mode for max PDF space) */}
      {!fullscreen && (
        <div className="flex items-center justify-between gap-2 px-3 sm:px-4 min-h-[56px] border-b border-neutral-800 bg-[#0a0a0b] shrink-0 pt-safe">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 text-xs text-neutral-400">
              {numero !== undefined && (
                <span className="font-mono-num font-bold text-[#facc15]">#{numero}</span>
              )}
              <span className="truncate">{pupitreLabel}</span>
              {isCached && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-[#facc15] font-semibold">Hors-ligne</span>
                </>
              )}
            </div>
            <h2 className="font-display text-xl font-bold leading-tight truncate text-white">
              {title}
            </h2>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(60, z - 15))}
              aria-label="Réduire le zoom"
              className="hidden sm:flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-neutral-300 hover:bg-neutral-800 transition"
            >
              <Minus className="w-4 h-4" />
            </button>
            <span className="hidden sm:inline-block font-mono-num text-xs font-bold text-neutral-300 w-11 text-center">
              {zoom}%
            </span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(200, z + 15))}
              aria-label="Augmenter le zoom"
              className="hidden sm:flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-neutral-300 hover:bg-neutral-800 transition"
            >
              <Plus className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={handleToggleOffline}
              disabled={busy || !directUrl}
              aria-label={isCached ? 'Retirer du hors-ligne' : 'Enregistrer hors-ligne'}
              className={`min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl transition ${
                isCached
                  ? 'text-[#facc15] hover:bg-neutral-800'
                  : 'text-neutral-300 hover:bg-neutral-800'
              }`}
            >
              {isCached ? <CheckCircle2 className="w-5 h-5" /> : <Download className="w-5 h-5" />}
            </button>

            <button
              type="button"
              onClick={toggleFullscreen}
              aria-label="Mettre le PDF en plein écran"
              title="Plein écran"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#facc15] hover:bg-neutral-800 transition"
            >
              <Maximize2 className="w-5 h-5" />
            </button>

            {safeUrl && (
              <a
                href={safeUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Ouvrir le PDF dans un nouvel onglet"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-neutral-300 hover:bg-neutral-800 transition"
              >
                <ExternalLink className="w-5 h-5" />
              </a>
            )}

            <button
              type="button"
              onClick={handleClose}
              aria-label="Fermer la partition"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-neutral-800 text-white hover:bg-[#facc15] hover:text-[#0a0a0b] transition ml-1"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>
      )}

      {/* Floating Exit Fullscreen Control */}
      {fullscreen && (
        <div className="fixed top-3 right-3 z-50 flex items-center gap-2">
          <button
            type="button"
            onClick={toggleFullscreen}
            aria-label="Quitter le plein écran"
            className="min-h-[44px] px-3.5 rounded-xl bg-[#0a0a0b]/90 text-[#facc15] border border-[#facc15]/60 backdrop-blur-md shadow-xl inline-flex items-center gap-1.5 text-xs font-bold hover:bg-[#facc15] hover:text-[#0a0a0b] transition"
          >
            <Minimize2 className="w-4 h-4" />
            <span>Quitter</span>
          </button>
        </div>
      )}

      {/* Viewer Surface */}
      <div className="flex-1 bg-neutral-900 overflow-auto flex flex-col">
        {!safeUrl ? (
          <div className="flex-1 flex flex-col items-center justify-center p-6 text-center">
            <p className="font-display text-2xl font-bold text-white">
              URL de partition invalide
            </p>
            <p className="mt-2 text-sm text-neutral-400">
              Vérifiez le lien PDF (https://) dans votre Google Sheet.
            </p>
          </div>
        ) : (
          <div
            className="w-full h-full flex-1"
            style={
              isDrive && zoom !== 100
                ? {
                    transform: `scale(${zoom / 100})`,
                    transformOrigin: 'top center',
                  }
                : undefined
            }
          >
            <iframe
              src={viewerSrc}
              title={`Partition ${title} - ${pupitreLabel}`}
              className={`w-full h-full border-0 bg-white ${
                fullscreen ? 'min-h-[100dvh]' : 'min-h-[calc(100dvh-116px)]'
              }`}
              allow="autoplay; fullscreen"
              allowFullScreen
            />
          </div>
        )}
      </div>

      {/* Compact Mobile Zoom & Action Bar */}
      {!fullscreen && (
        <div className="sm:hidden flex items-center justify-between gap-2 px-3 py-2 border-t border-neutral-800 bg-[#0a0a0b] pb-safe shrink-0">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(60, z - 15))}
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-neutral-800 text-white"
            >
              <Minus className="w-4 h-4" />
            </button>
            <span className="font-mono-num text-xs font-bold text-neutral-300 w-12 text-center">
              {zoom}%
            </span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(200, z + 15))}
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-neutral-800 text-white"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={handleToggleOffline}
            disabled={busy || !directUrl}
            className={`min-h-[44px] px-4 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition ${
              isCached
                ? 'bg-neutral-800 text-red-400 border border-neutral-700'
                : 'bg-[#facc15] text-[#0a0a0b]'
            }`}
          >
            {isCached ? (
              <>
                <Trash2 className="w-4 h-4" />
                <span>Retirer cache</span>
              </>
            ) : (
              <>
                <Download className="w-4 h-4" />
                <span>Hors-ligne</span>
              </>
            )}
          </button>
        </div>
      )}
    </div>
  );
};
