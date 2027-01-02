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

export type BandAudioStatus = 'idle' | 'loading' | 'playing' | 'error';

export interface BandAudioContextValue {
  activeTrack: BandAudioTrack | null;
  status: BandAudioStatus;
  error: string | null;
  errorExternalUrl: string | null;
  currentTime: number;
  duration: number;
  toggleTrack: (track: BandAudioTrack) => void;
  stop: () => void;
  seek: (seconds: number) => void;
  clearError: () => void;
  getTrackStatus: (pieceId: string, url?: string) => BandAudioStatus;
}

const BandAudioContext = createContext<BandAudioContextValue | null>(null);

const MAX_BLOB_CACHE = 10;

function base64ToAudioBlob(rawBase64: string, mimeHint?: string): Blob | null {
  try {
    const dataUriMatch = rawBase64.match(/^data:([^;]+);base64,/i);
    const detectedMime = dataUriMatch?.[1] || mimeHint || 'audio/mpeg';
    const safeMime = /^audio\//i.test(detectedMime) ? detectedMime : 'audio/mpeg';
    const cleaned = rawBase64
      .trim()
      .replace(/^data:[^;]+;base64,/i, '')
      .replace(/\s+/g, '');
    if (!cleaned) return null;
    const binary = atob(cleaned);
    const len = binary.length;
    if (len < 16) return null;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new Blob([bytes], { type: safeMime });
  } catch {
    return null;
  }
}

