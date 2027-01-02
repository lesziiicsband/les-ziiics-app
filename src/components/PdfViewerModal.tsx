import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  Loader2,
  Maximize2,
  Minus,
  Pause,
  Pencil,
  Play,
  Plus,
  RotateCw,
  ScrollText,
  Square,
  Trash2,
  Volume2,
  WifiOff,
  X,
} from 'lucide-react';
import { formatPdfEmbedUrl, getExternalPdfFallbackUrl, isSafeHttpUrl } from '../lib/constants';
import {
  fetchPdfViaAppsScript,
  getCachedPdfBlob,
  storeVerifiedPdfBlob,
  type PdfCacheMeta,
} from '../lib/pdfCache';
import { formatAudioTime, useBandAudio } from '../lib/useBandAudio';
import { useWakeLock } from '../lib/useWakeLock';
import { AudioPlayButton } from './AudioPlayButton';

interface PdfViewerModalProps {
  title: string;
  numero?: number;
  pieceId?: string;
  pupitreLabel: string;
  url: string;
  paroles?: string;
  audioUrl?: string;
  showLyricsToggle?: boolean;
  initialZoom: number;
  isCached: boolean;
  onCacheToggle: (url: string, currentlyCached: boolean, meta?: PdfCacheMeta) => Promise<void>;
  onPdfCached?: () => Promise<void> | void;
  onEditPiece?: () => void;
  onClose: () => void;
}

const LYRICS_FONT_SIZES = [
  'text-base leading-relaxed',
  'text-lg leading-relaxed',
  'text-xl sm:text-2xl leading-relaxed',
  'text-2xl sm:text-3xl leading-snug',
  'text-3xl sm:text-4xl leading-snug',
] as const;

interface PdfPageViewport {
  width: number;
  height: number;
}

interface PdfRenderTask {
  promise: Promise<void>;
  cancel: () => void;
}

