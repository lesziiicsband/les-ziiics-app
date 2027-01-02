import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, RefreshCw, WifiOff } from 'lucide-react';
import { fetchBandData, postBandAction, postSetlistAction } from './lib/api';
import {
  APP_LAST_UPDATED,
  formatPdfEmbedUrl,
  getPupitreGroupKey,
  normalizeContratStatut,
  normalizePieceType,
  normalizeSetParts,
  normalizeText,
  toSheetPieceType,
} from './lib/constants';
import {
  getNotificationPermissionState,
  showNativeNotification,
  updateAppBadge,
} from './lib/nativeNotifications';
import {
  cachePdfUrlDetailed,
  clearAllCachedPdfs,
  countUniqueCachedPdfs,
  downloadPdfToDevice,
  getAllCachedPdfUrls,
  removeCachedPdfUrl,
  type PdfCacheMeta,
} from './lib/pdfCache';
import {
  enqueuePendingSync,
  loadApiCache,
  loadContratOverrides,
  loadLocalContrats,
  loadLocalPieces,
  loadNotifications,
  loadOfflineMeta,
  loadPendingSync,
  loadPieceOverrides,
  loadPreferences,
  loadReadNotificationIds,
  loadSetlists,
  loadVotesOverride,
  saveApiCache,
  saveContratOverrides,
  saveLocalContrats,
  saveLocalPieces,
  saveNotifications,
  saveOfflineMeta,
  savePendingSync,
  savePieceOverrides,
  savePreferences,
  saveReadNotificationIds,
  saveSetlists,
  saveVotesOverride,
  type OfflineMeta,
  type PieceOverride,
} from './lib/storage';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import { BottomNav } from './components/BottomNav';
import { AgendaView } from './components/AgendaView';
import { PartitionsView, type SaveMorceauInput } from './components/PartitionsView';
import { SetlistsView } from './components/SetlistsView';
import { OutilsView } from './components/OutilsView';
import { ProfilView } from './components/ProfilView';
import { useStageTimer } from './lib/useStageTimer';
import { loadAdminUnlocked, saveAdminUnlocked, verifyAdminPin } from './lib/adminMode';
import { PWAInstallButton } from './components/PWAInstallButton';
import { NotificationsBell } from './components/NotificationsBell';
import { MiniAudioBar } from './components/AudioPlayButton';
import { BandAudioProvider } from './lib/useBandAudio';
import type {
  ApiPayload,
  AppNotification,
  Contrat,
  ContractSetlist,
  NotificationCategory,
  PendingSyncAction,
  RepertoirePiece,
  SetPart,
  TabId,
  UserPreferences,
  VoteStatus,
} from './types';

function setlistStructureKey(sets: SetPart[]): string {
  return JSON.stringify(
    sets.map((s) => ({
      name: s.name,
      items: s.items.map((it) => `${it.instanceId}:${it.numero}`),
    }))
  );
}

