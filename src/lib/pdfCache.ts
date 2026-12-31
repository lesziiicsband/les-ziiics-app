import {
  APPS_SCRIPT_URL,
  PARTITIONS_CACHE_NAME,
  formatPdfEmbedUrl,
  getExternalPdfFallbackUrl,
  isSafeHttpUrl,
  normalizeText,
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

export interface PdfCacheMeta {
  pieceId?: string;
  pupitre?: string;
}

export interface PdfCacheResult {
  ok: boolean;
  alreadyCached?: boolean;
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
  rawUrl?: string;
  driveId?: string | null;
  pieceId?: string;
  pupitre?: string;
  pupitreKey?: string;
}

export function buildPiecePupitreCacheKey(pieceId?: string, pupitre?: string): string | null {
  const pid = (pieceId || '').trim();
  const pup = normalizeText(pupitre || '');
  if (!pid || !pup) return null;
  return `piece:${pid}::${pup}`;
}

export function buildDriveCacheKey(driveId?: string | null): string | null {
  const id = (driveId || '').trim();
  return id ? `drive:${id}` : null;
}

export function isPdfCachedInSet(
  cachedKeys: Set<string>,
  url?: string,
  meta?: PdfCacheMeta
): boolean {
  if (!cachedKeys || cachedKeys.size === 0) return false;
  if (url) {
    const { directUrl, driveId } = formatPdfEmbedUrl(url);
    if (directUrl && cachedKeys.has(directUrl)) return true;
    if (cachedKeys.has(url)) return true;
    const driveKey = buildDriveCacheKey(driveId);
    if (driveKey && cachedKeys.has(driveKey)) return true;
  }
  const pieceKey = buildPiecePupitreCacheKey(meta?.pieceId, meta?.pupitre);
  if (pieceKey && cachedKeys.has(pieceKey)) return true;
  return false;
}

export function countUniqueCachedPdfs(cachedKeys: Set<string>): number {
  let count = 0;
  cachedKeys.forEach((k) => {
    if (/^https?:\/\//i.test(k)) count += 1;
  });
  return count;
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

async function idbPutPdf(
  url: string,
  blob: Blob,
  extras?: { rawUrl?: string; driveId?: string | null; pieceId?: string; pupitre?: string }
): Promise<boolean> {
  const db = await openPdfDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      const getReq = store.get(url);
      getReq.onsuccess = () => {
        const existing = getReq.result as StoredPdfEntry | undefined;
        const pieceId = (extras?.pieceId || existing?.pieceId || '').trim() || undefined;
        const pupitre = (extras?.pupitre || existing?.pupitre || '').trim() || undefined;
        const pupitreKey = pupitre ? normalizeText(pupitre) : existing?.pupitreKey;
        const entry: StoredPdfEntry = {
          url,
          blob,
          cachedAt: new Date().toISOString(),
          rawUrl: extras?.rawUrl || existing?.rawUrl,
          driveId: extras?.driveId ?? existing?.driveId ?? formatPdfEmbedUrl(url).driveId,
          pieceId,
          pupitre,
          pupitreKey,
        };
        store.put(entry);
      };
      getReq.onerror = () => {
        const pieceId = (extras?.pieceId || '').trim() || undefined;
        const pupitre = (extras?.pupitre || '').trim() || undefined;
        const entry: StoredPdfEntry = {
          url,
          blob,
          cachedAt: new Date().toISOString(),
          rawUrl: extras?.rawUrl,
          driveId: extras?.driveId ?? formatPdfEmbedUrl(url).driveId,
          pieceId,
          pupitre,
          pupitreKey: pupitre ? normalizeText(pupitre) : undefined,
        };
        store.put(entry);
      };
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

async function idbGetAllEntries(): Promise<StoredPdfEntry[]> {
  const db = await openPdfDb();
  if (!db) return [];
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).getAll();
      req.onsuccess = () => {
        db.close();
        resolve(Array.isArray(req.result) ? (req.result as StoredPdfEntry[]) : []);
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

export async function fetchPdfViaAppsScript(fileId: string): Promise<{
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

    try {
      const json = JSON.parse(text) as Record<string, unknown>;
      if (json.status === 'error') {
        const rawMsg = typeof json.message === 'string' ? json.message.trim() : '';
        const isAuthError = /DriveApp|autoris|permission|auth|scope/i.test(rawMsg);
        return {
          ok: false,
          message: isAuthError
            ? 'Autorisation Google Drive requise côté script.'
            : 'Relais indisponible pour le moment.',
        };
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
        message: 'Relais indisponible pour ce fichier.',
      };
    } catch {
      if (/^(?:data:application\/pdf;base64,|JVBERi0)/i.test(text)) {
        const blob = base64ToPdfBlob(text);
        if (blob) return { ok: true, blob };
      }
      return { ok: false, message: 'Relais indisponible pour ce fichier.' };
    }
  } catch {
    return { ok: false, message: 'Relais indisponible pour le moment.' };
  }
}

export async function fetchVerifiedPdfBlob(rawUrl: string): Promise<{
  ok: boolean;
  blob?: Blob;
  canonicalUrl: string;
  fallbackUrl: string;
  isDrive: boolean;
  driveId: string | null;
  reason?: PdfCacheFailureReason;
  message?: string;
}> {
  if (!rawUrl || !isSafeHttpUrl(rawUrl)) {
    return {
      ok: false,
      canonicalUrl: rawUrl,
      fallbackUrl: rawUrl,
      isDrive: false,
      driveId: null,
      reason: 'invalid_url',
      message: 'Lien PDF invalide (https:// requis).',
    };
  }

  const { canonicalUrl, candidates, isDrive, driveId, fallbackUrl } = getCandidateDownloadUrls(rawUrl);

  // 1. For Google Drive files, try Google Apps Script relay first; if unauthorized/unavailable, provide direct Drive link
  if (isDrive && driveId) {
    const relayRes = await fetchPdfViaAppsScript(driveId);
    if (relayRes.ok && relayRes.blob) {
      return { ok: true, blob: relayRes.blob, canonicalUrl, fallbackUrl, isDrive: true, driveId };
    }
    const isAuth = /autoris|permission|drive/i.test(relayRes.message || '');
    return {
      ok: false,
      canonicalUrl,
      fallbackUrl: canonicalUrl || fallbackUrl,
      isDrive: true,
      driveId,
      reason: isAuth ? 'drive_auth_required' : 'relay_error',
      message: 'Enregistrement direct via Google Drive disponible.',
    };
  }

  // 2. Direct CORS fetch for non-Drive PDFs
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
        sawCorsOrNetwork = true;
        continue;
      }

      const buffer = await response.arrayBuffer();
      if (hasPdfMagicBytes(buffer)) {
        const pdfBlob = new Blob([buffer], { type: 'application/pdf' });
        return { ok: true, blob: pdfBlob, canonicalUrl, fallbackUrl, isDrive: false, driveId: null };
      }
      sawNotPdf = true;
    } catch {
      sawCorsOrNetwork = true;
    }
  }

  if (sawNotPdf) {
    return {
      ok: false,
      canonicalUrl,
      fallbackUrl,
      isDrive: false,
      driveId: null,
      reason: 'not_a_pdf',
      message: 'Le lien distant ne renvoie pas un fichier PDF lisible.',
    };
  }
  return {
    ok: false,
    canonicalUrl,
    fallbackUrl,
    isDrive: false,
    driveId: null,
    reason: sawCorsOrNetwork ? 'network_error' : 'cors_blocked',
    message: 'Impossible de télécharger ce PDF hors ligne.',
  };
}

export async function isPdfCached(url: string, meta?: PdfCacheMeta): Promise<boolean> {
  const blob = await getCachedPdfBlob(url, meta);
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
        if (match && match.ok && match.type !== 'opaque') {
          result.add(req.url);
          const dk = buildDriveCacheKey(formatPdfEmbedUrl(req.url).driveId);
          if (dk) result.add(dk);
        }
      }
    } catch {
      // Cache API unavailable
    }
  }
  const entries = await idbGetAllEntries();
  for (const entry of entries) {
    if (!entry || !(entry.blob instanceof Blob)) continue;
    if (entry.url) result.add(entry.url);
    if (entry.rawUrl) result.add(entry.rawUrl);
    const dk = buildDriveCacheKey(entry.driveId || formatPdfEmbedUrl(entry.url).driveId);
    if (dk) result.add(dk);
    const pk = buildPiecePupitreCacheKey(entry.pieceId, entry.pupitre || entry.pupitreKey);
    if (pk) result.add(pk);
  }
  return result;
}

