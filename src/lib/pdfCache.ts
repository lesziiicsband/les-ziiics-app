import { PARTITIONS_CACHE_NAME } from './constants';

export async function isPdfCached(url: string): Promise<boolean> {
  if (!url || typeof caches === 'undefined') return false;
  try {
    const cache = await caches.open(PARTITIONS_CACHE_NAME);
    const match = await cache.match(url);
    return Boolean(match);
  } catch {
    return false;
  }
}

export async function getAllCachedPdfUrls(): Promise<Set<string>> {
  const result = new Set<string>();
  if (typeof caches === 'undefined') return result;
  try {
    const cache = await caches.open(PARTITIONS_CACHE_NAME);
    const keys = await cache.keys();
    keys.forEach((req) => result.add(req.url));
  } catch {
    // Cache API unavailable
  }
  return result;
}

export async function cachePdfUrl(url: string): Promise<boolean> {
  if (!url || typeof caches === 'undefined') return false;
  try {
    const cache = await caches.open(PARTITIONS_CACHE_NAME);
    // Try CORS fetch first, fall back to opaque no-cors so external PDFs still cache offline
    try {
      const response = await fetch(url, { mode: 'cors' });
      if (response.ok) {
        await cache.put(url, response.clone());
        return true;
      }
    } catch {
      const opaque = await fetch(url, { mode: 'no-cors' });
      await cache.put(url, opaque.clone());
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export async function removeCachedPdfUrl(url: string): Promise<boolean> {
  if (!url || typeof caches === 'undefined') return false;
  try {
    const cache = await caches.open(PARTITIONS_CACHE_NAME);
    return await cache.delete(url);
  } catch {
    return false;
  }
}

export async function clearAllCachedPdfs(): Promise<void> {
  if (typeof caches === 'undefined') return;
  try {
    await caches.delete(PARTITIONS_CACHE_NAME);
  } catch {
    // ignore
  }
}
