import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { APPS_SCRIPT_URL, formatAudioDriveUrl } from './constants';

export interface BandAudioTrack {
  pieceId: string;
  numero?: number;
  title: string;
  url: string;
}

export interface BandAudioProgress {
  loaded: number;
  total: number | null;
}

export type BandAudioStatus = 'idle' | 'loading' | 'playing' | 'error';

export interface BandAudioContextValue {
  activeTrack: BandAudioTrack | null;
  loadingTrack: BandAudioTrack | null;
  loadingProgress: BandAudioProgress | null;
  status: BandAudioStatus;
  isPaused: boolean;
  error: string | null;
  errorTrackId: string | null;
  currentTime: number;
  duration: number;
  toggleTrack: (track: BandAudioTrack) => void;
  togglePause: () => void;
  stop: () => void;
  seek: (seconds: number) => void;
  clearError: () => void;
  getTrackStatus: (pieceId: string, url?: string) => BandAudioStatus;
}

const BandAudioContext = createContext<BandAudioContextValue | null>(null);

const AUDIO_CHUNK_SIZE_BYTES = 2621440; // 2.5 MiB
const AUDIO_CHUNK_THRESHOLD_BYTES = 6 * 1024 * 1024; // ~6 MiB
const AUDIO_RELAY_TIMEOUT_MS = 25000;
const AUDIO_CHUNK_TIMEOUT_MS = 25000;
const AUDIO_MAX_CHUNKS = 40; // up to ~100 MB safety cap
const AUDIO_PLAY_START_TIMEOUT_MS = 15000;
const AUDIO_MAX_CACHE_ENTRIES = 12;
const AUDIO_MAX_CACHE_BYTES = 120 * 1024 * 1024; // ~120 MB session cache cap

interface CachedAudioEntry {
  blob: Blob;
  objectUrl: string;
  size: number;
  mime: string;
}