export async function getCachedPdfBlob(url: string, meta?: PdfCacheMeta): Promise<Blob | null> {
  const { directUrl, driveId } = formatPdfEmbedUrl(url || '');
  const candidates = Array.from(new Set([directUrl, url].filter(Boolean)));

  // 1. Exact lookup in Cache Storage
  if (candidates.length > 0 && typeof caches !== 'undefined') {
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

  // 2. Exact lookup in IndexedDB
  for (const key of candidates) {
    const blob = await idbGetPdf(key);
    if (blob) {
      const buf = await blob.arrayBuffer();
      if (hasPdfMagicBytes(buf)) {
        return blob.type === 'application/pdf'
          ? blob
          : new Blob([buf], { type: 'application/pdf' });
      }
    }
  }

  // 3. Fallback metadata lookup in IndexedDB (pieceId + pupitre, or Google Drive fileId)
  const targetPieceId = (meta?.pieceId || '').trim();
  const targetPupitreKey = normalizeText(meta?.pupitre || '');
  if (driveId || (targetPieceId && targetPupitreKey)) {
    const entries = await idbGetAllEntries();
    for (const entry of entries) {
      if (!(entry?.blob instanceof Blob)) continue;
      const entryDriveId = entry.driveId || formatPdfEmbedUrl(entry.url).driveId;
      const matchesDrive = Boolean(driveId && entryDriveId && entryDriveId === driveId);
      const entryPupKey = entry.pupitreKey || normalizeText(entry.pupitre || '');
      const matchesPiece = Boolean(
        targetPieceId &&
          targetPupitreKey &&
          entry.pieceId === targetPieceId &&
          entryPupKey === targetPupitreKey
      );
      if (matchesDrive || matchesPiece) {
        const buf = await entry.blob.arrayBuffer();
        if (hasPdfMagicBytes(buf)) {
          return entry.blob.type === 'application/pdf'
            ? entry.blob
            : new Blob([buf], { type: 'application/pdf' });
        }
      }
    }
  }

  return null;
}

export async function getCachedPdfBuffer(url: string, meta?: PdfCacheMeta): Promise<ArrayBuffer | null> {
  const blob = await getCachedPdfBlob(url, meta);
  return blob ? blob.arrayBuffer() : null;
}

export async function storeVerifiedPdfBlob(
  canonicalUrl: string,
  rawUrl: string,
  blob: Blob,
  meta?: PdfCacheMeta
): Promise<void> {
  const pdfBlob =
    blob.type === 'application/pdf' ? blob : new Blob([blob], { type: 'application/pdf' });
  const { driveId } = formatPdfEmbedUrl(canonicalUrl || rawUrl);
  let savedAny = false;

  if (typeof caches !== 'undefined') {
    try {
      const cache = await caches.open(PARTITIONS_CACHE_NAME);
      const response = new Response(pdfBlob, {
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

  const idbOk = await idbPutPdf(canonicalUrl, pdfBlob, {
    rawUrl,
    driveId,
    pieceId: meta?.pieceId,
    pupitre: meta?.pupitre,
  });
  if (idbOk) savedAny = true;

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

export async function cachePdfUrlDetailed(
  url: string,
  meta?: PdfCacheMeta
): Promise<PdfCacheResult> {
  const { directUrl, isDrive, driveId } = formatPdfEmbedUrl(url || '');
  const canonicalUrl = directUrl || url;

  // If already stored locally, attach pieceId/pupitre metadata without refetching
  const existingBlob = await getCachedPdfBlob(url, meta);
  if (existingBlob) {
    if (meta?.pieceId || meta?.pupitre) {
      await idbPutPdf(canonicalUrl, existingBlob, {
        rawUrl: url,
        driveId,
        pieceId: meta.pieceId,
        pupitre: meta.pupitre,
      });
    }
    return {
      ok: true,
      alreadyCached: true,
      sizeBytes: existingBlob.size,
      resolvedUrl: canonicalUrl,
      fallbackUrl: getExternalPdfFallbackUrl(url),
      isDrive,
    };
  }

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
  await storeVerifiedPdfBlob(res.canonicalUrl, url, res.blob, meta);
  return {
    ok: true,
    sizeBytes: res.blob.size,
    resolvedUrl: res.canonicalUrl,
    fallbackUrl: res.fallbackUrl,
    isDrive: res.isDrive,
  };
}

export async function cachePdfUrl(url: string, meta?: PdfCacheMeta): Promise<boolean> {
  const res = await cachePdfUrlDetailed(url, meta);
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

export async function downloadPdfToDevice(
  url: string,
  filename: string,
  meta?: PdfCacheMeta
): Promise<PdfCacheResult> {
  if (!url || !isSafeHttpUrl(url)) {
    return {
      ok: false,
      reason: 'invalid_url',
      message: 'Lien PDF invalide (https:// requis).',
    };
  }

  const { directUrl, isDrive, driveId } = formatPdfEmbedUrl(url);
  const canonicalUrl = directUrl || url;

  // Prefer already-cached verified blob so downloads work offline with zero blocking error
  const cachedBlob = await getCachedPdfBlob(url, meta);
  if (cachedBlob) {
    if (meta?.pieceId || meta?.pupitre) {
      await idbPutPdf(canonicalUrl, cachedBlob, {
        rawUrl: url,
        driveId,
        pieceId: meta.pieceId,
        pupitre: meta.pupitre,
      });
    }
    try {
      triggerBrowserDownload(cachedBlob, filename);
    } catch {
      // Non-blocking: file is already safely stored offline in IndexedDB
    }
    return {
      ok: true,
      alreadyCached: true,
      sizeBytes: cachedBlob.size,
      resolvedUrl: canonicalUrl,
      fallbackUrl: getExternalPdfFallbackUrl(url),
      isDrive,
    };
  }

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return {
      ok: false,
      reason: 'network_error',
      message: 'Appareil hors ligne : ce PDF n’a pas encore été téléchargé.',
      resolvedUrl: canonicalUrl,
      fallbackUrl: getExternalPdfFallbackUrl(url),
      isDrive,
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

  await storeVerifiedPdfBlob(fetched.canonicalUrl, url, fetched.blob, meta);
  try {
    triggerBrowserDownload(fetched.blob, filename);
  } catch {
    // Non-blocking: file is safely stored in IndexedDB & Cache Storage for offline viewing
  }
  return {
    ok: true,
    sizeBytes: fetched.blob.size,
    resolvedUrl: fetched.canonicalUrl,
    fallbackUrl: fetched.fallbackUrl,
    isDrive: fetched.isDrive,
  };
}

export async function removeCachedPdfUrl(url: string, meta?: PdfCacheMeta): Promise<boolean> {
  if (!url && !meta?.pieceId) return false;
  const { directUrl, driveId } = formatPdfEmbedUrl(url || '');
  const keys = new Set([directUrl, url].filter(Boolean));
  let removed = false;

  const targetPieceId = (meta?.pieceId || '').trim();
  const targetPupitreKey = normalizeText(meta?.pupitre || '');
  if (driveId || (targetPieceId && targetPupitreKey)) {
    const entries = await idbGetAllEntries();
    for (const entry of entries) {
      const entryDriveId = entry.driveId || formatPdfEmbedUrl(entry.url).driveId;
      const entryPupKey = entry.pupitreKey || normalizeText(entry.pupitre || '');
      if (
        (driveId && entryDriveId === driveId) ||
        (targetPieceId &&
          targetPupitreKey &&
          entry.pieceId === targetPieceId &&
          entryPupKey === targetPupitreKey)
      ) {
        keys.add(entry.url);
      }
    }
  }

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
