import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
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

function clampZoom(val: number): number {
  const num = Number(val);
  if (!Number.isFinite(num)) return 100;
  return Math.max(60, Math.min(200, Math.round(num)));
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
  const flashTimerRef = useRef<number | null>(null);
  const pageBadgeTimerRef = useRef<number | null>(null);
  const resizeTimerRef = useRef<number | null>(null);
  const pointerDownRef = useRef<{ x: number; y: number; t: number } | null>(null);
  const pinchStartRef = useRef<{ dist: number; zoom: number } | null>(null);

  const [zoom, setZoom] = useState<number>(() => clampZoom(initialZoom));
  const [barsHidden, setBarsHidden] = useState(false);
  const [busy, setBusy] = useState(false);

  // pdf.js rendering state
  const [renderMode, setRenderMode] = useState<'loading' | 'canvas' | 'iframe'>('loading');
  const [currentPage, setCurrentPage] = useState(1);
  const [numPages, setNumPages] = useState(0);
  const [stageSize, setStageSize] = useState<{ width: number; height: number }>({
    width: 0,
    height: 0,
  });
  const [tapFeedback, setTapFeedback] = useState<'prev' | 'next' | null>(null);
  const [pageBadgeVisible, setPageBadgeVisible] = useState(false);

  const safeUrl = isSafeHttpUrl(url) ? url : '';
  const { embedUrl, directUrl, isDrive } = formatPdfEmbedUrl(safeUrl);

  // Apply Profil default zoom whenever opening a new partition
  useEffect(() => {
    setZoom(clampZoom(initialZoom));
  }, [initialZoom, url]);

  // Measure outer stage box using getBoundingClientRect (immune to scrollbar toggling loops!)
  const measureStage = useCallback(() => {
    const el = stageRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const nextW = Math.floor(rect.width);
    const nextH = Math.floor(rect.height);
    if (nextW <= 0 || nextH <= 0) return;

    setStageSize((prev) => {
      // Ignore sub-2px jitter so the PDF never vibrates/oscillates
      if (Math.abs(prev.width - nextW) < 2 && Math.abs(prev.height - nextH) < 2) {
        return prev;
      }
      return { width: nextW, height: nextH };
    });
  }, []);

  // Measure synchronously on mount and whenever bars are shown/hidden (plus one rAF for settled flex layout)
  useLayoutEffect(() => {
    measureStage();
    const raf = window.requestAnimationFrame(measureStage);
    if (zoom <= 100 && stageRef.current) {
      stageRef.current.scrollTop = 0;
      stageRef.current.scrollLeft = 0;
    }
    return () => window.cancelAnimationFrame(raf);
  }, [measureStage, barsHidden, zoom]);

  // Debounced window resize & orientation change listener only
  useEffect(() => {
    const onResize = () => {
      if (resizeTimerRef.current) window.clearTimeout(resizeTimerRef.current);
      resizeTimerRef.current = window.setTimeout(measureStage, 120);
    };
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    return () => {
      if (resizeTimerRef.current) window.clearTimeout(resizeTimerRef.current);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
    };
  }, [measureStage]);

  const triggerTapFeedback = useCallback((dir: 'prev' | 'next') => {
    if (flashTimerRef.current) window.clearTimeout(flashTimerRef.current);
    setTapFeedback(dir);
    flashTimerRef.current = window.setTimeout(() => {
      setTapFeedback(null);
    }, 240);

    if (pageBadgeTimerRef.current) window.clearTimeout(pageBadgeTimerRef.current);
    setPageBadgeVisible(true);
    pageBadgeTimerRef.current = window.setTimeout(() => {
      setPageBadgeVisible(false);
    }, 1500);
  }, []);

  const canGoPrev = currentPage > 1;
  const canGoNext = numPages > 0 ? currentPage < numPages : !isDrive;

  const goToPrevPage = useCallback(() => {
    setCurrentPage((prev) => {
      if (prev <= 1) return prev;
      triggerTapFeedback('prev');
      return prev - 1;
    });
  }, [triggerTapFeedback]);

  const goToNextPage = useCallback(() => {
    setCurrentPage((prev) => {
      if (numPages > 0 && prev >= numPages) return prev;
      if (numPages === 0 && isDrive) return prev;
      triggerTapFeedback('next');
      return prev + 1;
    });
  }, [isDrive, numPages, triggerTapFeedback]);

  // Load PDF document via pdf.js (offline Cache API first, seamless iframe fallback on CORS)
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

        if (typeof caches !== 'undefined' && directUrl) {
          try {
            const cache = await caches.open(PARTITIONS_CACHE_NAME);
            const cachedResp =
              (await cache.match(directUrl)) || (await cache.match(safeUrl));
            if (cachedResp && cachedResp.ok && cachedResp.type !== 'opaque') {
              buffer = await cachedResp.arrayBuffer();
            }
          } catch {
            // ignore cache error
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
        // Fallback to iframe (e.g. Google Drive CORS restriction)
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

  // Clean up pdf.js doc & timers on unmount
  useEffect(() => {
    return () => {
      if (flashTimerRef.current) window.clearTimeout(flashTimerRef.current);
      if (pageBadgeTimerRef.current) window.clearTimeout(pageBadgeTimerRef.current);
      if (resizeTimerRef.current) window.clearTimeout(resizeTimerRef.current);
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

  // Render active page on high-DPI canvas with stable adaptive centering & real zoom
  useEffect(() => {
    if (renderMode !== 'canvas' || !pdfDocRef.current || !canvasRef.current) return;
    if (stageSize.width <= 0 || stageSize.height <= 0) return;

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
        // Leave 2px safety margin so 100% never spawns a scrollbar oscillation
        const fitScale = Math.min(
          Math.max(10, stageSize.width - 2) / baseViewport.width,
          Math.max(10, stageSize.height - 2) / baseViewport.height
        );
        const appliedScale = fitScale * (zoom / 100);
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
        // Render was cancelled due to quick page turn or zoom change
      }
    };

    renderPage();

    return () => {
      cancelled = true;
    };
  }, [renderMode, currentPage, stageSize, zoom]);

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight' || e.key === 'PageDown') {
        goToNextPage();
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        goToPrevPage();
      } else if (e.key === 'Escape') {
        if (barsHidden) setBarsHidden(false);
        else onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [barsHidden, goToNextPage, goToPrevPage, onClose]);

  const handleToggleOffline = async () => {
    if (!directUrl) return;
    setBusy(true);
    try {
      await onCacheToggle(directUrl, isCached);
    } finally {
      setBusy(false);
    }
  };

  // Edge tap/click handlers that ignore drags/scrolls
  const handleEdgePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    pointerDownRef.current = { x: e.clientX, y: e.clientY, t: Date.now() };
  };

  const handleEdgePointerUp = (
    dir: 'prev' | 'next',
    e: React.PointerEvent<HTMLButtonElement>
  ) => {
    const start = pointerDownRef.current;
    pointerDownRef.current = null;
    if (!start) return;
    const dx = Math.abs(e.clientX - start.x);
    const dy = Math.abs(e.clientY - start.y);
    const dt = Date.now() - start.t;
    if (dx < 10 && dy < 10 && dt < 450) {
      if (dir === 'prev') goToPrevPage();
      else goToNextPage();
    }
  };

  // Two-finger pinch-to-zoom (canvas & iframe stage)
  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 2) return;
    const dx = e.touches[0].clientX - e.touches[1].clientX;
    const dy = e.touches[0].clientY - e.touches[1].clientY;
    pinchStartRef.current = { dist: Math.hypot(dx, dy), zoom };
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 2 || !pinchStartRef.current) return;
    const dx = e.touches[0].clientX - e.touches[1].clientX;
    const dy = e.touches[0].clientY - e.touches[1].clientY;
    const dist = Math.hypot(dx, dy);
    if (pinchStartRef.current.dist > 0) {
      setZoom(clampZoom(pinchStartRef.current.zoom * (dist / pinchStartRef.current.dist)));
    }
  };

  const handleTouchEnd = () => {
    pinchStartRef.current = null;
  };

  const iframeSrc = isDrive
    ? embedUrl
    : `${embedUrl}#page=${currentPage}&view=Fit&toolbar=0&navpanes=0`;

  const scale = zoom / 100;
  const isScaledIframe = zoom !== 100 && stageSize.width > 0 && stageSize.height > 0;
  const isMultiPage = numPages > 1;
  const showEdgeZones = safeUrl && renderMode !== 'loading' && (numPages > 1 || (!isDrive && renderMode === 'iframe'));

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col w-screen h-[100dvh] bg-[#0a0a0b] text-white overflow-hidden select-none"
      role="dialog"
      aria-modal="true"
      aria-label={`Lecteur PDF : ${title}`}
    >
      {/* Thin outer marginal strip when bars are hidden (NEVER overlaps sheet music staves) */}
      {barsHidden && (
        <div
          key="pdf-mini-bar"
          className="h-9 px-3 bg-[#0a0a0b] border-b border-white/10 flex items-center justify-between gap-2 shrink-0 pt-safe z-30"
        >
          <button
            type="button"
            onClick={() => setBarsHidden(false)}
            aria-label="Afficher les barres"
            title="Afficher les barres"
            className="h-7 px-2 rounded-md inline-flex items-center gap-1.5 text-[11px] font-semibold text-neutral-300 opacity-65 hover:opacity-100 hover:text-[#facc15]"
          >
            <Eye className="w-3.5 h-3.5 shrink-0" />
            <span>Barres</span>
          </button>

          <div className="flex items-center gap-2">
            {isMultiPage && (
              <span className="font-mono-num text-[11px] text-neutral-400 opacity-75 whitespace-nowrap">
                Page {currentPage} / {numPages}
              </span>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Fermer la partition"
              title="Fermer"
              className="h-7 w-7 rounded-md inline-flex items-center justify-center text-neutral-300 opacity-65 hover:opacity-100 hover:text-[#facc15]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Top Toolbar (hidden cleanly when barsHidden is true) */}
      {!barsHidden && (
        <div
          key="pdf-top-bar"
          className="flex items-center justify-between gap-2 px-3 sm:px-4 min-h-[56px] border-b border-neutral-800 bg-[#0a0a0b] shrink-0 pt-safe z-30"
        >
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 text-xs text-neutral-400">
              {numero !== undefined && (
                <span className="font-mono-num font-bold text-[#facc15]">#{numero}</span>
              )}
              <span className="truncate">{pupitreLabel}</span>
              {isMultiPage && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-num text-neutral-200 font-semibold whitespace-nowrap">
                    Page {currentPage} / {numPages}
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
              onClick={() => setZoom((z) => clampZoom(z - 15))}
              aria-label="Réduire le zoom"
              className="hidden sm:flex min-h-[42px] min-w-[42px] items-center justify-center rounded-xl text-neutral-300 hover:bg-neutral-800"
            >
              <Minus className="w-4 h-4" />
            </button>
            <span className="hidden sm:inline-block font-mono-num text-xs font-bold text-neutral-300 w-11 text-center">
              {zoom}%
            </span>
            <button
              type="button"
              onClick={() => setZoom((z) => clampZoom(z + 15))}
              aria-label="Augmenter le zoom"
              className="hidden sm:flex min-h-[42px] min-w-[42px] items-center justify-center rounded-xl text-neutral-300 hover:bg-neutral-800"
            >
              <Plus className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={handleToggleOffline}
              disabled={busy || !directUrl}
              aria-label={isCached ? 'Retirer du hors-ligne' : 'Enregistrer hors-ligne'}
              className={`min-h-[42px] min-w-[42px] flex items-center justify-center rounded-xl ${
                isCached
                  ? 'text-[#facc15] hover:bg-neutral-800'
                  : 'text-neutral-300 hover:bg-neutral-800'
              }`}
            >
              {isCached ? <CheckCircle2 className="w-5 h-5" /> : <Download className="w-5 h-5" />}
            </button>

            {/* Replace diagonal fullscreen button with Hide/Show Bars button */}
            <button
              type="button"
              onClick={() => setBarsHidden(true)}
              aria-label="Masquer les barres"
              title="Masquer les barres"
              className="min-h-[42px] min-w-[42px] flex items-center justify-center rounded-xl text-[#facc15] hover:bg-neutral-800"
            >
              <EyeOff className="w-5 h-5" />
            </button>

            {safeUrl && (
              <a
                href={safeUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Ouvrir le PDF dans un nouvel onglet"
                className="hidden sm:flex min-h-[42px] min-w-[42px] items-center justify-center rounded-xl text-neutral-300 hover:bg-neutral-800"
              >
                <ExternalLink className="w-5 h-5" />
              </a>
            )}

            <button
              type="button"
              onClick={onClose}
              aria-label="Fermer la partition"
              className="min-h-[42px] min-w-[42px] flex items-center justify-center rounded-xl bg-neutral-800 text-white hover:bg-[#facc15] hover:text-[#0a0a0b] ml-0.5"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>
      )}

      {/* Stable Centered PDF Stage (fits 100% height+width at zoom=100, always centered, smooth scroll >100%) */}
      <div
        key="pdf-stage"
        ref={stageRef}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        className={`relative flex-1 w-full min-h-0 bg-neutral-900 p-0 m-0 ${
          zoom <= 100 ? 'overflow-hidden flex items-center justify-center' : 'overflow-auto'
        }`}
      >
        <div
          className={
            zoom <= 100
              ? 'w-full h-full flex items-center justify-center p-1 box-border'
              : 'min-w-full min-h-full flex p-1 box-border'
          }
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
              className={`block m-auto bg-white shrink-0 shadow-lg ${
                zoom <= 100 ? 'max-w-full max-h-full' : ''
              }`}
            />
          ) : (
            <div
              className="m-auto relative shrink-0"
              style={
                isScaledIframe
                  ? {
                      width: `${Math.floor(stageSize.width * scale)}px`,
                      height: `${Math.floor(stageSize.height * scale)}px`,
                    }
                  : { width: '100%', height: '100%', minHeight: '100%' }
              }
            >
              <iframe
                key={iframeSrc}
                src={iframeSrc}
                title={`Partition ${title} - ${pupitreLabel}`}
                className="border-0 bg-white block"
                style={
                  isScaledIframe
                    ? {
                        position: 'absolute',
                        top: 0,
                        left: 0,
                        width: `${stageSize.width}px`,
                        height: `${stageSize.height}px`,
                        transform: `scale(${scale})`,
                        transformOrigin: 'top left',
                      }
                    : { width: '100%', height: '100%' }
                }
                allow="autoplay"
              />
            </div>
          )}
        </div>

        {/* Edge-only tactile page turn zones (never block center scrolling or toolbar menus) */}
        {showEdgeZones && (
          <>
            <button
              type="button"
              onPointerDown={handleEdgePointerDown}
              onPointerUp={(e) => handleEdgePointerUp('prev', e)}
              disabled={!canGoPrev}
              aria-label="Page précédente"
              className="fixed left-0 z-20 w-[16%] sm:w-[12%] max-w-[104px] bg-transparent border-0 outline-none focus:outline-none disabled:pointer-events-none active:bg-white/10"
              style={{
                top: barsHidden ? '36px' : '56px',
                bottom: barsHidden ? 0 : '58px',
                touchAction: 'manipulation',
              }}
            />
            <button
              type="button"
              onPointerDown={handleEdgePointerDown}
              onPointerUp={(e) => handleEdgePointerUp('next', e)}
              disabled={!canGoNext}
              aria-label="Page suivante"
              className="fixed right-0 z-20 w-[16%] sm:w-[12%] max-w-[104px] bg-transparent border-0 outline-none focus:outline-none disabled:pointer-events-none active:bg-white/10"
              style={{
                top: barsHidden ? '36px' : '56px',
                bottom: barsHidden ? 0 : '58px',
                touchAction: 'manipulation',
              }}
            />
          </>
        )}

        {/* Brief chevron feedback on page turn */}
        {tapFeedback && (
          <div
            aria-hidden="true"
            className={`pointer-events-none fixed top-1/2 -translate-y-1/2 z-30 w-12 h-12 rounded-full bg-black/70 text-[#facc15] flex items-center justify-center ${
              tapFeedback === 'prev' ? 'left-4' : 'right-4'
            }`}
          >
            {tapFeedback === 'prev' ? (
              <ChevronLeft className="w-7 h-7" />
            ) : (
              <ChevronRight className="w-7 h-7" />
            )}
          </div>
        )}

        {/* Transient page badge shown briefly ONLY on page change when multiple pages exist */}
        {isMultiPage && pageBadgeVisible && (
          <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 px-3 py-1 rounded-full bg-[#0a0a0b]/85 text-[#facc15] border border-[#facc15]/35 font-mono-num text-xs font-bold shadow-lg pointer-events-none pb-safe">
            Page {currentPage} / {numPages}
          </div>
        )}
      </div>

      {/* Compact Mobile Zoom & Page Bar (hidden when barsHidden is true) */}
      {!barsHidden && (
        <div
          key="pdf-bottom-bar"
          className="sm:hidden flex items-center justify-between gap-1.5 px-3 py-2 border-t border-neutral-800 bg-[#0a0a0b] pb-safe shrink-0 z-30"
        >
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setZoom((z) => clampZoom(z - 15))}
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
              onClick={() => setZoom((z) => clampZoom(z + 15))}
              aria-label="Augmenter le zoom"
              className="min-h-[42px] min-w-[40px] flex items-center justify-center rounded-xl bg-neutral-800 text-white"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>

          {isMultiPage ? (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={goToPrevPage}
                disabled={!canGoPrev}
                aria-label="Page précédente"
                className="min-h-[42px] min-w-[38px] flex items-center justify-center rounded-xl bg-neutral-800 text-white disabled:opacity-35"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="font-mono-num text-xs font-bold text-neutral-200 px-1 whitespace-nowrap">
                {currentPage}/{numPages}
              </span>
              <button
                type="button"
                onClick={goToNextPage}
                disabled={!canGoNext}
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
              className={`min-h-[42px] px-3.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 ${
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
