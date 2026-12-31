import {
  APPS_SCRIPT_URL,
  PARTITIONS_CACHE_NAME,
  formatPdfEmbedUrl,
  getExternalPdfFallbackUrl,
  isSafeHttpUrl,
} from './constants';

const IDB_NAME = 'les-ziiics-pdfs-v1';
const IDB_STORE = 'pdfs';

export type PdfCacheFailureReason =
  | 'cors_blocked'
  | 'drive_auth_required'
  | 'relay_error'
  | 'not_a_pdf'
  | 'network_error'
  | 'invalid_url';

export interface PdfCacheResult {
  ok: boolean;
  reason?: PdfCacheFailureReason;
  message?: string;
  sizeBytes?: number;
  resolvedUrl?: string;
  fallbackUrl?: string;
  isDrive?: boolean;
}

interface StoredPdfEntry {
  url: string;
  blob: Blob;
  cachedAt: string;
}

function openPdfDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE, { keyPath: 'url' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbPutPdf(url: string, blob: Blob): Promise<boolean> {
  const db = await openPdfDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      const entry: StoredPdfEntry = { url, blob, cachedAt: new Date().toISOString() };
      store.put(entry);
      tx.oncomplete = () => {
        db.close();
        resolve(true);
      };
      tx.onerror = () => {
        db.close();
        resolve(false);
      };
    } catch {
      db.close();
      resolve(false);
    }
  });
}

async function idbGetPdf(url: string): Promise<Blob | null> {
  const db = await openPdfDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(url);
      req.onsuccess = () => {
        db.close();
        const entry = req.result as StoredPdfEntry | undefined;
        resolve(entry?.blob instanceof Blob ? entry.blob : null);
      };
      req.onerror = () => {
        db.close();
        resolve(null);
      };
    } catch {
      db.close();
      resolve(null);
    }
  });
}

async function idbDeletePdf(url: string): Promise<boolean> {
  const db = await openPdfDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(url);
      tx.oncomplete = () => {
        db.close();
        resolve(true);
      };
      tx.onerror = () => {
        db.close();
        resolve(false);
      };
    } catch {
      db.close();
      resolve(false);
    }
  });
}

async function idbGetAllKeys(): Promise<string[]> {
  const db = await openPdfDb();
  if (!db) return [];
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).getAllKeys();
      req.onsuccess = () => {
        db.close();
        resolve(Array.isArray(req.result) ? req.result.map(String) : []);
      };
      req.onerror = () => {
        db.close();
        resolve([]);
      };
    } catch {
      db.close();
      resolve([]);
    }
  });
}

async function idbClearAll(): Promise<void> {
  const db = await openPdfDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).clear();
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

function hasPdfMagicBytes(buffer: ArrayBuffer): boolean {
  if (buffer.byteLength < 4) return false;
  const bytes = new Uint8Array(buffer, 0, Math.min(buffer.byteLength, 1024));
  // Search first 1KB for "%PDF" (some servers prepend a BOM or whitespace)
  for (let i = 0; i <= bytes.length - 4; i += 1) {
    if (
      bytes[i] === 0x25 && // %
      bytes[i + 1] === 0x50 && // P
      bytes[i + 2] === 0x44 && // D
      bytes[i + 3] === 0x46 // F
    ) {
      return true;
    }
  }
  return false;
}

function sanitizePdfFilename(rawName: string): string {
  const clean = (rawName || 'partition')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  const base = clean || 'partition';
  return base.toLowerCase().endsWith('.pdf') ? base : `${base}.pdf`;
}

function getCandidateDownloadUrls(rawUrl: string): {
  canonicalUrl: string;
  candidates: string[];
  isDrive: boolean;
  driveId: string | null;
  fallbackUrl: string;
} {
  const trimmed = (rawUrl || '').trim();
  const { directUrl, isDrive, driveId } = formatPdfEmbedUrl(trimmed);
  const canonicalUrl = directUrl || trimmed;
  const fallbackUrl = getExternalPdfFallbackUrl(trimmed);
  if (!isDrive || !driveId) {
    return { canonicalUrl, candidates: [canonicalUrl], isDrive: false, driveId: null, fallbackUrl };
  }
  const candidates = [
    `https://drive.google.com/uc?export=download&id=${driveId}`,
    `https://drive.usercontent.google.com/download?id=${driveId}&export=download&confirm=t`,
  ];
  return { canonicalUrl, candidates, isDrive: true, driveId, fallbackUrl };
}

