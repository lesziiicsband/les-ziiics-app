import type {
  ContratStatut,
  PupitreGroupConfig,
  PupitreGroupKey,
  UserPreferences,
} from '../types';

export const APPS_SCRIPT_URL =
  'https://script.google.com/macros/s/AKfycbzJs3TzXzWoCrZG2Ys9r5Fn6qeGXblwgjGaYUvuoNoecDxxtTK9Yl4rbBt-g7QsQ2LI4w/exec';

/**
 * Date et heure de la dernière mise à jour du code (heure française).
 * Injectée automatiquement à chaque build/déploiement (ex. Vercel) via vite.config.ts -> define.__APP_LAST_UPDATED__.
 * IMPORTANT : si vous utilisez ce code sans passer par un build Vite, mettez à jour manuellement la date de secours ci-dessous à chaque modification.
 */
export const APP_LAST_UPDATED: string =
  typeof __APP_LAST_UPDATED__ !== 'undefined'
    ? __APP_LAST_UPDATED__
    : '30/12/2026 à 21:22';

export const STORAGE_KEYS = {
  prefs: 'les_ziiics_prefs_v1',
  apiCache: 'les_ziiics_api_cache_v1',
  localContrats: 'les_ziiics_local_contrats_v1',
  contratOverrides: 'les_ziiics_contrat_overrides_v1',
  localPieces: 'les_ziiics_local_pieces_v1',
  pieceOverrides: 'les_ziiics_piece_overrides_v1',
  votesOverride: 'les_ziiics_votes_v1',
  setlists: 'les_ziiics_setlists_v1',
  pendingSync: 'les_ziiics_pending_sync_v1',
  offlineMeta: 'les_ziiics_offline_meta_v1',
  notifications: 'les_ziiics_notifications_v1',
  readNotifications: 'les_ziiics_read_notifications_v1',
} as const;

export const PARTITIONS_CACHE_NAME = 'les-ziiics-partitions-v1';

export const ALL_PUPITRES: string[] = [
  'Trompette 1',
  'Trompette 2',
  'Sax Alto 1',
  'Sax Alto 2',
  'Sax Ténor',
  'Trombone',
  'Batterie',
  'Souba',
];

export const PUPITRE_GROUPS: PupitreGroupConfig[] = [
  {
    key: 'trompettes',
    label: 'Trompettes',
    shortLabel: 'Tpt',
    target: 3,
    variants: ['trompette 1', 'trompette 2', 'trompette 3', 'trompette', 'trompettes', 'tpt'],
  },
  {
    key: 'sax_altos',
    label: 'Sax Altos',
    shortLabel: 'Alto',
    target: 3,
    variants: [
      'sax alto 1',
      'sax alto 2',
      'sax alto 3',
      'sax alto',
      'saxophone alto',
      'saxophones altos',
      'alto',
    ],
  },
  {
    key: 'sax_tenor',
    label: 'Sax Ténor',
    shortLabel: 'Ténor',
    target: 1,
    variants: ['sax ténor', 'sax tenor', 'saxophone ténor', 'saxophone tenor', 'ténor', 'tenor'],
  },
  {
    key: 'trombone',
    label: 'Trombone',
    shortLabel: 'Tbn',
    target: 1,
    variants: ['trombone', 'trombones', 'tbn'],
  },
  {
    key: 'batterie',
    label: 'Batterie',
    shortLabel: 'Batt',
    target: 1,
    variants: ['batterie', 'batteur', 'percu', 'percussions', 'caisse claire'],
  },
  {
    key: 'souba',
    label: 'Souba',
    shortLabel: 'Souba',
    target: 1,
    variants: ['souba', 'sousaphone', 'tuba', 'basses', 'basse'],
  },
];

export const TOTAL_QUORUM_TARGET = 10;

export const DEFAULT_PREFERENCES: UserPreferences = {
  activeMemberId: '',
  theme: 'dark',
  textSize: 'normal',
  pdfZoom: 100,
  defaultTab: 'agenda',
  repertoireSort: 'numero',
};