interface PdfPageProxy {
  rotate?: number;
  getViewport: (params: { scale: number; rotation?: number }) => PdfPageViewport;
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

function getViewportMetrics(): { isLandscape: boolean; width: number; height: number } {
  if (typeof window === 'undefined') return { isLandscape: false, width: 390, height: 800 };
  const vv = window.visualViewport;
  const useVv =
    Boolean(vv && vv.width > 0 && vv.height > 0 && (!vv.scale || Math.abs(vv.scale - 1) < 0.05));
  const width = Math.round(useVv && vv ? vv.width : window.innerWidth);
  const height = Math.round(useVv && vv ? vv.height : window.innerHeight);
  const dimsLandscape = width > height;
  const screenOrient = window.screen?.orientation;
  const orientType = screenOrient?.type;
  const orientAngle = typeof screenOrient?.angle === 'number' ? Math.abs(screenOrient.angle) : undefined;
  const screenLandscape =
    typeof orientType === 'string' && orientType.length > 0
      ? orientType.startsWith('landscape')
      : typeof orientAngle === 'number'
      ? orientAngle === 90 || orientAngle === 270
      : undefined;
  const mqLandscape = window.matchMedia?.('(orientation: landscape)').matches;
  const isLandscape =
    width > 0 && height > 0 && Math.abs(width - height) > 10
      ? dimsLandscape
      : typeof screenLandscape === 'boolean'
      ? screenLandscape
      : Boolean(mqLandscape);
  return { isLandscape, width, height };
}

type ViewerRenderMode =
  | 'loading'
  | 'canvas'
  | 'blob_iframe'
  | 'iframe'
  | 'offline_missing';

export const PdfViewerModal: React.FC<PdfViewerModalProps> = ({
  title,
  numero,
  pieceId,
  pupitreLabel,
  url,
  paroles,
  audioUrl = '',
  showLyricsToggle = true,
  initialZoom,
  isCached,
  onCacheToggle,
  onPdfCached,
  onEditPiece,
  onClose,
}) => {
  // Keep device screen awake while viewing a partition PDF
  useWakeLock(true);

  const {
    activeTrack,
    loadingTrack,
    loadingProgress,
    status: audioStatus,
    isPaused: audioIsPaused,
    currentTime: audioCurrentTime,
    duration: audioDuration,
    error: audioError,
    errorTrackId: audioErrorTrackId,
    toggleTrack: toggleAudioTrack,
    togglePause: toggleAudioPause,
    stop: stopAudio,
    seek: seekAudio,
    clearError: clearAudioError,
  } = useBandAudio();

  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pdfDocRef = useRef<PdfDocumentProxy | null>(null);
  const renderTaskRef = useRef<PdfRenderTask | null>(null);
  const objectUrlRef = useRef<string | null>(null);
  const flashTimerRef = useRef<number | null>(null);
  const resizeTimerRef = useRef<number | null>(null);
  const pointerDownRef = useRef<{ x: number; y: number; t: number } | null>(null);
  const pinchStartRef = useRef<{ dist: number; zoom: number } | null>(null);

  const savedScrollRef = useRef<{ top: number; left: number }>({ top: 0, left: 0 });
  const [zoom, setZoom] = useState<number>(() => clampZoom(initialZoom));
  const [rotation, setRotation] = useState<0 | 90 | 180 | 270>(0);
  const [barsHidden, setBarsHidden] = useState(false);
  const [showLyrics, setShowLyrics] = useState(false);
  const [lyricsSizeIdx, setLyricsSizeIdx] = useState(2);
  const [busy, setBusy] = useState(false);

  const [viewportInfo, setViewportInfo] = useState<{
    isLandscape: boolean;
    width: number;
    height: number;
  }>(() => getViewportMetrics());
  const isLandscape = viewportInfo.isLandscape;
  const isCompactLandscape = isLandscape && viewportInfo.height <= 560;
  const isLandscapeRef = useRef<boolean>(isLandscape);
  const zoomRef = useRef<number>(zoom);
  isLandscapeRef.current = isLandscape;
  zoomRef.current = zoom;

  const [renderMode, setRenderMode] = useState<ViewerRenderMode>('loading');
  const [localBlobUrl, setLocalBlobUrl] = useState<string>('');
  const [isLoadedLocally, setIsLoadedLocally] = useState<boolean>(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [numPages, setNumPages] = useState(0);
  const [stageSize, setStageSize] = useState<{
    width: number;
    height: number;
    top: number;
    bottom: number;
  }>({
    width: 0,
    height: 0,
    top: 0,
    bottom: 0,
  });
  const [tapFeedback, setTapFeedback] = useState<'prev' | 'next' | null>(null);

  const safeUrl = isSafeHttpUrl(url) ? url : '';
  const { embedUrl, directUrl, isDrive, driveId } = formatPdfEmbedUrl(safeUrl);
  const externalFallbackUrl = getExternalPdfFallbackUrl(safeUrl);
  const effectiveCached = isCached || isLoadedLocally;
  const cleanLyrics = (paroles || '').replace(/\r\n/g, '\n');
  const hasLyrics = Boolean(cleanLyrics.trim());
  const cleanAudioUrl = (audioUrl || '').trim();
  const audioKeyId = pieceId || `pdf-${numero ?? title}`;
  const currentPieceAudioTrack = cleanAudioUrl
    ? { pieceId: audioKeyId, numero, title, url: cleanAudioUrl }
    : null;
  const bannerAudioTrack = showLyricsToggle
    ? activeTrack || loadingTrack || currentPieceAudioTrack
    : null;
  const showAudioBanner = Boolean(!barsHidden && bannerAudioTrack);
  const bannerIsActiveLoaded = Boolean(
    bannerAudioTrack &&
      activeTrack &&
      activeTrack.pieceId === bannerAudioTrack.pieceId &&
      activeTrack.url === bannerAudioTrack.url &&
      audioStatus !== 'idle'
  );
  const bannerIsLoading = Boolean(
    bannerAudioTrack &&
      ((loadingTrack &&
        loadingTrack.pieceId === bannerAudioTrack.pieceId &&
        loadingTrack.url === bannerAudioTrack.url) ||
        (bannerIsActiveLoaded && audioStatus === 'loading'))
  );
  const bannerIsPlaying = Boolean(
    bannerIsActiveLoaded && audioStatus === 'playing' && !audioIsPaused
  );
  const bannerIsPaused = Boolean(
    bannerIsActiveLoaded && audioStatus === 'playing' && audioIsPaused
  );
  const bannerProgressSuffix =
    loadingProgress && loadingProgress.loaded > 0
      ? loadingProgress.total
        ? ` (${loadingProgress.loaded}/${loadingProgress.total})`
        : ` (${loadingProgress.loaded})`
      : '';
  const bannerIsTransitioning = Boolean(
    activeTrack &&
      loadingTrack &&
      audioStatus === 'playing' &&
      (loadingTrack.pieceId !== activeTrack.pieceId || loadingTrack.url !== activeTrack.url)
  );
  const showInlineAudioError = Boolean(
    cleanAudioUrl &&
      audioErrorTrackId === audioKeyId &&
      audioError
  );

  const revokeObjectUrl = useCallback(() => {
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }
  }, []);

  // Apply Profil default zoom whenever opening a new partition
  useEffect(() => {
    setZoom(clampZoom(initialZoom));
    setRotation(0);
    setShowLyrics(false);
    savedScrollRef.current = { top: 0, left: 0 };
  }, [initialZoom, url]);

  const handleRotate = useCallback(() => {
    setRotation((prev) => (((prev + 90) % 360) as 0 | 90 | 180 | 270));
  }, []);

  const handleFitReset = useCallback(() => {
    setZoom(100);
    zoomRef.current = 100;
    if (stageRef.current) {
      stageRef.current.scrollLeft = 0;
      stageRef.current.scrollTop = 0;
    }
    window.requestAnimationFrame(() => {
      if (stageRef.current) {
        const rect = stageRef.current.getBoundingClientRect();
        const nextW = Math.floor(rect.width);
        const nextH = Math.floor(rect.height);
        const nextTop = Math.max(0, Math.round(rect.top));
        const nextBottom = Math.max(0, Math.round(window.innerHeight - rect.bottom));
        if (nextW > 0 && nextH > 0) {
          setStageSize({ width: nextW, height: nextH, top: nextTop, bottom: nextBottom });
        }
      }
    });
  }, []);

  const toggleLyrics = useCallback(() => {
    setShowLyrics((prev) => {
      if (!prev && stageRef.current) {
        savedScrollRef.current = {
          top: stageRef.current.scrollTop,
          left: stageRef.current.scrollLeft,
        };
      }
      return !prev;
    });
  }, []);

  useLayoutEffect(() => {
    if (!showLyrics && stageRef.current) {
      stageRef.current.scrollTop = savedScrollRef.current.top;
      stageRef.current.scrollLeft = savedScrollRef.current.left;
    }
  }, [showLyrics]);

  const measureStage = useCallback(() => {
    const el = stageRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const nextW = Math.floor(rect.width);
    const nextH = Math.floor(rect.height);
    const nextTop = Math.max(0, Math.round(rect.top));
    const nextBottom = Math.max(0, Math.round(window.innerHeight - rect.bottom));
    if (nextW <= 0 || nextH <= 0) return;

    setStageSize((prev) => {
      if (
        Math.abs(prev.width - nextW) < 2 &&
        Math.abs(prev.height - nextH) < 2 &&
        Math.abs(prev.top - nextTop) < 2 &&
        Math.abs(prev.bottom - nextBottom) < 2
      ) {
        return prev;
      }
      return { width: nextW, height: nextH, top: nextTop, bottom: nextBottom };
    });
  }, []);

  const syncOrientation = useCallback(() => {
    if (typeof window === 'undefined') return false;
    const next = getViewportMetrics();
    const orientationChanged = isLandscapeRef.current !== next.isLandscape;
    isLandscapeRef.current = next.isLandscape;
    setViewportInfo((prev) => {
      if (
        prev.isLandscape === next.isLandscape &&
        Math.abs(prev.width - next.width) < 2 &&
        Math.abs(prev.height - next.height) < 2
      ) {
        return prev;
      }
      return next;
    });
    if (orientationChanged) {
      // Auto-refit partition cleanly on every Portrait <-> Landscape switch
      setZoom(100);
      zoomRef.current = 100;
      if (stageRef.current) {
        stageRef.current.scrollLeft = 0;
        stageRef.current.scrollTop = 0;
      }
    }
    return orientationChanged;
  }, []);

  useLayoutEffect(() => {
    if (showLyrics) return;
    measureStage();
    const raf = window.requestAnimationFrame(measureStage);
    if (zoom <= 100 && stageRef.current) {
      stageRef.current.scrollLeft = 0;
    }
    return () => window.cancelAnimationFrame(raf);
  }, [measureStage, barsHidden, zoom, showLyrics, showAudioBanner, isLandscape, isCompactLandscape, rotation]);

  useLayoutEffect(() => {
    if (stageRef.current) {
      stageRef.current.scrollTop = 0;
      stageRef.current.scrollLeft = 0;
    }
  }, [url, currentPage]);

  useEffect(() => {
    let settleTimer: number | null = null;
    const applyReflow = () => {
      const changed = syncOrientation();
      measureStage();
      if ((changed || zoomRef.current <= 100) && stageRef.current) {
        stageRef.current.scrollLeft = 0;
        if (changed) stageRef.current.scrollTop = 0;
      }
    };
    const onResizeOrOrient = () => {
      syncOrientation();
      if (resizeTimerRef.current) window.clearTimeout(resizeTimerRef.current);
      if (settleTimer) window.clearTimeout(settleTimer);
      resizeTimerRef.current = window.setTimeout(applyReflow, 120);
      // Second delayed measure catches slower Android standalone / iOS Safari reflows after rotation
      settleTimer = window.setTimeout(applyReflow, 300);
    };
    const mq = window.matchMedia?.('(orientation: landscape)');
    const vv = window.visualViewport;
    const screenOrient = window.screen?.orientation;
    const stageEl = stageRef.current;
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && stageEl) {
      ro = new ResizeObserver(() => {
        applyReflow();
      });
      ro.observe(stageEl);
    }
    window.addEventListener('resize', onResizeOrOrient);
    window.addEventListener('orientationchange', onResizeOrOrient);
    if (vv && typeof vv.addEventListener === 'function') {
      vv.addEventListener('resize', onResizeOrOrient);
    }
    if (screenOrient && typeof screenOrient.addEventListener === 'function') {
      screenOrient.addEventListener('change', onResizeOrOrient);
    }
    if (mq) {
      if (typeof mq.addEventListener === 'function') {
        mq.addEventListener('change', onResizeOrOrient);
      } else if (typeof (mq as MediaQueryList).addListener === 'function') {
        (mq as MediaQueryList).addListener(onResizeOrOrient);
      }
    }
    return () => {
      if (resizeTimerRef.current) window.clearTimeout(resizeTimerRef.current);
      if (settleTimer) window.clearTimeout(settleTimer);
      if (ro) ro.disconnect();
      window.removeEventListener('resize', onResizeOrOrient);
      window.removeEventListener('orientationchange', onResizeOrOrient);
      if (vv && typeof vv.removeEventListener === 'function') {
        vv.removeEventListener('resize', onResizeOrOrient);
      }
      if (screenOrient && typeof screenOrient.removeEventListener === 'function') {
        screenOrient.removeEventListener('change', onResizeOrOrient);
      }
      if (mq) {
        if (typeof mq.removeEventListener === 'function') {
          mq.removeEventListener('change', onResizeOrOrient);
        } else if (typeof (mq as MediaQueryList).removeListener === 'function') {
          (mq as MediaQueryList).removeListener(onResizeOrOrient);
        }
      }
    };
  }, [measureStage, syncOrientation]);

