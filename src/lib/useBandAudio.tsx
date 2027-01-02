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

const AUDIO_RELAY_TIMEOUT_MS = 18000;
const AUDIO_PLAY_STALL_TIMEOUT_MS = 15000;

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
): { mime: string; isWav: boolean } {
  const hint = (rawHint || '').trim().toLowerCase();
  if (
    (bytes && hasRiffWaveHeader(bytes)) ||
    /^audio\/(?:x-wav|wave|vnd\.wave|wav)$/.test(hint) ||
    isWavHint(rawHint, fileNameHint, urlHint)
  ) {
    return { mime: 'audio/wav', isWav: true };
  }
  if (/^audio\/[a-z0-9.+-]+$/i.test(hint)) {
    return { mime: hint, isWav: false };
  }
  const combined = `${fileNameHint || ''} ${urlHint || ''}`.toLowerCase();
  if (/\.m4a(?:[?#]|$)/.test(combined)) return { mime: 'audio/mp4', isWav: false };
  if (/\.ogg(?:[?#]|$)/.test(combined)) return { mime: 'audio/ogg', isWav: false };
  if (/\.aac(?:[?#]|$)/.test(combined)) return { mime: 'audio/aac', isWav: false };
  if (/\.flac(?:[?#]|$)/.test(combined)) return { mime: 'audio/flac', isWav: false };
  return { mime: 'audio/mpeg', isWav: false };
}

function base64ToAudioBlob(
  rawBase64: string,
  mimeHint?: string,
  fileNameHint?: string,
  urlHint?: string
): { ok: true; blob: Blob; mime: string; isWav: boolean } | { ok: false; tooLarge: boolean; isWav: boolean } {
  const dataUriMatch = rawBase64.match(/^data:([^;]+);base64,/i);
  const detectedMime = dataUriMatch?.[1] || mimeHint;
  const wavCandidate = isWavHint(detectedMime, fileNameHint, urlHint);
  const cleaned = rawBase64
    .trim()
    .replace(/^data:[^;]+;base64,/i, '')
    .replace(/\s+/g, '');
  if (!cleaned) return { ok: false, tooLarge: false, isWav: wavCandidate };
  try {
    const binary = atob(cleaned);
    const len = binary.length;
    if (len < 16) return { ok: false, tooLarge: false, isWav: wavCandidate };
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    const resolved = resolveAudioMimeType(detectedMime, fileNameHint, urlHint, bytes);
    return {
      ok: true,
      blob: new Blob([bytes], { type: resolved.mime }),
      mime: resolved.mime,
      isWav: resolved.isWav,
    };
  } catch {
    return { ok: false, tooLarge: wavCandidate || cleaned.length > 4_000_000, isWav: wavCandidate };
  }
}

interface RelayAudioResult {
  ok: boolean;
  blob?: Blob;
  mime?: string;
  unsupported?: boolean;
  authError?: boolean;
  tooLarge?: boolean;
  isWav?: boolean;
}

async function fetchAudioViaAppsScript(
  fileId: string,
  urlHint: string,
  signal: AbortSignal
): Promise<RelayAudioResult> {
  const urlIsWav = isWavHint(urlHint);
  if (!fileId || !APPS_SCRIPT_URL) return { ok: false, unsupported: true, isWav: urlIsWav };
  const timeoutCtrl = new AbortController();
  let timedOut = false;
  const timeoutId = window.setTimeout(() => {
    timedOut = true;
    timeoutCtrl.abort();
  }, AUDIO_RELAY_TIMEOUT_MS);
  const onAbort = () => timeoutCtrl.abort();
  signal.addEventListener('abort', onAbort, { once: true });

  try {
    const endpoint = `${APPS_SCRIPT_URL}?action=getAudioBase64&fileId=${encodeURIComponent(fileId)}`;
    const response = await fetch(endpoint, {
      method: 'GET',
      redirect: 'follow',
      signal: timeoutCtrl.signal,
    });
    if (!response.ok) return { ok: false, isWav: urlIsWav };

    const ct = (response.headers.get('content-type') || '').trim().toLowerCase();
    if (ct.startsWith('audio/')) {
      const rawBlob = await response.blob();
      if (rawBlob.size > 0) {
        const resolved = resolveAudioMimeType(ct, undefined, urlHint);
        const typedBlob =
          rawBlob.type === resolved.mime ? rawBlob : new Blob([rawBlob], { type: resolved.mime });
        return { ok: true, blob: typedBlob, mime: resolved.mime, isWav: resolved.isWav };
      }
      return { ok: false, isWav: urlIsWav || isWavHint(ct) };
    }

    const text = (await response.text()).trim();
    if (!text) return { ok: false, isWav: urlIsWav };

    if (/^data:audio\/[^;]+;base64,/i.test(text)) {
      const decoded = base64ToAudioBlob(text, undefined, undefined, urlHint);
      return decoded.ok
        ? { ok: true, blob: decoded.blob, mime: decoded.mime, isWav: decoded.isWav }
        : { ok: false, tooLarge: decoded.tooLarge, isWav: decoded.isWav };
    }

    const json = JSON.parse(text) as Record<string, unknown>;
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
    const detectedWav = isWavHint(mimeHint, fileNameHint, urlHint);
    const msg = String(json.message ?? json.error ?? '');
    const isTooLarge =
      json.status === 'too_large' ||
      json.tooLarge === true ||
      /too[_\s-]?large|trop\s+volumineux|trop\s+lourd|size\s+limit|d[eé]passe/i.test(msg);

    if (isTooLarge) {
      return { ok: false, tooLarge: true, isWav: detectedWav };
    }

    if (json.status === 'error' || json.ok === false || json.error) {
      const unsupported = /inconnue|unknown|non support|invalid action|manquant/i.test(msg);
      const authError = /autoris|permission|auth|scope|acces|access/i.test(msg);
      return { ok: false, unsupported, authError, isWav: detectedWav };
    }

    const b64Candidate =
      (typeof json.base64 === 'string' && json.base64) ||
      (typeof json.audioBase64 === 'string' && json.audioBase64) ||
      (typeof json.data === 'string' && json.data) ||
      (typeof json.content === 'string' && json.content) ||
      '';
    if (b64Candidate) {
      const decoded = base64ToAudioBlob(b64Candidate, mimeHint, fileNameHint, urlHint);
      if (decoded.ok) {
        return { ok: true, blob: decoded.blob, mime: decoded.mime, isWav: decoded.isWav };
      }
      return { ok: false, tooLarge: decoded.tooLarge, isWav: decoded.isWav };
    }
    // Many default Apps Script doGet handlers return the band JSON when an action is unrecognized
    if (Array.isArray(json.repertoire) || Array.isArray(json.contrats)) {
      return { ok: false, unsupported: true, isWav: detectedWav };
    }
    return { ok: false, isWav: detectedWav };
  } catch {
    return { ok: false, tooLarge: timedOut && urlIsWav, isWav: urlIsWav };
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
  const playTimeoutRef = useRef<number | null>(null);
  const activeBlobUrlRef = useRef<string | null>(null);
  const relayUnsupportedRef = useRef(false);

  const [activeTrack, setActiveTrack] = useState<BandAudioTrack | null>(null);
  const [status, setStatus] = useState<BandAudioStatus>('idle');
  const [error, setError] = useState<string | null>(null);
  const [errorExternalUrl, setErrorExternalUrl] = useState<string | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);

  const clearPlayTimeout = useCallback(() => {
    if (playTimeoutRef.current !== null) {
      window.clearTimeout(playTimeoutRef.current);
      playTimeoutRef.current = null;
    }
  }, []);

  const revokeActiveBlobUrl = useCallback(() => {
    const objUrl = activeBlobUrlRef.current;
    if (objUrl) {
      activeBlobUrlRef.current = null;
      try {
        URL.revokeObjectURL(objUrl);
      } catch {
        // ignore revocation errors
      }
    }
  }, []);

  const releaseAudioMedia = useCallback(() => {
    clearPlayTimeout();
    const el = audioRef.current;
    if (el) {
      el.onended = null;
      el.onerror = null;
      el.onplaying = null;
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
    revokeActiveBlobUrl();
  }, [clearPlayTimeout, revokeActiveBlobUrl]);

  const stop = useCallback(() => {
    requestTokenRef.current += 1;
    if (fetchAbortRef.current) {
      fetchAbortRef.current.abort();
      fetchAbortRef.current = null;
    }
    releaseAudioMedia();
    setStatus('idle');
    setActiveTrack(null);
    setCurrentTime(0);
    setDuration(0);
    setError(null);
    setErrorExternalUrl(null);
  }, [releaseAudioMedia]);

  const clearError = useCallback(() => {
    releaseAudioMedia();
    setError(null);
    setErrorExternalUrl(null);
    setStatus((prev) => (prev === 'error' ? 'idle' : prev));
    setActiveTrack((prev) => (status === 'error' ? null : prev));
  }, [releaseAudioMedia, status]);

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

  const tryPlaySources = useCallback(
    (
      sources: string[],
      token: number,
      externalUrl: string | null,
      isDrive: boolean,
      authHint: boolean,
      isWav: boolean,
      tooLargeHint: boolean
    ) => {
      const el = audioRef.current;
      if (!el) return;

      const attempt = (idx: number) => {
        if (requestTokenRef.current !== token) return;
        clearPlayTimeout();

        // If moving away from a blob URL that failed to play/decode, free its RAM immediately
        if (idx > 0 && activeBlobUrlRef.current && sources[idx - 1] === activeBlobUrlRef.current) {
          revokeActiveBlobUrl();
        }

        if (idx >= sources.length) {
          releaseAudioMedia();
          setStatus('error');
          setErrorExternalUrl(externalUrl);
          if (typeof navigator !== 'undefined' && !navigator.onLine) {
            setError('Appareil hors ligne — connexion requise pour écouter cet audio.');
          } else if (isDrive && authHint) {
            setError(
              'Fichier Drive protégé : autorisez l’accès « Tous les utilisateurs disposant du lien ».'
            );
          } else if (isDrive && (isWav || tooLargeHint)) {
            setError(
              'Ce fichier WAV est trop volumineux ou incompatible avec la lecture intégrée sur cet appareil. Ouvrez-le directement dans Google Drive pour l’écouter.'
            );
          } else if (isWav || tooLargeHint) {
            setError(
              'Ce fichier WAV est trop volumineux ou son format ne peut pas être décodé par ce navigateur.'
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
          clearPlayTimeout();
          setStatus('playing');
          setError(null);
        };
        el.onended = () => {
          if (requestTokenRef.current !== token) return;
          releaseAudioMedia();
          setStatus('idle');
          setCurrentTime(0);
          setDuration(0);
          setActiveTrack(null);
        };
        el.onerror = () => {
          if (requestTokenRef.current !== token) return;
          clearPlayTimeout();
          attempt(idx + 1);
        };

        playTimeoutRef.current = window.setTimeout(() => {
          if (requestTokenRef.current !== token) return;
          attempt(idx + 1);
        }, AUDIO_PLAY_STALL_TIMEOUT_MS);

        el.preload = 'metadata';
        el.src = src;
        el.load();
        const playPromise = el.play();
        if (playPromise && typeof playPromise.catch === 'function') {
          playPromise.catch((err: unknown) => {
            if (requestTokenRef.current !== token) return;
            clearPlayTimeout();
            const errName = (err as { name?: string })?.name;
            if (errName === 'NotAllowedError') {
              releaseAudioMedia();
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
    [clearPlayTimeout, releaseAudioMedia, revokeActiveBlobUrl]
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

      // Stop previous track cleanly, revoke previous Blob URL, and bump request token
      requestTokenRef.current += 1;
      const token = requestTokenRef.current;
      if (fetchAbortRef.current) {
        fetchAbortRef.current.abort();
        fetchAbortRef.current = null;
      }
      releaseAudioMedia();

      const info = formatAudioDriveUrl(cleanUrl);
      let isWav = isWavHint(cleanUrl, track.title);

      setActiveTrack({ ...track, url: cleanUrl });
      setCurrentTime(0);
      setDuration(0);
      setError(null);
      setErrorExternalUrl(info.externalUrl || null);
      setStatus('loading');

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
        tryPlaySources(info.directUrls, token, info.externalUrl || null, false, false, isWav, false);
        return;
      }

      // Google Drive audio: try Apps Script relay first (when supported), then direct Drive URLs
      const startAsync = async () => {
        let authHint = false;
        let tooLargeHint = false;
        const candidateSources: string[] = [];

        if (!relayUnsupportedRef.current) {
          const abortCtrl = new AbortController();
          fetchAbortRef.current = abortCtrl;
          const relayRes = await fetchAudioViaAppsScript(info.driveId!, cleanUrl, abortCtrl.signal);
          if (requestTokenRef.current !== token) return;
          fetchAbortRef.current = null;

          if (relayRes.isWav) isWav = true;

          if (relayRes.ok && relayRes.blob) {
            revokeActiveBlobUrl();
            const objUrl = URL.createObjectURL(relayRes.blob);
            activeBlobUrlRef.current = objUrl;
            candidateSources.push(objUrl);
          } else {
            if (relayRes.unsupported) relayUnsupportedRef.current = true;
            if (relayRes.authError) authHint = true;
            if (relayRes.tooLarge) tooLargeHint = true;
          }
        }

        for (const u of info.directUrls) {
          if (!candidateSources.includes(u)) candidateSources.push(u);
        }

        tryPlaySources(
          candidateSources,
          token,
          info.externalUrl || null,
          true,
          authHint,
          isWav,
          tooLargeHint
        );
      };

      void startAsync();
    },
    [activeTrack, releaseAudioMedia, revokeActiveBlobUrl, status, stop, tryPlaySources]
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
    el.preload = 'metadata';
    el.setAttribute('playsinline', 'true');
    audioRef.current = el;

    return () => {
      requestTokenRef.current += 1;
      if (fetchAbortRef.current) {
        fetchAbortRef.current.abort();
        fetchAbortRef.current = null;
      }
      if (playTimeoutRef.current !== null) {
        window.clearTimeout(playTimeoutRef.current);
        playTimeoutRef.current = null;
      }
      el.onended = null;
      el.onerror = null;
      el.onplaying = null;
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
      if (activeBlobUrlRef.current) {
        try {
          URL.revokeObjectURL(activeBlobUrlRef.current);
        } catch {
          // ignore
        }
        activeBlobUrlRef.current = null;
      }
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