function base64ToPdfBlob(rawBase64: string): Blob | null {
  try {
    const cleaned = rawBase64
      .trim()
      .replace(/^data:[^;]+;base64,/i, '')
      .replace(/\s+/g, '');
    if (!cleaned) return null;
    const binary = atob(cleaned);
    const len = binary.length;
    if (len < 4) return null;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    if (!hasPdfMagicBytes(bytes.buffer)) return null;
    return new Blob([bytes], { type: 'application/pdf' });
  } catch {
    return null;
  }
}

async function fetchPdfViaAppsScript(fileId: string): Promise<{
  ok: boolean;
  blob?: Blob;
  message?: string;
}> {
  if (!fileId || !APPS_SCRIPT_URL) {
    return { ok: false };
  }
  try {
    const endpoint = `${APPS_SCRIPT_URL}?action=getPdfBase64&fileId=${encodeURIComponent(fileId)}`;
    const response = await fetch(endpoint, {
      method: 'GET',
      redirect: 'follow',
    });
    if (!response.ok) {
      return { ok: false, message: `Relais Google Apps Script indisponible (HTTP ${response.status}).` };
    }
    const text = (await response.text()).trim();
    if (!text) {
      return { ok: false, message: 'Réponse vide du relais Google Apps Script.' };
    }

    // Try JSON payload first (standard Apps Script response)
    try {
      const json = JSON.parse(text) as Record<string, unknown>;
      if (json.status === 'error') {
        const msg =
          typeof json.message === 'string' && json.message.trim()
            ? json.message.trim()
            : 'Erreur du relais Google Apps Script.';
        return { ok: false, message: msg };
      }
      const b64Candidate =
        (typeof json.base64 === 'string' && json.base64) ||
        (typeof json.pdfBase64 === 'string' && json.pdfBase64) ||
        (typeof json.data === 'string' && json.data) ||
        (typeof json.content === 'string' && json.content) ||
        '';
      if (b64Candidate) {
        const blob = base64ToPdfBlob(b64Candidate);
        if (blob) return { ok: true, blob };
        return { ok: false, message: 'Données PDF reçues invalides.' };
      }
      return {
        ok: false,
        message: 'Le relais Google Apps Script ne renvoie pas encore le PDF en base64.',
      };
    } catch {
      // Fallback: raw base64 string (e.g. "JVBERi0..." or "data:application/pdf;base64,...")
      if (/^(?:data:application\/pdf;base64,|JVBERi0)/i.test(text)) {
        const blob = base64ToPdfBlob(text);
        if (blob) return { ok: true, blob };
      }
      return { ok: false, message: 'Réponse inattendue du relais Google Apps Script.' };
    }
  } catch {
    return { ok: false, message: 'Relais Google Apps Script injoignable.' };
  }
}

