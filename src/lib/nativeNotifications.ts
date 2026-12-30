import type { AppNotification, NotificationCategory, TabId } from '../types';

export type NotificationPermissionState = 'granted' | 'denied' | 'default' | 'unsupported';

export function getNotificationPermissionState(): NotificationPermissionState {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') {
    return 'unsupported';
  }
  return Notification.permission;
}

export async function requestNativeNotificationPermission(): Promise<NotificationPermissionState> {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') {
    return 'unsupported';
  }
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

export function getTabForNotificationCategory(category: NotificationCategory): TabId {
  if (category === 'partition') return 'partitions';
  if (category === 'setlist') return 'setlists';
  return 'agenda';
}

/**
 * Triggers a native device notification via the Service Worker when available,
 * falling back to `new Notification(...)` otherwise. Never throws.
 */
export async function showNativeNotification(item: AppNotification): Promise<void> {
  if (getNotificationPermissionState() !== 'granted') return;

  const tab = getTabForNotificationCategory(item.category);
  const title = 'Les Ziiics';
  const options: NotificationOptions = {
    body: item.title,
    icon: './logo.png',
    badge: './logo.png',
    tag: item.id,
    data: {
      tab,
      notificationId: item.id,
      url: `./?tab=${encodeURIComponent(tab)}`,
    },
  };

  try {
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      const registration = await navigator.serviceWorker.getRegistration();
      if (registration && typeof registration.showNotification === 'function') {
        await registration.showNotification(title, options);
        return;
      }
    }
  } catch {
    // Fall back to direct Notification constructor below
  }

  try {
    const notif = new Notification(title, options);
    notif.onclick = () => {
      try {
        window.focus();
      } catch {
        // ignore focus errors
      }
      try {
        window.dispatchEvent(
          new CustomEvent('les-ziiics-notif-click', {
            detail: { tab, notificationId: item.id },
          })
        );
      } catch {
        // ignore event errors
      }
      notif.close();
    };
  } catch {
    // Browser blocked constructor or unsupported context
  }
}

/**
 * Updates the PWA home-screen / launcher numeric badge via the Badging API.
 * Silently no-ops on devices or browsers that do not support it.
 */
export function updateAppBadge(unreadCount: number): void {
  if (typeof navigator === 'undefined') return;
  const safeCount = Math.max(0, Math.floor(Number(unreadCount) || 0));

  try {
    if (safeCount > 0 && typeof navigator.setAppBadge === 'function') {
      void Promise.resolve(navigator.setAppBadge(safeCount)).catch(() => {});
    } else if (safeCount === 0 && typeof navigator.clearAppBadge === 'function') {
      void Promise.resolve(navigator.clearAppBadge()).catch(() => {});
    }
  } catch {
    // Badging API unavailable or rejected
  }
}