  const triggerTapFeedback = useCallback((dir: 'prev' | 'next') => {
    if (flashTimerRef.current) window.clearTimeout(flashTimerRef.current);
    setTapFeedback(dir);
    flashTimerRef.current = window.setTimeout(() => {
      setTapFeedback(null);
    }, 240);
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
      if (numPages === 0 && isDrive && !isLoadedLocally) return prev;
      triggerTapFeedback('next');
      return prev + 1;
    });
  }, [isDrive, isLoadedLocally, numPages, triggerTapFeedback]);

  // Unified offline-first PDF loader:
  // 1) Local IndexedDB / Cache Storage blob -> URL.createObjectURL(blob) -> pdf.js canvas (or local blob iframe)
  // 2) If offline & missing -> clear offline message (NO Drive prompt / iframe)
  // 3) If online & Drive -> fetch via Google Apps Script ?action=getPdfBase64&fileId=... -> cache locally -> render blob!
  // 4) Never automatically redirect to Google Drive / "Sélectionner un compte"
  useEffect(() => {
    let cancelled = false;

    const renderFromLocalBlob = async (blob: Blob): Promise<void> => {
      const pdfBlob =
        blob.type === 'application/pdf' ? blob : new Blob([blob], { type: 'application/pdf' });
      const objUrl = URL.createObjectURL(pdfBlob);
      if (cancelled) {
        URL.revokeObjectURL(objUrl);
        return;
      }
      revokeObjectUrl();
      objectUrlRef.current = objUrl;
      setLocalBlobUrl(objUrl);
      setIsLoadedLocally(true);

      // Prefer pdf.js canvas rendering (pinch-zoom, crisp DPI, edge page turns)
      try {
        const [pdfjsLib, buffer] = await Promise.all([loadPdfJs(), pdfBlob.arrayBuffer()]);
        if (cancelled) return;
        const doc = await pdfjsLib.getDocument({ data: buffer }).promise;
        if (cancelled) {
          await doc.destroy();
          return;
        }
        pdfDocRef.current = doc;
        setNumPages(doc.numPages);
        setRenderMode('canvas');
      } catch {
        // Offline before pdf.js CDN was cached, or pdf.js failed: render local blob URL directly in the same viewer!
        if (!cancelled) {
          setRenderMode('blob_iframe');
        }
      }
    };

    const loadDocument = async () => {
      revokeObjectUrl();
      setLocalBlobUrl('');
      setIsLoadedLocally(false);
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

      if (!safeUrl) {
        setRenderMode('iframe');
        return;
      }

      setRenderMode('loading');

      const meta: PdfCacheMeta = { pieceId, pupitre: pupitreLabel };

      // Step 1: Check local IndexedDB / Cache Storage FIRST (same experience online & offline)
      const cachedBlob = await getCachedPdfBlob(safeUrl, meta);
      if (cancelled) return;
      if (cachedBlob) {
        await renderFromLocalBlob(cachedBlob);
        return;
      }

      // Step 2: Offline & not cached locally -> show clean message (no Drive iframe / account chooser)
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setRenderMode('offline_missing');
        return;
      }

      // Step 3: Online & Google Drive -> try Apps Script relay first; on failure open Drive preview normally inside the viewer
      if (isDrive && driveId) {
        const relayRes = await fetchPdfViaAppsScript(driveId);
        if (cancelled) return;
        if (relayRes.ok && relayRes.blob) {
          await storeVerifiedPdfBlob(directUrl || safeUrl, safeUrl, relayRes.blob, meta);
          if (onPdfCached) {
            void onPdfCached();
          }
          await renderFromLocalBlob(relayRes.blob);
          return;
        }
        setRenderMode('iframe');
        return;
      }

      // Step 4: Online non-Drive PDF -> try pdf.js direct, else iframe
      try {
        const pdfjsLib = await loadPdfJs();
        const doc = await pdfjsLib.getDocument(directUrl || safeUrl).promise;
        if (cancelled) {
          await doc.destroy();
          return;
        }
        pdfDocRef.current = doc;
        setNumPages(doc.numPages);
        setRenderMode('canvas');
      } catch {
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
  }, [safeUrl, directUrl, isDrive, driveId, pieceId, pupitreLabel, onPdfCached, revokeObjectUrl]);

  // Clean up pdf.js doc, blob URL & timers on unmount
  useEffect(() => {
    return () => {
      revokeObjectUrl();
      if (flashTimerRef.current) window.clearTimeout(flashTimerRef.current);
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
  }, [revokeObjectUrl]);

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

        const effectiveRotation = ((page.rotate ?? 0) + rotation) % 360;
        const baseViewport = page.getViewport({ scale: 1, rotation: effectiveRotation });
        const fitScale = Math.max(10, stageSize.width - 2) / baseViewport.width;
        const appliedScale = fitScale * (zoom / 100);
        const dpr = Math.min(window.devicePixelRatio || 1, 3);

        const cssViewport = page.getViewport({
          scale: appliedScale,
          rotation: effectiveRotation,
        });
        const renderViewport = page.getViewport({
          scale: appliedScale * dpr,
          rotation: effectiveRotation,
        });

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
  }, [renderMode, currentPage, stageSize, zoom, rotation]);

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!showLyrics && (e.key === 'ArrowRight' || e.key === 'PageDown')) {
        goToNextPage();
      } else if (!showLyrics && (e.key === 'ArrowLeft' || e.key === 'PageUp')) {
        goToPrevPage();
      } else if (e.key === 'Escape') {
        if (showLyrics) setShowLyrics(false);
        else if (barsHidden) setBarsHidden(false);
        else onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [barsHidden, goToNextPage, goToPrevPage, onClose, showLyrics]);

  const handleToggleOffline = async () => {
    if (!safeUrl) return;
    setBusy(true);
    try {
      await onCacheToggle(safeUrl, effectiveCached, { pieceId, pupitre: pupitreLabel });
      if (effectiveCached) {
        setIsLoadedLocally(false);
      }
    } finally {
      setBusy(false);
    }
  };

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

  const activeIframeSrc =
    renderMode === 'blob_iframe' && localBlobUrl
      ? `${localBlobUrl}#page=${currentPage}&view=FitH&toolbar=0&navpanes=0&scrollbar=1`
      : isDrive
      ? embedUrl
      : `${embedUrl}#page=${currentPage}&view=FitH&toolbar=0&navpanes=0&scrollbar=1`;

  const scale = zoom / 100;
  const isIframeLike = renderMode === 'iframe' || renderMode === 'blob_iframe';
  const isScaledIframe = zoom !== 100 && stageSize.width > 0 && stageSize.height > 0;
  const isMultiPage = numPages > 1;
  const showEdgeZones =
    safeUrl &&
    (renderMode === 'canvas' || (renderMode === 'iframe' && !isDrive)) &&
    (numPages > 1 || (!isDrive && renderMode === 'iframe'));

  const isSideways = rotation === 90 || rotation === 270;
  const edgeTop =
    stageSize.top > 0
      ? `${stageSize.top}px`
      : barsHidden
      ? 'calc(max(env(safe-area-inset-top), 10px) + 42px)'
      : showAudioBanner
      ? isCompactLandscape
        ? 'calc(max(env(safe-area-inset-top), 6px) + 84px)'
        : 'calc(max(env(safe-area-inset-top), 10px) + 122px)'
      : isCompactLandscape
      ? 'calc(max(env(safe-area-inset-top), 6px) + 42px)'
      : 'calc(max(env(safe-area-inset-top), 10px) + 58px)';
  const edgeBottom =
    stageSize.bottom > 0
      ? `${stageSize.bottom}px`
      : barsHidden
      ? 0
      : 'calc(max(env(safe-area-inset-bottom), 10px) + 52px)';
  const sideSafePadClass =
    'pl-[max(env(safe-area-inset-left),12px)] pr-[max(env(safe-area-inset-right),12px)]';

  return (
    <div
      data-orientation={isLandscape ? 'landscape' : 'portrait'}
      className="fixed inset-0 z-[60] flex flex-col w-full h-[100dvh] min-h-[100dvh] max-w-none bg-[#0a0a0b] text-white overflow-hidden select-none"
      role="dialog"
      aria-modal="true"
      aria-label={`Lecteur PDF : ${title}`}
    >
      {/* Thin outer marginal strip when bars are hidden */}
      {barsHidden && (
        <div
          key="pdf-mini-bar"
          className={`${sideSafePadClass} ${
            isCompactLandscape
              ? 'pt-[max(env(safe-area-inset-top),6px)] pb-1'
              : 'pt-[max(env(safe-area-inset-top),10px)] pb-1.5'
          } bg-[#0a0a0b] border-b border-white/10 flex items-center justify-between gap-2 shrink-0 z-30`}
        >
          <button
            type="button"
            onClick={() => setBarsHidden(false)}
            aria-label="Afficher les barres"
            title="Afficher les barres"
            className="min-h-[34px] px-2.5 rounded-lg inline-flex items-center gap-1.5 text-xs font-semibold text-neutral-200 bg-neutral-900/90 border border-white/10 hover:text-[#facc15] hover:border-[#facc15]/40 transition"
          >
            <Eye className="w-3.5 h-3.5 shrink-0" />
            <span>Barres</span>
          </button>

          <div className="flex items-center gap-1.5">
            {!showLyrics && isMultiPage && (
              <span className="font-mono-num text-[11px] text-neutral-400 opacity-75 whitespace-nowrap">
                Page {currentPage} / {numPages}
              </span>
            )}
            {cleanAudioUrl && (
              <AudioPlayButton
                pieceId={audioKeyId}
                numero={numero}
                title={title}
                audioUrl={cleanAudioUrl}
                variant="dark-compact"
              />
            )}
            {showLyricsToggle && (
              <button
                type="button"
                onClick={toggleLyrics}
                aria-pressed={showLyrics}
                aria-label={showLyrics ? 'Retour à la partition' : 'Afficher les paroles'}
                title={showLyrics ? 'Retour à la partition' : 'Paroles'}
                className={`min-h-[34px] px-2.5 rounded-lg inline-flex items-center gap-1 text-xs font-semibold transition ${
                  showLyrics
                    ? 'bg-[#facc15] text-[#0a0a0b]'
                    : hasLyrics
                    ? 'text-neutral-200 bg-neutral-900/90 border border-white/10 hover:text-[#facc15]'
                    : 'text-neutral-400 bg-neutral-900/90 border border-white/10 hover:text-neutral-200'
                }`}
              >
                <ScrollText className="w-3.5 h-3.5 shrink-0" />
                <span>{showLyrics ? 'Partition' : 'Paroles'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Fermer la partition"
              title="Fermer"
              className="min-h-[34px] min-w-[34px] rounded-lg inline-flex items-center justify-center text-neutral-200 bg-neutral-900/90 border border-white/10 hover:text-[#facc15]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Top Toolbar */}
      {!barsHidden && (
        <div
          key="pdf-top-bar"
          className={`flex items-center justify-between gap-2 ${sideSafePadClass} sm:pl-[max(env(safe-area-inset-left),16px)] sm:pr-[max(env(safe-area-inset-right),16px)] ${
            isCompactLandscape
              ? 'pt-[max(env(safe-area-inset-top),6px)] pb-1 min-h-[42px]'
              : 'pt-[max(env(safe-area-inset-top),10px)] pb-2 min-h-[56px]'
          } border-b border-neutral-800 bg-[#0a0a0b] shrink-0 z-30`}
        >
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 sm:gap-2 text-[11px] sm:text-xs text-neutral-400 leading-tight">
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
              {effectiveCached && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-emerald-400 font-semibold whitespace-nowrap">
                    Hors ligne OK
                  </span>
                </>
              )}
            </div>
            <h2
              className={`font-display font-bold leading-tight truncate text-white ${
                isCompactLandscape ? 'text-base sm:text-lg' : 'text-xl'
              }`}
            >
              {title}
            </h2>
          </div>

          <div className="flex items-center gap-0.5 sm:gap-1 shrink-0">
            {!showLyrics && (
              <>
                <button
                  type="button"
                  onClick={() => setZoom((z) => clampZoom(z - 15))}
                  aria-label="Réduire le zoom"
                  className={`hidden sm:flex items-center justify-center rounded-xl text-neutral-300 hover:bg-neutral-800 ${
                    isCompactLandscape ? 'min-h-[34px] min-w-[34px]' : 'min-h-[42px] min-w-[42px]'
                  }`}
                >
                  <Minus className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={handleFitReset}
                  title="Ajuster à la largeur (100%)"
                  aria-label={`Zoom ${zoom}% — toucher pour réajuster à 100%`}
                  className={`hidden sm:inline-flex items-center justify-center rounded-xl font-mono-num text-xs font-bold w-11 text-center transition hover:bg-neutral-800 ${
                    zoom === 100 ? 'text-neutral-300' : 'text-[#facc15]'
                  } ${isCompactLandscape ? 'min-h-[34px]' : 'min-h-[42px]'}`}
                >
                  {zoom}%
                </button>
                <button
                  type="button"
                  onClick={() => setZoom((z) => clampZoom(z + 15))}
                  aria-label="Augmenter le zoom"
                  className={`hidden sm:flex items-center justify-center rounded-xl text-neutral-300 hover:bg-neutral-800 ${
                    isCompactLandscape ? 'min-h-[34px] min-w-[34px]' : 'min-h-[42px] min-w-[42px]'
                  }`}
                >
                  <Plus className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={handleFitReset}
                  aria-label="Ajuster et recentrer la partition"
                  title="Ajuster à la largeur et recentrer"
                  className={`hidden sm:flex items-center justify-center rounded-xl text-neutral-300 hover:bg-neutral-800 hover:text-[#facc15] transition shrink-0 ${
                    isCompactLandscape ? 'min-h-[34px] min-w-[34px]' : 'min-h-[42px] min-w-[42px]'
                  }`}
                >
                  <Maximize2 className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={handleRotate}
                  aria-label={`Pivoter la partition (${rotation}°)`}
                  title={rotation === 0 ? 'Pivoter (90°)' : `Pivoter (${rotation}° → ${(rotation + 90) % 360}°)`}
                  className={`flex items-center justify-center rounded-xl transition shrink-0 ${
                    rotation !== 0
                      ? 'bg-[#facc15]/20 text-[#facc15] border border-[#facc15]/50'
                      : 'text-neutral-300 hover:bg-neutral-800 hover:text-[#facc15]'
                  } ${
                    isCompactLandscape
                      ? 'min-h-[34px] min-w-[34px]'
                      : 'min-h-[38px] min-w-[38px] sm:min-h-[42px] sm:min-w-[42px]'
                  }`}
                >
                  <RotateCw className={isCompactLandscape ? 'w-4 h-4' : 'w-[18px] h-[18px] sm:w-5 sm:h-5'} />
                </button>
              </>
            )}

            {cleanAudioUrl && (
              <AudioPlayButton
                pieceId={audioKeyId}
                numero={numero}
                title={title}
                audioUrl={cleanAudioUrl}
                variant={isCompactLandscape ? 'dark-compact' : 'dark'}
              />
            )}

            {showLyricsToggle && (
              <button
                type="button"
                onClick={toggleLyrics}
                aria-pressed={showLyrics}
                aria-label={showLyrics ? 'Retour à la partition' : 'Afficher les paroles'}
                title={showLyrics ? 'Retour à la partition' : hasLyrics ? 'Paroles' : 'Paroles (aucune enregistrée)'}
                className={`${
                  isCompactLandscape
                    ? 'min-h-[34px] min-w-[34px] px-2'
                    : 'min-h-[38px] min-w-[38px] sm:min-h-[42px] px-2 sm:px-2.5'
                } flex items-center justify-center gap-1.5 rounded-xl text-xs font-bold transition ${
                  showLyrics
                    ? 'bg-[#facc15] text-[#0a0a0b] hover:bg-[#eab308]'
                    : hasLyrics
                    ? 'text-neutral-100 hover:bg-neutral-800 hover:text-[#facc15]'
                    : 'text-neutral-400 hover:bg-neutral-800 hover:text-neutral-200'
                }`}
              >
                <ScrollText className={isCompactLandscape ? 'w-4 h-4 shrink-0' : 'w-[18px] h-[18px] sm:w-5 sm:h-5 shrink-0'} />
                <span className="hidden sm:inline whitespace-nowrap">
                  {showLyrics ? 'Partition' : 'Paroles'}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={handleToggleOffline}
              disabled={busy || !safeUrl}
              aria-label={effectiveCached ? 'Retirer du hors-ligne' : 'Enregistrer hors-ligne'}
              title={effectiveCached ? 'Retirer du hors-ligne' : 'Enregistrer hors-ligne'}
              className={`${
                isCompactLandscape
                  ? 'min-h-[34px] min-w-[34px]'
                  : 'min-h-[38px] min-w-[38px] sm:min-h-[42px] sm:min-w-[42px]'
              } flex items-center justify-center rounded-xl ${
                effectiveCached
                  ? 'text-[#facc15] hover:bg-neutral-800'
                  : 'text-neutral-300 hover:bg-neutral-800'
              }`}
            >
              {effectiveCached ? (
                <CheckCircle2 className={isCompactLandscape ? 'w-4 h-4' : 'w-5 h-5'} />
              ) : (
                <Download className={isCompactLandscape ? 'w-4 h-4' : 'w-5 h-5'} />
              )}
            </button>

            {safeUrl && !isLoadedLocally && (
              <a
                href={externalFallbackUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Ouvrir le PDF dans un nouvel onglet"
                title="Ouvrir dans un nouvel onglet"
                className={`${
                  isCompactLandscape
                    ? 'min-h-[34px] min-w-[34px]'
                    : 'min-h-[38px] min-w-[38px] sm:min-h-[42px] sm:min-w-[42px]'
                } flex items-center justify-center rounded-xl text-neutral-300 hover:bg-neutral-800 hover:text-[#facc15]`}
              >
                <ExternalLink className={isCompactLandscape ? 'w-4 h-4' : 'w-[18px] h-[18px] sm:w-5 sm:h-5'} />
              </a>
            )}

            <button
              type="button"
              onClick={() => setBarsHidden(true)}
              aria-label="Masquer les barres"
              title="Masquer les barres"
              className={`${
                isCompactLandscape
                  ? 'min-h-[34px] min-w-[34px]'
                  : 'min-h-[38px] min-w-[38px] sm:min-h-[42px] sm:min-w-[42px]'
              } flex items-center justify-center rounded-xl text-[#facc15] hover:bg-neutral-800`}
            >
              <EyeOff className={isCompactLandscape ? 'w-4 h-4' : 'w-5 h-5'} />
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Fermer la partition"
              className={`${
                isCompactLandscape
                  ? 'min-h-[34px] min-w-[34px]'
                  : 'min-h-[38px] min-w-[38px] sm:min-h-[42px] sm:min-w-[42px]'
              } flex items-center justify-center rounded-xl bg-neutral-800 text-white hover:bg-[#facc15] hover:text-[#0a0a0b] ml-0.5`}
            >
              <X className={isCompactLandscape ? 'w-4 h-4' : 'w-5 h-5'} />
            </button>
          </div>
        </div>
      )}

      {/* Compact Audio Player Banner right under the top bar (hidden in bars-hidden mode) */}
      {showAudioBanner && bannerAudioTrack && (
        <div
          role="region"
          aria-label="Lecteur audio de la partition"
          className={`${sideSafePadClass} sm:pl-[max(env(safe-area-inset-left),16px)] sm:pr-[max(env(safe-area-inset-right),16px)] ${
            isCompactLandscape
              ? 'py-1 flex-row items-center gap-2'
              : 'py-2 flex-col gap-1.5'
          } bg-neutral-950/95 border-b border-white/10 text-white shrink-0 z-30 flex`}
        >
          {isCompactLandscape ? (
            <>
              <button
                type="button"
                onClick={() => {
                  if (bannerIsActiveLoaded && audioStatus === 'playing') {
                    toggleAudioPause();
                  } else {
                    toggleAudioTrack(bannerAudioTrack);
                  }
                }}
                aria-label={
                  bannerIsLoading
                    ? 'Chargement du fichier audio…'
                    : bannerIsPlaying
                    ? 'Mettre en pause'
                    : bannerIsPaused
                    ? 'Reprendre la lecture'
                    : 'Lancer la lecture audio'
                }
                title={
                  bannerIsLoading
                    ? 'Chargement…'
                    : bannerIsPlaying
                    ? 'Pause'
                    : bannerIsPaused
                    ? 'Reprendre'
                    : 'Lecture'
                }
                className={`min-h-[30px] min-w-[30px] rounded-lg flex items-center justify-center shrink-0 transition ${
                  bannerIsPlaying
                    ? 'bg-[#facc15] text-[#0a0a0b] hover:bg-[#eab308]'
                    : bannerIsPaused
                    ? 'bg-[#facc15]/20 text-[#facc15] border border-[#facc15]/60 hover:bg-[#facc15]/30'
                    : bannerIsLoading
                    ? 'bg-neutral-800 text-[#facc15] border border-[#facc15]/40'
                    : 'bg-[#facc15] text-[#0a0a0b] hover:bg-[#eab308]'
                }`}
              >
                {bannerIsLoading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : bannerIsPlaying ? (
                  <Pause className="w-3.5 h-3.5 fill-current" />
                ) : (
                  <Play className="w-3.5 h-3.5 fill-current" />
                )}
              </button>

              {bannerIsActiveLoaded && (audioStatus === 'playing' || audioStatus === 'loading') && (
                <button
                  type="button"
                  onClick={stopAudio}
                  aria-label="Arrêter la lecture audio"
                  title="Arrêter"
                  className="min-h-[30px] min-w-[30px] rounded-lg bg-neutral-800 hover:bg-neutral-700 text-neutral-100 flex items-center justify-center shrink-0 transition"
                >
                  <Square className="w-3 h-3 fill-current" />
                </button>
              )}

              <div className="min-w-0 max-w-[34%] flex items-center gap-1.5 shrink">
                <span className="text-xs font-bold truncate text-white leading-none">
                  {bannerAudioTrack.numero !== undefined && (
                    <span className="font-mono-num text-[#facc15] mr-1">
                      #{bannerAudioTrack.numero}
                    </span>
                  )}
                  {bannerAudioTrack.title}
                </span>
              </div>

              <input
                type="range"
                min={0}
                max={bannerIsActiveLoaded && audioDuration > 0 ? audioDuration : 0}
                step={0.1}
                value={
                  bannerIsActiveLoaded && audioDuration > 0
                    ? Math.min(audioDuration, audioCurrentTime)
                    : 0
                }
                disabled={!bannerIsActiveLoaded || audioStatus !== 'playing' || audioDuration <= 0}
                onChange={(e) => seekAudio(Number(e.target.value))}
                aria-label="Position de lecture audio"
                className="flex-1 min-w-[90px] h-1.5 accent-[#facc15] bg-neutral-800 rounded-full cursor-pointer disabled:opacity-40 disabled:cursor-default touch-pan-x"
              />

              <span className="font-mono-num text-[11px] text-neutral-300 tabular-nums shrink-0 whitespace-nowrap">
                {bannerIsActiveLoaded && audioStatus === 'playing'
                  ? `${formatAudioTime(audioCurrentTime)} / ${audioDuration > 0 ? formatAudioTime(audioDuration) : '--:--'}`
                  : '0:00 / --:--'}
              </span>
            </>
          ) : (
            <>
              <div className="flex items-center gap-2 min-w-0">
                <button
                  type="button"
                  onClick={() => {
                    if (bannerIsActiveLoaded && audioStatus === 'playing') {
                      toggleAudioPause();
                    } else {
                      toggleAudioTrack(bannerAudioTrack);
                    }
                  }}
                  aria-label={
                    bannerIsLoading
                      ? 'Chargement du fichier audio…'
                      : bannerIsPlaying
                      ? 'Mettre en pause'
                      : bannerIsPaused
                      ? 'Reprendre la lecture'
                      : 'Lancer la lecture audio'
                  }
                  title={
                    bannerIsLoading
                      ? 'Chargement…'
                      : bannerIsPlaying
                      ? 'Pause'
                      : bannerIsPaused
                      ? 'Reprendre'
                      : 'Lecture'
                  }
                  className={`min-h-[34px] min-w-[34px] rounded-lg flex items-center justify-center shrink-0 transition ${
                    bannerIsPlaying
                      ? 'bg-[#facc15] text-[#0a0a0b] hover:bg-[#eab308]'
                      : bannerIsPaused
                      ? 'bg-[#facc15]/20 text-[#facc15] border border-[#facc15]/60 hover:bg-[#facc15]/30'
                      : bannerIsLoading
                      ? 'bg-neutral-800 text-[#facc15] border border-[#facc15]/40'
                      : 'bg-[#facc15] text-[#0a0a0b] hover:bg-[#eab308]'
                  }`}
                >
                  {bannerIsLoading ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : bannerIsPlaying ? (
                    <Pause className="w-4 h-4 fill-current" />
                  ) : (
                    <Play className="w-4 h-4 fill-current" />
                  )}
                </button>

                {bannerIsActiveLoaded && (audioStatus === 'playing' || audioStatus === 'loading') && (
                  <button
                    type="button"
                    onClick={stopAudio}
                    aria-label="Arrêter la lecture audio"
                    title="Arrêter"
                    className="min-h-[34px] min-w-[34px] rounded-lg bg-neutral-800 hover:bg-neutral-700 text-neutral-100 flex items-center justify-center shrink-0 transition"
                  >
                    <Square className="w-3.5 h-3.5 fill-current" />
                  </button>
                )}

                <div className="min-w-0 flex-1 flex items-center gap-2">
                  <Volume2 className="w-3.5 h-3.5 text-[#facc15] shrink-0 hidden sm:block" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 text-xs font-bold truncate leading-tight">
                      {bannerAudioTrack.numero !== undefined && (
                        <span className="font-mono-num text-[#facc15] shrink-0">
                          #{bannerAudioTrack.numero}
                        </span>
                      )}
                      <span className="truncate">{bannerAudioTrack.title}</span>
                    </div>
                    <div className="text-[10px] text-neutral-400 truncate leading-tight mt-0.5">
                      {bannerIsLoading
                        ? `Chargement du fichier audio…${bannerProgressSuffix}`
                        : bannerIsPlaying
                        ? 'Lecture en cours'
                        : bannerIsPaused
                        ? 'En pause'
                        : 'Audio prêt à lire'}
                      {bannerIsTransitioning && loadingTrack && (
                        <span className="text-[#facc15] ml-1.5">
                          · Préparation : {loadingTrack.title}…{bannerProgressSuffix}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <span className="font-mono-num text-[11px] text-neutral-300 tabular-nums shrink-0 whitespace-nowrap">
                  {bannerIsActiveLoaded && audioStatus === 'playing'
                    ? `${formatAudioTime(audioCurrentTime)} / ${audioDuration > 0 ? formatAudioTime(audioDuration) : '--:--'}`
                    : '0:00 / --:--'}
                </span>
              </div>

              <input
                type="range"
                min={0}
                max={bannerIsActiveLoaded && audioDuration > 0 ? audioDuration : 0}
                step={0.1}
                value={
                  bannerIsActiveLoaded && audioDuration > 0
                    ? Math.min(audioDuration, audioCurrentTime)
                    : 0
                }
                disabled={!bannerIsActiveLoaded || audioStatus !== 'playing' || audioDuration <= 0}
                onChange={(e) => seekAudio(Number(e.target.value))}
                aria-label="Position de lecture audio"
                className="w-full h-1.5 accent-[#facc15] bg-neutral-800 rounded-full cursor-pointer disabled:opacity-40 disabled:cursor-default touch-pan-x"
              />
            </>
          )}
        </div>
      )}

      {showInlineAudioError && (
        <div
          role="alert"
          className="px-3 sm:px-4 py-2 bg-rose-950/95 border-b border-rose-700/80 text-rose-100 text-xs flex items-center justify-between gap-2 shrink-0 z-30"
        >
          <span className="leading-snug flex-1 min-w-0">{audioError}</span>
          <div className="flex items-center gap-1.5 shrink-0">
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

      {/* Edge-to-edge Width PDF Stage (kept mounted to preserve position/zoom when toggling lyrics) */}
      <div
        key="pdf-stage"
        ref={stageRef}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        className={`relative flex-1 w-full min-h-0 bg-neutral-900 p-0 m-0 pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] ${
          showLyrics ? 'hidden' : ''
        } ${zoom <= 100 && !isSideways ? 'overflow-y-auto overflow-x-hidden' : 'overflow-auto'}`}
      >
        <div
          className={
            isIframeLike && zoom <= 100 && rotation === 0
              ? 'w-full h-full flex p-0 m-0'
              : 'min-w-full min-h-full flex p-0 m-0'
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
          ) : renderMode === 'offline_missing' ? (
            <div className="m-auto max-w-sm p-6 text-center space-y-3">
              <div className="w-14 h-14 mx-auto rounded-2xl bg-neutral-800 border border-neutral-700 flex items-center justify-center text-[#facc15]">
                <WifiOff className="w-7 h-7" />
              </div>
              <p className="font-display text-2xl font-bold text-white leading-tight">
                PDF non disponible hors ligne
              </p>
              <p className="text-sm text-neutral-300 leading-relaxed">
                Ce PDF n’a pas encore été téléchargé avant de passer hors ligne. Reconnectez-vous puis appuyez sur « Télécharger » ou « Tout précharger » dans Profil.
              </p>
              <button
                type="button"
                onClick={onClose}
                className="mt-2 min-h-[44px] px-5 rounded-xl bg-[#facc15] text-[#0a0a0b] text-sm font-bold hover:bg-[#eab308] transition"
              >
                Fermer
              </button>
            </div>
          ) : renderMode === 'canvas' ? (
            <canvas
              ref={canvasRef}
              className={`block m-auto bg-white shrink-0 ${
                zoom <= 100 ? 'max-w-full' : ''
              }`}
            />
          ) : (
            <div
              className="m-auto relative shrink-0 overflow-hidden"
              style={
                isScaledIframe || rotation !== 0
                  ? {
                      width: `${Math.max(1, Math.floor((isSideways ? stageSize.height : stageSize.width) * scale))}px`,
                      height: `${Math.max(1, Math.floor((isSideways ? stageSize.width : stageSize.height) * scale))}px`,
                    }
                  : { width: '100%', height: '100%', minHeight: '100%' }
              }
            >
              <iframe
                key={activeIframeSrc}
                src={activeIframeSrc}
                title={`Partition ${title} - ${pupitreLabel}`}
                className="border-0 bg-white block"
                style={
                  isScaledIframe || rotation !== 0
                    ? {
                        position: 'absolute',
                        top: '50%',
                        left: '50%',
                        width: `${Math.max(1, stageSize.width)}px`,
                        height: `${Math.max(1, stageSize.height)}px`,
                        transform: `translate(-50%, -50%) scale(${scale}) rotate(${rotation}deg)`,
                        transformOrigin: 'center center',
                      }
                    : { width: '100%', height: '100%' }
                }
                allow="autoplay"
              />
            </div>
          )}
        </div>

        {/* Edge-only tactile page turn zones */}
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
                top: edgeTop,
                bottom: edgeBottom,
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
                top: edgeTop,
                bottom: edgeBottom,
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
      </div>

      {/* In-Reader Lyrics View */}
      {showLyrics && (
        <div
          key="pdf-lyrics-pane"
          className="flex-1 w-full min-h-0 bg-[#0a0a0b] text-white flex flex-col overflow-hidden select-text"
        >
          <div className="flex items-center justify-between gap-2 px-3 sm:px-5 py-2 border-b border-neutral-800/90 bg-neutral-950/90 shrink-0">
            <button
              type="button"
              onClick={() => setShowLyrics(false)}
              className="min-h-[36px] px-3 rounded-xl border border-neutral-700 bg-neutral-900 text-xs font-bold text-[#facc15] inline-flex items-center gap-1.5 hover:bg-neutral-800 transition"
            >
              <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
              <span>Retour à la partition</span>
            </button>

            <div className="flex items-center rounded-xl border border-neutral-700 bg-neutral-900 overflow-hidden shrink-0">
              <button
                type="button"
                onClick={() => setLyricsSizeIdx((i) => Math.max(0, i - 1))}
                disabled={lyricsSizeIdx === 0}
                aria-label="Réduire la taille des paroles"
                title="Réduire la taille du texte"
                className="min-h-[36px] min-w-[36px] flex items-center justify-center text-neutral-200 hover:bg-neutral-800 disabled:opacity-35 transition"
              >
                <Minus className="w-3.5 h-3.5" />
              </button>
              <span className="text-[11px] font-bold text-neutral-400 px-1 select-none">A</span>
              <button
                type="button"
                onClick={() =>
                  setLyricsSizeIdx((i) => Math.min(LYRICS_FONT_SIZES.length - 1, i + 1))
                }
                disabled={lyricsSizeIdx === LYRICS_FONT_SIZES.length - 1}
                aria-label="Agrandir la taille des paroles"
                title="Agrandir la taille du texte"
                className="min-h-[36px] min-w-[36px] flex items-center justify-center text-neutral-200 hover:bg-neutral-800 disabled:opacity-35 transition"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto px-5 sm:px-8 py-6 sm:py-8 pb-[max(env(safe-area-inset-bottom),20px)]">
            <div className="max-w-3xl mx-auto">
              {hasLyrics ? (
                <p
                  className={`whitespace-pre-line break-words font-medium text-neutral-50 tracking-[0.01em] ${LYRICS_FONT_SIZES[lyricsSizeIdx]}`}
                >
                  {cleanLyrics}
                </p>
              ) : (
                <div className="py-16 text-center space-y-4 max-w-sm mx-auto">
                  <div className="w-12 h-12 mx-auto rounded-2xl bg-neutral-900 border border-neutral-800 flex items-center justify-center text-neutral-400">
                    <ScrollText className="w-6 h-6" />
                  </div>
                  <div className="space-y-1.5">
                    <p className="font-display text-xl font-bold text-white">
                      Aucune parole enregistrée pour ce morceau
                    </p>
                    {onEditPiece && (
                      <p className="text-sm text-neutral-400 leading-relaxed">
                        Vous pouvez les ajouter via « Modifier le morceau ».
                      </p>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                    {onEditPiece && (
                      <button
                        type="button"
                        onClick={onEditPiece}
                        className="min-h-[42px] px-4 rounded-xl bg-[#facc15] text-[#0a0a0b] text-xs font-bold inline-flex items-center gap-1.5 hover:bg-[#eab308] transition"
                      >
                        <Pencil className="w-3.5 h-3.5 shrink-0" />
                        <span>Modifier le morceau</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setShowLyrics(false)}
                      className="min-h-[42px] px-4 rounded-xl border border-neutral-700 bg-neutral-900 text-xs font-semibold text-neutral-200 hover:bg-neutral-800 transition"
                    >
                      Retour à la partition
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Compact Mobile Zoom & Page Bar */}
      {!barsHidden && !showLyrics && (
        <div
          key="pdf-bottom-bar"
          className={`sm:hidden flex items-center justify-between gap-1.5 ${sideSafePadClass} pt-2 pb-[max(env(safe-area-inset-bottom),10px)] border-t border-neutral-800 bg-[#0a0a0b] shrink-0 z-30`}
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
            <button
              type="button"
              onClick={handleFitReset}
              title="Ajuster à la largeur (100%)"
              aria-label={`Zoom ${zoom}% — toucher pour réajuster à 100%`}
              className="min-h-[42px] font-mono-num text-xs font-bold text-[#facc15] w-11 text-center rounded-xl hover:bg-neutral-800 transition"
            >
              {zoom}%
            </button>
            <button
              type="button"
              onClick={() => setZoom((z) => clampZoom(z + 15))}
              aria-label="Augmenter le zoom"
              className="min-h-[42px] min-w-[36px] flex items-center justify-center rounded-xl bg-neutral-800 text-white"
            >
              <Plus className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleFitReset}
              aria-label="Ajuster et recentrer la partition"
              title="Ajuster à la largeur et recentrer"
              className="min-h-[42px] min-w-[36px] flex items-center justify-center rounded-xl bg-neutral-800 text-neutral-200 hover:text-[#facc15] transition"
            >
              <Maximize2 className="w-4 h-4" />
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
              disabled={busy || !safeUrl}
              className={`min-h-[42px] px-3.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 ${
                effectiveCached
                  ? 'bg-neutral-800 text-red-400 border border-neutral-700'
                  : 'bg-[#facc15] text-[#0a0a0b]'
              }`}
            >
              {effectiveCached ? (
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