async function fetchVerifiedPdfBlob(rawUrl: string): Promise<{
  ok: boolean;
  blob?: Blob;
  canonicalUrl: string;
  fallbackUrl: string;
  isDrive: boolean;
  reason?: PdfCacheFailureReason;
  message?: string;
}> {
  if (!rawUrl || !isSafeHttpUrl(rawUrl)) {
    return {
      ok: false,
      canonicalUrl: rawUrl,
      fallbackUrl: rawUrl,
      isDrive: false,
      reason: 'invalid_url',
      message: 'Lien PDF invalide (https:// requis).',
    };
  }

  const { canonicalUrl, candidates, isDrive, driveId, fallbackUrl } = getCandidateDownloadUrls(rawUrl);

  // 1. For Google Drive files, try Google Apps Script relay FIRST to bypass browser CORS/auth blocks
  let relayMessage = '';
  if (isDrive && driveId) {
    const relayRes = await fetchPdfViaAppsScript(driveId);
    if (relayRes.ok && relayRes.blob) {
      return { ok: true, blob: relayRes.blob, canonicalUrl, fallbackUrl, isDrive: true };
    }
    relayMessage = relayRes.message || '';
  }

  // 2. Direct CORS fetch (non-Drive PDFs, or fallback if Apps Script relay isn't active yet)
  let sawAuthHtml = false;
  let sawNotPdf = false;
  let sawCorsOrNetwork = false;

  for (const candidate of candidates) {
    try {
      const response = await fetch(candidate, {
        method: 'GET',
        mode: 'cors',
        credentials: 'omit',
        redirect: 'follow',
      });

      if (!response.ok || response.type === 'opaque') {
        if (response.status === 401 || response.status === 403) {
          sawAuthHtml = true;
        } else {
          sawCorsOrNetwork = true;
        }
        continue;
      }

      const contentType = (response.headers.get('content-type') || '').toLowerCase();
      const buffer = await response.arrayBuffer();
      if (hasPdfMagicBytes(buffer)) {
        const pdfBlob = new Blob([buffer], { type: 'application/pdf' });
        return { ok: true, blob: pdfBlob, canonicalUrl, fallbackUrl, isDrive };
      }

      if (contentType.includes('text/html')) {
        const snippet = new TextDecoder('utf-8', { fatal: false }).decode(
          buffer.slice(0, Math.min(buffer.byteLength, 2048))
        );
        if (
          isDrive &&
          /servicelogin|accounts\.google\.com|sign in|connexion|acces refuse|request access/i.test(
            snippet
          )
        ) {
          sawAuthHtml = true;
        } else if (isDrive) {
          sawAuthHtml = true;
        } else {
          sawNotPdf = true;
        }
      } else {
        sawNotPdf = true;
      }
    } catch {
      sawCorsOrNetwork = true;
    }
  }

  if (isDrive) {
    const detail = relayMessage
      ? `Mise en cache via le relais impossible (${relayMessage}).`
      : 'Mise en cache hors ligne indisponible pour ce fichier Drive.';
    return {
      ok: false,
      canonicalUrl,
      fallbackUrl,
      isDrive: true,
      reason: sawAuthHtml ? 'drive_auth_required' : relayMessage ? 'relay_error' : 'cors_blocked',
      message: `${detail} Vous pouvez l’ouvrir dans Google Drive / navigateur.`,
    };
  }
  if (sawNotPdf) {
    return {
      ok: false,
      canonicalUrl,
      fallbackUrl,
      isDrive: false,
      reason: 'not_a_pdf',
      message: 'Le lien distant ne renvoie pas un fichier PDF lisible. Ouvrez-le dans le navigateur.',
    };
  }
  if (sawCorsOrNetwork) {
    return {
      ok: false,
      canonicalUrl,
      fallbackUrl,
      isDrive: false,
      reason: 'network_error',
      message: 'Téléchargement hors ligne indisponible pour ce lien. Ouvrez-le dans le navigateur.',
    };
  }
  return {
    ok: false,
    canonicalUrl,
    fallbackUrl,
    isDrive: false,
    reason: 'network_error',
    message: 'Impossible de mettre le PDF en cache hors ligne.',
  };
}

export async function isPdfCached(url: string): Promise<boolean> {
  const blob = await getCachedPdfBlob(url);
  return Boolean(blob);
}

export async function getAllCachedPdfUrls(): Promise<Set<string>> {
  const result = new Set<string>();
  if (typeof caches !== 'undefined') {
    try {
      const cache = await caches.open(PARTITIONS_CACHE_NAME);
      const keys = await cache.keys();
      for (const req of keys) {
        const match = await cache.match(req);
        // Only count real readable non-opaque responses as cached offline
        if (match && match.ok && match.type !== 'opaque') {
          result.add(req.url);
        }
      }
    } catch {
      // Cache API unavailable
    }
  }
  const idbKeys = await idbGetAllKeys();
  idbKeys.forEach((k) => result.add(k));
  return result;
}

export async function getCachedPdfBlob(url: string): Promise<Blob | null> {
  if (!url) return null;
  const { directUrl } = formatPdfEmbedUrl(url);
  const candidates = Array.from(new Set([directUrl, url].filter(Boolean)));

  if (typeof caches !== 'undefined') {
    try {
      const cache = await caches.open(PARTITIONS_CACHE_NAME);
      for (const key of candidates) {
        const match = await cache.match(key);
        if (match && match.ok && match.type !== 'opaque') {
          const buf = await match.arrayBuffer();
          if (hasPdfMagicBytes(buf)) {
            return new Blob([buf], { type: 'application/pdf' });
          }
        }
      }
    } catch {
      // ignore
    }
  }

  for (const key of candidates) {
    const blob = await idbGetPdf(key);
    if (blob) {
      const buf = await blob.arrayBuffer();
      if (hasPdfMagicBytes(buf)) {
        return blob;
      }
    }
  }

  return null;
}

export async function getCachedPdfBuffer(url: string): Promise<ArrayBuffer | null> {
  const blob = await getCachedPdfBlob(url);
  return blob ? blob.arrayBuffer() : null;
}