export function normalizeText(value: string): string {
  return (value || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

export function getPupitreGroupKey(pupitreRaw: string): PupitreGroupKey | null {
  const normalized = normalizeText(pupitreRaw);
  if (!normalized) return null;

  for (const group of PUPITRE_GROUPS) {
    if (group.variants.some((v) => normalizeText(v) === normalized)) {
      return group.key;
    }
  }
  for (const group of PUPITRE_GROUPS) {
    if (group.variants.some((v) => normalized.includes(normalizeText(v)))) {
      return group.key;
    }
  }
  return null;
}

export function getPupitreGroupLabel(key: PupitreGroupKey): string {
  return PUPITRE_GROUPS.find((g) => g.key === key)?.label ?? key;
}

export function getMapsUrl(lieu: string, explicitUrl?: string): string {
  if (explicitUrl && /^https?:\/\//i.test(explicitUrl.trim())) {
    return explicitUrl.trim();
  }
  const encoded = encodeURIComponent(lieu.trim());
  return `https://www.google.com/maps/search/?api=1&query=${encoded}`;
}

export function formatPdfEmbedUrl(url: string): { embedUrl: string; directUrl: string; isDrive: boolean } {
  const trimmed = (url || '').trim();
  if (!trimmed) {
    return { embedUrl: '', directUrl: '', isDrive: false };
  }

  // Convert Google Drive view links to embeddable /preview URLs
  const driveFileMatch = trimmed.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/);
  if (driveFileMatch) {
    const id = driveFileMatch[1];
    return {
      embedUrl: `https://drive.google.com/file/d/${id}/preview`,
      directUrl: `https://drive.google.com/uc?export=download&id=${id}`,
      isDrive: true,
    };
  }

  const driveOpenMatch = trimmed.match(/drive\.google\.com\/open\?id=([a-zA-Z0-9_-]+)/);
  if (driveOpenMatch) {
    const id = driveOpenMatch[1];
    return {
      embedUrl: `https://drive.google.com/file/d/${id}/preview`,
      directUrl: `https://drive.google.com/uc?export=download&id=${id}`,
      isDrive: true,
    };
  }

  return {
    embedUrl: trimmed,
    directUrl: trimmed,
    isDrive: false,
  };
}

export function findPartitionUrlForPupitre(
  partitions: Record<string, string>,
  pupitrePrimary: string,
  pupitreSecondary?: string
): { url: string; matchedLabel: string } | null {
  const entries = Object.entries(partitions).filter(([, url]) => Boolean(url && url.trim()));
  if (entries.length === 0) return null;

  const tryMatch = (target: string): { url: string; matchedLabel: string } | null => {
    if (!target) return null;
    const normTarget = normalizeText(target);
    // Exact match
    const exact = entries.find(([k]) => normalizeText(k) === normTarget);
    if (exact) return { url: exact[1], matchedLabel: exact[0] };

    // Group match (e.g. "Trompette 1" matches "Trompettes" or "Trompette")
    const groupKey = getPupitreGroupKey(target);
    if (groupKey) {
      const grouped = entries.find(([k]) => getPupitreGroupKey(k) === groupKey);
      if (grouped) return { url: grouped[1], matchedLabel: grouped[0] };
    }
    return null;
  };

  const primaryMatch = tryMatch(pupitrePrimary);
  if (primaryMatch) return primaryMatch;

  if (pupitreSecondary) {
    const secondaryMatch = tryMatch(pupitreSecondary);
    if (secondaryMatch) return secondaryMatch;
  }

  // Fallback to "Conducteur" / "Tous" / "All"
  const generic = entries.find(([k]) => {
    const n = normalizeText(k);
    return n === 'all' || n === 'tous' || n === 'conducteur' || n === 'score' || n === 'general';
  });
  if (generic) return { url: generic[1], matchedLabel: generic[0] };

  return null;
}

export function formatFrenchDate(dateStr: string): string {
  if (!dateStr) return 'Date à confirmer';
  const ts = parseDateTimestamp(dateStr);
  if (ts === Number.POSITIVE_INFINITY) return dateStr;
  return new Intl.DateTimeFormat('fr-FR', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(new Date(ts));
}

export function parseDateTimestamp(dateStr?: string): number {
  if (!dateStr) return Number.POSITIVE_INFINITY;
  const trimmed = dateStr.trim();
  if (!trimmed) return Number.POSITIVE_INFINITY;

  // Handle French DD/MM/YYYY format
  const frMatch = trimmed.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})/);
  if (frMatch) {
    const day = Number(frMatch[1]);
    const month = Number(frMatch[2]) - 1;
    const year = Number(frMatch[3]);
    const d = new Date(year, month, day);
    if (!Number.isNaN(d.getTime())) return d.getTime();
  }

  // Handle ISO YYYY-MM-DD (parse in local timezone to avoid off-by-one)
  const isoMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]) - 1;
    const day = Number(isoMatch[3]);
    const d = new Date(year, month, day);
    if (!Number.isNaN(d.getTime())) return d.getTime();
  }

  const parsed = Date.parse(trimmed);
  return Number.isNaN(parsed) ? Number.POSITIVE_INFINITY : parsed;
}

