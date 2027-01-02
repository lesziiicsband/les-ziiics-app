import { DEFAULT_PREFERENCES, normalizeSetParts, STORAGE_KEYS } from './constants';
import type {
  ApiPayload,
  AppNotification,
  Contrat,
  ContractSetlist,
  PendingSyncAction,
  PieceType,
  RepertoirePiece,
  UserPreferences,
  VoteStatus,
} from '../types';

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson<T>(key: string, value: T): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage quota full or unavailable
  }
}

export function loadPreferences(): UserPreferences {
  const saved = readJson<Partial<UserPreferences>>(STORAGE_KEYS.prefs, {});
  const rawZoom = Number(saved.pdfZoom);
  const safeZoom =
    Number.isFinite(rawZoom) && rawZoom >= 75 && rawZoom <= 200
      ? Math.round(rawZoom)
      : DEFAULT_PREFERENCES.pdfZoom;
  const readLegacyView = (key: string): 'list' | 'compact' => {
    try {
      return localStorage.getItem(key) === 'compact' ? 'compact' : 'list';
    } catch {
      return 'list';
    }
  };
  const safePartitionsView: 'list' | 'compact' =
    saved.defaultPartitionsView === 'compact' || saved.defaultPartitionsView === 'list'
      ? saved.defaultPartitionsView
      : readLegacyView(STORAGE_KEYS.partitionsViewMode);
  const safeAgendaView: 'list' | 'compact' =
    saved.defaultAgendaView === 'compact' || saved.defaultAgendaView === 'list'
      ? saved.defaultAgendaView
      : readLegacyView(STORAGE_KEYS.agendaViewMode);
  return {
    ...DEFAULT_PREFERENCES,
    ...saved,
    pdfZoom: safeZoom,
    defaultPartitionsView: safePartitionsView,
    defaultAgendaView: safeAgendaView,
    notificationsEnabled: saved.notificationsEnabled === true,
    notificationCategories: {
      contrat: saved.notificationCategories?.contrat !== false,
      partition: saved.notificationCategories?.partition !== false,
      setlist: saved.notificationCategories?.setlist !== false,
    },
  };
}

export function savePreferences(prefs: UserPreferences): void {
  writeJson(STORAGE_KEYS.prefs, prefs);
}

export function loadApiCache(): ApiPayload | null {
  return readJson<ApiPayload | null>(STORAGE_KEYS.apiCache, null);
}

export function saveApiCache(payload: ApiPayload): void {
  writeJson(STORAGE_KEYS.apiCache, payload);
}

export function loadLocalContrats(): Contrat[] {
  return readJson<Contrat[]>(STORAGE_KEYS.localContrats, []);
}

export function saveLocalContrats(contrats: Contrat[]): void {
  writeJson(STORAGE_KEYS.localContrats, contrats);
}

export function loadContratOverrides(): Record<string, Partial<Omit<Contrat, 'id' | 'votes' | 'source'>>> {
  return readJson<Record<string, Partial<Omit<Contrat, 'id' | 'votes' | 'source'>>>>(
    STORAGE_KEYS.contratOverrides,
    {}
  );
}

export function saveContratOverrides(
  overrides: Record<string, Partial<Omit<Contrat, 'id' | 'votes' | 'source'>>>
): void {
  writeJson(STORAGE_KEYS.contratOverrides, overrides);
}

export function loadLocalPieces(): RepertoirePiece[] {
  return readJson<RepertoirePiece[]>(STORAGE_KEYS.localPieces, []);
}

export function saveLocalPieces(pieces: RepertoirePiece[]): void {
  writeJson(STORAGE_KEYS.localPieces, pieces);
}

export interface PieceOverride {
  numero?: number;
  titre?: string;
  style?: string;
  annee?: string;
  paroles?: string;
  typeMorceau?: PieceType;
  audioUrl?: string;
  partitions?: Record<string, string>;
}

export function loadPieceOverrides(): Record<string, PieceOverride> {
  return readJson<Record<string, PieceOverride>>(STORAGE_KEYS.pieceOverrides, {});
}

export function savePieceOverrides(overrides: Record<string, PieceOverride>): void {
  writeJson(STORAGE_KEYS.pieceOverrides, overrides);
}

export function loadVotesOverride(): Record<string, Record<string, VoteStatus | ''>> {
  return readJson<Record<string, Record<string, VoteStatus | ''>>>(STORAGE_KEYS.votesOverride, {});
}

export function saveVotesOverride(votes: Record<string, Record<string, VoteStatus | ''>>): void {
  writeJson(STORAGE_KEYS.votesOverride, votes);
}

export function loadSetlists(): Record<string, ContractSetlist> {
  const raw = readJson<Record<string, ContractSetlist>>(STORAGE_KEYS.setlists, {});
  if (!raw || typeof raw !== 'object') return {};
  const normalized: Record<string, ContractSetlist> = {};
  for (const [cid, rec] of Object.entries(raw)) {
    if (!rec || typeof rec !== 'object') continue;
    normalized[cid] = {
      ...rec,
      sets: normalizeSetParts(Array.isArray(rec.sets) ? rec.sets : []),
    };
  }
  return normalized;
}

export function saveSetlists(setlists: Record<string, ContractSetlist>): void {
  writeJson(STORAGE_KEYS.setlists, setlists);
}

export function loadPendingSync(): PendingSyncAction[] {
  return readJson<PendingSyncAction[]>(STORAGE_KEYS.pendingSync, []);
}

export function savePendingSync(queue: PendingSyncAction[]): void {
  writeJson(STORAGE_KEYS.pendingSync, queue);
}

export function enqueuePendingSync(action: Omit<PendingSyncAction, 'id' | 'createdAt'>): PendingSyncAction[] {
  const queue = loadPendingSync();
  const next: PendingSyncAction[] = [
    ...queue,
    {
      ...action,
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      createdAt: new Date().toISOString(),
    },
  ];
  savePendingSync(next);
  return next;
}

export interface OfflineMeta {
  lastPreloadAt?: string;
  cachedCount: number;
  failedCount: number;
}

export function loadOfflineMeta(): OfflineMeta {
  return readJson<OfflineMeta>(STORAGE_KEYS.offlineMeta, {
    cachedCount: 0,
    failedCount: 0,
  });
}

export function saveOfflineMeta(meta: OfflineMeta): void {
  writeJson(STORAGE_KEYS.offlineMeta, meta);
}

const MAX_NOTIFICATIONS = 100;

export function loadNotifications(): AppNotification[] {
  const list = readJson<AppNotification[]>(STORAGE_KEYS.notifications, []);
  return Array.isArray(list) ? list.slice(0, MAX_NOTIFICATIONS) : [];
}

export function saveNotifications(items: AppNotification[]): void {
  writeJson(STORAGE_KEYS.notifications, items.slice(0, MAX_NOTIFICATIONS));
}

export function loadReadNotificationIds(): string[] {
  const list = readJson<string[]>(STORAGE_KEYS.readNotifications, []);
  return Array.isArray(list) ? list : [];
}

export function saveReadNotificationIds(ids: string[]): void {
  writeJson(STORAGE_KEYS.readNotifications, Array.from(new Set(ids)).slice(-300));
}
