import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Bell, CheckCheck, Circle, X } from 'lucide-react';
import { formatNotificationDate } from '../lib/constants';
import type { AppNotification, NotificationCategory } from '../types';

interface NotificationsBellProps {
  notifications: AppNotification[];
  readIds: Set<string>;
  onToggleRead: (id: string) => void;
  onMarkAllRead: () => void;
}

const CATEGORY_META: Record<
  NotificationCategory,
  { label: string; badgeClass: string }
> = {
  contrat: {
    label: 'Contrat',
    badgeClass:
      'bg-emerald-100 text-emerald-900 border-emerald-200 dark:bg-emerald-950/70 dark:text-emerald-200 dark:border-emerald-800/80',
  },
  partition: {
    label: 'Partition',
    badgeClass:
      'bg-blue-100 text-blue-900 border-blue-200 dark:bg-blue-950/70 dark:text-blue-200 dark:border-blue-800/80',
  },
  setlist: {
    label: 'Setlist',
    badgeClass:
      'bg-amber-100 text-amber-900 border-amber-300 dark:bg-amber-950/70 dark:text-amber-200 dark:border-amber-800/80',
  },
};

export const NotificationsBell: React.FC<NotificationsBellProps> = ({
  notifications,
  readIds,
  onToggleRead,
  onMarkAllRead,
}) => {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const sortedNotifications = useMemo(
    () =>
      [...notifications].sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      ),
    [notifications]
  );

  const unreadCount = useMemo(
    () => sortedNotifications.filter((n) => !readIds.has(n.id)).length,
    [sortedNotifications, readIds]
  );

  // Close on Escape key or outside click on desktop
  useEffect(() => {
    if (!open) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };

    const handlePointerDown = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handlePointerDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handlePointerDown);
    };
  }, [open]);

  const badgeText = unreadCount > 99 ? '99+' : String(unreadCount);

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-label={
          unreadCount > 0
            ? `Notifications (${unreadCount} non lue${unreadCount > 1 ? 's' : ''})`
            : 'Notifications'
        }
        aria-expanded={open}
        aria-haspopup="dialog"
        className="relative min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition"
      >
        <Bell className="w-[18px] h-[18px]" />
        {unreadCount > 0 && (
          <span
            aria-hidden="true"
            className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold font-mono-num leading-none flex items-center justify-center ring-2 ring-white dark:ring-[#0a0a0b]"
          >
            {badgeText}
          </span>
        )}
      </button>

      {open && (
        <>
          {/* Mobile backdrop */}
          <div
            className="fixed inset-0 z-40 bg-black/50 sm:hidden"
            onClick={() => setOpen(false)}
            aria-hidden="true"
          />

          {/* Panel: bottom-centered modal on mobile, anchored dropdown on sm+ */}
          <div
            role="dialog"
            aria-label="Centre de notifications"
            className="fixed inset-x-3 bottom-20 top-16 z-50 sm:inset-auto sm:absolute sm:right-0 sm:top-full sm:mt-2 sm:w-[24rem] sm:max-h-[30rem] flex flex-col rounded-2xl bg-white dark:bg-[#121215] border border-neutral-200 dark:border-neutral-800 shadow-2xl overflow-hidden"
          >
            <div className="px-4 py-3 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between gap-2 shrink-0">
              <div className="min-w-0">
                <h2 className="font-display text-lg font-bold leading-tight text-neutral-950 dark:text-white">
                  Notifications
                </h2>
                <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                  {unreadCount > 0
                    ? `${unreadCount} non lue${unreadCount > 1 ? 's' : ''}`
                    : 'Tout est lu'}
                </p>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={onMarkAllRead}
                  disabled={unreadCount === 0}
                  className="min-h-[34px] px-2.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 bg-neutral-100 dark:bg-neutral-800 text-neutral-800 dark:text-neutral-200 hover:bg-[#facc15] hover:text-[#0a0a0b] disabled:opacity-40 disabled:hover:bg-neutral-100 dark:disabled:hover:bg-neutral-800 disabled:hover:text-neutral-800 dark:disabled:hover:text-neutral-200 transition"
                >
                  <CheckCheck className="w-3.5 h-3.5 shrink-0" />
                  <span>Tout marquer comme lu</span>
                </button>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Fermer les notifications"
                  className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800 sm:hidden"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-neutral-200 dark:divide-neutral-800">
              {sortedNotifications.length === 0 ? (
                <div className="px-4 py-10 text-center">
                  <Bell className="w-8 h-8 mx-auto text-neutral-300 dark:text-neutral-700 mb-2" />
                  <p className="text-sm font-semibold text-neutral-700 dark:text-neutral-300">
                    Aucune notification pour le moment
                  </p>
                  <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
                    Les ajouts et modifications de contrats, partitions et setlists apparaîtront ici.
                  </p>
                </div>
              ) : (
                sortedNotifications.map((item) => {
                  const isRead = readIds.has(item.id);
                  const meta = CATEGORY_META[item.category];
                  return (
                    <div
                      key={item.id}
                      className={`px-4 py-3 transition ${
                        isRead
                          ? 'bg-transparent opacity-80'
                          : 'bg-amber-50/70 dark:bg-[#facc15]/[0.07]'
                      }`}
                    >
                      <div className="flex items-start gap-2.5">
                        <span
                          aria-hidden="true"
                          className="mt-1.5 shrink-0 flex items-center justify-center w-2.5"
                        >
                          {!isRead ? (
                            <Circle className="w-2.5 h-2.5 fill-rose-500 text-rose-500" />
                          ) : (
                            <span className="w-1.5 h-1.5 rounded-full bg-neutral-300 dark:bg-neutral-700" />
                          )}
                        </span>

                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5 mb-1">
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[10px] font-bold uppercase tracking-wide ${meta.badgeClass}`}
                            >
                              {meta.label}
                            </span>
                            <span className="text-[11px] font-mono-num text-neutral-500 dark:text-neutral-400">
                              {formatNotificationDate(item.createdAt)}
                            </span>
                          </div>

                          <p
                            className={`text-sm leading-snug break-words ${
                              isRead
                                ? 'font-normal text-neutral-700 dark:text-neutral-300'
                                : 'font-semibold text-neutral-950 dark:text-white'
                            }`}
                          >
                            {item.title}
                          </p>

                          <div className="mt-1.5 flex items-center justify-between gap-2">
                            <span className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate">
                              {item.author ? `Par ${item.author}` : ''}
                            </span>

                            <button
                              type="button"
                              onClick={() => onToggleRead(item.id)}
                              className={`shrink-0 text-[11px] font-bold px-2 py-1 rounded-md border transition ${
                                isRead
                                  ? 'border-neutral-300 dark:border-neutral-700 text-neutral-600 dark:text-neutral-300 hover:border-[#facc15] hover:text-neutral-950 dark:hover:text-[#facc15]'
                                  : 'border-rose-300 dark:border-rose-800/80 bg-white dark:bg-[#1a1a1f] text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/50'
                              }`}
                            >
                              {isRead ? 'Marquer non lue' : 'Marquer comme lue'}
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
};
