import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  Maximize2,
  Minimize2,
  Minus,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { PARTITIONS_CACHE_NAME, formatPdfEmbedUrl, isSafeHttpUrl } from '../lib/constants';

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

interface PdfPageViewport {
  width: number;
  height: number;
}

interface PdfRenderTask {
  promise: Promise<void>;
  cancel: () => void;
}

interface PdfPageProxy {
  getViewport: (params: { scale: number }) => PdfPageViewport;
  render: (params: {
    canvasContext: CanvasRenderingContext2D;
    viewport: PdfPageViewport;
  }) => PdfRenderTask;
}

interface PdfDocumentProxy {
  numPages: number;
  getPage: (pageNumber: number) => Promise<PdfPageProxy>;
  destroy: () => Promise<void> | void;
}

interface PdfJsLib {
  GlobalWorkerOptions: { workerSrc: string };
  getDocument: (src: string | { data: ArrayBuffer }) => { promise: Promise<PdfDocumentProxy> };
}

interface WindowWithPdfJs extends Window {
  pdfjsLib?: PdfJsLib;
}

interface WebkitDocument extends Document {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
}

interface WebkitElement extends HTMLElement {
  webkitRequestFullscreen?: () => Promise<void> | void;
}

const PDFJS_CDN = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
const PDFJS_WORKER_CDN =
  'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

let pdfJsLoadPromise: Promise<PdfJsLib> | null = null;

function loadPdfJs(): Promise<PdfJsLib> {
  const win = window as WindowWithPdfJs;
  if (win.pdfjsLib) {
    win.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER_CDN;
    return Promise.resolve(win.pdfjsLib);
  }
  if (pdfJsLoadPromise) return pdfJsLoadPromise;

  pdfJsLoadPromise = new Promise<PdfJsLib>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = PDFJS_CDN;
    script.async = true;
    script.crossOrigin = 'anonymous';
    script.onload = () => {
      if (win.pdfjsLib) {
        win.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER_CDN;
        resolve(win.pdfjsLib);
      } else {
        pdfJsLoadPromise = null;
        reject(new Error('pdf.js introuvable après chargement'));
      }
    };
    script.onerror = () => {
      pdfJsLoadPromise = null;
      reject(new Error('Impossible de charger pdf.js'));
    };
    document.head.appendChild(script);
  });

  return pdfJsLoadPromise;
}

async function enterNativeFullscreen(): Promise<void> {
  const el = document.documentElement as WebkitElement;
  try {
    if (el.requestFullscreen) {
      await el.requestFullscreen();
    } else if (el.webkitRequestFullscreen) {
      await el.webkitRequestFullscreen();
    }
  } catch {
    // CSS fixed inset-0 w-screen h-[100dvh] fullscreen stays active as fallback
  }
}