async function storeVerifiedPdfBlob(canonicalUrl: string, rawUrl: string, blob: Blob): Promise<void> {
  let savedAny = false;
  if (typeof caches !== 'undefined') {
    try {
      const cache = await caches.open(PARTITIONS_CACHE_NAME);
      const response = new Response(blob, {
        status: 200,
        statusText: 'OK',
        headers: { 'Content-Type': 'application/pdf' },
      });
      await cache.put(canonicalUrl, response.clone());
      savedAny = true;
    } catch {
      // Fallback to IndexedDB below
    }
  }
  const idbOk = await idbPutPdf(canonicalUrl, blob);
  if (idbOk) savedAny = true;

  // Clean up any legacy broken opaque entry keyed by the raw Drive /view URL
  if (!savedAny) return;
  if (rawUrl && rawUrl !== canonicalUrl && typeof caches !== 'undefined') {
    try {
      const cache = await caches.open(PARTITIONS_CACHE_NAME);
      const old = await cache.match(rawUrl);
      if (old && old.type === 'opaque') {
        await cache.delete(rawUrl);
      }
    } catch {
      // ignore
    }
  }
}

export async function cachePdfUrlDetailed(url: string): Promise<PdfCacheResult> {
  const res = await fetchVerifiedPdfBlob(url);
  if (!res.ok || !res.blob) {
    return {
      ok: false,
      reason: res.reason,
      message: res.message,
      resolvedUrl: res.canonicalUrl,
      fallbackUrl: res.fallbackUrl,
      isDrive: res.isDrive,
    };
  }
  await storeVerifiedPdfBlob(res.canonicalUrl, url, res.blob);
  return {
    ok: true,
    sizeBytes: res.blob.size,
    resolvedUrl: res.canonicalUrl,
    fallbackUrl: res.fallbackUrl,
    isDrive: res.isDrive,
  };
}

export async function cachePdfUrl(url: string): Promise<boolean> {
  const res = await cachePdfUrlDetailed(url);
  return res.ok;
}

function triggerBrowserDownload(blob: Blob, filename: string): void {
  const objectUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objectUrl;
  a.download = sanitizePdfFilename(filename);
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 10000);
}

export async function downloadPdfToDevice(url: string, filename: string): Promise<PdfCacheResult> {
  if (!url || !isSafeHttpUrl(url)) {
    return {
      ok: false,
      reason: 'invalid_url',
      message: 'Lien PDF invalide (https:// requis).',
    };
  }

  // Prefer already cached verified blob so downloads work even offline!
  const cachedBlob = await getCachedPdfBlob(url);
  if (cachedBlob) {
    triggerBrowserDownload(cachedBlob, filename);
    return {
      ok: true,
      sizeBytes: cachedBlob.size,
      resolvedUrl: formatPdfEmbedUrl(url).directUrl || url,
      fallbackUrl: getExternalPdfFallbackUrl(url),
    };
  }

  const fetched = await fetchVerifiedPdfBlob(url);
  if (!fetched.ok || !fetched.blob) {
    return {
      ok: false,
      reason: fetched.reason,
      message: fetched.message,
      resolvedUrl: fetched.canonicalUrl,
      fallbackUrl: fetched.fallbackUrl,
      isDrive: fetched.isDrive,
    };
  }

  await storeVerifiedPdfBlob(fetched.canonicalUrl, url, fetched.blob);
  triggerBrowserDownload(fetched.blob, filename);
  return {
    ok: true,
    sizeBytes: fetched.blob.size,
    resolvedUrl: fetched.canonicalUrl,
    fallbackUrl: fetched.fallbackUrl,
    isDrive: fetched.isDrive,
  };
}

export async function removeCachedPdfUrl(url: string): Promise<boolean> {
  if (!url) return false;
  const { directUrl } = formatPdfEmbedUrl(url);
  const keys = Array.from(new Set([directUrl, url].filter(Boolean)));
  let removed = false;
  if (typeof caches !== 'undefined') {
    try {
      const cache = await caches.open(PARTITIONS_CACHE_NAME);
      for (const k of keys) {
        if (await cache.delete(k)) removed = true;
      }
    } catch {
      // ignore
    }
  }
  for (const k of keys) {
    if (await idbDeletePdf(k)) removed = true;
  }
  return removed;
}

export async function clearAllCachedPdfs(): Promise<void> {
  if (typeof caches !== 'undefined') {
    try {
      await caches.delete(PARTITIONS_CACHE_NAME);
    } catch {
      // ignore
    }
  }
  await idbClearAll();
}
