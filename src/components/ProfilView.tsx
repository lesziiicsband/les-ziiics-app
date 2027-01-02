import React, { useEffect, useMemo, useState } from 'react';
import {
  Bell,
  BellOff,
  CloudDownload,
  Lock,
  Monitor,
  Moon,
  RefreshCw,
  Sun,
  Trash2,
  Unlock,
} from 'lucide-react';
import {
  ALL_PUPITRES,
  PUPITRE_GROUPS,
  formatSyncTime,
  getPupitreGroupKey,
} from '../lib/constants';
import {
  getNotificationPermissionState,
  requestNativeNotificationPermission,
  type NotificationPermissionState,
} from '../lib/nativeNotifications';
import { PWAInstallButton } from './PWAInstallButton';
import type { OfflineMeta } from '../lib/storage';
import type {
  Contrat,
  Membre,
  PendingSyncAction,
  RepertoireSort,
  TabId,
  TextSize,
  ThemeMode,
  UserPreferences,
} from '../types';

interface ProfilViewProps {
  membres: Membre[];
  contrats: Contrat[];
  prefs: UserPreferences;
  onUpdatePrefs: (patch: Partial<UserPreferences>) => void;
  effectivePupitrePrincipal: string;
  effectivePupitreSecondaire: string;
  lastSyncedAt?: string;
  pendingActions: PendingSyncAction[];
  isFlushingQueue: boolean;
  onRetryPendingQueue: () => void;
  onClearPendingQueue: () => void;
  cachedPdfCount: number;
  offlineMeta: OfflineMeta;
  isPreloading: boolean;
  preloadScope: 'all' | 'pupitres' | null;
  preloadProgress: { done: number; total: number } | null;
  onPreloadOffline: (scope: 'all' | 'pupitres') => void;
  onClearPdfCache: () => void;
  onRefresh: () => void;
  isSyncing: boolean;
  isAdmin: boolean;
  onUnlockAdmin: (pin: string) => boolean;
  onLockAdmin: () => void;
}

const VOTE_STATUS_FR: Record<string, string> = {
  present: 'Présent',
  incertain: 'Incertain',
  absent: 'Absent',
};

function describePendingAction(
  action: PendingSyncAction,
  contrats: Contrat[]
): { kind: string; target: string } {
  const p = action.payload || {};
  const str = (v: unknown) => (v !== undefined && v !== null ? String(v).trim() : '');
  const findContratLabel = (idVal: unknown, numVal?: unknown) => {
    const idStr = str(idVal);
    if (idStr === '__session_libre__') return 'Session libre';
    const match = contrats.find(
      (c) => (idStr && c.id === idStr) || (numVal && str(numVal) && c.numero === str(numVal))
    );
    if (match) return match.titre || `#${match.numero}`;
    if (str(numVal)) return `#${str(numVal)}`;
    if (idStr) return `ID ${idStr}`;
    return '';
  };

  let kind = 'Action';
  let target = action.label ? action.label.trim() : '';

  switch (action.type) {
    case 'vote': {
      kind = 'Vote contrat';
      if (!target) {
        const cLabel = findContratLabel(
          p.contratId ?? p.contractId ?? p.ID ?? p.id,
          p.Numero_Contrat ?? p.numeroContrat
        );
        const voteLabel = VOTE_STATUS_FR[str(p.status).toLowerCase()] || str(p.status);
        target = [cLabel, voteLabel].filter(Boolean).join(' · ') || 'Disponibilité';
      }
      break;
    }
    case 'contrat': {
      kind = 'Nouveau contrat';
      if (!target) {
        target =
          str(p.Titre) ||
          (str(p.Numero_Contrat) ? `#${str(p.Numero_Contrat)}` : '') ||
          'Contrat';
      }
      break;
    }
    case 'updateContrat': {
      kind = 'Modification contrat';
      if (!target) {
        const cLabel =
          str(p.Titre) ||
          findContratLabel(p.contratId ?? p.contractId ?? p.ID ?? p.id, p.Numero_Contrat);
        const statut = str(p.Statut);
        target = [cLabel, statut].filter(Boolean).join(' · ') || 'Contrat';
      }
      break;
    }
    case 'saveSetlist':
    case 'setlist': {
      kind = 'Setlist';
      if (!target) {
        target =
          findContratLabel(p.idContrat ?? p.contratId ?? p.ID, p.Numero_Contrat) || 'Setlist';
      }
      break;
    }
    case 'validateSetlist': {
      kind = 'Validation setlist';
      if (!target) {
        target =
          findContratLabel(p.idContrat ?? p.contratId ?? p.ID, p.Numero_Contrat) || 'Setlist';
      }
      break;
    }
    case 'saveMorceau':
    case 'piece': {
      kind = 'Morceau';
      if (!target) {
        const num = str(p.Numero);
        const titre = str(p.Titre_Morceau ?? p.titre);
        const pup = str(p.pupitre);
        target =
          [num ? `#${num}` : '', titre].filter(Boolean).join(' ') +
          (pup ? ` (${pup})` : '');
        if (!target.trim()) target = 'Partition';
      }
      break;
    }
    default:
      kind = action.type;
  }

  return { kind, target };
}