async function exitNativeFullscreen(): Promise<void> {
  const doc = document as WebkitDocument;
  try {
    if (doc.fullscreenElement || doc.webkitFullscreenElement) {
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
  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pdfDocRef = useRef<PdfDocumentProxy | null>(null);
  const renderTaskRef = useRef<PdfRenderTask | null>(null);
  const controlsTimerRef = useRef<number | null>(null);
  const flashTimerRef = useRef<number | null>(null);

  const safeInitialZoom = Math.max(60, Math.min(200, Number(initialZoom) || 100));
  const [zoom, setZoom] = useState(safeInitialZoom);
  const [fullscreen, setFullscreen] = useState(false);
  const [busy, setBusy] = useState(false);

  // Sync default zoom from Profil whenever opening a partition or changing the setting
  useEffect(() => {
    setZoom(Math.max(60, Math.min(200, Number(initialZoom) || 100)));
  }, [initialZoom, url]);

  // Two-finger pinch-to-zoom gesture ref (normal mode)
  const pinchStartRef = useRef<{ dist: number; zoom: number } | null>(null);

  // pdf.js state
  const [renderMode, setRenderMode] = useState<'loading' | 'canvas' | 'iframe'>('loading');
  const [currentPage, setCurrentPage] = useState(1);
  const [numPages, setNumPages] = useState(0);
  const [containerSize, setContainerSize] = useState({ width: 0, height: 0 });

  // Fullscreen tap controls & visual feedback
  const [controlsVisible, setControlsVisible] = useState(true);
  const [tapFeedback, setTapFeedback] = useState<'prev' | 'next' | null>(null);

  const safeUrl = isSafeHttpUrl(url) ? url : '';
  const { embedUrl, directUrl, isDrive } = formatPdfEmbedUrl(safeUrl);

  const scheduleHideControls = useCallback(() => {
    if (controlsTimerRef.current) {
      window.clearTimeout(controlsTimerRef.current);
    }
    controlsTimerRef.current = window.setTimeout(() => {
      setControlsVisible(false);
    }, 2600);
  }, []);

  const revealControlsBriefly = useCallback(() => {
    setControlsVisible(true);
    scheduleHideControls();
  }, [scheduleHideControls]);

  const toggleCenterControls = useCallback(() => {
    setControlsVisible((prev) => {
      const next = !prev;
      if (controlsTimerRef.current) {
        window.clearTimeout(controlsTimerRef.current);
      }
      if (next) {
        controlsTimerRef.current = window.setTimeout(() => {
          setControlsVisible(false);
        }, 2600);
      }
      return next;
    });
  }, []);

  const triggerTapFeedback = useCallback((dir: 'prev' | 'next') => {
    if (flashTimerRef.current) {
      window.clearTimeout(flashTimerRef.current);
    }
    setTapFeedback(dir);
    flashTimerRef.current = window.setTimeout(() => {
      setTapFeedback(null);
    }, 260);
  }, []);

  const goToPrevPage = useCallback(() => {
    setCurrentPage((prev) => {
      if (prev <= 1) return prev;
      triggerTapFeedback('prev');
      revealControlsBriefly();
      return prev - 1;
    });
  }, [revealControlsBriefly, triggerTapFeedback]);

  const goToNextPage = useCallback(() => {
    setCurrentPage((prev) => {
      if (numPages > 0 && prev >= numPages) return prev;
      triggerTapFeedback('next');
      revealControlsBriefly();
      return prev + 1;
    });
  }, [numPages, revealControlsBriefly, triggerTapFeedback]);

  // Load PDF document via pdf.js (checks offline Cache API first, falls back cleanly to iframe on CORS)
  useEffect(() => {
    let cancelled = false;

    const loadDocument = async () => {
      if (!safeUrl) {
        setRenderMode('iframe');
        return;
      }

      setRenderMode('loading');
      setCurrentPage(1);
      setNumPages(0);

      if (pdfDocRef.current) {
        try {
          await pdfDocRef.current.destroy();
        } catch {
          // ignore
        }
        pdfDocRef.current = null;
      }

      try {
        const pdfjsLib = await loadPdfJs();
        let buffer: ArrayBuffer | null = null;

        // Try readable cached bytes first for instant offline stage rendering
        if (typeof caches !== 'undefined' && directUrl) {
          try {
            const cache = await caches.open(PARTITIONS_CACHE_NAME);
            const cachedResp =
              (await cache.match(directUrl)) || (await cache.match(safeUrl));
            if (cachedResp && cachedResp.ok && cachedResp.type !== 'opaque') {
              buffer = await cachedResp.arrayBuffer();
            }
          } catch {
            // ignore cache lookup error
          }
        }

        const loadingTask = buffer
          ? pdfjsLib.getDocument({ data: buffer })
          : pdfjsLib.getDocument(directUrl || safeUrl);

        const doc = await loadingTask.promise;
        if (cancelled) {
          await doc.destroy();
          return;
        }
        pdfDocRef.current = doc;
        setNumPages(doc.numPages);
        setRenderMode('canvas');
      } catch {
        // Fallback to iframe (e.g., Google Drive CORS restriction)
        if (!cancelled) {
          setRenderMode('iframe');
        }
      }
    };

    loadDocument();

    return () => {
      cancelled = true;
      if (renderTaskRef.current) {
        try {
          renderTaskRef.current.cancel();
        } catch {
          // ignore
        }
        renderTaskRef.current = null;
      }
    };
  }, [safeUrl, directUrl]);

  // Clean up pdf doc and timers on unmount
  useEffect(() => {
    return () => {
      if (controlsTimerRef.current) window.clearTimeout(controlsTimerRef.current);
      if (flashTimerRef.current) window.clearTimeout(flashTimerRef.current);
      if (pdfDocRef.current) {
        try {
          pdfDocRef.current.destroy();
        } catch {
          // ignore
        }
        pdfDocRef.current = null;
      }
    };
  }, []);

  // Track container dimensions reactively (portrait / landscape rotation & window resize)
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;

    const measure = () => {
      setContainerSize({
        width: el.clientWidth || window.innerWidth,
        height: el.clientHeight || window.innerHeight,
      });
    };

    measure();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    if (ro) ro.observe(el);
    window.addEventListener('resize', measure);
    window.addEventListener('orientationchange', measure);

    return () => {
      if (ro) ro.disconnect();
      window.removeEventListener('resize', measure);
      window.removeEventListener('orientationchange', measure);
    };
  }, [fullscreen, renderMode]);

  // Render active page to high-DPI canvas proportionally fitted to container (object-fit: contain)
  useEffect(() => {
    if (renderMode !== 'canvas' || !pdfDocRef.current || !canvasRef.current) return;
    if (containerSize.width <= 0 || containerSize.height <= 0) return;

    let cancelled = false;

    const renderPage = async () => {
      if (renderTaskRef.current) {
        try {
          renderTaskRef.current.cancel();
        } catch {
          // ignore
        }
        renderTaskRef.current = null;
      }

      try {
        const doc = pdfDocRef.current;
        if (!doc) return;
        const page = await doc.getPage(currentPage);
        if (cancelled || !canvasRef.current) return;

        const baseViewport = page.getViewport({ scale: 1 });
        // Proportional contain fit to container (zero clipping, zero horizontal scroll)
        const fitScale = Math.min(
          containerSize.width / baseViewport.width,
          containerSize.height / baseViewport.height
        );
        const appliedScale = fullscreen ? fitScale : fitScale * (zoom / 100);
        const dpr = Math.min(window.devicePixelRatio || 1, 3);

        const cssViewport = page.getViewport({ scale: appliedScale });
        const renderViewport = page.getViewport({ scale: appliedScale * dpr });

        const canvas = canvasRef.current;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        canvas.width = Math.max(1, Math.floor(renderViewport.width));
        canvas.height = Math.max(1, Math.floor(renderViewport.height));
        canvas.style.width = `${Math.floor(cssViewport.width)}px`;
        canvas.style.height = `${Math.floor(cssViewport.height)}px`;

        const task = page.render({
          canvasContext: ctx,
          viewport: renderViewport,
        });
        renderTaskRef.current = task;
        await task.promise;
        if (renderTaskRef.current === task) {
          renderTaskRef.current = null;
        }
      } catch {
        // Render was cancelled or interrupted by rapid page turn
      }
    };

    renderPage();

    return () => {
      cancelled = true;
    };
  }, [renderMode, currentPage, containerSize, fullscreen, zoom]);

  // Keep React state synced with native browser Fullscreen API & keyboard shortcuts
  useEffect(() => {
    const doc = document as WebkitDocument;
    const handleFsChange = () => {
      const nativeFs = Boolean(doc.fullscreenElement || doc.webkitFullscreenElement);
      setFullscreen(nativeFs);
      if (nativeFs) {
        revealControlsBriefly();
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight' || e.key === 'PageDown') {
        goToNextPage();
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        goToPrevPage();
      } else if (e.key === 'Escape' && fullscreen) {
        setFullscreen(false);
        setControlsVisible(true);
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
  }, [fullscreen, goToNextPage, goToPrevPage, revealControlsBriefly]);

  const enterFullscreen = async () => {
    setFullscreen(true);
    revealControlsBriefly();
    await enterNativeFullscreen();
  };

  const exitFullscreen = async () => {
    setFullscreen(false);
    setControlsVisible(true);
    if (controlsTimerRef.current) window.clearTimeout(controlsTimerRef.current);
    await exitNativeFullscreen();
  };

  const handleClose = async () => {
    await exitNativeFullscreen();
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

  const iframeSrc = isDrive
    ? embedUrl
    : `${embedUrl}#page=${currentPage}&view=Fit&toolbar=0&navpanes=0`;

  const iframeScale = fullscreen ? 1 : zoom / 100;
  const hasStageSize = containerSize.width > 0 && containerSize.height > 0;

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (fullscreen || e.touches.length !== 2) return;
    const dx = e.touches[0].clientX - e.touches[1].clientX;
    const dy = e.touches[0].clientY - e.touches[1].clientY;
    pinchStartRef.current = { dist: Math.hypot(dx, dy), zoom };
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (fullscreen || e.touches.length !== 2 || !pinchStartRef.current) return;
    const dx = e.touches[0].clientX - e.touches[1].clientX;
    const dy = e.touches[0].clientY - e.touches[1].clientY;
    const dist = Math.hypot(dx, dy);
    if (pinchStartRef.current.dist > 0) {
      const nextZoom = Math.round(
        Math.max(60, Math.min(200, pinchStartRef.current.zoom * (dist / pinchStartRef.current.dist)))
      );
      setZoom(nextZoom);
    }
  };

  const handleTouchEnd = () => {
    pinchStartRef.current = null;
  };

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col w-screen h-[100dvh] bg-[#0a0a0b] text-white overflow-hidden select-none"
      role="dialog"
      aria-modal="true"
      aria-label={`Lecteur PDF : ${title}`}
    >
      {/* Top Toolbar (completely hidden in fullscreen mode) */}
      {!fullscreen && (
        <div className="flex items-center justify-between gap-2 px-3 sm:px-4 min-h-[56px] border-b border-neutral-800 bg-[#0a0a0b] shrink-0 pt-safe">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 text-xs text-neutral-400">
              {numero !== undefined && (
                <span className="font-mono-num font-bold text-[#facc15]">#{numero}</span>
              )}
              <span className="truncate">{pupitreLabel}</span>
              {renderMode === 'canvas' && numPages > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-num text-neutral-200 font-semibold">
                    {currentPage} / {numPages}
                  </span>
                </>
              )}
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
              onClick={enterFullscreen}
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

      {/* Adaptive PDF Stage (fills all space between bars in normal mode; true 100vw x 100dvh in fullscreen) */}
      <div
        ref={stageRef}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        className={`relative flex-1 w-full min-h-0 flex ${
          fullscreen
            ? 'bg-[#0a0a0b] items-center justify-center overflow-hidden p-0 m-0'
            : 'bg-neutral-900 overflow-auto p-0 m-0'
        }`}
      >
        {!safeUrl ? (
          <div className="m-auto p-6 text-center">
            <p className="font-display text-2xl font-bold text-white">
              URL de partition invalide
            </p>
            <p className="mt-2 text-sm text-neutral-400">
              Vérifiez le lien PDF (https://) dans votre Google Sheet.
            </p>
          </div>
        ) : renderMode === 'loading' ? (
          <div className="m-auto flex flex-col items-center gap-3 text-neutral-300">
            <div className="w-8 h-8 rounded-full border-2 border-[#facc15] border-t-transparent animate-spin" />
            <span className="text-xs font-medium">Chargement de la partition…</span>
          </div>
        ) : renderMode === 'canvas' ? (
          <canvas
            ref={canvasRef}
            className={`block bg-white shrink-0 ${
              fullscreen ? 'max-w-full max-h-full shadow-none' : 'm-auto shadow-lg'
            }`}
          />
        ) : fullscreen ? (
          <iframe
            key={`${iframeSrc}-fs`}
            src={iframeSrc}
            title={`Partition ${title} - ${pupitreLabel}`}
            className="w-full h-full border-0 bg-white block"
            allow="autoplay; fullscreen"
            allowFullScreen
          />
        ) : hasStageSize ? (
          <div
            className="m-auto relative shrink-0"
            style={{
              width: `${Math.round(containerSize.width * iframeScale)}px`,
              height: `${Math.round(containerSize.height * iframeScale)}px`,
            }}
          >
            <iframe
              key={`${iframeSrc}-normal`}
              src={iframeSrc}
              title={`Partition ${title} - ${pupitreLabel}`}
              className="absolute top-0 left-0 border-0 bg-white block"
              style={{
                width: `${containerSize.width}px`,
                height: `${containerSize.height}px`,
                transform: `scale(${iframeScale})`,
                transformOrigin: 'top left',
              }}
              allow="autoplay; fullscreen"
              allowFullScreen
            />
          </div>
        ) : (
          <iframe
            key={`${iframeSrc}-init`}
            src={iframeSrc}
            title={`Partition ${title} - ${pupitreLabel}`}
            className="w-full h-full border-0 bg-white block"
            allow="autoplay; fullscreen"
            allowFullScreen
          />
        )}

        {/* Fullscreen Invisible Tactile Zones: 35% Left (Prev) | 30% Center (Toggle Controls) | 35% Right (Next) */}
        {fullscreen && safeUrl && (
          <div className="absolute inset-0 z-20 flex touch-manipulation">
            <button
              type="button"
              onClick={goToPrevPage}
              aria-label="Page précédente"
              className="w-[35%] h-full bg-transparent border-0 outline-none focus:outline-none active:bg-white/5 transition-colors"
            />
            <button
              type="button"
              onClick={toggleCenterControls}
              aria-label="Afficher ou masquer les contrôles"
              className="w-[30%] h-full bg-transparent border-0 outline-none focus:outline-none"
            />
            <button
              type="button"
              onClick={goToNextPage}
              aria-label="Page suivante"
              className="w-[35%] h-full bg-transparent border-0 outline-none focus:outline-none active:bg-white/5 transition-colors"
            />
          </div>
        )}

        {/* Brief Tap Flash Indicator (Left / Right) */}
        {fullscreen && tapFeedback && (
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute top-1/2 -translate-y-1/2 z-30 w-14 h-14 rounded-full bg-black/65 text-[#facc15] flex items-center justify-center backdrop-blur-xs ${
              tapFeedback === 'prev' ? 'left-5' : 'right-5'
            }`}
          >
            {tapFeedback === 'prev' ? (
              <ChevronLeft className="w-8 h-8" />
            ) : (
              <ChevronRight className="w-8 h-8" />
            )}
          </div>
        )}

        {/* Fullscreen Discreet Floating Close Button (always reachable) & Page Indicator */}
        {fullscreen && (
          <>
            <button
              type="button"
              onClick={exitFullscreen}
              aria-label="Fermer le plein écran"
              title="Fermer"
              className={`fixed top-3 right-3 z-40 min-h-[44px] px-3 rounded-full bg-[#0a0a0b]/85 text-white border border-white/25 backdrop-blur-md shadow-xl inline-flex items-center gap-1.5 text-xs font-bold hover:bg-[#facc15] hover:text-[#0a0a0b] hover:border-[#facc15] transition-opacity duration-200 pt-safe ${
                controlsVisible ? 'opacity-100' : 'opacity-35 hover:opacity-100'
              }`}
            >
              <X className="w-4 h-4 shrink-0" />
              <span>Fermer</span>
            </button>

            <div
              className={`fixed bottom-4 left-1/2 -translate-x-1/2 z-40 px-4 py-2 rounded-full bg-[#0a0a0b]/85 text-[#facc15] border border-[#facc15]/40 backdrop-blur-md font-mono-num text-sm font-bold shadow-xl pointer-events-none transition-opacity duration-200 pb-safe ${
                controlsVisible ? 'opacity-100' : 'opacity-0'
              }`}
            >
              {numPages > 0 ? `${currentPage} / ${numPages}` : `Page ${currentPage}`}
            </div>

            {controlsVisible && (
              <button
                type="button"
                onClick={exitFullscreen}
                aria-label="Réduire l'affichage"
                className="fixed top-3 left-3 z-40 min-h-[44px] min-w-[44px] rounded-full bg-[#0a0a0b]/80 text-neutral-200 border border-white/20 backdrop-blur-md flex items-center justify-center hover:text-[#facc15] transition pt-safe"
              >
                <Minimize2 className="w-4 h-4" />
              </button>
            )}
          </>
        )}
      </div>

      {/* Compact Mobile Zoom & Page Bar (hidden in fullscreen mode) */}
      {!fullscreen && (
        <div className="sm:hidden flex items-center justify-between gap-1.5 px-3 py-2 border-t border-neutral-800 bg-[#0a0a0b] pb-safe shrink-0">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(60, z - 15))}
              aria-label="Réduire le zoom"
              className="min-h-[42px] min-w-[40px] flex items-center justify-center rounded-xl bg-neutral-800 text-white"
            >
              <Minus className="w-4 h-4" />
            </button>
            <span className="font-mono-num text-xs font-bold text-[#facc15] w-11 text-center">
              {zoom}%
            </span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(200, z + 15))}
              aria-label="Augmenter le zoom"
              className="min-h-[42px] min-w-[40px] flex items-center justify-center rounded-xl bg-neutral-800 text-white"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>

          {renderMode === 'canvas' && numPages > 1 ? (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={goToPrevPage}
                disabled={currentPage <= 1}
                aria-label="Page précédente"
                className="min-h-[42px] min-w-[38px] flex items-center justify-center rounded-xl bg-neutral-800 text-white disabled:opacity-35"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="font-mono-num text-xs font-bold text-neutral-200 px-1">
                {currentPage}/{numPages}
              </span>
              <button
                type="button"
                onClick={goToNextPage}
                disabled={currentPage >= numPages}
                aria-label="Page suivante"
                className="min-h-[42px] min-w-[38px] flex items-center justify-center rounded-xl bg-neutral-800 text-white disabled:opacity-35"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={handleToggleOffline}
              disabled={busy || !directUrl}
              className={`min-h-[42px] px-3.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition ${
                isCached
                  ? 'bg-neutral-800 text-red-400 border border-neutral-700'
                  : 'bg-[#facc15] text-[#0a0a0b]'
              }`}
            >
              {isCached ? (
                <>
                  <Trash2 className="w-4 h-4" />
                  <span>Retirer</span>
                </>
              ) : (
                <>
                  <Download className="w-4 h-4" />
                  <span>Hors-ligne</span>
                </>
              )}
            </button>
          )}
        </div>
      )}
    </div>
  );
};