export function formatSyncTime(iso?: string): string {
  if (!iso) return 'Jamais';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return new Intl.DateTimeFormat('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(parsed);
}

export function formatNotificationDate(iso?: string): string {
  if (!iso) return '';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  const dateFr = new Intl.DateTimeFormat('fr-FR', {
    timeZone: 'Europe/Paris',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(parsed);
  const timeFr = new Intl.DateTimeFormat('fr-FR', {
    timeZone: 'Europe/Paris',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(parsed);
  return `${dateFr} à ${timeFr}`;
}

export function isSafeHttpUrl(url?: string): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export interface ContratStatutConfig {
  value: ContratStatut;
  label: string;
  description: string;
  badgeClass: string;
  badgeOnDarkClass: string;
}

export const CONTRAT_STATUTS: ContratStatutConfig[] = [
  {
    value: 'Proposition',
    label: 'Proposition',
    description: 'Proposé aux musiciens pour sondage',
    badgeClass:
      'bg-blue-100 text-blue-800 border-blue-200 dark:bg-blue-950/70 dark:text-blue-200 dark:border-blue-800/80',
    badgeOnDarkClass: 'bg-blue-500/20 text-blue-200 border-blue-400/40',
  },
  {
    value: 'En attente',
    label: 'En attente',
    description: "Validé par les musiciens, en attente de confirmation ou de signature",
    badgeClass:
      'bg-amber-100 text-amber-900 border-amber-300 dark:bg-amber-950/70 dark:text-amber-200 dark:border-amber-800/80',
    badgeOnDarkClass: 'bg-amber-500/20 text-amber-200 border-amber-400/40',
  },
  {
    value: 'Confirmé',
    label: 'Confirmé',
    description: 'Contrat signé',
    badgeClass:
      'bg-emerald-100 text-emerald-900 border-emerald-200 dark:bg-emerald-950/70 dark:text-emerald-200 dark:border-emerald-800/80',
    badgeOnDarkClass: 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40',
  },
  {
    value: 'Refusé',
    label: 'Refusé',
    description: 'Refusé par les musiciens',
    badgeClass:
      'bg-rose-100 text-rose-900 border-rose-200 dark:bg-rose-950/70 dark:text-rose-200 dark:border-rose-800/80',
    badgeOnDarkClass: 'bg-rose-500/20 text-rose-200 border-rose-400/40',
  },
  {
    value: 'Terminé',
    label: 'Terminé',
    description: 'Prestation réalisée',
    badgeClass:
      'bg-neutral-200 text-neutral-800 border-neutral-300 dark:bg-neutral-800 dark:text-neutral-200 dark:border-neutral-700',
    badgeOnDarkClass: 'bg-neutral-700/70 text-neutral-200 border-neutral-500/50',
  },
  {
    value: 'Annulé',
    label: 'Annulé',
    description: "Annulé par l'organisateur",
    badgeClass:
      'bg-orange-100 text-orange-900 border-orange-200 dark:bg-orange-950/70 dark:text-orange-200 dark:border-orange-800/80',
    badgeOnDarkClass: 'bg-orange-500/20 text-orange-200 border-orange-400/40',
  },
  {
    value: 'Réservé',
    label: 'Réservé',
    description: 'Date bloquée / à réserver',
    badgeClass:
      'bg-violet-100 text-violet-900 border-violet-200 dark:bg-violet-950/70 dark:text-violet-200 dark:border-violet-800/80',
    badgeOnDarkClass: 'bg-violet-500/20 text-violet-200 border-violet-400/40',
  },
];

export function getContratStatutConfig(statut: ContratStatut): ContratStatutConfig {
  return CONTRAT_STATUTS.find((s) => s.value === statut) ?? CONTRAT_STATUTS[0];
}

export function normalizeContratStatut(raw?: unknown): ContratStatut {
  const s = normalizeText(String(raw ?? ''));
  if (!s) return 'Proposition';
  if (s.includes('confirm') || s.includes('signe')) return 'Confirmé';
  if (s.includes('attente') || s.includes('devis') || s.includes('option')) return 'En attente';
  if (s.includes('refus') || s.includes('rejet')) return 'Refusé';
  if (s.includes('termin') || s.includes('realis') || s.includes('passe') || s.includes('effectu')) {
    return 'Terminé';
  }
  if (s.includes('annul')) return 'Annulé';
  if (s.includes('reserv') || s.includes('bloqu')) return 'Réservé';
  return 'Proposition';
}

export function formatTarif(tarif?: string): string {
  const clean = (tarif ?? '').trim();
  if (!clean) return 'À définir';
  const normalizedNum = clean.replace(/€/g, '').replace(/\s+/g, '').replace(',', '.');
  const num = Number(normalizedNum);
  if (Number.isFinite(num) && normalizedNum !== '') {
    return `${new Intl.NumberFormat('fr-FR', {
      minimumFractionDigits: num % 1 === 0 ? 0 : 2,
      maximumFractionDigits: 2,
    }).format(num)} €`;
  }
  return clean.includes('€') ? clean : `${clean} €`;
}