function displayFirstName(rawName: string): string {
  const trimmed = (rawName || '').trim();
  if (!trimmed) return '';
  return trimmed.split(/\s*[-–—]\s*/)[0].trim();
}

export const ProfilView: React.FC<ProfilViewProps> = ({
  membres,
  contrats,
  prefs,
  onUpdatePrefs,
  effectivePupitrePrincipal,
  effectivePupitreSecondaire,
  lastSyncedAt,
  pendingActions,
  isFlushingQueue,
  onRetryPendingQueue,
  onClearPendingQueue,
  cachedPdfCount,
  offlineMeta,
  isPreloading,
  preloadScope,
  preloadProgress,
  onPreloadOffline,
  onClearPdfCache,
  onRefresh,
  isSyncing,
  isAdmin,
  onUnlockAdmin,
  onLockAdmin,
}) => {
  const [notifPermission, setNotifPermission] = useState<NotificationPermissionState>(() =>
    getNotificationPermissionState()
  );
  const [notifBusy, setNotifBusy] = useState(false);
  const [confirmClearQueue, setConfirmClearQueue] = useState(false);
  const [adminPinInput, setAdminPinInput] = useState('');
  const [adminPinError, setAdminPinError] = useState('');

  const pendingCount = pendingActions.length;

  useEffect(() => {
    if ((pendingCount === 0 || !isAdmin) && confirmClearQueue) {
      setConfirmClearQueue(false);
    }
  }, [pendingCount, isAdmin, confirmClearQueue]);

  const handleAdminSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const ok = onUnlockAdmin(adminPinInput);
    if (ok) {
      setAdminPinInput('');
      setAdminPinError('');
    } else {
      setAdminPinError('Code administrateur incorrect');
    }
  };

  // Refresh permission state whenever the tab becomes visible again (e.g. after changing phone settings)
  useEffect(() => {
    const syncPermission = () => {
      setNotifPermission(getNotificationPermissionState());
    };
    document.addEventListener('visibilitychange', syncPermission);
    window.addEventListener('focus', syncPermission);
    return () => {
      document.removeEventListener('visibilitychange', syncPermission);
      window.removeEventListener('focus', syncPermission);
    };
  }, []);

  const handleToggleNativeNotifications = async () => {
    if (notifPermission === 'unsupported' || notifBusy) return;

    if (prefs.notificationsEnabled) {
      onUpdatePrefs({ notificationsEnabled: false });
      return;
    }

    const current = getNotificationPermissionState();
    setNotifPermission(current);

    if (current === 'granted') {
      onUpdatePrefs({ notificationsEnabled: true });
      return;
    }

    if (current === 'denied') {
      onUpdatePrefs({ notificationsEnabled: false });
      return;
    }

    setNotifBusy(true);
    try {
      const next = await requestNativeNotificationPermission();
      setNotifPermission(next);
      onUpdatePrefs({ notificationsEnabled: next === 'granted' });
    } finally {
      setNotifBusy(false);
    }
  };

  const notifActive = prefs.notificationsEnabled && notifPermission === 'granted';
  const notifStatusLabel =
    notifPermission === 'unsupported'
      ? 'Non prises en charge par ce navigateur'
      : notifPermission === 'denied'
      ? 'Bloquées dans les réglages du téléphone'
      : notifActive
      ? 'Activées'
      : 'Désactivées dans l’app';

  const activeMember = useMemo(
    () => membres.find((m) => m.ID === prefs.activeMemberId) ?? membres[0] ?? null,
    [membres, prefs.activeMemberId]
  );

  const groupedRoster = useMemo(() => {
    return PUPITRE_GROUPS.map((group) => ({
      ...group,
      members: membres.filter((m) => getPupitreGroupKey(m.Pupitre_Principal) === group.key),
    }));
  }, [membres]);

  const myPupitres = useMemo(
    () =>
      Array.from(
        new Set(
          [effectivePupitrePrincipal, effectivePupitreSecondaire]
            .map((p) => (p || '').trim())
            .filter(Boolean)
        )
      ),
    [effectivePupitrePrincipal, effectivePupitreSecondaire]
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-3xl sm:text-4xl font-extrabold tracking-tight text-neutral-950 dark:text-white leading-none">
          Profil &amp; Personnalisation
        </h1>
        <p className="mt-1.5 text-sm text-neutral-600 dark:text-neutral-400">
          Réglages enregistrés sur cet appareil · Aucune donnée personnelle stockée
        </p>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left Column: Musician Selection + Display Preferences */}
        <div className="xl:col-span-7 space-y-6">
          {/* Musician Identity Card */}
          <section className="rounded-2xl bg-white dark:bg-[#121215] border border-neutral-200 dark:border-neutral-800 p-5 sm:p-6 space-y-4">
            <h2 className="font-display text-2xl font-bold text-neutral-950 dark:text-white">
              Mon profil musicien
            </h2>

            <label className="block">
              <span className="text-xs font-semibold text-neutral-600 dark:text-neutral-400">
                Choisir mon nom parmi les {membres.length || 10} musiciens
              </span>
              <select
                value={activeMember?.ID ?? ''}
                onChange={(e) => {
                  const chosen = membres.find((m) => m.ID === e.target.value);
                  onUpdatePrefs({
                    activeMemberId: e.target.value,
                    overridePupitrePrincipal: chosen?.Pupitre_Principal,
                    overridePupitreSecondaire: chosen?.Pupitre_Secondaire,
                  });
                }}
                className="mt-1.5 w-full min-h-[48px] px-4 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-[#1b1b1f] text-sm font-semibold text-neutral-950 dark:text-white focus:outline-none focus:border-[#eab308]"
              >
                {membres.length === 0 && (
                  <option value="">En attente de synchronisation…</option>
                )}
                {membres.map((m) => (
                  <option key={m.ID} value={m.ID}>
                    {displayFirstName(m.Nom)}
                  </option>
                ))}
              </select>
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block">
                <span className="text-xs font-semibold text-neutral-600 dark:text-neutral-400">
                  Pupitre principal
                </span>
                <select
                  value={effectivePupitrePrincipal}
                  onChange={(e) => onUpdatePrefs({ overridePupitrePrincipal: e.target.value })}
                  className="mt-1.5 w-full min-h-[48px] px-3.5 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-[#1b1b1f] text-sm font-medium text-neutral-950 dark:text-white focus:outline-none focus:border-[#eab308]"
                >
                  {ALL_PUPITRES.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block">
                <span className="text-xs font-semibold text-neutral-600 dark:text-neutral-400">
                  Pupitre secondaire
                </span>
                <select
                  value={effectivePupitreSecondaire}
                  onChange={(e) => onUpdatePrefs({ overridePupitreSecondaire: e.target.value })}
                  className="mt-1.5 w-full min-h-[48px] px-3.5 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-[#1b1b1f] text-sm font-medium text-neutral-950 dark:text-white focus:outline-none focus:border-[#eab308]"
                >
                  <option value="">Aucun</option>
                  {ALL_PUPITRES.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </section>

          {/* Display Preferences */}
          <section className="rounded-2xl bg-white dark:bg-[#121215] border border-neutral-200 dark:border-neutral-800 p-5 sm:p-6 space-y-5">
            <h2 className="font-display text-2xl font-bold text-neutral-950 dark:text-white">
              Affichage &amp; Préférences
            </h2>

            {/* Theme */}
            <div>
              <div className="text-xs font-semibold text-neutral-600 dark:text-neutral-400 mb-2">
                Thème
              </div>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: 'light', label: 'Clair', icon: Sun },
                    { id: 'dark', label: 'Sombre', icon: Moon },
                    { id: 'auto', label: 'Auto', icon: Monitor },
                  ] as Array<{ id: ThemeMode; label: string; icon: React.ComponentType<{ className?: string }> }>
                ).map(({ id, label, icon: Icon }) => {
                  const active = prefs.theme === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => onUpdatePrefs({ theme: id })}
                      className={`min-h-[48px] rounded-xl border text-sm font-semibold inline-flex items-center justify-center gap-2 transition ${
                        active
                          ? 'bg-[#facc15] border-[#facc15] text-[#0a0a0b] font-bold'
                          : 'border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#1b1b1f] text-neutral-700 dark:text-neutral-300 hover:border-neutral-400 dark:hover:border-neutral-600'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                      <span>{label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Text Size */}
            <div>
              <div className="text-xs font-semibold text-neutral-600 dark:text-neutral-400 mb-2">
                Taille du texte
              </div>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: 'normal', label: 'Normal' },
                    { id: 'large', label: 'Grand' },
                    { id: 'xlarge', label: 'Très grand' },
                  ] as Array<{ id: TextSize; label: string }>
                ).map(({ id, label }) => {
                  const active = prefs.textSize === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => onUpdatePrefs({ textSize: id })}
                      className={`min-h-[48px] rounded-xl border text-sm font-semibold transition ${
                        active
                          ? 'bg-[#0a0a0b] border-[#0a0a0b] text-[#facc15] dark:bg-[#facc15] dark:border-[#facc15] dark:text-[#0a0a0b] font-bold'
                          : 'border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#1b1b1f] text-neutral-700 dark:text-neutral-300 hover:border-neutral-400 dark:hover:border-neutral-600'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* PDF Zoom */}
            {(() => {
              const rawZoom = Number(prefs.pdfZoom);
              const clampedZoom = Number.isFinite(rawZoom)
                ? Math.max(75, Math.min(200, Math.round((rawZoom - 75) / 25) * 25 + 75))
                : 100;
              const ticks = [
                { value: 75, posClass: 'left-0 items-start' },
                { value: 100, posClass: 'left-[20%] -translate-x-1/2 items-center' },
                { value: 150, posClass: 'left-[60%] -translate-x-1/2 items-center' },
                { value: 200, posClass: 'right-0 items-end' },
              ];
              return (
                <div>
                  <div className="flex items-center justify-between text-xs font-semibold text-neutral-600 dark:text-neutral-400 mb-2">
                    <span>Zoom PDF par défaut</span>
                    <span className="font-mono-num text-neutral-950 dark:text-[#facc15] font-bold">
                      {clampedZoom}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={75}
                    max={200}
                    step={25}
                    value={clampedZoom}
                    onChange={(e) => onUpdatePrefs({ pdfZoom: Number(e.target.value) })}
                    aria-label="Zoom PDF par défaut"
                    className="w-full block accent-[#eab308] h-2 cursor-pointer touch-pan-y"
                  />
                  <div className="relative h-7 mt-1.5 mx-[8px]">
                    {ticks.map((t) => {
                      const active = clampedZoom === t.value;
                      return (
                        <button
                          key={t.value}
                          type="button"
                          onClick={() => onUpdatePrefs({ pdfZoom: t.value })}
                          className={`absolute top-0 flex flex-col gap-0.5 text-[11px] font-mono-num leading-none transition cursor-pointer ${t.posClass} ${
                            active
                              ? 'text-neutral-950 dark:text-[#facc15] font-bold'
                              : 'text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200'
                          }`}
                        >
                          <span
                            aria-hidden="true"
                            className={`w-px h-1.5 ${
                              active ? 'bg-[#eab308] dark:bg-[#facc15]' : 'bg-neutral-300 dark:bg-neutral-600'
                            }`}
                          />
                          <span>{t.value}%</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })()}

            {/* Default Opening Tab + Repertoire Sort */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block">
                <span className="text-xs font-semibold text-neutral-600 dark:text-neutral-400">
                  Onglet d’ouverture par défaut
                </span>
                <select
                  value={prefs.defaultTab}
                  onChange={(e) => onUpdatePrefs({ defaultTab: e.target.value as TabId })}
                  className="mt-1.5 w-full min-h-[48px] px-3.5 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-[#1b1b1f] text-sm font-medium text-neutral-950 dark:text-white focus:outline-none focus:border-[#eab308]"
                >
                  <option value="agenda">Agenda &amp; Sondages</option>
                  <option value="partitions">Partitions</option>
                  <option value="setlists">Setlists &amp; Live</option>
                  <option value="outils">Outils</option>
                  <option value="profil">Profil</option>
                </select>
              </label>

              <label className="block">
                <span className="text-xs font-semibold text-neutral-600 dark:text-neutral-400">
                  Tri du répertoire
                </span>
                <select
                  value={prefs.repertoireSort}
                  onChange={(e) =>
                    onUpdatePrefs({ repertoireSort: e.target.value as RepertoireSort })
                  }
                  className="mt-1.5 w-full min-h-[48px] px-3.5 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-[#1b1b1f] text-sm font-medium text-neutral-950 dark:text-white focus:outline-none focus:border-[#eab308]"
                >
                  <option value="numero">Par numéro</option>
                  <option value="titre">Par titre (A–Z)</option>
                </select>
              </label>
            </div>

            {/* Default View Modes (Partitions & Agenda) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <div className="text-xs font-semibold text-neutral-600 dark:text-neutral-400 mb-1.5">
                  Affichage par défaut des Partitions
                </div>
                <div
                  role="group"
                  aria-label="Affichage par défaut des Partitions"
                  className="grid grid-cols-2 gap-2"
                >
                  {([
                    { id: 'list', label: 'Liste' },
                    { id: 'compact', label: 'Compact' },
                  ] as const).map((opt) => {
                    const active = prefs.defaultPartitionsView === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => onUpdatePrefs({ defaultPartitionsView: opt.id })}
                        className={`min-h-[44px] rounded-xl border text-sm font-bold transition ${
                          active
                            ? 'bg-[#0a0a0b] text-[#facc15] border-[#0a0a0b] dark:bg-[#facc15] dark:text-[#0a0a0b] dark:border-[#facc15]'
                            : 'bg-neutral-50 dark:bg-[#1b1b1f] text-neutral-700 dark:text-neutral-300 border-neutral-200 dark:border-neutral-800 hover:border-neutral-400'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="text-xs font-semibold text-neutral-600 dark:text-neutral-400 mb-1.5">
                  Affichage par défaut de l’Agenda
                </div>
                <div
                  role="group"
                  aria-label="Affichage par défaut de l’Agenda"
                  className="grid grid-cols-2 gap-2"
                >
                  {([
                    { id: 'list', label: 'Liste' },
                    { id: 'compact', label: 'Compact' },
                  ] as const).map((opt) => {
                    const active = prefs.defaultAgendaView === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => onUpdatePrefs({ defaultAgendaView: opt.id })}
                        className={`min-h-[44px] rounded-xl border text-sm font-bold transition ${
                          active
                            ? 'bg-[#0a0a0b] text-[#facc15] border-[#0a0a0b] dark:bg-[#facc15] dark:text-[#0a0a0b] dark:border-[#facc15]'
                            : 'bg-neutral-50 dark:bg-[#1b1b1f] text-neutral-700 dark:text-neutral-300 border-neutral-200 dark:border-neutral-800 hover:border-neutral-400'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </section>

          {/* Native Push Notifications Settings */}
          <section className="rounded-2xl bg-white dark:bg-[#121215] border border-neutral-200 dark:border-neutral-800 p-5 sm:p-6 space-y-3">
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0">
                <h2 className="font-display text-2xl font-bold text-neutral-950 dark:text-white inline-flex items-center gap-2">
                  {notifActive ? (
                    <Bell className="w-5 h-5 text-[#ca8a04] dark:text-[#facc15] shrink-0" />
                  ) : (
                    <BellOff className="w-5 h-5 text-neutral-400 shrink-0" />
                  )}
                  <span>Notifications de l’application</span>
                </h2>
                <p className="mt-1 text-xs text-neutral-600 dark:text-neutral-400">
                  Affiche une alerte sur votre appareil lors de l’ajout ou modification d’un contrat, d’une partition ou d’une setlist.
                </p>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={notifActive}
                aria-label="Activer ou désactiver les notifications de l'application"
                disabled={notifPermission === 'unsupported' || notifBusy}
                onClick={handleToggleNativeNotifications}
                className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition-colors focus:outline-none focus:ring-2 focus:ring-[#facc15] focus:ring-offset-2 focus:ring-offset-white dark:focus:ring-offset-[#121215] disabled:opacity-50 cursor-pointer ${
                  notifActive
                    ? 'bg-[#facc15] border-[#eab308]'
                    : 'bg-neutral-200 dark:bg-neutral-700 border-neutral-300 dark:border-neutral-600'
                }`}
              >
                <span
                  className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                    notifActive ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            <div className="flex items-center gap-2 text-xs font-semibold">
              <span
                className={`inline-block w-2 h-2 rounded-full shrink-0 ${
                  notifActive
                    ? 'bg-emerald-500'
                    : notifPermission === 'denied'
                    ? 'bg-rose-500'
                    : 'bg-neutral-400'
                }`}
              />
              <span
                className={
                  notifActive
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : notifPermission === 'denied'
                    ? 'text-rose-700 dark:text-rose-400'
                    : 'text-neutral-600 dark:text-neutral-400'
                }
              >
                État : {notifStatusLabel}
              </span>
            </div>

            <div
              className={`pt-2 border-t border-neutral-200 dark:border-neutral-800 divide-y divide-neutral-200/80 dark:divide-neutral-800/80 ${
                notifActive ? '' : 'opacity-70'
              }`}
            >
              {(
                [
                  {
                    key: 'contrat',
                    label: 'Menu Agenda',
                    desc: 'Ajout ou modification d’un contrat / sondage',
                  },
                  {
                    key: 'partition',
                    label: 'Menu Partitions',
                    desc: 'Ajout ou modification d’une partition / morceau',
                  },
                  {
                    key: 'setlist',
                    label: 'Menu Setlists',
                    desc: 'Ajout, modification ou validation d’une setlist',
                  },
                ] as const
              ).map((item) => {
                const enabled = prefs.notificationCategories?.[item.key] !== false;
                return (
                  <div
                    key={item.key}
                    className="py-2.5 first:pt-1 last:pb-0 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-neutral-900 dark:text-neutral-100">
                        {item.label}
                      </div>
                      <div className="text-[11px] text-neutral-500 dark:text-neutral-400 leading-snug">
                        {item.desc}
                      </div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={enabled}
                      aria-label={`Notifications ${item.label}`}
                      onClick={() =>
                        onUpdatePrefs({
                          notificationCategories: {
                            ...prefs.notificationCategories,
                            [item.key]: !enabled,
                          },
                        })
                      }
                      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#facc15] focus:ring-offset-2 focus:ring-offset-white dark:focus:ring-offset-[#121215] ${
                        enabled
                          ? 'bg-[#facc15] border-[#eab308]'
                          : 'bg-neutral-200 dark:bg-neutral-700 border-neutral-300 dark:border-neutral-600'
                      }`}
                    >
                      <span
                        className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                          enabled ? 'translate-x-5' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>
                );
              })}
            </div>

            {notifPermission === 'denied' && (
              <p className="rounded-xl border border-rose-200 dark:border-rose-900/70 bg-rose-50 dark:bg-rose-950/30 px-3.5 py-2.5 text-xs text-rose-800 dark:text-rose-200 leading-relaxed">
                Les notifications sont bloquées par votre navigateur ou votre téléphone. Pour les réactiver, ouvrez les paramètres du site / de l’application et autorisez les notifications pour <strong>Les Ziiics</strong>.
              </p>
            )}

            {!notifActive && notifPermission !== 'denied' && notifPermission !== 'unsupported' && (
              <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                L’historique reste consultable dans la cloche de l’en-tête même si les bannières du téléphone sont désactivées.
              </p>
            )}
          </section>
        </div>

        {/* Right Column: Offline / PWA + Band Roster */}
        <div className="xl:col-span-5 space-y-6">
          {/* Offline Preload & PWA Install */}
          <section className="rounded-2xl bg-white dark:bg-[#121215] border border-neutral-200 dark:border-neutral-800 p-5 sm:p-6 space-y-4">
            <h2 className="font-display text-2xl font-bold text-neutral-950 dark:text-white">
              Hors-ligne &amp; Installation
            </h2>

            <div className="text-xs text-neutral-600 dark:text-neutral-400 space-y-1 font-mono-num">
              <div>Dernière synchro API : {formatSyncTime(lastSyncedAt)}</div>
              <div>
                PDF prêts hors ligne :{' '}
                <strong className={cachedPdfCount > 0 ? 'text-emerald-700 dark:text-emerald-400' : ''}>
                  {cachedPdfCount}
                </strong>
                {cachedPdfCount > 0 && ' · Hors ligne OK'}
              </div>
              {pendingCount > 0 && (
                <div className="pt-2 space-y-2">
                  <div className="text-[#ca8a04] dark:text-[#facc15] font-bold">
                    Actions en attente d’envoi : {pendingCount}
                  </div>
                  <ul className="space-y-1.5 max-h-56 overflow-y-auto pr-0.5">
                    {pendingActions.map((act) => {
                      const desc = describePendingAction(act, contrats);
                      return (
                        <li
                          key={act.id}
                          className="rounded-xl border border-amber-300/60 dark:border-amber-800/60 bg-amber-50/70 dark:bg-amber-950/25 px-3 py-2 text-[11px] font-sans space-y-0.5"
                        >
                          <div className="flex items-baseline justify-between gap-2">
                            <span className="font-bold text-neutral-900 dark:text-amber-100 truncate">
                              {desc.kind}
                            </span>
                            <span className="font-mono-num text-[10px] text-neutral-500 dark:text-neutral-400 shrink-0">
                              {formatSyncTime(act.createdAt)}
                            </span>
                          </div>
                          {desc.target && (
                            <div className="text-neutral-700 dark:text-neutral-300 truncate">
                              {desc.target}
                            </div>
                          )}
                          {act.lastError && (
                            <div className="text-rose-700 dark:text-rose-300 leading-snug break-words">
                              Dernier essai : {act.lastError}
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                  {isAdmin && confirmClearQueue ? (
                    <div className="rounded-xl border border-rose-300/70 dark:border-rose-800/70 bg-rose-50 dark:bg-rose-950/30 px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 font-sans">
                      <span className="text-[11px] font-semibold text-rose-900 dark:text-rose-200">
                        Supprimer {pendingCount} action{pendingCount > 1 ? 's' : ''} en attente ?
                      </span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => setConfirmClearQueue(false)}
                          className="min-h-[34px] px-2.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#1b1b1f] text-[11px] font-semibold text-neutral-700 dark:text-neutral-200 transition"
                        >
                          Annuler
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onClearPendingQueue();
                            setConfirmClearQueue(false);
                          }}
                          className="min-h-[34px] px-2.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold transition"
                        >
                          Confirmer
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex gap-2 font-sans">
                      <button
                        type="button"
                        onClick={onRetryPendingQueue}
                        disabled={isFlushingQueue}
                        className="flex-1 min-h-[40px] px-3 rounded-xl bg-[#0a0a0b] text-[#facc15] dark:bg-[#facc15] dark:text-[#0a0a0b] text-xs font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-60 transition"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${isFlushingQueue ? 'animate-spin' : ''}`} />
                        <span>{isFlushingQueue ? 'Envoi…' : 'Réessayer l’envoi'}</span>
                      </button>
                      {isAdmin && (
                        <button
                          type="button"
                          onClick={() => setConfirmClearQueue(true)}
                          disabled={isFlushingQueue}
                          className="min-h-[40px] px-3 rounded-xl border border-rose-300 dark:border-rose-800/80 text-xs font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/30 inline-flex items-center justify-center gap-1.5 disabled:opacity-60 transition whitespace-nowrap"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Vider la file</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}
              {offlineMeta.lastPreloadAt && (
                <div>
                  Dernier préchargement : {formatSyncTime(offlineMeta.lastPreloadAt)}
                </div>
              )}
            </div>

            {offlineMeta.failedCount > 0 && (
              <div className="rounded-xl border border-amber-300/70 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/30 px-3.5 py-3 text-xs text-amber-900 dark:text-amber-200 flex flex-wrap items-center justify-between gap-2 leading-relaxed">
                <span>
                  {offlineMeta.failedCount} PDF non préchargé(s) automatiquement.
                </span>
                <a
                  href="https://drive.google.com/drive/my-drive"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-bold underline underline-offset-2 text-amber-950 dark:text-[#facc15] whitespace-nowrap"
                >
                  Ouvrir Drive ↗
                </a>
              </div>
            )}

            {preloadProgress && preloadProgress.total > 0 && (
              <div className="space-y-1.5">
                <div className="h-2 rounded-full bg-neutral-200 dark:bg-neutral-800 overflow-hidden">
                  <div
                    className="h-full bg-[#facc15] transition-all duration-200"
                    style={{
                      width: `${(preloadProgress.done / preloadProgress.total) * 100}%`,
                    }}
                  />
                </div>
                <div className="text-xs font-mono-num text-neutral-500">
                  {preloadScope === 'pupitres' && myPupitres.length > 0
                    ? `Préchargement (${myPupitres.join(' · ')}) : `
                    : 'Préchargement complet : '}
                  {preloadProgress.done}/{preloadProgress.total} PDF traités
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => onPreloadOffline('all')}
                disabled={isPreloading}
                className="w-full min-h-[52px] px-3.5 py-2 rounded-xl bg-[#facc15] text-[#0a0a0b] text-xs sm:text-sm font-bold inline-flex flex-col items-center justify-center gap-0.5 hover:bg-[#eab308] disabled:opacity-60 active:scale-[0.99] transition leading-tight"
              >
                <span className="inline-flex items-center gap-1.5">
                  <CloudDownload className="w-4 h-4 stroke-[2.2] shrink-0" />
                  <span>
                    {isPreloading && preloadScope === 'all'
                      ? 'Préchargement…'
                      : 'Tout pré-télécharger'}
                  </span>
                </span>
                <span className="text-[10px] font-medium opacity-80">
                  Tout le répertoire
                </span>
              </button>

              <button
                type="button"
                onClick={() => onPreloadOffline('pupitres')}
                disabled={isPreloading || myPupitres.length === 0}
                className="w-full min-h-[52px] px-3.5 py-2 rounded-xl bg-[#0a0a0b] text-[#facc15] dark:bg-[#1b1b1f] border border-neutral-800 dark:border-[#facc15]/50 text-xs sm:text-sm font-bold inline-flex flex-col items-center justify-center gap-0.5 hover:border-[#eab308] disabled:opacity-50 active:scale-[0.99] transition leading-tight"
              >
                <span className="inline-flex items-center gap-1.5">
                  <CloudDownload className="w-4 h-4 stroke-[2.2] shrink-0" />
                  <span>
                    {isPreloading && preloadScope === 'pupitres'
                      ? 'Préchargement…'
                      : myPupitres.length > 1
                      ? 'Pré-télécharger mes pupitres'
                      : 'Pré-télécharger mon pupitre'}
                  </span>
                </span>
                <span className="text-[10px] font-medium text-neutral-300 truncate max-w-full">
                  {myPupitres.length > 0 ? myPupitres.join(' · ') : 'Aucun pupitre défini'}
                </span>
              </button>
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={onRefresh}
                disabled={isSyncing}
                className="flex-1 min-h-[44px] px-3 rounded-xl border border-neutral-300 dark:border-neutral-700 text-xs font-semibold text-neutral-800 dark:text-neutral-200 inline-flex items-center justify-center gap-1.5 hover:border-[#eab308] transition"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                <span>Synchroniser</span>
              </button>
              {cachedPdfCount > 0 && (
                <button
                  type="button"
                  onClick={onClearPdfCache}
                  className="min-h-[44px] px-3 rounded-xl border border-neutral-300 dark:border-neutral-700 text-xs font-semibold text-neutral-600 dark:text-neutral-300 inline-flex items-center justify-center gap-1.5 hover:text-red-600 dark:hover:text-red-400 transition"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Vider PDF</span>
                </button>
              )}
            </div>

            <div className="pt-2 border-t border-neutral-200 dark:border-neutral-800">
              <PWAInstallButton variant="full" />
            </div>
          </section>

          {/* Band Roster by Pupitre (Strictly No Contact Data) */}
          <section className="rounded-2xl bg-white dark:bg-[#121215] border border-neutral-200 dark:border-neutral-800 p-5 sm:p-6">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="font-display text-2xl font-bold text-neutral-950 dark:text-white">
                Pupitres du groupe
              </h2>
              <span className="font-mono-num text-xs text-neutral-500 dark:text-neutral-400">
                {membres.length || 10} musiciens
              </span>
            </div>

            <div className="mt-4 divide-y divide-neutral-200 dark:divide-neutral-800">
              {groupedRoster.map((group) => (
                <div key={group.key} className="py-3 first:pt-0 last:pb-0">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-sm font-bold text-neutral-950 dark:text-white">
                      {group.label}
                    </span>
                    <span className="font-mono-num text-xs font-semibold text-[#ca8a04] dark:text-[#facc15]">
                      {group.members.length}/{group.target}
                    </span>
                  </div>
                  {group.members.length > 0 ? (
                    <ul className="mt-1.5 space-y-1">
                      {group.members.map((m) => (
                        <li
                          key={m.ID}
                          className="text-sm text-neutral-700 dark:text-neutral-300"
                        >
                          <span className="truncate block">{displayFirstName(m.Nom)}</span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-1 text-xs text-neutral-400">
                      Aucun musicien rattaché
                    </p>
                  )}
                </div>
              ))}
            </div>
          </section>

          {/* Administrator Mode (Unlock / Lock only — PIN cannot be created or modified here) */}
          <section className="rounded-2xl bg-white dark:bg-[#121215] border border-neutral-200 dark:border-neutral-800 p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                    isAdmin
                      ? 'bg-[#facc15] text-[#0a0a0b]'
                      : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300'
                  }`}
                >
                  {isAdmin ? <Unlock className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
                </div>
                <div className="min-w-0">
                  <h2 className="font-display text-xl font-bold text-neutral-950 dark:text-white leading-tight truncate">
                    Mode Administrateur
                  </h2>
                  <p className="text-xs text-neutral-500 dark:text-neutral-400">
                    Contrats, tarifs, validation et maintenance
                  </p>
                </div>
              </div>
              <span
                className={`px-2.5 py-1 rounded-full text-[11px] font-bold border whitespace-nowrap shrink-0 ${
                  isAdmin
                    ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200'
                    : 'bg-neutral-100 dark:bg-neutral-800 border-neutral-200 dark:border-neutral-700 text-neutral-600 dark:text-neutral-300'
                }`}
              >
                {isAdmin ? 'Déverrouillé' : 'Verrouillé'}
              </span>
            </div>

            {isAdmin ? (
              <div className="space-y-3">
                <p className="text-xs text-neutral-600 dark:text-neutral-400 leading-relaxed">
                  Toutes les actions d’administration sont actuellement actives sur cet appareil.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    onLockAdmin();
                    setAdminPinError('');
                    setAdminPinInput('');
                  }}
                  className="w-full min-h-[46px] px-4 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-[#1b1b1f] text-sm font-bold text-neutral-900 dark:text-white hover:border-[#eab308] inline-flex items-center justify-center gap-2 transition"
                >
                  <Lock className="w-4 h-4" />
                  <span>Verrouiller</span>
                </button>
              </div>
            ) : (
              <form onSubmit={handleAdminSubmit} className="space-y-2.5">
                <div className="flex items-stretch gap-2">
                  <input
                    type="password"
                    inputMode="numeric"
                    autoComplete="off"
                    value={adminPinInput}
                    onChange={(e) => {
                      setAdminPinInput(e.target.value);
                      if (adminPinError) setAdminPinError('');
                    }}
                    placeholder="Code PIN"
                    aria-label="Code PIN administrateur"
                    className="flex-1 min-w-0 min-h-[46px] px-3.5 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-[#1b1b1f] font-mono-num text-sm text-neutral-950 dark:text-white placeholder:text-neutral-400 focus:outline-none focus:border-[#eab308]"
                  />
                  <button
                    type="submit"
                    className="min-h-[46px] px-4 rounded-xl bg-[#facc15] text-[#0a0a0b] text-sm font-bold hover:bg-[#eab308] active:scale-[0.98] transition whitespace-nowrap shrink-0"
                  >
                    Déverrouiller
                  </button>
                </div>
                {adminPinError && (
                  <p className="text-xs font-semibold text-rose-600 dark:text-rose-400">
                    {adminPinError}
                  </p>
                )}
              </form>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};
