import { PARTITIONS_CACHE_NAME, formatPdfEmbedUrl, isSafeHttpUrl } from './constants';

const IDB_NAME = 'les-ziiics-pdfs-v1';
const IDB_STORE = 'pdfs';

export type PdfCacheFailureReason =
  | 'cors_blocked'
  | 'drive_auth_required'
  | 'not_a_pdf'
  | 'network_error'
  | 'invalid_url';

export interface PdfCacheResult {
  ok: boolean;
  reason?: PdfCacheFailureReason;
  message?: string;
  sizeBytes?: number;
  resolvedUrl?: string;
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
} {
  const trimmed = (rawUrl || '').trim();
  const { directUrl, isDrive, driveId } = formatPdfEmbedUrl(trimmed);
  const canonicalUrl = directUrl || trimmed;
  if (!isDrive || !driveId) {
    return { canonicalUrl, candidates: [canonicalUrl], isDrive: false };
  }
  const candidates = [
    `https://drive.google.com/uc?export=download&id=${driveId}`,
    `https://drive.usercontent.google.com/download?id=${driveId}&export=download&confirm=t`,
  ];
  return { canonicalUrl, candidates, isDrive: true };
}

async function fetchVerifiedPdfBlob(rawUrl: string): Promise<{
  ok: boolean;
  blob?: Blob;
  canonicalUrl: string;
  reason?: PdfCacheFailureReason;
  message?: string;
}> {
  if (!rawUrl || !isSafeHttpUrl(rawUrl)) {
    return {
      ok: false,
      canonicalUrl: rawUrl,
      reason: 'invalid_url',
      message: 'Lien PDF invalide (https:// requis).',
    };
  }

  const { canonicalUrl, candidates, isDrive } = getCandidateDownloadUrls(rawUrl);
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
        return { ok: true, blob: pdfBlob, canonicalUrl };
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
          // Google Drive returned an HTML page (often auth/consent/warning) instead of the PDF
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

  if (sawAuthHtml) {
    return {
      ok: false,
      canonicalUrl,
      reason: 'drive_auth_required',
      message:
        'Google Drive bloque l’accès direct sans authentification. Partagez le fichier en « Tous les utilisateurs disposant du lien » ou téléchargez-le via le lien externe.',
    };
  }
  if (sawNotPdf) {
    return {
      ok: false,
      canonicalUrl,
      reason: 'not_a_pdf',
      message: 'Le lien distant ne renvoie pas un fichier PDF lisible.',
    };
  }
  if (isDrive) {
    return {
      ok: false,
      canonicalUrl,
      reason: 'cors_blocked',
      message:
        'Google Drive bloque la mise en cache directe depuis le navigateur (CORS / authentification). Vérifiez le partage public ou utilisez le lien externe pour enregistrer le PDF.',
    };
  }
  if (sawCorsOrNetwork) {
    return {
      ok: false,
      canonicalUrl,
      reason: 'network_error',
      message: 'Téléchargement hors ligne bloqué par le serveur distant ou réseau indisponible.',
    };
  }
  return {
    ok: false,
    canonicalUrl,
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
    };
  }
  await storeVerifiedPdfBlob(res.canonicalUrl, url, res.blob);
  return {
    ok: true,
    sizeBytes: res.blob.size,
    resolvedUrl: res.canonicalUrl,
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
    };
  }

  const fetched = await fetchVerifiedPdfBlob(url);
  if (!fetched.ok || !fetched.blob) {
    return {
      ok: false,
      reason: fetched.reason,
      message: fetched.message,
      resolvedUrl: fetched.canonicalUrl,
    };
  }

  await storeVerifiedPdfBlob(fetched.canonicalUrl, url, fetched.blob);
  triggerBrowserDownload(fetched.blob, filename);
  return {
    ok: true,
    sizeBytes: fetched.blob.size,
    resolvedUrl: fetched.canonicalUrl,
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
