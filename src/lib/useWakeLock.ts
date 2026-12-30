import { useEffect } from 'react';

let activeConsumers = 0;
let currentSentinel: WakeLockSentinel | null = null;
let requestInFlight = false;
let visibilityListenerAttached = false;

async function requestWakeLock(): Promise<void> {
  if (activeConsumers <= 0 || requestInFlight) return;
  if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
  if (currentSentinel && !currentSentinel.released) return;

  if (typeof navigator === 'undefined' || !navigator.wakeLock || typeof navigator.wakeLock.request !== 'function') {
    return;
  }

  requestInFlight = true;
  try {
    const sentinel = await navigator.wakeLock.request('screen');
    // If all consumers closed while awaiting, release immediately
    if (activeConsumers <= 0) {
      try {
        await sentinel.release();
      } catch {
        // ignore release errors
      }
      return;
    }

    currentSentinel = sentinel;
    sentinel.addEventListener('release', () => {
      if (currentSentinel === sentinel) {
        currentSentinel = null;
      }
    });
  } catch {
    // Gracefully ignore denied permission, low-battery mode, or unsupported context
    currentSentinel = null;
  } finally {
    requestInFlight = false;
  }
}

async function releaseWakeLock(): Promise<void> {
  const sentinel = currentSentinel;
  currentSentinel = null;
  if (!sentinel || sentinel.released) return;
  try {
    await sentinel.release();
  } catch {
    // ignore release errors
  }
}

function handleVisibilityChange(): void {
  if (typeof document === 'undefined') return;
  if (document.visibilityState === 'visible' && activeConsumers > 0) {
    void requestWakeLock();
  }
}

/**
 * Keeps the screen awake via the Screen Wake Lock API while `active` is true.
 * Uses reference counting so overlapping viewers never release prematurely,
 * re-acquires on `visibilitychange`, and fails silently if unavailable or denied.
 */
export function useWakeLock(active: boolean): void {
  useEffect(() => {
    if (!active) return;

    activeConsumers += 1;
    if (!visibilityListenerAttached && typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
      visibilityListenerAttached = true;
    }

    void requestWakeLock();

    return () => {
      activeConsumers = Math.max(0, activeConsumers - 1);
      if (activeConsumers === 0) {
        if (visibilityListenerAttached && typeof document !== 'undefined') {
          document.removeEventListener('visibilitychange', handleVisibilityChange);
          visibilityListenerAttached = false;
        }
        void releaseWakeLock();
      }
    };
  }, [active]);
}
