import type {
  ContratStatut,
  PieceType,
  PupitreGroupConfig,
  PupitreGroupKey,
  SetPart,
  UserPreferences,
} from '../types';

export const APPS_SCRIPT_URL =
  'https://script.google.com/macros/s/AKfycbzJs3TzXzWoCrZG2Ys9r5Fn6qeGXblwgjGaYUvuoNoecDxxtTK9Yl4rbBt-g7QsQ2LI4w/exec';

export const BAND_ENGAGEMENT_FORM_URL = 'https://forms.gle/TLR5nnXYW7qcxuwC9';
export const BAND_VCARD_URL = 'https://qrcc.me/reaq3ils';

export const BAND_BUSINESS_CARD = {
  name: 'Les Ziiics',
  tagline: 'Brass Band du Sud-Ouest',
  description:
    'Reprises de variétés françaises & internationales · LIVE / BRASS / MUZiiics',
  email: 'lesziiicsband@gmail.com',
  phoneDisplay: '+33 6 43 22 61 20',
  whatsappUrl: 'https://wa.me/+33643226120',
  vcardUrl: BAND_VCARD_URL,
  vcardShortLabel: 'qrcc.me/reaq3ils',
  socials: [
    {
      id: 'instagram',
      label: 'Instagram',
      handle: '@lesziiics',
      url: 'https://www.instagram.com/lesziiics',
    },
    {
      id: 'facebook',
      label: 'Facebook',
      handle: 'Les Ziiics',
      url: 'https://www.facebook.com/lesziiics',
    },
    {
      id: 'youtube',
      label: 'YouTube',
      handle: '@lesziiics',
      url: 'https://www.youtube.com/@lesziiics',
    },
  ],
} as const;

export const MAX_SETLIST_PARTS = 5;

export function makeDefaultSetParts(): SetPart[] {
  return [{ id: 'set-1', name: 'Partie 1', items: [] }];
}

export function normalizeSetParts(sets: SetPart[]): SetPart[] {
  if (!Array.isArray(sets) || sets.length === 0) {
    return makeDefaultSetParts();
  }
  return sets.slice(0, MAX_SETLIST_PARTS).map((s, idx) => ({
    ...s,
    id: s && typeof s.id === 'string' && s.id.trim() ? s.id : `set-${idx + 1}`,
    name: `Partie ${idx + 1}`,
    items: Array.isArray(s?.items) ? s.items : [],
  }));
}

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
  partitionsViewMode: 'les_ziiics_partitions_view_v1',
  agendaViewMode: 'les_ziiics_agenda_view_v1',
  outilsPrefs: 'les_ziiics_outils_v1',
  adminUnlocked: 'les_ziiics_admin_unlocked_v1',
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
  defaultPartitionsView: 'list',
  defaultAgendaView: 'list',
  notificationsEnabled: false,
  notificationCategories: {
    contrat: true,
    partition: true,
    setlist: true,
  },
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