async function fetchAudioViaAppsScript(
  fileId: string,
  signal: AbortSignal
): Promise<{ ok: boolean; blob?: Blob; unsupported?: boolean; authError?: boolean }> {
  if (!fileId || !APPS_SCRIPT_URL) return { ok: false, unsupported: true };
  const timeoutCtrl = new AbortController();
  const timeoutId = window.setTimeout(() => timeoutCtrl.abort(), 14000);
  const onAbort = () => timeoutCtrl.abort();
  signal.addEventListener('abort', onAbort, { once: true });

  try {
    const endpoint = `${APPS_SCRIPT_URL}?action=getAudioBase64&fileId=${encodeURIComponent(fileId)}`;
    const response = await fetch(endpoint, {
      method: 'GET',
      redirect: 'follow',
      signal: timeoutCtrl.signal,
    });
    if (!response.ok) return { ok: false };
    const text = (await response.text()).trim();
    if (!text) return { ok: false };

    if (/^data:audio\/[^;]+;base64,/i.test(text)) {
      const blob = base64ToAudioBlob(text);
      return blob ? { ok: true, blob } : { ok: false };
    }

    const json = JSON.parse(text) as Record<string, unknown>;
    if (json.status === 'error' || json.ok === false || json.error) {
      const msg = String(json.message ?? json.error ?? '');
      const unsupported = /inconnue|unknown|non support|invalid action|manquant/i.test(msg);
      const authError = /autoris|permission|auth|scope|acces|access/i.test(msg);
      return { ok: false, unsupported, authError };
    }
    const b64Candidate =
      (typeof json.base64 === 'string' && json.base64) ||
      (typeof json.audioBase64 === 'string' && json.audioBase64) ||
      (typeof json.data === 'string' && json.data) ||
      (typeof json.content === 'string' && json.content) ||
      '';
    if (b64Candidate) {
      const mime =
        typeof json.mimeType === 'string'
          ? json.mimeType
          : typeof json.mime === 'string'
          ? json.mime
          : undefined;
      const blob = base64ToAudioBlob(b64Candidate, mime);
      if (blob) return { ok: true, blob };
    }
    // Many default Apps Script doGet handlers return the band JSON when an action is unrecognized
    if (Array.isArray(json.repertoire) || Array.isArray(json.contrats)) {
      return { ok: false, unsupported: true };
    }
    return { ok: false };
  } catch {
    return { ok: false };
  } finally {
    window.clearTimeout(timeoutId);
    signal.removeEventListener('abort', onAbort);
  }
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
  const requestTokenRef = useRef(0);
  const fetchAbortRef = useRef<AbortController | null>(null);
  const blobUrlCacheRef = useRef<Map<string, string>>(new Map());
  const relayUnsupportedRef = useRef(false);

  const [activeTrack, setActiveTrack] = useState<BandAudioTrack | null>(null);
  const [status, setStatus] = useState<BandAudioStatus>('idle');
  const [error, setError] = useState<string | null>(null);
  const [errorExternalUrl, setErrorExternalUrl] = useState<string | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);

  const storeBlobUrl = useCallback((cacheKey: string, blob: Blob): string => {
    const cache = blobUrlCacheRef.current;
    const existing = cache.get(cacheKey);
    if (existing) {
      cache.delete(cacheKey);
      cache.set(cacheKey, existing);
      return existing;
    }
    while (cache.size >= MAX_BLOB_CACHE) {
      const oldestKey = cache.keys().next().value;
      if (!oldestKey) break;
      const oldUrl = cache.get(oldestKey);
      cache.delete(oldestKey);
      if (oldUrl) URL.revokeObjectURL(oldUrl);
    }
    const objUrl = URL.createObjectURL(blob);
    cache.set(cacheKey, objUrl);
    return objUrl;
  }, []);

  const stop = useCallback(() => {
    requestTokenRef.current += 1;
    if (fetchAbortRef.current) {
      fetchAbortRef.current.abort();
      fetchAbortRef.current = null;
    }
    const el = audioRef.current;
    if (el) {
      el.onended = null;
      el.onerror = null;
      el.onplaying = null;
      el.onloadedmetadata = null;
      el.ontimeupdate = null;
      el.pause();
      el.currentTime = 0;
      el.removeAttribute('src');
      el.load();
    }
    setStatus('idle');
    setActiveTrack(null);
    setCurrentTime(0);
    setDuration(0);
    setError(null);
    setErrorExternalUrl(null);
  }, []);

  const clearError = useCallback(() => {
    setError(null);
    setErrorExternalUrl(null);
    setStatus((prev) => (prev === 'error' ? 'idle' : prev));
    setActiveTrack((prev) => (status === 'error' ? null : prev));
  }, [status]);

  const seek = useCallback((seconds: number) => {
    const el = audioRef.current;
    if (!el || !Number.isFinite(seconds)) return;
    const max = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : seconds;
    const clamped = Math.max(0, Math.min(max, seconds));
    el.currentTime = clamped;
    setCurrentTime(clamped);
  }, []);

  const tryPlaySources = useCallback(
    (
      sources: string[],
      token: number,
      externalUrl: string | null,
      isDrive: boolean,
      authHint: boolean
    ) => {
      const el = audioRef.current;
      if (!el) return;

      const attempt = (idx: number) => {
        if (requestTokenRef.current !== token) return;
        if (idx >= sources.length) {
          setStatus('error');
          setErrorExternalUrl(externalUrl);
          if (typeof navigator !== 'undefined' && !navigator.onLine) {
            setError('Appareil hors ligne — connexion requise pour écouter cet audio.');
          } else if (isDrive && authHint) {
            setError(
              'Fichier Drive protégé : autorisez l’accès « Tous les utilisateurs disposant du lien ».'
            );
          } else if (isDrive) {
            setError(
              'Impossible de lire cet audio Google Drive. Vérifiez le partage du lien ou ouvrez-le dans Drive.'
            );
          } else {
            setError('Impossible de lire ce fichier audio.');
          }
          return;
        }

        const src = sources[idx];
        el.onloadedmetadata = () => {
          if (requestTokenRef.current !== token) return;
          setDuration(Number.isFinite(el.duration) ? el.duration : 0);
        };
        el.ontimeupdate = () => {
          if (requestTokenRef.current !== token) return;
          setCurrentTime(el.currentTime || 0);
        };
        el.onplaying = () => {
          if (requestTokenRef.current !== token) return;
          setStatus('playing');
          setError(null);
        };
        el.onended = () => {
          if (requestTokenRef.current !== token) return;
          setStatus('idle');
          setCurrentTime(0);
          setActiveTrack(null);
        };
        el.onerror = () => {
          if (requestTokenRef.current !== token) return;
          attempt(idx + 1);
        };

        el.src = src;
        el.load();
        const playPromise = el.play();
        if (playPromise && typeof playPromise.catch === 'function') {
          playPromise.catch((err: unknown) => {
            if (requestTokenRef.current !== token) return;
            const errName = (err as { name?: string })?.name;
            if (errName === 'NotAllowedError') {
              setStatus('error');
              setErrorExternalUrl(externalUrl);
              setError('Lecture bloquée par le navigateur. Touchez à nouveau Play pour lancer.');
              return;
            }
            if (errName === 'AbortError') return;
            attempt(idx + 1);
          });
        }
      };

      attempt(0);
    },
    []
  );

  const toggleTrack = useCallback(
    (track: BandAudioTrack) => {
      const cleanUrl = (track.url || '').trim();
      if (!cleanUrl) return;

      // Toggle off if the same track is currently loading or playing
      if (
        activeTrack &&
        activeTrack.pieceId === track.pieceId &&
        (status === 'playing' || status === 'loading')
      ) {
        stop();
        return;
      }

      // Stop previous track cleanly and bump request token
      requestTokenRef.current += 1;
      const token = requestTokenRef.current;
      if (fetchAbortRef.current) {
        fetchAbortRef.current.abort();
        fetchAbortRef.current = null;
      }
      const el = audioRef.current;
      if (el) {
        el.pause();
        el.currentTime = 0;
        el.removeAttribute('src');
        el.load();
      }

      const info = formatAudioDriveUrl(cleanUrl);
      const cacheKey = info.driveId || cleanUrl;
      const cachedObjUrl = blobUrlCacheRef.current.get(cacheKey);

      setActiveTrack({ ...track, url: cleanUrl });
      setCurrentTime(0);
      setDuration(0);
      setError(null);
      setErrorExternalUrl(info.externalUrl || null);
      setStatus('loading');

      // Replay instantly if already cached in memory
      if (cachedObjUrl) {
        tryPlaySources([cachedObjUrl], token, info.externalUrl || null, info.isDrive, false);
        return;
      }

      // Clear offline message immediately when online check fails
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setStatus('error');
        setError('Appareil hors ligne — cet audio nécessite une connexion Internet.');
        setErrorExternalUrl(info.externalUrl || null);
        return;
      }

      if (!info.isDrive || !info.driveId) {
        if (info.directUrls.length === 0) {
          setStatus('error');
          setError('Lien audio invalide (URL https:// requise).');
          return;
        }
        tryPlaySources(info.directUrls, token, info.externalUrl || null, false, false);
        return;
      }

      // Google Drive audio: try Apps Script relay first (when supported), then direct Drive URLs
      const startAsync = async () => {
        let authHint = false;
        const candidateSources: string[] = [];

        if (!relayUnsupportedRef.current) {
          const abortCtrl = new AbortController();
          fetchAbortRef.current = abortCtrl;
          const relayRes = await fetchAudioViaAppsScript(info.driveId!, abortCtrl.signal);
          if (requestTokenRef.current !== token) return;
          fetchAbortRef.current = null;

          if (relayRes.ok && relayRes.blob) {
            const objUrl = storeBlobUrl(cacheKey, relayRes.blob);
            candidateSources.push(objUrl);
          } else {
            if (relayRes.unsupported) relayUnsupportedRef.current = true;
            if (relayRes.authError) authHint = true;
          }
        }

        for (const u of info.directUrls) {
          if (!candidateSources.includes(u)) candidateSources.push(u);
        }

        tryPlaySources(candidateSources, token, info.externalUrl || null, true, authHint);
      };

      void startAsync();
    },
    [activeTrack, status, stop, storeBlobUrl, tryPlaySources]
  );

  const getTrackStatus = useCallback(
    (pieceId: string, url?: string): BandAudioStatus => {
      if (!activeTrack) return 'idle';
      if (activeTrack.pieceId === pieceId) return status;
      if (url && activeTrack.url === url.trim()) return status;
      return 'idle';
    },
    [activeTrack, status]
  );

  useEffect(() => {
    const el = new Audio();
    el.preload = 'none';
    el.setAttribute('playsinline', 'true');
    audioRef.current = el;

    const blobCache = blobUrlCacheRef.current;
    return () => {
      requestTokenRef.current += 1;
      if (fetchAbortRef.current) {
        fetchAbortRef.current.abort();
      }
      el.pause();
      el.removeAttribute('src');
      el.load();
      blobCache.forEach((objUrl) => URL.revokeObjectURL(objUrl));
      blobCache.clear();
    };
  }, []);

  const value = useMemo<BandAudioContextValue>(
    () => ({
      activeTrack,
      status,
      error,
      errorExternalUrl,
      currentTime,
      duration,
      toggleTrack,
      stop,
      seek,
      clearError,
      getTrackStatus,
    }),
    [
      activeTrack,
      status,
      error,
      errorExternalUrl,
      currentTime,
      duration,
      toggleTrack,
      stop,
      seek,
      clearError,
      getTrackStatus,
    ]
  );

  return <BandAudioContext.Provider value={value}>{children}</BandAudioContext.Provider>;
};

export function useBandAudio(): BandAudioContextValue {
  const ctx = useContext(BandAudioContext);
  if (!ctx) {
    throw new Error('useBandAudio must be used inside BandAudioProvider');
  }
  return ctx;
}