function isWavHint(...hints: (string | undefined)[]): boolean {
  return hints.some((h) => {
    if (!h) return false;
    return /\.wav(?:[?#]|$)|\baudio\/(?:x-|vnd\.)?wave?\b|\bwav\b/i.test(h);
  });
}

function hasRiffWaveHeader(bytes: Uint8Array): boolean {
  if (bytes.length < 12) return false;
  return (
    bytes[0] === 0x52 && // R
    bytes[1] === 0x49 && // I
    bytes[2] === 0x46 && // F
    bytes[3] === 0x46 && // F
    bytes[8] === 0x57 && // W
    bytes[9] === 0x41 && // A
    bytes[10] === 0x56 && // V
    bytes[11] === 0x45 // E
  );
}

function resolveAudioMimeType(
  rawHint?: string,
  fileNameHint?: string,
  urlHint?: string,
  bytes?: Uint8Array
): string {
  const hint = (rawHint || '').trim().toLowerCase();
  if (
    (bytes && hasRiffWaveHeader(bytes)) ||
    /^audio\/(?:x-wav|wave|vnd\.wave|wav)$/.test(hint) ||
    isWavHint(rawHint, fileNameHint, urlHint)
  ) {
    return 'audio/wav';
  }
  if (/^audio\/[a-z0-9.+-]+$/i.test(hint)) {
    return hint;
  }
  const combined = `${fileNameHint || ''} ${urlHint || ''}`.toLowerCase();
  if (/\.m4a(?:[?#]|$)/.test(combined)) return 'audio/mp4';
  if (/\.ogg(?:[?#]|$)/.test(combined)) return 'audio/ogg';
  if (/\.aac(?:[?#]|$)/.test(combined)) return 'audio/aac';
  if (/\.flac(?:[?#]|$)/.test(combined)) return 'audio/flac';
  return 'audio/mpeg';
}

function decodeBase64Chunk(
  rawBase64: string
): { ok: true; bytes: Uint8Array; dataUriMime?: string } | { ok: false; tooLarge: boolean } {
  const dataUriMatch = rawBase64.match(/^data:([^;]+);base64,/i);
  const dataUriMime = dataUriMatch?.[1];
  const cleaned = rawBase64
    .trim()
    .replace(/^data:[^;]+;base64,/i, '')
    .replace(/\s+/g, '');
  if (!cleaned) return { ok: false, tooLarge: false };
  try {
    const binary = atob(cleaned);
    const len = binary.length;
    if (len === 0) return { ok: false, tooLarge: false };
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return { ok: true, bytes, dataUriMime };
  } catch {
    return { ok: false, tooLarge: cleaned.length > 4_000_000 };
  }
}

function extractBase64Field(json: Record<string, unknown>): string {
  return (
    (typeof json.base64 === 'string' && json.base64) ||
    (typeof json.audioBase64 === 'string' && json.audioBase64) ||
    (typeof json.chunk === 'string' && json.chunk) ||
    (typeof json.data === 'string' && json.data) ||
    (typeof json.content === 'string' && json.content) ||
    ''
  );
}

function extractMetaHints(json: Record<string, unknown>): {
  fileNameHint?: string;
  mimeHint?: string;
  declaredSize: number;
} {
  const fileNameHint =
    (typeof json.fileName === 'string' && json.fileName) ||
    (typeof json.filename === 'string' && json.filename) ||
    (typeof json.name === 'string' && json.name) ||
    undefined;
  const mimeHint =
    (typeof json.mimeType === 'string' && json.mimeType) ||
    (typeof json.mime === 'string' && json.mime) ||
    (typeof json.contentType === 'string' && json.contentType) ||
    undefined;
  const rawSize = json.totalSize ?? json.fileSize ?? json.size ?? json.byteLength;
  const declaredSize = Number.isFinite(Number(rawSize)) ? Number(rawSize) : 0;
  return { fileNameHint, mimeHint, declaredSize };
}

interface RelayAudioResult {
  ok: boolean;
  blob?: Blob;
  mime?: string;
  unsupported?: boolean;
  authError?: boolean;
  tooLarge?: boolean;
}

async function fetchWithTimeout(
  url: string,
  timeoutMs: number,
  parentSignal: AbortSignal
): Promise<Response> {
  const timeoutCtrl = new AbortController();
  const timeoutId = window.setTimeout(() => timeoutCtrl.abort(), timeoutMs);
  const onAbort = () => timeoutCtrl.abort();
  parentSignal.addEventListener('abort', onAbort, { once: true });
  try {
    return await fetch(url, {
      method: 'GET',
      redirect: 'follow',
      signal: timeoutCtrl.signal,
    });
  } finally {
    window.clearTimeout(timeoutId);
    parentSignal.removeEventListener('abort', onAbort);
  }
}

async function fetchAudioChunkedViaAppsScript(
  fileId: string,
  urlHint: string,
  signal: AbortSignal,
  onProgress?: (loaded: number, total: number | null) => void,
  initialMimeHint?: string,
  initialFileNameHint?: string
): Promise<RelayAudioResult> {
  const chunks: Uint8Array[] = [];
  let mimeHint = initialMimeHint;
  let fileNameHint = initialFileNameHint;
  let chunkIndex = 0;
  let totalChunks: number | null = null;

  while (chunkIndex < AUDIO_MAX_CHUNKS) {
    if (signal.aborted) return { ok: false };

    const endpoint =
      `${APPS_SCRIPT_URL}?action=getAudioBase64&fileId=${encodeURIComponent(fileId)}` +
      `&chunked=1&chunkIndex=${chunkIndex}&chunkSize=${AUDIO_CHUNK_SIZE_BYTES}`;

    let response: Response | null = null;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      if (signal.aborted) return { ok: false };
      try {
        const res = await fetchWithTimeout(endpoint, AUDIO_CHUNK_TIMEOUT_MS, signal);
        if (res.ok) {
          response = res;
          break;
        }
      } catch {
        // retry once on transient failure / timeout
      }
    }
    if (!response) return { ok: false, tooLarge: true };

    const ct = (response.headers.get('content-type') || '').trim().toLowerCase();
    if (ct.startsWith('audio/')) {
      const buf = new Uint8Array(await response.arrayBuffer());
      if (buf.byteLength === 0) return { ok: false };
      chunks.push(buf);
      mimeHint = mimeHint || ct;
      onProgress?.(chunkIndex + 1, totalChunks);
      break;
    }

    const text = (await response.text()).trim();
    if (!text) return { ok: false };

    if (/^data:audio\/[^;]+;base64,/i.test(text)) {
      const decoded = decodeBase64Chunk(text);
      if (!decoded.ok) return { ok: false, tooLarge: decoded.tooLarge };
      chunks.push(decoded.bytes);
      mimeHint = mimeHint || decoded.dataUriMime;
      onProgress?.(1, 1);
      break;
    }

    let json: Record<string, unknown>;
    try {
      json = JSON.parse(text) as Record<string, unknown>;
    } catch {
      return { ok: false };
    }

    if (Array.isArray(json.repertoire) || Array.isArray(json.contrats)) {
      return { ok: false, unsupported: true };
    }

    const meta = extractMetaHints(json);
    if (meta.mimeHint) mimeHint = meta.mimeHint;
    if (meta.fileNameHint) fileNameHint = meta.fileNameHint;

    const msg = String(json.message ?? json.error ?? '');
    if (json.status === 'error' || json.ok === false || json.error) {
      const authError = /autoris|permission|auth|scope|acces|access/i.test(msg);
      const unsupported = /inconnue|unknown|non support|invalid action|manquant/i.test(msg);
      return { ok: false, authError, unsupported };
    }

    const b64 = extractBase64Field(json);
    if (!b64) return { ok: false };
    const decoded = decodeBase64Chunk(b64);
    if (!decoded.ok) return { ok: false, tooLarge: decoded.tooLarge };
    if (decoded.dataUriMime && !mimeHint) mimeHint = decoded.dataUriMime;
    chunks.push(decoded.bytes);

    const rawTotalChunks = json.totalChunks ?? json.chunkCount ?? json.numChunks;
    if (Number.isFinite(Number(rawTotalChunks)) && Number(rawTotalChunks) > 0) {
      totalChunks = Math.floor(Number(rawTotalChunks));
    }

    onProgress?.(chunkIndex + 1, totalChunks);

    if (totalChunks !== null) {
      if (chunkIndex + 1 >= totalChunks || json.hasMore === false) break;
    } else if (typeof json.hasMore === 'boolean') {
      if (!json.hasMore) break;
    } else {
      // Server ignored chunked=1 and returned the full audio payload
      break;
    }

    const rawNextIdx = json.nextChunkIndex;
    chunkIndex =
      Number.isFinite(Number(rawNextIdx)) && Number(rawNextIdx) > chunkIndex
        ? Math.floor(Number(rawNextIdx))
        : chunkIndex + 1;
  }

  if (chunks.length === 0) return { ok: false };
  const resolvedMime = resolveAudioMimeType(mimeHint, fileNameHint, urlHint, chunks[0]);
  const blob = new Blob(chunks as BlobPart[], { type: resolvedMime });
  return { ok: true, blob, mime: resolvedMime };
}

async function fetchAudioViaAppsScript(
  fileId: string,
  urlHint: string,
  signal: AbortSignal,
  onProgress?: (loaded: number, total: number | null) => void
): Promise<RelayAudioResult> {
  if (!fileId || !APPS_SCRIPT_URL) return { ok: false, unsupported: true };

  let shouldTryChunked = false;
  let hintMime: string | undefined;
  let hintFileName: string | undefined;

  try {
    const endpoint = `${APPS_SCRIPT_URL}?action=getAudioBase64&fileId=${encodeURIComponent(fileId)}`;
    const response = await fetchWithTimeout(endpoint, AUDIO_RELAY_TIMEOUT_MS, signal);
    if (!response.ok) {
      shouldTryChunked = true;
    } else {
      const ct = (response.headers.get('content-type') || '').trim().toLowerCase();
      if (ct.startsWith('audio/')) {
        const rawBlob = await response.blob();
        if (rawBlob.size > 0) {
          const resolvedMime = resolveAudioMimeType(ct, undefined, urlHint);
          const typedBlob =
            rawBlob.type === resolvedMime ? rawBlob : new Blob([rawBlob], { type: resolvedMime });
          return { ok: true, blob: typedBlob, mime: resolvedMime };
        }
        shouldTryChunked = true;
      } else {
        const text = (await response.text()).trim();
        if (!text) {
          shouldTryChunked = true;
        } else if (/^data:audio\/[^;]+;base64,/i.test(text)) {
          const decoded = decodeBase64Chunk(text);
          if (decoded.ok) {
            const resolvedMime = resolveAudioMimeType(
              decoded.dataUriMime,
              undefined,
              urlHint,
              decoded.bytes
            );
            return {
              ok: true,
              blob: new Blob([decoded.bytes as BlobPart], { type: resolvedMime }),
              mime: resolvedMime,
            };
          }
          shouldTryChunked = true;
        } else {
          const json = JSON.parse(text) as Record<string, unknown>;
          if (Array.isArray(json.repertoire) || Array.isArray(json.contrats)) {
            return { ok: false, unsupported: true };
          }
          const meta = extractMetaHints(json);
          hintMime = meta.mimeHint;
          hintFileName = meta.fileNameHint;
          const msg = String(json.message ?? json.error ?? '');

          const asksForChunking =
            json.status === 'too_large' ||
            json.tooLarge === true ||
            json.chunked === true ||
            json.needsChunking === true ||
            (meta.declaredSize > AUDIO_CHUNK_THRESHOLD_BYTES && !extractBase64Field(json)) ||
            /too[_\s-]?large|trop\s+volumineux|trop\s+lourd|size\s+limit|d[eé]passe|chunk/i.test(msg);

          if (asksForChunking) {
            shouldTryChunked = true;
          } else if (json.status === 'error' || json.ok === false || json.error) {
            const unsupported = /inconnue|unknown|non support|invalid action|manquant/i.test(msg);
            const authError = /autoris|permission|auth|scope|acces|access/i.test(msg);
            return { ok: false, unsupported, authError };
          } else {
            const b64Candidate = extractBase64Field(json);
            if (b64Candidate) {
              const decoded = decodeBase64Chunk(b64Candidate);
              if (decoded.ok) {
                const resolvedMime = resolveAudioMimeType(
                  decoded.dataUriMime || hintMime,
                  hintFileName,
                  urlHint,
                  decoded.bytes
                );
                return {
                  ok: true,
                  blob: new Blob([decoded.bytes as BlobPart], { type: resolvedMime }),
                  mime: resolvedMime,
                };
              }
            }
            shouldTryChunked = true;
          }
        }
      }
    }
  } catch {
    if (signal.aborted) return { ok: false };
    shouldTryChunked = true;
  }

  if (shouldTryChunked && !signal.aborted) {
    return fetchAudioChunkedViaAppsScript(
      fileId,
      urlHint,
      signal,
      onProgress,
      hintMime,
      hintFileName
    );
  }

  return { ok: false };
}

export function formatAudioTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0:00';
  const total = Math.floor(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export const BandAudioProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const fetchTokenRef = useRef(0);
  const playTokenRef = useRef(0);
  const fetchAbortRef = useRef<AbortController | null>(null);
  const playStartTimeoutRef = useRef<number | null>(null);
  const activeBlobUrlRef = useRef<string | null>(null);
  const sessionCacheRef = useRef<Map<string, CachedAudioEntry>>(new Map());
  const deferredRevokeUrlsRef = useRef<Set<string>>(new Set());
  const relayUnsupportedRef = useRef(false);

  const [activeTrack, setActiveTrack] = useState<BandAudioTrack | null>(null);
  const [loadingTrack, setLoadingTrack] = useState<BandAudioTrack | null>(null);
  const [loadingProgress, setLoadingProgress] = useState<BandAudioProgress | null>(null);
  const [status, setStatus] = useState<BandAudioStatus>('idle');
  const [isPaused, setIsPaused] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorTrackId, setErrorTrackId] = useState<string | null>(null);
  const [errorTrackUrl, setErrorTrackUrl] = useState<string | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);

  const activeTrackRef = useRef<BandAudioTrack | null>(null);
  const loadingTrackRef = useRef<BandAudioTrack | null>(null);
  const statusRef = useRef<BandAudioStatus>('idle');
  activeTrackRef.current = activeTrack;
  loadingTrackRef.current = loadingTrack;
  statusRef.current = status;

  const clearPlayStartTimeout = useCallback(() => {
    if (playStartTimeoutRef.current !== null) {
      window.clearTimeout(playStartTimeoutRef.current);
      playStartTimeoutRef.current = null;
    }
  }, []);

  const flushDeferredRevokes = useCallback(() => {
    const pending = deferredRevokeUrlsRef.current;
    if (pending.size === 0) return;
    pending.forEach((url) => {
      if (url === activeBlobUrlRef.current) return;
      try {
        URL.revokeObjectURL(url);
      } catch {
        // ignore revocation errors
      }
    });
    pending.clear();
  }, []);

  const cancelPendingFetch = useCallback(() => {
    fetchTokenRef.current += 1;
    if (fetchAbortRef.current) {
      fetchAbortRef.current.abort();
      fetchAbortRef.current = null;
    }
    setLoadingTrack(null);
    setLoadingProgress(null);
  }, []);

  const storeInSessionCache = useCallback(
    (cacheKey: string, blob: Blob, mime: string): string => {
      const cache = sessionCacheRef.current;
      const existing = cache.get(cacheKey);
      if (existing) {
        cache.delete(cacheKey);
        cache.set(cacheKey, existing);
        return existing.objectUrl;
      }

      const objectUrl = URL.createObjectURL(blob);
      cache.set(cacheKey, { blob, objectUrl, size: blob.size, mime });

      // Defer revoking any evicted non-active entries until after the new stream starts playing
      let totalBytes = 0;
      cache.forEach((entry) => {
        totalBytes += entry.size;
      });
      for (const [key, entry] of cache) {
        if (cache.size <= AUDIO_MAX_CACHE_ENTRIES && totalBytes <= AUDIO_MAX_CACHE_BYTES) break;
        if (key === cacheKey) continue;
        if (entry.objectUrl === activeBlobUrlRef.current) continue;
        cache.delete(key);
        totalBytes -= entry.size;
        deferredRevokeUrlsRef.current.add(entry.objectUrl);
      }

      return objectUrl;
    },
    []
  );

  const getCachedUrl = useCallback((cacheKey: string): string | null => {
    const cache = sessionCacheRef.current;
    const entry = cache.get(cacheKey);
    if (!entry) return null;
    // Refresh LRU order
    cache.delete(cacheKey);
    cache.set(cacheKey, entry);
    return entry.objectUrl;
  }, []);

  const resetAudioElement = useCallback(() => {
    clearPlayStartTimeout();
    const el = audioRef.current;
    if (el) {
      el.onended = null;
      el.onerror = null;
      el.onplaying = null;
      el.oncanplay = null;
      el.onloadedmetadata = null;
      el.ontimeupdate = null;
      try {
        el.pause();
        el.currentTime = 0;
      } catch {
        // Safari/iOS may throw InvalidStateError if readyState === 0
      }
      el.src = '';
      el.removeAttribute('src');
      el.load();
    }
    activeBlobUrlRef.current = null;
    flushDeferredRevokes();
  }, [clearPlayStartTimeout, flushDeferredRevokes]);

  const stop = useCallback(() => {
    cancelPendingFetch();
    playTokenRef.current += 1;
    resetAudioElement();
    setStatus('idle');
    setIsPaused(false);
    setActiveTrack(null);
    setCurrentTime(0);
    setDuration(0);
    setError(null);
    setErrorTrackId(null);
    setErrorTrackUrl(null);
  }, [cancelPendingFetch, resetAudioElement]);

  const togglePause = useCallback(() => {
    const el = audioRef.current;
    if (!el || !activeTrackRef.current || statusRef.current !== 'playing') return;
    if (el.paused) {
      const p = el.play();
      setIsPaused(false);
      if (p && typeof p.catch === 'function') {
        p.catch(() => {
          setIsPaused(true);
        });
      }
    } else {
      el.pause();
      setIsPaused(true);
    }
  }, []);

  const clearError = useCallback(() => {
    setError(null);
    setErrorTrackId(null);
    setErrorTrackUrl(null);
    if (statusRef.current === 'error') {
      resetAudioElement();
      setStatus('idle');
      setActiveTrack(null);
    }
  }, [resetAudioElement]);

  const seek = useCallback((seconds: number) => {
    const el = audioRef.current;
    if (!el || !Number.isFinite(seconds)) return;
    const max = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : seconds;
    const clamped = Math.max(0, Math.min(max, seconds));
    try {
      el.currentTime = clamped;
      setCurrentTime(clamped);
    } catch {
      // ignore seek errors before metadata is ready
    }
  }, []);

  const startPlayback = useCallback(
    (
      track: BandAudioTrack,
      sources: string[],
      authHint: boolean,
      isDrive: boolean,
      isBlobSource: boolean
    ) => {
      const el = audioRef.current;
      if (!el) return;

      playTokenRef.current += 1;
      const playToken = playTokenRef.current;
      clearPlayStartTimeout();

      const previousActiveBlob = activeBlobUrlRef.current;
      const failWith = (message: string) => {
        resetAudioElement();
        setActiveTrack(track);
        setLoadingTrack(null);
        setLoadingProgress(null);
        setStatus('error');
        setError(message);
        setErrorTrackId(track.pieceId);
        setErrorTrackUrl(track.url);
      };

      const attempt = (idx: number) => {
        if (playTokenRef.current !== playToken) return;
        clearPlayStartTimeout();

        if (idx >= sources.length) {
          if (typeof navigator !== 'undefined' && !navigator.onLine) {
            failWith('Appareil hors ligne — connexion requise pour écouter ce fichier audio.');
          } else if (isDrive && authHint) {
            failWith(
              'Fichier audio Drive protégé : autorisez l’accès « Tous les utilisateurs disposant du lien ».'
            );
          } else {
            failWith(
              'Impossible de lire ce fichier audio dans le lecteur intégré. Vérifiez le partage du lien ou le format du fichier.'
            );
          }
          return;
        }

        const src = sources[idx];
        const usingBlob = isBlobSource && src.startsWith('blob:');

        el.onloadedmetadata = () => {
          if (playTokenRef.current !== playToken) return;
          setDuration(Number.isFinite(el.duration) ? el.duration : 0);
        };
        el.ontimeupdate = () => {
          if (playTokenRef.current !== playToken) return;
          setCurrentTime(el.currentTime || 0);
        };
        el.oncanplay = () => {
          if (playTokenRef.current !== playToken) return;
          // Source is buffered and ready; never interrupt it with a startup timeout
          clearPlayStartTimeout();
        };
        el.onplaying = () => {
          if (playTokenRef.current !== playToken) return;
          clearPlayStartTimeout();
          setStatus('playing');
          setIsPaused(false);
          setLoadingTrack(null);
          setLoadingProgress(null);
          setError(null);
          setErrorTrackId(null);
          setErrorTrackUrl(null);
          // Revoke old/evicted objectUrls only AFTER the new stream has actually started
          if (previousActiveBlob && previousActiveBlob !== src && !isUrlInCache(sessionCacheRef.current, previousActiveBlob)) {
            deferredRevokeUrlsRef.current.add(previousActiveBlob);
          }
          flushDeferredRevokes();
        };
        el.onended = () => {
          if (playTokenRef.current !== playToken) return;
          resetAudioElement();
          setStatus('idle');
          setIsPaused(false);
          setCurrentTime(0);
          setDuration(0);
          setActiveTrack(null);
        };
        el.onerror = () => {
          if (playTokenRef.current !== playToken) return;
          clearPlayStartTimeout();
          attempt(idx + 1);
        };

        // Update active track metadata right as we assign the ready source
        setActiveTrack(track);
        setCurrentTime(0);
        setDuration(0);
        setError(null);
        setErrorTrackId(null);
        setErrorTrackUrl(null);
        setStatus('loading');

        if (!usingBlob) {
          playStartTimeoutRef.current = window.setTimeout(() => {
            if (playTokenRef.current !== playToken) return;
            attempt(idx + 1);
          }, AUDIO_PLAY_START_TIMEOUT_MS);
        }

        // Assign the source ONCE and never mutate el.src or call el.load() during playback
        activeBlobUrlRef.current = usingBlob ? src : null;
        el.preload = usingBlob ? 'auto' : 'metadata';
        el.src = src;
        el.load();
        const playPromise = el.play();
        if (playPromise && typeof playPromise.catch === 'function') {
          playPromise.catch((err: unknown) => {
            if (playTokenRef.current !== playToken) return;
            clearPlayStartTimeout();
            const errName = (err as { name?: string })?.name;
            if (errName === 'NotAllowedError') {
              failWith(
                'Lecture bloquée par le navigateur. Touchez à nouveau Play pour lancer ce fichier audio.'
              );
              return;
            }
            if (errName === 'AbortError') return;
            attempt(idx + 1);
          });
        }
      };

      attempt(0);
    },
    [clearPlayStartTimeout, flushDeferredRevokes, resetAudioElement]
  );

  const toggleTrack = useCallback(
    (track: BandAudioTrack) => {
      const cleanUrl = (track.url || '').trim();
      if (!cleanUrl) return;
      const normalizedTrack: BandAudioTrack = { ...track, url: cleanUrl };

      // If this exact track is currently downloading in background, cancel that download
      if (
        loadingTrackRef.current &&
        loadingTrackRef.current.pieceId === normalizedTrack.pieceId &&
        loadingTrackRef.current.url === cleanUrl &&
        !(activeTrackRef.current?.pieceId === normalizedTrack.pieceId && statusRef.current === 'playing')
      ) {
        cancelPendingFetch();
        if (!activeTrackRef.current || statusRef.current === 'loading') {
          setActiveTrack(null);
          setStatus('idle');
        }
        return;
      }

      // Toggle off if the same track is currently active (playing or starting)
      if (
        activeTrackRef.current &&
        activeTrackRef.current.pieceId === normalizedTrack.pieceId &&
        (statusRef.current === 'playing' || statusRef.current === 'loading') &&
        !loadingTrackRef.current
      ) {
        stop();
        return;
      }

      const info = formatAudioDriveUrl(cleanUrl);
      const cacheKey = info.driveId || cleanUrl;

      // Cancel any previous pending background fetch WITHOUT interrupting the currently playing audio
      cancelPendingFetch();

      // Instant replay if already cached in session memory (zero network call!)
      const cachedUrl = getCachedUrl(cacheKey);
      if (cachedUrl) {
        startPlayback(normalizedTrack, [cachedUrl], false, info.isDrive, true);
        return;
      }

      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setLoadingTrack(null);
        setLoadingProgress(null);
        if (statusRef.current === 'playing') {
          setError('Appareil hors ligne — impossible de charger ce fichier audio.');
          setErrorTrackId(normalizedTrack.pieceId);
          setErrorTrackUrl(cleanUrl);
        } else {
          setActiveTrack(normalizedTrack);
          setStatus('error');
          setError('Appareil hors ligne — connexion requise pour charger ce fichier audio.');
          setErrorTrackId(normalizedTrack.pieceId);
          setErrorTrackUrl(cleanUrl);
        }
        return;
      }

      if (!info.isDrive || !info.driveId) {
        if (info.directUrls.length === 0) {
          if (statusRef.current !== 'playing') {
            setActiveTrack(normalizedTrack);
            setStatus('error');
          }
          setError('Lien de fichier audio invalide (URL https:// requise).');
          setErrorTrackId(normalizedTrack.pieceId);
          setErrorTrackUrl(cleanUrl);
          return;
        }
        startPlayback(normalizedTrack, info.directUrls, false, false, false);
        return;
      }

      // Google Drive: assemble full Blob in memory BEFORE replacing any currently playing track
      const fetchToken = fetchTokenRef.current;
      const isKeepingCurrentAudio = statusRef.current === 'playing' && Boolean(activeTrackRef.current);

      setLoadingTrack(normalizedTrack);
      setLoadingProgress(null);
      setError(null);
      setErrorTrackId(null);
      setErrorTrackUrl(null);
      if (!isKeepingCurrentAudio) {
        setActiveTrack(normalizedTrack);
        setCurrentTime(0);
        setDuration(0);
        setStatus('loading');
      }

      const startAsync = async () => {
        let authHint = false;
        let assembledUrl: string | null = null;

        if (!relayUnsupportedRef.current) {
          const abortCtrl = new AbortController();
          fetchAbortRef.current = abortCtrl;
          const relayRes = await fetchAudioViaAppsScript(
            info.driveId!,
            cleanUrl,
            abortCtrl.signal,
            (loaded, total) => {
              if (fetchTokenRef.current !== fetchToken) return;
              setLoadingProgress({ loaded, total });
            }
          );
          if (fetchTokenRef.current !== fetchToken) return;
          fetchAbortRef.current = null;

          if (relayRes.ok && relayRes.blob) {
            assembledUrl = storeInSessionCache(
              cacheKey,
              relayRes.blob,
              relayRes.mime || relayRes.blob.type || 'audio/mpeg'
            );
          } else {
            if (relayRes.unsupported) relayUnsupportedRef.current = true;
            if (relayRes.authError) authHint = true;
          }
        }

        if (fetchTokenRef.current !== fetchToken) return;

        if (assembledUrl) {
          startPlayback(normalizedTrack, [assembledUrl], false, true, true);
          return;
        }

        // Internal-only fallback if Apps Script relay could not assemble a Blob
        if (info.directUrls.length > 0 && !authHint) {
          startPlayback(normalizedTrack, info.directUrls, authHint, true, false);
          return;
        }

        setLoadingTrack(null);
        setLoadingProgress(null);
        const msg = authHint
          ? 'Fichier audio Drive protégé : autorisez l’accès « Tous les utilisateurs disposant du lien ».'
          : 'Impossible de lire ce fichier audio dans le lecteur intégré. Vérifiez le partage du lien ou le format du fichier.';
        setError(msg);
        setErrorTrackId(normalizedTrack.pieceId);
        setErrorTrackUrl(cleanUrl);
        if (!isKeepingCurrentAudio) {
          setActiveTrack(normalizedTrack);
          setStatus('error');
        }
      };

      void startAsync();
    },
    [cancelPendingFetch, getCachedUrl, startPlayback, stop, storeInSessionCache]
  );

  const getTrackStatus = useCallback(
    (pieceId: string, url?: string): BandAudioStatus => {
      const cleanUrl = (url || '').trim();
      if (
        loadingTrack &&
        (loadingTrack.pieceId === pieceId || (cleanUrl && loadingTrack.url === cleanUrl))
      ) {
        return 'loading';
      }
      if (
        error &&
        errorTrackId &&
        (errorTrackId === pieceId || (cleanUrl && errorTrackUrl === cleanUrl))
      ) {
        return 'error';
      }
      if (
        activeTrack &&
        (activeTrack.pieceId === pieceId || (cleanUrl && activeTrack.url === cleanUrl))
      ) {
        return status;
      }
      return 'idle';
    },
    [activeTrack, error, errorTrackId, errorTrackUrl, loadingTrack, status]
  );

  useEffect(() => {
    const el = new Audio();
    el.preload = 'metadata';
    el.setAttribute('playsinline', 'true');
    audioRef.current = el;

    const cache = sessionCacheRef.current;
    const deferred = deferredRevokeUrlsRef.current;
    return () => {
      fetchTokenRef.current += 1;
      playTokenRef.current += 1;
      if (fetchAbortRef.current) {
        fetchAbortRef.current.abort();
        fetchAbortRef.current = null;
      }
      if (playStartTimeoutRef.current !== null) {
        window.clearTimeout(playStartTimeoutRef.current);
        playStartTimeoutRef.current = null;
      }
      el.onended = null;
      el.onerror = null;
      el.onplaying = null;
      el.oncanplay = null;
      el.onloadedmetadata = null;
      el.ontimeupdate = null;
      try {
        el.pause();
        el.currentTime = 0;
      } catch {
        // ignore
      }
      el.src = '';
      el.removeAttribute('src');
      el.load();
      activeBlobUrlRef.current = null;
      deferred.forEach((url) => {
        try {
          URL.revokeObjectURL(url);
        } catch {
          // ignore
        }
      });
      deferred.clear();
      cache.forEach((entry) => {
        try {
          URL.revokeObjectURL(entry.objectUrl);
        } catch {
          // ignore
        }
      });
      cache.clear();
    };
  }, []);

  const value = useMemo<BandAudioContextValue>(
    () => ({
      activeTrack,
      loadingTrack,
      loadingProgress,
      status,
      isPaused,
      error,
      errorTrackId,
      currentTime,
      duration,
      toggleTrack,
      togglePause,
      stop,
      seek,
      clearError,
      getTrackStatus,
    }),
    [
      activeTrack,
      loadingTrack,
      loadingProgress,
      status,
      isPaused,
      error,
      errorTrackId,
      currentTime,
      duration,
      toggleTrack,
      togglePause,
      stop,
      seek,
      clearError,
      getTrackStatus,
    ]
  );

  return <BandAudioContext.Provider value={value}>{children}</BandAudioContext.Provider>;
};

function isUrlInCache(cache: Map<string, CachedAudioEntry>, url: string): boolean {
  for (const entry of cache.values()) {
    if (entry.objectUrl === url) return true;
  }
  return false;
}

export function useBandAudio(): BandAudioContextValue {
  const ctx = useContext(BandAudioContext);
  if (!ctx) {
    throw new Error('useBandAudio must be used inside BandAudioProvider');
  }
  return ctx;
}