export function formatPdfEmbedUrl(url: string): {
  embedUrl: string;
  directUrl: string;
  isDrive: boolean;
  driveId: string | null;
} {
  const trimmed = (url || '').trim();
  if (!trimmed) {
    return { embedUrl: '', directUrl: '', isDrive: false, driveId: null };
  }

  const drivePatterns: RegExp[] = [
    /drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/i,
    /drive\.google\.com\/open\?(?:[^#]*&)?id=([a-zA-Z0-9_-]+)/i,
    /drive\.google\.com\/uc\?(?:[^#]*&)?id=([a-zA-Z0-9_-]+)/i,
    /drive\.google\.com\/thumbnail\?(?:[^#]*&)?id=([a-zA-Z0-9_-]+)/i,
    /drive\.usercontent\.google\.com\/download\?(?:[^#]*&)?id=([a-zA-Z0-9_-]+)/i,
    /docs\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/i,
    /(?:drive|docs)\.google\.com\/[^?#]*\?(?:[^#]*&)?id=([a-zA-Z0-9_-]+)/i,
  ];
  for (const re of drivePatterns) {
    const match = trimmed.match(re);
    if (match && match[1]) {
      const id = match[1];
      return {
        embedUrl: `https://drive.google.com/file/d/${id}/preview`,
        directUrl: `https://drive.google.com/uc?export=download&id=${id}`,
        isDrive: true,
        driveId: id,
      };
    }
  }

  return {
    embedUrl: trimmed,
    directUrl: trimmed,
    isDrive: false,
    driveId: null,
  };
}

export function extractDriveFileId(url: string): string | null {
  return formatPdfEmbedUrl(url).driveId;
}

export function getExternalPdfFallbackUrl(url: string): string {
  const trimmed = (url || '').trim();
  const { isDrive, driveId } = formatPdfEmbedUrl(trimmed);
  if (isDrive && driveId) {
    return `https://drive.google.com/file/d/${driveId}/view`;
  }
  return trimmed;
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

export function formatShortFrenchDate(dateStr: string): string {
  if (!dateStr) return 'À confirmer';
  const ts = parseDateTimestamp(dateStr);
  if (ts === Number.POSITIVE_INFINITY) return dateStr;
  const d = new Date(ts);
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yy = String(d.getFullYear()).slice(-2);
  return `${dd}/${mm}/${yy}`;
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

export const DEFAULT_CANCELLED_TARIF = '800';

export function getEffectiveTarif(tarif: string | undefined, statut: ContratStatut): string {
  const clean = (tarif ?? '').trim();
  if (clean) return clean;
  return statut === 'Annulé' ? DEFAULT_CANCELLED_TARIF : '';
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

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatGcalDateTime(d: Date): string {
  return `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}T${pad2(d.getHours())}${pad2(d.getMinutes())}00`;
}

function extractTimePairs(raw?: string): Array<{ h: number; m: number }> {
  if (!raw) return [];
  const matches = [...raw.matchAll(/(\d{1,2})\s*[hH:]\s*(\d{2})?/g)];
  const times: Array<{ h: number; m: number }> = [];
  for (const m of matches) {
    const h = Number(m[1]);
    const min = m[2] ? Number(m[2]) : 0;
    if (h >= 0 && h <= 23 && min >= 0 && min <= 59) {
      times.push({ h, m: min });
    }
  }
  return times;
}

export function buildGoogleCalendarUrl(
  contrat: {
    numero?: string;
    titre?: string;
    date?: string;
    heureRdv?: string;
    plageHoraire?: string;
    lieu?: string;
    tenue?: string;
    tarif?: string;
    statut: ContratStatut;
    notes?: string;
  },
  includeTarif = true
): string {
  const params = new URLSearchParams();
  params.set('action', 'TEMPLATE');

  const eventName = (contrat.titre || '').trim() || `Prestation ${contrat.numero || ''}`.trim();
  params.set('text', eventName ? `Les Ziiics - ${eventName}` : 'Les Ziiics');

  const ts = parseDateTimestamp(contrat.date);
  if (ts !== Number.POSITIVE_INFINITY) {
    const base = new Date(ts);
    const rangeTimes = extractTimePairs(contrat.plageHoraire);
    const rdvTimes = extractTimePairs(contrat.heureRdv);

    let startH = 18;
    let startM = 0;
    let endH = 21;
    let endM = 0;
    let hasExplicitEnd = false;

    if (rangeTimes.length >= 2) {
      startH = rangeTimes[0].h;
      startM = rangeTimes[0].m;
      endH = rangeTimes[1].h;
      endM = rangeTimes[1].m;
      hasExplicitEnd = true;
    } else if (rangeTimes.length === 1) {
      startH = rangeTimes[0].h;
      startM = rangeTimes[0].m;
    } else if (rdvTimes.length >= 1) {
      startH = rdvTimes[0].h;
      startM = rdvTimes[0].m;
    }

    const startDate = new Date(base.getFullYear(), base.getMonth(), base.getDate(), startH, startM, 0);
    const endDate = hasExplicitEnd
      ? new Date(base.getFullYear(), base.getMonth(), base.getDate(), endH, endM, 0)
      : new Date(startDate.getTime() + 2 * 60 * 60 * 1000);

    if (hasExplicitEnd && endDate.getTime() <= startDate.getTime()) {
      endDate.setDate(endDate.getDate() + 1);
    }

    params.set('dates', `${formatGcalDateTime(startDate)}/${formatGcalDateTime(endDate)}`);
  }

  if (contrat.lieu?.trim()) {
    params.set('location', contrat.lieu.trim());
  }

  const detailsLines: string[] = [];
  if (contrat.numero?.trim()) detailsLines.push(`Contrat #${contrat.numero.trim()} (${contrat.statut})`);
  if (includeTarif) {
    const effTarif = getEffectiveTarif(contrat.tarif, contrat.statut);
    if (effTarif) detailsLines.push(`Tarif : ${formatTarif(effTarif)}`);
  }
  if (contrat.heureRdv?.trim()) detailsLines.push(`Heure de RDV : ${contrat.heureRdv.trim()}`);
  if (contrat.plageHoraire?.trim()) detailsLines.push(`Plage horaire : ${contrat.plageHoraire.trim()}`);
  if (contrat.tenue?.trim()) detailsLines.push(`Tenue : ${contrat.tenue.trim()}`);
  if (contrat.notes?.trim()) detailsLines.push(`Notes : ${contrat.notes.trim()}`);

  if (detailsLines.length > 0) {
    params.set('details', detailsLines.join('\n'));
  }

  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

export interface PieceTypeConfig {
  value: PieceType;
  label: string;
  shortLabel: string;
  badgeLabel: string;
  dotClass: string;
  cardClass: string;
  dividerClass: string;
  badgeClass: string;
  metaClass: string;
  selectedOptionClass: string;
}

export const PIECE_TYPES: PieceTypeConfig[] = [
  {
    value: 'standard',
    label: 'Morceau standard',
    shortLabel: 'Standard',
    badgeLabel: '',
    dotClass: 'bg-white border border-neutral-400 dark:bg-neutral-700 dark:border-neutral-500',
    cardClass: 'bg-white dark:bg-[#121215] border-neutral-200 dark:border-neutral-800',
    dividerClass: 'border-neutral-100 dark:border-neutral-800/80',
    badgeClass: '',
    metaClass: 'text-neutral-500 dark:text-neutral-400',
    selectedOptionClass:
      'bg-neutral-100 border-neutral-900 text-neutral-950 dark:bg-neutral-800 dark:border-[#facc15] dark:text-white',
  },
  {
    value: 'a_limiter',
    label: 'À réduire / à limiter',
    shortLabel: 'À limiter',
    badgeLabel: 'À limiter',
    dotClass: 'bg-[#FEF08A] border border-amber-400',
    cardClass: 'bg-[#FEF9C3] dark:bg-amber-950/35 border-amber-300/80 dark:border-amber-700/60',
    dividerClass: 'border-amber-200/90 dark:border-amber-800/60',
    badgeClass:
      'bg-amber-200/90 text-amber-950 border border-amber-300 dark:bg-amber-900/70 dark:text-amber-100 dark:border-amber-700/80',
    metaClass: 'text-neutral-700 dark:text-amber-100/75',
    selectedOptionClass:
      'bg-[#FEF9C3] border-amber-500 text-amber-950 dark:bg-amber-950/60 dark:border-amber-400 dark:text-amber-100',
  },
  {
    value: 'nouveau',
    label: 'Nouveau morceau',
    shortLabel: 'Nouveau',
    badgeLabel: 'Nouveau',
    dotClass: 'bg-[#FED7AA] border border-orange-400',
    cardClass: 'bg-[#FFEDD5] dark:bg-orange-950/35 border-orange-300/80 dark:border-orange-700/60',
    dividerClass: 'border-orange-200/90 dark:border-orange-800/60',
    badgeClass:
      'bg-orange-200/90 text-orange-950 border border-orange-300 dark:bg-orange-900/70 dark:text-orange-100 dark:border-orange-700/80',
    metaClass: 'text-neutral-700 dark:text-orange-100/75',
    selectedOptionClass:
      'bg-[#FFEDD5] border-orange-500 text-orange-950 dark:bg-orange-950/60 dark:border-orange-400 dark:text-orange-100',
  },
  {
    value: 'messe',
    label: 'Messe / calme',
    shortLabel: 'Messe / Calme',
    badgeLabel: 'Messe / Calme',
    dotClass: 'bg-[#BAE6FD] border border-sky-400',
    cardClass: 'bg-[#E0F2FE] dark:bg-sky-950/35 border-sky-300/80 dark:border-sky-700/60',
    dividerClass: 'border-sky-200/90 dark:border-sky-800/60',
    badgeClass:
      'bg-sky-200/90 text-sky-950 border border-sky-300 dark:bg-sky-900/70 dark:text-sky-100 dark:border-sky-700/80',
    metaClass: 'text-neutral-700 dark:text-sky-100/75',
    selectedOptionClass:
      'bg-[#E0F2FE] border-sky-500 text-sky-950 dark:bg-sky-950/60 dark:border-sky-400 dark:text-sky-100',
  },
];

export function normalizePieceType(raw?: unknown): PieceType {
  const s = normalizeText(String(raw ?? ''));
  if (!s) return 'standard';
  if (s.includes('limit') || s.includes('reduir') || s.includes('jaune')) return 'a_limiter';
  if (s.includes('nouveau') || s.includes('new') || s.includes('orange')) return 'nouveau';
  if (s.includes('messe') || s.includes('calme') || s.includes('bleu')) return 'messe';
  return 'standard';
}

export function getPieceTypeConfig(type?: PieceType): PieceTypeConfig {
  const safe = normalizePieceType(type);
  return PIECE_TYPES.find((t) => t.value === safe) ?? PIECE_TYPES[0];
}

export type SheetPieceType = 'standard' | 'a_limiter' | 'nouveau' | 'messe_calme';

export function toSheetPieceType(type?: PieceType): SheetPieceType {
  const safe = normalizePieceType(type);
  return safe === 'messe' ? 'messe_calme' : safe;
}

export function normalizeDriveShareUrl(rawInput: string): {
  url: string;
  formatted: boolean;
  driveId: string | null;
} {
  const trimmed = (rawInput || '').trim();
  if (!trimmed) {
    return { url: '', formatted: false, driveId: null };
  }

  // Raw Google Drive file ID pasted directly
  if (/^[a-zA-Z0-9_-]{15,}$/.test(trimmed)) {
    return {
      url: `https://drive.google.com/file/d/${trimmed}/view?usp=sharing`,
      formatted: true,
      driveId: trimmed,
    };
  }

  const patterns: RegExp[] = [
    /drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]{10,})/i,
    /drive\.google\.com\/open\?(?:[^#]*&)?id=([a-zA-Z0-9_-]{10,})/i,
    /drive\.google\.com\/uc\?(?:[^#]*&)?id=([a-zA-Z0-9_-]{10,})/i,
    /drive\.google\.com\/thumbnail\?(?:[^#]*&)?id=([a-zA-Z0-9_-]{10,})/i,
    /docs\.google\.com\/(?:document|spreadsheets|presentation|file)\/d\/([a-zA-Z0-9_-]{10,})/i,
  ];
  for (const re of patterns) {
    const m = trimmed.match(re);
    if (m && m[1]) {
      const id = m[1];
      const canonical = `https://drive.google.com/file/d/${id}/view?usp=sharing`;
      return { url: canonical, formatted: canonical !== trimmed, driveId: id };
    }
  }

  return { url: trimmed, formatted: false, driveId: null };
}

export function formatAudioDriveUrl(rawUrl: string): {
  canonicalUrl: string;
  directUrls: string[];
  externalUrl: string;
  isDrive: boolean;
  driveId: string | null;
} {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) {
    return { canonicalUrl: '', directUrls: [], externalUrl: '', isDrive: false, driveId: null };
  }

  const normalized = normalizeDriveShareUrl(trimmed);
  const driveId = normalized.driveId || formatPdfEmbedUrl(trimmed).driveId;

  if (driveId) {
    return {
      canonicalUrl: `https://drive.google.com/file/d/${driveId}/view?usp=sharing`,
      directUrls: [
        `https://drive.google.com/uc?export=download&id=${driveId}`,
        `https://drive.usercontent.google.com/download?id=${driveId}&export=download&confirm=t`,
      ],
      externalUrl: `https://drive.google.com/file/d/${driveId}/view`,
      isDrive: true,
      driveId,
    };
  }

  return {
    canonicalUrl: trimmed,
    directUrls: isSafeHttpUrl(trimmed) ? [trimmed] : [],
    externalUrl: trimmed,
    isDrive: false,
    driveId: null,
  };
}