export default function App() {
  const isOnline = useOnlineStatus();
  const stageTimer = useStageTimer();
  const [isAdmin, setIsAdmin] = useState<boolean>(() => loadAdminUnlocked());

  const [prefs, setPrefs] = useState<UserPreferences>(() => loadPreferences());
  const [activeTab, setActiveTab] = useState<TabId>(() => {
    try {
      const param = new URLSearchParams(window.location.search).get('tab');
      if (
        param === 'agenda' ||
        param === 'partitions' ||
        param === 'setlists' ||
        param === 'outils' ||
        param === 'profil'
      ) {
        return param;
      }
    } catch {
      // ignore URL parsing error
    }
    return loadPreferences().defaultTab;
  });

  const [apiData, setApiData] = useState<ApiPayload>(() => {
    const cached = loadApiCache();
    return (
      cached ?? {
        membres: [],
        contrats: [],
        repertoire: [],
        setlists: [],
        syncedAt: '',
      }
    );
  });

  const [localContrats, setLocalContrats] = useState<Contrat[]>(() => loadLocalContrats());
  const [contratOverrides, setContratOverrides] = useState<
    Record<string, Partial<Omit<Contrat, 'id' | 'votes' | 'source'>>>
  >(() => loadContratOverrides());
  const [localPieces, setLocalPieces] = useState<RepertoirePiece[]>(() => loadLocalPieces());
  const [pieceOverrides, setPieceOverrides] = useState<Record<string, PieceOverride>>(() =>
    loadPieceOverrides()
  );
  const [votesOverride, setVotesOverride] = useState<Record<string, Record<string, VoteStatus | ''>>>(
    () => loadVotesOverride()
  );
  const [setlists, setSetlists] = useState<Record<string, ContractSetlist>>(() => loadSetlists());
  const [notifications, setNotifications] = useState<AppNotification[]>(() => loadNotifications());
  const [readNotificationIds, setReadNotificationIds] = useState<Set<string>>(
    () => new Set(loadReadNotificationIds())
  );
  const [pendingSync, setPendingSync] = useState<PendingSyncAction[]>(() => loadPendingSync());
  const [selectedSetlistContratId, setSelectedSetlistContratId] = useState<string>('');

  const [isSyncing, setIsSyncing] = useState(false);
  const [isFlushingQueue, setIsFlushingQueue] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [cachedUrls, setCachedUrls] = useState<Set<string>>(() => new Set());
  const [offlineMeta, setOfflineMeta] = useState<OfflineMeta>(() => loadOfflineMeta());
  const [isPreloading, setIsPreloading] = useState(false);
  const [preloadScope, setPreloadScope] = useState<'all' | 'pupitres' | null>(null);
  const [preloadProgress, setPreloadProgress] = useState<{ done: number; total: number } | null>(
    null
  );
  const [toast, setToast] = useState<{
    message: string;
    variant: 'info' | 'success' | 'error';
    action?: { label: string; href: string };
  } | null>(null);
  const toastTimerRef = React.useRef<number | null>(null);
  const activeMemberNameRef = React.useRef<string>('');
  const setlistsRef = React.useRef<Record<string, ContractSetlist>>(setlists);
  const contratsRef = React.useRef<Contrat[]>([]);
  const notificationsEnabledRef = React.useRef<boolean>(prefs.notificationsEnabled);
  const notificationCategoriesRef = React.useRef(prefs.notificationCategories);

  useEffect(() => {
    setlistsRef.current = setlists;
  }, [setlists]);

  useEffect(() => {
    notificationsEnabledRef.current = prefs.notificationsEnabled;
    notificationCategoriesRef.current = prefs.notificationCategories;
  }, [prefs.notificationsEnabled, prefs.notificationCategories]);

  // Keep PWA home-screen / launcher badge synchronized with unread count
  useEffect(() => {
    const unreadCount = notifications.filter((n) => !readNotificationIds.has(n.id)).length;
    updateAppBadge(unreadCount);
  }, [notifications, readNotificationIds]);

  // Focus the right section when clicking a native notification (SW postMessage or direct fallback event)
  useEffect(() => {
    const applyTab = (rawTab?: unknown) => {
      if (
        rawTab === 'agenda' ||
        rawTab === 'partitions' ||
        rawTab === 'setlists' ||
        rawTab === 'outils' ||
        rawTab === 'profil'
      ) {
        setActiveTab(rawTab);
      }
    };

    const handleSwMessage = (event: MessageEvent) => {
      if (event.data && event.data.type === 'NOTIFICATION_CLICK') {
        applyTab(event.data.tab);
      }
    };

    const handleDirectNotifClick = (event: Event) => {
      const custom = event as CustomEvent<{ tab?: unknown }>;
      applyTab(custom.detail?.tab);
    };

    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', handleSwMessage);
    }
    window.addEventListener('les-ziiics-notif-click', handleDirectNotifClick);

    return () => {
      if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('message', handleSwMessage);
      }
      window.removeEventListener('les-ziiics-notif-click', handleDirectNotifClick);
    };
  }, []);

  const showToast = useCallback(
    (
      message: string,
      variant: 'info' | 'success' | 'error' = 'info',
      action?: { label: string; href: string }
    ) => {
      if (toastTimerRef.current) {
        window.clearTimeout(toastTimerRef.current);
      }
      setToast({ message, variant, action });
      const duration = action ? 8500 : variant === 'error' ? 4500 : 3200;
      toastTimerRef.current = window.setTimeout(() => {
        setToast((prev) => (prev?.message === message ? null : prev));
      }, duration);
    },
    []
  );

  // Apply theme (light / dark / auto)
  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const isDark =
        prefs.theme === 'dark' || (prefs.theme === 'auto' && media.matches);
      document.documentElement.classList.toggle('dark', isDark);
      const metaTheme = document.getElementById('meta-theme-color');
      if (metaTheme) metaTheme.setAttribute('content', isDark ? '#0A0A0B' : '#F6F6F2');
    };
    apply();
    if (prefs.theme === 'auto') {
      media.addEventListener('change', apply);
      return () => media.removeEventListener('change', apply);
    }
  }, [prefs.theme]);

  // Apply text scale preference
  useEffect(() => {
    const scale =
      prefs.textSize === 'xlarge' ? '1.16' : prefs.textSize === 'large' ? '1.08' : '1';
    document.documentElement.style.setProperty('--app-font-scale', scale);
  }, [prefs.textSize]);

  // Persist preferences
  const updatePrefs = useCallback((patch: Partial<UserPreferences>) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      savePreferences(next);
      return next;
    });
  }, []);

  // Load cached PDF list on mount
  useEffect(() => {
    getAllCachedPdfUrls().then(setCachedUrls);
  }, []);

  // Flush pending offline actions when online (supports manual retry with toast feedback)
  const flushPendingQueue = useCallback(
    async (manual = false) => {
      const queue = loadPendingSync();
      if (queue.length === 0) {
        if (manual) showToast('Aucune action en attente');
        return;
      }
      if (!navigator.onLine) {
        if (manual) showToast('Hors-ligne : impossible de renvoyer la file pour le moment.', 'error');
        return;
      }
      setIsFlushingQueue(true);
      try {
        const remaining: PendingSyncAction[] = [];
        let sentCount = 0;
        for (const action of queue) {
          const res =
            action.type === 'saveSetlist' || action.type === 'validateSetlist'
              ? await postSetlistAction(action.type, action.payload)
              : await postBandAction(action.type, action.payload);
          if (res.ok) {
            sentCount += 1;
            if (action.type === 'saveMorceau') {
              const sentNum = Number(action.payload.Numero);
              const rawSentParoles = action.payload.Paroles ?? action.payload.paroles;
              if (Number.isFinite(sentNum) && rawSentParoles !== undefined) {
                const sentParoles = String(rawSentParoles).replace(/\r\n?/g, '\n');
                const cleanSentParoles = sentParoles.trim() ? sentParoles : '';
                setPieceOverrides((prev) => {
                  let changed = false;
                  const next = { ...prev };
                  for (const [pid, ov] of Object.entries(next)) {
                    if (ov.numero === sentNum && ov.paroles === cleanSentParoles) {
                      const updatedOv = { ...ov };
                      delete updatedOv.paroles;
                      changed = true;
                      if (Object.keys(updatedOv).length === 0) delete next[pid];
                      else next[pid] = updatedOv;
                    }
                  }
                  if (changed) {
                    savePieceOverrides(next);
                    return next;
                  }
                  return prev;
                });
              }
            }
          } else {
            remaining.push({
              ...action,
              lastError: res.error || 'Échec d’envoi',
            });
          }
        }
        savePendingSync(remaining);
        setPendingSync(remaining);
        if (manual) {
          if (remaining.length === 0) {
            showToast('Toutes les actions en attente ont été envoyées', 'success');
          } else if (sentCount > 0) {
            showToast(`${sentCount} envoyée(s) · ${remaining.length} encore en attente`, 'info');
          } else {
            showToast('Aucune action envoyée · consultez le détail ci-dessous', 'error');
          }
        }
      } finally {
        setIsFlushingQueue(false);
      }
    },
    [showToast]
  );

  const handleUnlockAdmin = useCallback(
    (pin: string): boolean => {
      if (!verifyAdminPin(pin)) return false;
      saveAdminUnlocked(true);
      setIsAdmin(true);
      showToast('Mode Administrateur déverrouillé', 'success');
      return true;
    },
    [showToast]
  );

  const handleLockAdmin = useCallback(() => {
    saveAdminUnlocked(false);
    setIsAdmin(false);
    showToast('Mode Administrateur verrouillé');
  }, [showToast]);

  const handleClearPendingQueue = useCallback(() => {
    if (!isAdmin) return;
    savePendingSync([]);
    setPendingSync([]);
    showToast('File d’attente vidée');
  }, [isAdmin, showToast]);

  // Sync live data from Google Apps Script API
  const refreshData = useCallback(
    async (silent = false) => {
      if (!navigator.onLine) {
        if (!silent) showToast('Mode hors-ligne : données locales affichées');
        return;
      }
      setIsSyncing(true);
      setSyncError(null);
      try {
        const fresh = await fetchBandData();
        setApiData(fresh);
        saveApiCache(fresh);

        // Give Google Sheet data priority: clear stale local overrides for fields provided by the Sheet
        if (fresh.repertoire.length > 0) {
          const pendingPieceNums = new Set<number>();
          for (const queued of loadPendingSync()) {
            if (queued.type === 'saveMorceau') {
              const qNum = Number(queued.payload.Numero);
              if (Number.isFinite(qNum)) pendingPieceNums.add(qNum);
            }
          }
          setPieceOverrides((prev) => {
            let changed = false;
            const next = { ...prev };
            for (const remote of fresh.repertoire) {
              const ov = next[remote.id];
              if (!ov) continue;
              const updatedOv = { ...ov };
              let itemChanged = false;
              const isPlaceholderTitle = remote.titre.trim() === `Morceau #${remote.numero}`;
              if (remote.numero > 0 && updatedOv.numero !== undefined) {
                delete updatedOv.numero;
                itemChanged = true;
              }
              if (remote.titre.trim() !== '' && !isPlaceholderTitle && updatedOv.titre !== undefined) {
                delete updatedOv.titre;
                itemChanged = true;
              }
              if (remote.style && remote.style.trim() !== '' && updatedOv.style !== undefined) {
                delete updatedOv.style;
                itemChanged = true;
              }
              if (remote.annee && remote.annee.trim() !== '' && updatedOv.annee !== undefined) {
                delete updatedOv.annee;
                itemChanged = true;
              }
              if (!pendingPieceNums.has(remote.numero) && updatedOv.paroles !== undefined) {
                delete updatedOv.paroles;
                itemChanged = true;
              }
              if (remote.typeMorceau !== undefined && updatedOv.typeMorceau !== undefined) {
                delete updatedOv.typeMorceau;
                itemChanged = true;
              }
              if (
                !pendingPieceNums.has(remote.numero) &&
                remote.audioUrl &&
                remote.audioUrl.trim() !== '' &&
                updatedOv.audioUrl !== undefined
              ) {
                delete updatedOv.audioUrl;
                itemChanged = true;
              }
              if (updatedOv.partitions && remote.partitions) {
                const keptPartitions = { ...updatedOv.partitions };
                let partChanged = false;
                for (const pup of Object.keys(keptPartitions)) {
                  if (remote.partitions[pup] && remote.partitions[pup].trim() !== '') {
                    delete keptPartitions[pup];
                    partChanged = true;
                  }
                }
                if (partChanged) {
                  itemChanged = true;
                  if (Object.keys(keptPartitions).length === 0) {
                    delete updatedOv.partitions;
                  } else {
                    updatedOv.partitions = keptPartitions;
                  }
                }
              }
              if (itemChanged) {
                changed = true;
                if (Object.keys(updatedOv).length === 0) {
                  delete next[remote.id];
                } else {
                  next[remote.id] = updatedOv;
                }
              }
            }
            if (changed) {
              savePieceOverrides(next);
              return next;
            }
            return prev;
          });
        }

        // Prune confirmed empty vote overrides once the remote Sheet no longer has the vote
        if (fresh.contrats.length > 0) {
          const pendingVoteKeys = new Set<string>();
          for (const queued of loadPendingSync()) {
            if (queued.type === 'vote') {
              const cid = String(queued.payload.contratId ?? queued.payload.id ?? '');
              const mid = String(queued.payload.memberId ?? '');
              if (cid && mid) pendingVoteKeys.add(`${cid}::${mid}`);
            }
          }
          setVotesOverride((prev) => {
            let changed = false;
            const next = { ...prev };
            for (const remote of fresh.contrats) {
              const ovMap = next[remote.id];
              if (!ovMap) continue;
              const updatedMap = { ...ovMap };
              let mapChanged = false;
              for (const [mid, val] of Object.entries(updatedMap)) {
                if (val === '' && !remote.votes[mid] && !pendingVoteKeys.has(`${remote.id}::${mid}`)) {
                  delete updatedMap[mid];
                  mapChanged = true;
                }
              }
              if (mapChanged) {
                changed = true;
                if (Object.keys(updatedMap).length === 0) delete next[remote.id];
                else next[remote.id] = updatedMap;
              }
            }
            if (changed) {
              saveVotesOverride(next);
              return next;
            }
            return prev;
          });
        }

        // Merge API setlists without clobbering more recent local edits
        if (fresh.setlists.length > 0) {
          setSetlists((prev) => {
            const next = { ...prev };
            for (const remote of fresh.setlists) {
              const local = next[remote.contratId];
              if (!local || new Date(remote.updatedAt) >= new Date(local.updatedAt)) {
                next[remote.contratId] = remote;
              }
            }
            saveSetlists(next);
            return next;
          });
        }

        // Merge remote notifications if provided by Google Apps Script
        if (fresh.notifications && fresh.notifications.length > 0) {
          setNotifications((prev) => {
            const byId = new Map<string, AppNotification>();
            for (const item of [...fresh.notifications!, ...prev]) {
              if (!byId.has(item.id)) byId.set(item.id, item);
            }
            const merged = Array.from(byId.values())
              .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
              .slice(0, 100);
            saveNotifications(merged);
            return merged;
          });
        }

        // Auto-select first member if none chosen yet
        if (fresh.membres.length > 0) {
          setPrefs((prev) => {
            if (prev.activeMemberId && fresh.membres.some((m) => m.ID === prev.activeMemberId)) {
              return prev;
            }
            const first = fresh.membres[0];
            const next: UserPreferences = {
              ...prev,
              activeMemberId: first.ID,
              overridePupitrePrincipal: prev.overridePupitrePrincipal || first.Pupitre_Principal,
              overridePupitreSecondaire:
                prev.overridePupitreSecondaire !== undefined
                  ? prev.overridePupitreSecondaire
                  : first.Pupitre_Secondaire,
            };
            savePreferences(next);
            return next;
          });
        }

        await flushPendingQueue();
        if (!silent) showToast('Données synchronisées');
      } catch {
        setSyncError('Synchronisation impossible pour le moment. Cache local utilisé.');
        if (!silent) showToast('API indisponible : cache local conservé');
      } finally {
        setIsSyncing(false);
      }
    },
    [flushPendingQueue, showToast]
  );

  // Initial silent fetch on boot
  useEffect(() => {
    refreshData(true);
  }, [refreshData]);

  // Retry flushing queue when connectivity returns
  useEffect(() => {
    if (isOnline && pendingSync.length > 0) {
      flushPendingQueue();
    }
  }, [isOnline, pendingSync.length, flushPendingQueue]);

  // Merged contracts with field overrides, safe defaults, and vote overrides
  const allContrats = useMemo<Contrat[]>(() => {
    const merged = [...apiData.contrats, ...localContrats];
    return merged.map((c) => {
      const ovFields = contratOverrides[c.id];
      const ovVotes = votesOverride[c.id];
      const withFields = ovFields ? { ...c, ...ovFields } : c;
      const mergedVotes: Record<string, VoteStatus> = {};
      for (const [mid, val] of Object.entries(withFields.votes)) {
        if (val === 'present' || val === 'absent' || val === 'incertain') {
          mergedVotes[mid] = val;
        }
      }
      if (ovVotes) {
        for (const [mid, val] of Object.entries(ovVotes)) {
          if (val === 'present' || val === 'absent' || val === 'incertain') {
            mergedVotes[mid] = val;
          } else {
            delete mergedVotes[mid];
          }
        }
      }
      return {
        ...withFields,
        tarif: withFields.tarif ?? '',
        statut: normalizeContratStatut(withFields.statut),
        votes: mergedVotes,
      };
    });
  }, [apiData.contrats, localContrats, contratOverrides, votesOverride]);

  // Merged repertoire where non-empty Google Sheet fields always take priority over local fallbacks
  const allRepertoire = useMemo<RepertoirePiece[]>(() => {
    const merged = [...apiData.repertoire, ...localPieces];
    return merged.map((p) => {
      const ov = pieceOverrides[p.id];
      if (!ov) return p;
      const hasSheetTitle =
        Boolean(p.titre && p.titre.trim() !== '') &&
        p.titre.trim() !== `Morceau #${p.numero}`;
      return {
        ...p,
        numero: p.source === 'api' && p.numero > 0 ? p.numero : (ov.numero ?? p.numero),
        titre: hasSheetTitle ? p.titre : (ov.titre ?? p.titre),
        style:
          p.style && p.style.trim() !== ''
            ? p.style
            : ov.style !== undefined
              ? ov.style
              : p.style,
        annee:
          p.annee && p.annee.trim() !== ''
            ? p.annee
            : ov.annee !== undefined
              ? ov.annee
              : p.annee,
        paroles: ov.paroles !== undefined ? ov.paroles : p.paroles,
        typeMorceau: p.typeMorceau !== undefined ? p.typeMorceau : ov.typeMorceau,
        audioUrl: ov.audioUrl !== undefined ? ov.audioUrl : p.audioUrl,
        partitions: ov.partitions ? { ...ov.partitions, ...p.partitions } : p.partitions,
      };
    });
  }, [apiData.repertoire, localPieces, pieceOverrides]);

  const activeMember = useMemo(
    () =>
      apiData.membres.find((m) => m.ID === prefs.activeMemberId) ??
      apiData.membres[0] ??
      null,
    [apiData.membres, prefs.activeMemberId]
  );

  const effectivePupitrePrincipal =
    prefs.overridePupitrePrincipal || activeMember?.Pupitre_Principal || 'Trompette 1';
  const effectivePupitreSecondaire =
    prefs.overridePupitreSecondaire !== undefined
      ? prefs.overridePupitreSecondaire
      : activeMember?.Pupitre_Secondaire || '';

  useEffect(() => {
    activeMemberNameRef.current = activeMember?.Nom || '';
  }, [activeMember]);

  useEffect(() => {
    contratsRef.current = allContrats;
  }, [allContrats]);

  const pushNotification = useCallback((category: NotificationCategory, title: string) => {
    const categoryAllowed = notificationCategoriesRef.current?.[category] !== false;
    if (!categoryAllowed) return;
    const author = activeMemberNameRef.current || undefined;
    const item: AppNotification = {
      id: `notif-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      category,
      title,
      ...(author ? { author } : {}),
      createdAt: new Date().toISOString(),
    };
    setNotifications((prev) => {
      const next = [item, ...prev].slice(0, 100);
      saveNotifications(next);
      return next;
    });
    // Native device notification only when master switch and menu switch are both enabled and permitted
    if (
      notificationsEnabledRef.current &&
      categoryAllowed &&
      getNotificationPermissionState() === 'granted'
    ) {
      void showNativeNotification(item);
    }
    // Best-effort sync to Google Sheet if online (never blocks or alters existing sheet flows)
    if (typeof navigator !== 'undefined' && navigator.onLine) {
      postBandAction('saveNotification', { ...item }).catch(() => {});
    }
  }, []);

  const handleToggleNotificationRead = useCallback((id: string) => {
    setReadNotificationIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      saveReadNotificationIds(Array.from(next));
      return next;
    });
  }, []);

  const handleMarkAllNotificationsRead = useCallback(() => {
    setReadNotificationIds((prev) => {
      const next = new Set(prev);
      for (const n of notifications) next.add(n.id);
      saveReadNotificationIds(Array.from(next));
      return next;
    });
  }, [notifications]);

  // Handlers
  const handleVote = useCallback(
    async (contratId: string, memberId: string, status: VoteStatus | '') => {
      // Update local state immediately so the UI always reflects the vote (or cleared vote)
      setVotesOverride((prev) => {
        const next = {
          ...prev,
          [contratId]: { ...(prev[contratId] ?? {}), [memberId]: status },
        };
        saveVotesOverride(next);
        return next;
      });

      const currentContrats = contratsRef.current;
      const existing = currentContrats.find((c) => c.id === contratId);
      const resolvedId = (existing?.id ?? contratId).trim();
      const numericId = /^\d+$/.test(resolvedId) ? Number(resolvedId) : undefined;
      const numeroContrat = (existing?.numero ?? '').trim();

      const basePayload: Record<string, unknown> = {
        contratId: resolvedId,
        contractId: resolvedId,
        id: resolvedId,
        ID: numericId !== undefined ? numericId : resolvedId,
        ...(numeroContrat ? { Numero_Contrat: numeroContrat, numeroContrat } : {}),
        memberId,
        status,
        statut: status,
      };

      let res = await postBandAction('vote', basePayload);
      const isNotFound = (err?: string) => /contrat\s+introuvable|not\s*found/i.test(err || '');

      // Safe retry #1: if Sheet ID is stored as a number and strict comparison failed on string
      if (!res.ok && isNotFound(res.error) && numericId !== undefined) {
        res = await postBandAction('vote', {
          ...basePayload,
          contratId: numericId,
          contractId: numericId,
          id: numericId,
        });
      }

      // Safe retry #2: only if Numero_Contrat is unique across all contracts (avoid hitting wrong row)
      if (
        !res.ok &&
        isNotFound(res.error) &&
        numeroContrat &&
        numeroContrat !== resolvedId &&
        currentContrats.filter((c) => (c.numero || '').trim() === numeroContrat).length === 1
      ) {
        res = await postBandAction('vote', {
          ...basePayload,
          contratId: numeroContrat,
          contractId: numeroContrat,
        });
      }

      if (res.ok) {
        showToast(
          status === '' ? 'Vote retiré · Enregistré sur Google Sheet' : 'Enregistré sur Google Sheet',
          'success'
        );
      } else if (isNotFound(res.error)) {
        const label = existing?.titre
          ? `« ${existing.titre} » (ID ${resolvedId})`
          : numeroContrat
          ? `#${numeroContrat}`
          : `ID ${resolvedId}`;
        showToast(
          `Vote gardé sur cet appareil · Contrat ${label} absent de l’onglet Contrats du Google Sheet.`,
          'error'
        );
      } else {
        const voteLabel =
          status === 'present'
            ? 'Présent'
            : status === 'incertain'
            ? 'Incertain'
            : status === 'absent'
            ? 'Absent'
            : 'Vote retiré';
        const cLabel = existing?.titre || (numeroContrat ? `#${numeroContrat}` : `ID ${resolvedId}`);
        setPendingSync(
          enqueuePendingSync({
            type: 'vote',
            payload: basePayload,
            label: `${cLabel} · ${voteLabel}`,
            lastError: res.error || 'Hors-ligne',
          })
        );
        showToast(
          `Erreur d’envoi Google Sheet : ${res.error || 'hors-ligne'}`,
          'error'
        );
      }
    },
    [showToast]
  );

  const handleCreateContrat = useCallback(
    async (draft: Omit<Contrat, 'id' | 'votes' | 'source'>) => {
      if (!isAdmin) return;
      const newContrat: Contrat = {
        ...draft,
        id: `local-${Date.now()}`,
        votes: {},
        source: 'local',
      };
      setLocalContrats((prev) => {
        const next = [newContrat, ...prev];
        saveLocalContrats(next);
        return next;
      });
      const apiPayload = {
        ID: newContrat.id,
        id: newContrat.id,
        contratId: newContrat.id,
        contractId: newContrat.id,
        Numero_Contrat: newContrat.numero,
        Titre: newContrat.titre,
        Date: newContrat.date,
        Heure_RDV: newContrat.heureRdv,
        Plage_Horaire_Signee: newContrat.plageHoraire,
        Lieu: newContrat.lieu,
        Tenue: newContrat.tenue,
        Tarif: newContrat.tarif,
        Notes: newContrat.notes ?? '',
        Lien_Drive: newContrat.lienDrive ?? '',
        Lien_PDF: newContrat.lienDrive ?? '',
        Statut: newContrat.statut,
      };
      pushNotification(
        'contrat',
        `Nouveau contrat : ${newContrat.titre || newContrat.numero}`
      );
      const res = await postBandAction('contrat', apiPayload);
      if (res.ok) {
        showToast('Enregistré sur Google Sheet', 'success');
      } else {
        setPendingSync(
          enqueuePendingSync({
            type: 'contrat',
            payload: apiPayload,
            label: newContrat.titre || (newContrat.numero ? `#${newContrat.numero}` : 'Contrat'),
            lastError: res.error || 'Hors-ligne',
          })
        );
        showToast(
          `Erreur d’envoi Google Sheet : ${res.error || 'hors-ligne'}`,
          'error'
        );
      }
    },
    [isAdmin, pushNotification, showToast]
  );

  const handleUpdateContrat = useCallback(
    async (
      contratId: string,
      updates: Partial<Omit<Contrat, 'id' | 'votes' | 'source'>>,
      toastMessage?: string
    ) => {
      if (!isAdmin) return;
      const existing = allContrats.find((c) => c.id === contratId);
      if (!existing) return;

      const updatedContrat: Contrat = {
        ...existing,
        ...updates,
        tarif: updates.tarif !== undefined ? updates.tarif : existing.tarif ?? '',
        statut: normalizeContratStatut(updates.statut ?? existing.statut),
      };

      if (existing.source === 'local') {
        setLocalContrats((prev) => {
          const next = prev.map((c) => (c.id === contratId ? updatedContrat : c));
          saveLocalContrats(next);
          return next;
        });
      } else {
        setContratOverrides((prev) => {
          const next = {
            ...prev,
            [contratId]: {
              ...(prev[contratId] ?? {}),
              ...updates,
            },
          };
          saveContratOverrides(next);
          return next;
        });
      }

      const apiPayload = {
        ID: updatedContrat.id,
        id: updatedContrat.id,
        contratId: updatedContrat.id,
        contractId: updatedContrat.id,
        Numero_Contrat: updatedContrat.numero,
        Titre: updatedContrat.titre,
        Date: updatedContrat.date,
        Heure_RDV: updatedContrat.heureRdv,
        Plage_Horaire_Signee: updatedContrat.plageHoraire,
        Lieu: updatedContrat.lieu,
        Tenue: updatedContrat.tenue,
        Tarif: updatedContrat.tarif,
        Notes: updatedContrat.notes ?? '',
        Lien_Drive: updatedContrat.lienDrive ?? '',
        Lien_PDF: updatedContrat.lienDrive ?? '',
        Statut: updatedContrat.statut,
      };

      pushNotification(
        'contrat',
        `Contrat mis à jour : ${updatedContrat.titre || updatedContrat.numero} (${updatedContrat.statut})`
      );
      const res = await postBandAction('updateContrat', apiPayload);
      if (res.ok) {
        showToast(
          toastMessage
            ? `${toastMessage} · Enregistré sur Google Sheet`
            : 'Enregistré sur Google Sheet',
          'success'
        );
      } else {
        setPendingSync(
          enqueuePendingSync({
            type: 'updateContrat',
            payload: apiPayload,
            label: [updatedContrat.titre || `#${updatedContrat.numero}`, updatedContrat.statut]
              .filter(Boolean)
              .join(' · '),
            lastError: res.error || 'Hors-ligne',
          })
        );
        showToast(
          `Erreur d’envoi Google Sheet : ${res.error || 'hors-ligne'}`,
          'error'
        );
      }
    },
    [allContrats, isAdmin, pushNotification, showToast]
  );

  const handleDeleteLocalContrat = useCallback(
    (contratId: string) => {
      if (!isAdmin) return;
      setLocalContrats((prev) => {
        const next = prev.filter((c) => c.id !== contratId);
        saveLocalContrats(next);
        return next;
      });
      showToast('Contrat local supprimé');
    },
    [isAdmin, showToast]
  );

  const handleSaveMorceau = useCallback(
    async (input: SaveMorceauInput) => {
      if (!isAdmin) return;
      const {
        existingPieceId,
        Numero,
        Titre_Morceau,
        Style,
        Annee,
        paroles,
        typeMorceau,
        pupitre,
        lienPdf,
        lienAudio,
      } = input;
      const cleanAnnee = (Annee || '').trim();
      const rawParoles = (paroles || '').replace(/\r\n?/g, '\n');
      const cleanParoles = rawParoles.trim() ? rawParoles : '';
      const cleanAudio = (lienAudio ?? '').trim();
      const safeType = normalizePieceType(typeMorceau);
      const sheetType = toSheetPieceType(safeType);
      const existing = existingPieceId
        ? allRepertoire.find((p) => p.id === existingPieceId)
        : undefined;

      const updatedPartitions: Record<string, string> = existing
        ? { ...existing.partitions }
        : {};
      if (pupitre) {
        if (lienPdf) {
          updatedPartitions[pupitre] = lienPdf;
        } else if (existing && lienPdf === '') {
          delete updatedPartitions[pupitre];
        }
      }

      if (existing) {
        if (existing.source === 'local') {
          setLocalPieces((prev) => {
            const next = prev.map((p) =>
              p.id === existing.id
                ? {
                    ...p,
                    numero: Numero,
                    titre: Titre_Morceau,
                    style: Style,
                    annee: cleanAnnee,
                    paroles: cleanParoles,
                    typeMorceau: safeType,
                    audioUrl: cleanAudio,
                    partitions: updatedPartitions,
                  }
                : p
            );
            saveLocalPieces(next);
            return next;
          });
        } else {
          // Optimistically update API cache for instant UI feedback before next Sheet sync
          setApiData((prev) => {
            const next: ApiPayload = {
              ...prev,
              repertoire: prev.repertoire.map((p) =>
                p.id === existing.id
                  ? {
                      ...p,
                      numero: Numero,
                      titre: Titre_Morceau,
                      style: Style,
                      annee: cleanAnnee,
                      paroles: cleanParoles,
                      typeMorceau: safeType,
                      audioUrl: cleanAudio,
                      partitions: updatedPartitions,
                    }
                  : p
              ),
            };
            saveApiCache(next);
            return next;
          });
          setPieceOverrides((prev) => {
            const next = {
              ...prev,
              [existing.id]: {
                numero: Numero,
                titre: Titre_Morceau,
                style: Style,
                annee: cleanAnnee,
                paroles: cleanParoles,
                typeMorceau: safeType,
                audioUrl: cleanAudio,
                partitions: updatedPartitions,
              },
            };
            savePieceOverrides(next);
            return next;
          });
        }
      } else {
        const newPiece: RepertoirePiece = {
          id: `local-piece-${Date.now()}`,
          numero: Numero,
          titre: Titre_Morceau,
          style: Style,
          annee: cleanAnnee,
          paroles: cleanParoles,
          typeMorceau: safeType,
          audioUrl: cleanAudio,
          partitions: updatedPartitions,
          source: 'local',
        };
        setLocalPieces((prev) => {
          const next = [...prev, newPiece];
          saveLocalPieces(next);
          return next;
        });
      }

      const apiPayload = {
        Numero,
        Titre_Morceau,
        Style,
        Annee: cleanAnnee,
        paroles: cleanParoles,
        Paroles: cleanParoles,
        typeMorceau: sheetType,
        Type: sheetType,
        pupitre,
        lienPdf,
        Lien_Audio_Drive: cleanAudio,
        Audio_Drive: cleanAudio,
        lienAudio: cleanAudio,
      };
      pushNotification(
        'partition',
        `${existing ? 'Partition modifiée' : 'Nouvelle partition'} : #${Numero} ${Titre_Morceau}${pupitre ? ` (${pupitre})` : ''}`
      );
      const res = await postBandAction('saveMorceau', apiPayload);
      if (res.ok) {
        if (existing && existing.source === 'api') {
          setPieceOverrides((prev) => {
            const ov = prev[existing.id];
            if (!ov) return prev;
            const next = { ...prev };
            const updatedOv = { ...ov };
            let changed = false;
            if (ov.paroles === cleanParoles) {
              delete updatedOv.paroles;
              changed = true;
            }
            if (ov.audioUrl === cleanAudio) {
              delete updatedOv.audioUrl;
              changed = true;
            }
            if (!changed) return prev;
            if (Object.keys(updatedOv).length === 0) delete next[existing.id];
            else next[existing.id] = updatedOv;
            savePieceOverrides(next);
            return next;
          });
        }
        showToast('Enregistré sur Google Sheet', 'success');
      } else {
        setPendingSync(
          enqueuePendingSync({
            type: 'saveMorceau',
            payload: apiPayload,
            label: `#${Numero} ${Titre_Morceau}${pupitre ? ` (${pupitre})` : ''}`,
            lastError: res.error || 'Hors-ligne',
          })
        );
        showToast(
          `Erreur d’envoi Google Sheet : ${res.error || 'hors-ligne'}`,
          'error'
        );
      }
    },
    [allRepertoire, isAdmin, pushNotification, showToast]
  );

  const handleDeleteLocalPiece = useCallback(
    (pieceId: string) => {
      if (!isAdmin) return;
      setLocalPieces((prev) => {
        const next = prev.filter((p) => p.id !== pieceId);
        saveLocalPieces(next);
        return next;
      });
      showToast('Morceau local supprimé');
    },
    [isAdmin, showToast]
  );

  const buildSetlistApiPayload = useCallback(
    (contratId: string, record: ContractSetlist, statut: 'Brouillon' | 'Validée') => {
      const formatSetText = (part?: SetPart): string => {
        if (!part || !Array.isArray(part.items) || part.items.length === 0) return '';
        return part.items
          .map((it) => {
            const label = (it.titre || '').trim();
            return label ? `${it.numero} - ${label}` : `${it.numero}`;
          })
          .join('\n');
      };

      return {
        idContrat: contratId,
        set1: formatSetText(record.sets[0]),
        set2: formatSetText(record.sets[1]),
        set3: formatSetText(record.sets[2]),
        set4: formatSetText(record.sets[3]),
        set5: formatSetText(record.sets[4]),
        Statut: statut,
        sets: record.sets,
      };
    },
    []
  );

  const handleUpdateSetlist = useCallback(
    (contratId: string, sets: SetPart[]) => {
      const cleanSets = normalizeSetParts(sets);
      const prevSetlist = setlistsRef.current[contratId];
      const structureChanged =
        !prevSetlist ||
        setlistStructureKey(prevSetlist.sets) !== setlistStructureKey(cleanSets);

      const updated: ContractSetlist = {
        contratId,
        sets: cleanSets,
        updatedAt: new Date().toISOString(),
        validated: structureChanged ? false : Boolean(prevSetlist?.validated),
        ...(structureChanged
          ? {}
          : prevSetlist?.validatedAt
          ? { validatedAt: prevSetlist.validatedAt }
          : {}),
      };
      setSetlists((prev) => {
        const next = { ...prev, [contratId]: updated };
        saveSetlists(next);
        return next;
      });
    },
    []
  );

  const handleValidateSetlist = useCallback(
    (contratId: string, sets: SetPart[]) => {
      if (!isAdmin) return;
      const cleanSets = normalizeSetParts(sets);
      const hasContent = cleanSets.some((s) => s.items.length > 0);
      if (!hasContent) return;

      const now = new Date().toISOString();
      const updated: ContractSetlist = {
        contratId,
        sets: cleanSets,
        updatedAt: now,
        validated: true,
        validatedAt: now,
      };
      setSetlists((prev) => {
        const next = { ...prev, [contratId]: updated };
        saveSetlists(next);
        return next;
      });

      const matchedContrat = contratsRef.current.find((c) => c.id === contratId);
      const targetLabel = matchedContrat
        ? matchedContrat.titre || matchedContrat.numero
        : contratId === '__session_libre__'
        ? 'Session libre'
        : 'Setlist';

      pushNotification('setlist', `Setlist prête : ${targetLabel}`);

      const payload = buildSetlistApiPayload(contratId, updated, 'Validée');
      postSetlistAction('validateSetlist', payload).then((res) => {
        if (res.ok) {
          showToast('Setlist validée · Enregistrée sur Google Sheet', 'success');
        } else {
          setPendingSync(
            enqueuePendingSync({
              type: 'validateSetlist',
              payload,
              label: targetLabel,
              lastError: res.error || 'Hors-ligne',
            })
          );
          showToast(
            `Erreur d’envoi Google Sheet : ${res.error || 'hors-ligne'}`,
            'error'
          );
        }
      });
    },
    [buildSetlistApiPayload, isAdmin, pushNotification, showToast]
  );

  const refreshCachedUrls = useCallback(async () => {
    const next = await getAllCachedPdfUrls();
    setCachedUrls(next);
  }, []);

  const handleCacheToggle = useCallback(
    async (url: string, currentlyCached: boolean, meta?: PdfCacheMeta) => {
      if (currentlyCached) {
        await removeCachedPdfUrl(url, meta);
        showToast('Partition retirée du hors-ligne');
      } else {
        const res = await cachePdfUrlDetailed(url, meta);
        if (res.ok) {
          showToast(
            res.alreadyCached
              ? 'Déjà enregistré hors ligne sur cet appareil'
              : 'Hors ligne OK · PDF enregistré sur l’appareil',
            'success'
          );
        } else {
          showToast(
            'Mise en cache indisponible pour ce fichier.',
            'info',
            res.fallbackUrl
              ? {
                  label: res.isDrive ? 'Télécharger via Drive' : 'Ouvrir le PDF',
                  href: res.fallbackUrl,
                }
              : undefined
          );
        }
      }
      await refreshCachedUrls();
    },
    [refreshCachedUrls, showToast]
  );

  const handleDownloadPdf = useCallback(
    async (url: string, filename: string, meta?: PdfCacheMeta) => {
      const res = await downloadPdfToDevice(url, filename, meta);
      if (res.ok) {
        showToast(
          res.alreadyCached
            ? 'PDF déjà prêt hors ligne · téléchargement lancé'
            : 'PDF enregistré hors ligne et téléchargé',
          'success'
        );
      } else {
        showToast(
          'Téléchargement direct via Google Drive disponible.',
          'info',
          res.fallbackUrl
            ? {
                label: res.isDrive ? 'Télécharger via Drive' : 'Ouvrir le PDF',
                href: res.fallbackUrl,
              }
            : undefined
        );
      }
      await refreshCachedUrls();
    },
    [refreshCachedUrls, showToast]
  );

  const handlePreloadOffline = useCallback(
    async (scope: 'all' | 'pupitres' = 'all') => {
      const profilePupitres = Array.from(
        new Set(
          [effectivePupitrePrincipal, effectivePupitreSecondaire]
            .map((p) => (p || '').trim())
            .filter(Boolean)
        )
      );
      if (scope === 'pupitres' && profilePupitres.length === 0) {
        showToast('Sélectionnez d’abord un pupitre dans votre profil.', 'info');
        return;
      }

      const matchesProfilePupitre = (partitionKey: string): boolean => {
        if (scope === 'all') return true;
        const normKey = normalizeText(partitionKey);
        const keyGroup = getPupitreGroupKey(partitionKey);
        return profilePupitres.some((target) => {
          if (normalizeText(target) === normKey) return true;
          const targetGroup = getPupitreGroupKey(target);
          return Boolean(keyGroup && targetGroup && keyGroup === targetGroup);
        });
      };

      setIsPreloading(true);
      setPreloadScope(scope);
      try {
        await refreshData(true);
        const targets: Array<{ url: string; meta: PdfCacheMeta }> = [];
        const seenKeys = new Set<string>();
        for (const piece of allRepertoire) {
          for (const [pupitre, u] of Object.entries(piece.partitions)) {
            if (!u || !matchesProfilePupitre(pupitre)) continue;
            const { directUrl } = formatPdfEmbedUrl(u);
            const resolved = directUrl || u;
            const dedupKey = `${resolved}::${piece.id}::${pupitre}`;
            if (resolved && !seenKeys.has(dedupKey)) {
              seenKeys.add(dedupKey);
              targets.push({ url: u, meta: { pieceId: piece.id, pupitre } });
            }
          }
        }
        let okCount = 0;
        let failCount = 0;
        let blockedByDrive = 0;
        setPreloadProgress({ done: 0, total: targets.length });
        for (let i = 0; i < targets.length; i += 1) {
          const res = await cachePdfUrlDetailed(targets[i].url, targets[i].meta);
          if (res.ok) {
            okCount += 1;
          } else {
            failCount += 1;
            if (
              res.reason === 'drive_auth_required' ||
              res.reason === 'cors_blocked' ||
              res.reason === 'relay_error'
            ) {
              blockedByDrive += 1;
            }
          }
          setPreloadProgress({ done: i + 1, total: targets.length });
        }
        const nextCached = await getAllCachedPdfUrls();
        setCachedUrls(nextCached);
        const meta: OfflineMeta = {
          lastPreloadAt: new Date().toISOString(),
          cachedCount: okCount,
          failedCount: failCount,
        };
        setOfflineMeta(meta);
        saveOfflineMeta(meta);
        const scopeLabel =
          scope === 'pupitres' ? ` (${profilePupitres.join(' · ')})` : '';
        if (targets.length === 0) {
          showToast(
            scope === 'pupitres'
              ? `Aucune partition trouvée pour : ${profilePupitres.join(' · ')}`
              : 'Données hors-ligne actualisées'
          );
        } else if (failCount === 0) {
          showToast(
            `Hors ligne OK${scopeLabel} : ${okCount}/${targets.length} PDF enregistrés`,
            'success'
          );
        } else if (blockedByDrive > 0) {
          showToast(
            `${okCount}/${targets.length} PDF enregistrés${scopeLabel} · ouvrez les autres depuis Google Drive.`,
            'info',
            {
              label: 'Ouvrir Drive',
              href: 'https://drive.google.com/drive/my-drive',
            }
          );
        } else {
          showToast(
            `Préchargement${scopeLabel} : ${okCount}/${targets.length} PDF enregistrés (${failCount} échec(s))`,
            'info'
          );
        }
      } finally {
        setIsPreloading(false);
        window.setTimeout(() => {
          setPreloadProgress(null);
          setPreloadScope(null);
        }, 1500);
      }
    },
    [allRepertoire, effectivePupitrePrincipal, effectivePupitreSecondaire, refreshData, showToast]
  );

  const handleClearPdfCache = useCallback(async () => {
    await clearAllCachedPdfs();
    setCachedUrls(new Set());
    showToast('Cache PDF vidé');
  }, [showToast]);

  const cachedPdfCount = useMemo(() => countUniqueCachedPdfs(cachedUrls), [cachedUrls]);

  return (
    <BandAudioProvider>
    <div className="min-h-screen flex flex-col bg-[#f6f6f2] dark:bg-[#0a0a0b] text-neutral-950 dark:text-[#f5f5f0]">
      {/* Compact Sticky Top Bar */}
      <header className="sticky top-0 z-30 min-h-[56px] py-1.5 px-4 sm:px-6 flex items-center justify-between gap-3 bg-white/95 dark:bg-[#0a0a0b]/95 backdrop-blur-md border-b border-neutral-200 dark:border-neutral-800 pt-safe">
        <div className="flex items-center gap-2.5 min-w-0">
          <img
            src="./logo.png"
            alt="Logo Les Ziiics"
            className="w-8 h-8 rounded-full object-contain shrink-0"
          />
          <div className="min-w-0 flex flex-col justify-center">
            <span className="font-display text-2xl font-extrabold tracking-tight leading-none text-neutral-950 dark:text-white whitespace-nowrap">
              Les Ziiics
            </span>
            <span className="mt-0.5 text-[10px] font-medium font-mono-num leading-none text-neutral-500 dark:text-neutral-400 whitespace-nowrap truncate">
              MàJ : {APP_LAST_UPDATED}
            </span>
          </div>
        </div>

        <div className="relative z-10 flex items-center gap-1.5 sm:gap-2 shrink-0">
          <PWAInstallButton variant="compact" />
          <NotificationsBell
            notifications={notifications}
            readIds={readNotificationIds}
            onToggleRead={handleToggleNotificationRead}
            onMarkAllRead={handleMarkAllNotificationsRead}
          />
          <button
            type="button"
            onClick={() => refreshData(false)}
            disabled={isSyncing}
            aria-label="Synchroniser avec Google Sheets"
            className="relative z-10 min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 pointer-events-none ${isSyncing ? 'animate-spin text-[#ca8a04] dark:text-[#facc15]' : ''}`} />
          </button>
        </div>
      </header>

      {/* Real Offline Banner (only shown when actually offline) */}
      {!isOnline && (
        <div className="bg-[#facc15] text-[#0a0a0b] px-4 py-2 text-xs font-bold flex items-center justify-center gap-2">
          <WifiOff className="w-4 h-4 shrink-0" />
          <span>Mode hors-ligne — Données en cache utilisées</span>
        </div>
      )}

      {/* Body Layout: Desktop Left Rail + Fluid Main Content */}
      <div className="flex-1 flex min-w-0">
        <BottomNav
          activeTab={activeTab}
          onSelect={setActiveTab}
          pendingCount={pendingSync.length}
        />

        <main className="flex-1 min-w-0 px-4 sm:px-6 lg:px-8 py-5 pb-24 lg:pb-10 max-w-6xl mx-auto w-full">
          {syncError && isOnline && (
            <div className="mb-4 rounded-xl border border-amber-400/50 bg-amber-50 dark:bg-amber-950/30 px-4 py-2.5 text-xs font-medium text-amber-900 dark:text-amber-200">
              {syncError}
            </div>
          )}

          {activeTab === 'agenda' && (
            <AgendaView
              membres={apiData.membres}
              contrats={allContrats}
              activeMember={activeMember}
              effectivePupitrePrincipal={effectivePupitrePrincipal}
              defaultViewMode={prefs.defaultAgendaView}
              isSyncing={isSyncing}
              onRefresh={() => refreshData(false)}
              onVote={handleVote}
              onCreateContrat={handleCreateContrat}
              onUpdateContrat={handleUpdateContrat}
              onDeleteLocalContrat={handleDeleteLocalContrat}
              onSelectForSetlist={(contratId) => {
                setSelectedSetlistContratId(contratId);
                setActiveTab('setlists');
              }}
              cachedUrls={cachedUrls}
              onCacheToggle={handleCacheToggle}
              onDownloadPdf={handleDownloadPdf}
              onPdfCached={refreshCachedUrls}
              pdfZoom={prefs.pdfZoom}
              isAdmin={isAdmin}
            />
          )}

          {activeTab === 'partitions' && (
            <PartitionsView
              repertoire={allRepertoire}
              pupitrePrincipal={effectivePupitrePrincipal}
              pupitreSecondaire={effectivePupitreSecondaire}
              pdfZoom={prefs.pdfZoom}
              sortMode={prefs.repertoireSort}
              defaultViewMode={prefs.defaultPartitionsView}
              cachedUrls={cachedUrls}
              onCacheToggle={handleCacheToggle}
              onDownloadPdf={handleDownloadPdf}
              onPdfCached={refreshCachedUrls}
              onSaveMorceau={handleSaveMorceau}
              onDeleteLocalPiece={handleDeleteLocalPiece}
              isAdmin={isAdmin}
            />
          )}

          {activeTab === 'setlists' && (
            <SetlistsView
              contrats={allContrats}
              repertoire={allRepertoire}
              setlists={setlists}
              selectedContratId={selectedSetlistContratId}
              onSelectContratId={setSelectedSetlistContratId}
              onUpdateSetlist={handleUpdateSetlist}
              onValidateSetlist={handleValidateSetlist}
              pupitrePrincipal={effectivePupitrePrincipal}
              pupitreSecondaire={effectivePupitreSecondaire}
              pdfZoom={prefs.pdfZoom}
              sortMode={prefs.repertoireSort}
              cachedUrls={cachedUrls}
              onCacheToggle={handleCacheToggle}
              onPdfCached={refreshCachedUrls}
              stageTimer={stageTimer}
              isAdmin={isAdmin}
            />
          )}

          {activeTab === 'outils' && (
            <OutilsView
              repertoire={allRepertoire}
              pupitrePrincipal={effectivePupitrePrincipal}
              pupitreSecondaire={effectivePupitreSecondaire}
              pdfZoom={prefs.pdfZoom}
              cachedUrls={cachedUrls}
              onCacheToggle={handleCacheToggle}
              onPdfCached={refreshCachedUrls}
              stageTimer={stageTimer}
              isOnline={isOnline}
            />
          )}

          {activeTab === 'profil' && (
            <ProfilView
              membres={apiData.membres}
              contrats={allContrats}
              prefs={prefs}
              onUpdatePrefs={updatePrefs}
              effectivePupitrePrincipal={effectivePupitrePrincipal}
              effectivePupitreSecondaire={effectivePupitreSecondaire}
              lastSyncedAt={apiData.syncedAt}
              pendingActions={pendingSync}
              isFlushingQueue={isFlushingQueue}
              onRetryPendingQueue={() => {
                void flushPendingQueue(true);
              }}
              onClearPendingQueue={handleClearPendingQueue}
              cachedPdfCount={cachedPdfCount}
              offlineMeta={offlineMeta}
              isPreloading={isPreloading}
              preloadScope={preloadScope}
              preloadProgress={preloadProgress}
              onPreloadOffline={handlePreloadOffline}
              onClearPdfCache={handleClearPdfCache}
              onRefresh={() => refreshData(false)}
              isSyncing={isSyncing}
              isAdmin={isAdmin}
              onUnlockAdmin={handleUnlockAdmin}
              onLockAdmin={handleLockAdmin}
            />
          )}
        </main>
      </div>

      {/* Transient Sync & Feedback Toast */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-20 lg:bottom-6 left-1/2 -translate-x-1/2 z-[75] px-4 py-2.5 rounded-xl text-xs font-bold shadow-xl flex flex-wrap items-center justify-center gap-2 max-w-[92vw] ${
            toast.variant === 'success'
              ? 'bg-emerald-600 text-white'
              : toast.variant === 'error'
              ? 'bg-rose-600 text-white'
              : 'bg-[#0a0a0b] text-[#facc15] dark:bg-[#1b1b1f] dark:text-[#facc15] border border-[#facc15]/40'
          }`}
        >
          <div className="inline-flex items-center gap-2">
            {toast.variant === 'success' && <CheckCircle2 className="w-4 h-4 shrink-0" />}
            {toast.variant === 'error' && <AlertCircle className="w-4 h-4 shrink-0" />}
            <span className="leading-snug">{toast.message}</span>
          </div>
          {toast.action && (
            <a
              href={toast.action.href}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[34px] px-3 rounded-lg bg-[#facc15] text-[#0a0a0b] font-bold inline-flex items-center gap-1 whitespace-nowrap hover:bg-[#eab308] transition"
            >
              <span>{toast.action.label}</span>
              <span aria-hidden="true">↗</span>
            </a>
          )}
        </div>
      )}
      {/* Shared Floating Mini Audio Bar (hidden behind fullscreen PDF/Lyrics modals) */}
      <MiniAudioBar />
    </div>
    </BandAudioProvider>
  );
}
