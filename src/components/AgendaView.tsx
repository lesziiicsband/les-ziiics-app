import React, { useEffect, useMemo, useState } from 'react';
import {
  CalendarDays,
  CalendarPlus,
  Check,
  CheckCircle2,
  Clock,
  Download,
  Euro,
  ExternalLink,
  FileText,
  HelpCircle,
  LayoutGrid,
  List,
  MapPin,
  Navigation,
  Pencil,
  Plus,
  Shirt,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import {
  CONTRAT_STATUTS,
  PUPITRE_GROUPS,
  TOTAL_QUORUM_TARGET,
  buildGoogleCalendarUrl,
  formatFrenchDate,
  formatShortFrenchDate,
  formatTarif,
  getContratStatutConfig,
  getEffectiveTarif,
  getExternalPdfFallbackUrl,
  getMapsUrl,
  getPupitreGroupKey,
  isSafeHttpUrl,
  normalizeDriveShareUrl,
  parseDateTimestamp,
} from '../lib/constants';
import { isPdfCachedInSet, type PdfCacheMeta } from '../lib/pdfCache';
import { PdfViewerModal } from './PdfViewerModal';
import type {
  Contrat,
  ContratStatut,
  Membre,
  PupitreGroupKey,
  ViewMode,
  VoteStatus,
} from '../types';

export type ContratEditableFields = Omit<Contrat, 'id' | 'votes' | 'source'>;

interface AgendaViewProps {
  membres: Membre[];
  contrats: Contrat[];
  activeMember: Membre | null;
  effectivePupitrePrincipal: string;
  defaultViewMode?: ViewMode;
  isSyncing: boolean;
  onRefresh: () => void;
  onVote: (contratId: string, memberId: string, status: VoteStatus | '') => void;
  onCreateContrat: (contrat: ContratEditableFields) => void;
  onUpdateContrat: (
    contratId: string,
    updates: Partial<ContratEditableFields>,
    toastMessage?: string
  ) => void;
  onDeleteLocalContrat: (contratId: string) => void;
  onSelectForSetlist: (contratId: string) => void;
  cachedUrls: Set<string>;
  onCacheToggle: (url: string, currentlyCached: boolean, meta?: PdfCacheMeta) => Promise<void>;
  onDownloadPdf?: (url: string, filename: string, meta?: PdfCacheMeta) => Promise<void>;
  onPdfCached?: () => Promise<void> | void;
  pdfZoom: number;
  isAdmin: boolean;
}

const VOTE_LABELS: Record<VoteStatus, string> = {
  present: 'Présent',
  absent: 'Absent',
  incertain: 'Incertain',
};

type StatutFilter = 'Tous' | ContratStatut;

const ORDERED_FILTER_STATUTS = [
  ...CONTRAT_STATUTS.filter((s) => s.value === 'Confirmé'),
  ...CONTRAT_STATUTS.filter((s) => s.value !== 'Confirmé'),
];

const InstrumentIcon: React.FC<{ groupKey: PupitreGroupKey; className?: string }> = ({
  groupKey,
  className = 'w-4 h-4 shrink-0',
}) => {
  switch (groupKey) {
    case 'trompettes':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
          <path d="M2 12h13l5-4v8l-5-4" />
          <path d="M6 12v3a2 2 0 0 0 2 2h4a2 2 0 0 0 2-2v-3" />
          <path d="M8.5 9v3M10.5 9v3M12.5 9v3" />
        </svg>
      );
    case 'sax_altos':
    case 'sax_tenor':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
          <path d="M5 4l3 1 3 11a3 3 0 0 0 6 0l1-5h3l-1.5 2" />
          <path d="M10.5 9h1M11.2 11.5h1M11.9 14h1" />
        </svg>
      );
    case 'trombone':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
          <path d="M2 10h14l4-3v6l-4-3" />
          <path d="M4 10v4a1.5 1.5 0 0 0 1.5 1.5H19a1.5 1.5 0 0 0 0-3H7" />
        </svg>
      );
    case 'batterie':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
          <ellipse cx="12" cy="11" rx="7" ry="2.5" />
          <path d="M5 11v6c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5v-6" />
          <path d="M6 12l2.5 6M12 13.5v6M18 12l-2.5 6" />
          <path d="M6 4l6 4M18 4l-6 4" />
        </svg>
      );
    case 'souba':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
          <circle cx="11" cy="14" r="6" />
          <circle cx="11" cy="14" r="3" />
          <path d="M14 9l1-4h5l-2 4" />
          <path d="M14 14h2" />
        </svg>
      );
    default:
      return null;
  }
};

function computeQuorum(membres: Membre[], votes: Record<string, VoteStatus>) {
  const byGroup = PUPITRE_GROUPS.map((group) => {
    const groupMembers = membres.filter(
      (m) => getPupitreGroupKey(m.Pupitre_Principal) === group.key
    );
    const present = groupMembers.filter((m) => votes[m.ID] === 'present').length;
    const incertain = groupMembers.filter((m) => votes[m.ID] === 'incertain').length;
    const absent = groupMembers.filter((m) => votes[m.ID] === 'absent').length;
    return {
      ...group,
      present,
      incertain,
      absent,
      missing: Math.max(0, group.target - present),
      complete: present >= group.target,
    };
  });

  const totalPresent = byGroup.reduce((sum, g) => sum + g.present, 0);
  const totalIncertain = byGroup.reduce((sum, g) => sum + g.incertain, 0);
  const totalAbsent = byGroup.reduce((sum, g) => sum + g.absent, 0);
  const allGroupsCovered = byGroup.every((g) => g.present >= 1);
  const isSufficient =
    totalPresent >= TOTAL_QUORUM_TARGET || (totalPresent >= 6 && allGroupsCovered);

  return {
    byGroup,
    totalPresent,
    totalIncertain,
    totalAbsent,
    totalMissing: Math.max(0, TOTAL_QUORUM_TARGET - totalPresent),
    allGroupsCovered,
    isSufficient,
  };
}

export const AgendaView: React.FC<AgendaViewProps> = ({
  membres,
  contrats,
  activeMember,
  defaultViewMode = 'list',
  onVote,
  onCreateContrat,
  onUpdateContrat,
  onDeleteLocalContrat,
  onSelectForSetlist,
  cachedUrls,
  onCacheToggle,
  onDownloadPdf,
  onPdfCached,
  pdfZoom,
  isAdmin,
}) => {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [statutFilter, setStatutFilter] = useState<StatutFilter>('Confirmé');
  const [viewMode, setViewMode] = useState<ViewMode>(defaultViewMode);
  const [modalMode, setModalMode] = useState<'create' | 'edit' | null>(null);
  const [editingContratId, setEditingContratId] = useState<string | null>(null);
  const [showRoster, setShowRoster] = useState(false);
  const [activeDoc, setActiveDoc] = useState<{
    contratId: string;
    numero: string;
    title: string;
    url: string;
  } | null>(null);
  const [downloadingDocId, setDownloadingDocId] = useState<string | null>(null);

  useEffect(() => {
    setViewMode(defaultViewMode);
  }, [defaultViewMode]);

  useEffect(() => {
    if (!isAdmin && modalMode) {
      setModalMode(null);
      setEditingContratId(null);
      setFormError('');
    }
  }, [isAdmin, modalMode]);

  const changeViewMode = (mode: ViewMode) => {
    setViewMode(mode);
  };

  // Unified Create / Edit form state
  const [numero, setNumero] = useState('');
  const [titre, setTitre] = useState('');
  const [date, setDate] = useState('');
  const [heureRdv, setHeureRdv] = useState('');
  const [plageHoraire, setPlageHoraire] = useState('');
  const [lieu, setLieu] = useState('');
  const [tenue, setTenue] = useState('Jaune & Noir');
  const [tarif, setTarif] = useState('');
  const [statut, setStatut] = useState<ContratStatut>('Proposition');
  const [notes, setNotes] = useState('');
  const [lienDrive, setLienDrive] = useState('');
  const [driveFormatHint, setDriveFormatHint] = useState('');
  const [formError, setFormError] = useState('');

  const statutCounts = useMemo(() => {
    const counts: Record<ContratStatut, number> = {
      Proposition: 0,
      'En attente': 0,
      Confirmé: 0,
      Refusé: 0,
      Terminé: 0,
      Annulé: 0,
      Réservé: 0,
    };
    for (const c of contrats) {
      counts[c.statut] = (counts[c.statut] ?? 0) + 1;
    }
    return counts;
  }, [contrats]);

  const sortedContrats = useMemo(() => {
    return [...contrats].sort((a, b) => {
      const da = parseDateTimestamp(a.date);
      const db = parseDateTimestamp(b.date);
      if (da !== db) return da - db;
      const ha = (a.heureRdv || '').localeCompare(b.heureRdv || '', 'fr');
      if (ha !== 0) return ha;
      return (a.numero || '').localeCompare(b.numero || '', 'fr', { numeric: true });
    });
  }, [contrats]);

  const filteredContrats = useMemo(() => {
    if (statutFilter === 'Tous') return sortedContrats;
    return sortedContrats.filter((c) => c.statut === statutFilter);
  }, [sortedContrats, statutFilter]);

  const activeContrat = useMemo(() => {
    if (!selectedId || filteredContrats.length === 0) return null;
    return filteredContrats.find((c) => c.id === selectedId) ?? null;
  }, [filteredContrats, selectedId]);

  const quorum = useMemo(
    () => computeQuorum(membres, activeContrat?.votes ?? {}),
    [membres, activeContrat]
  );

  const myVote = activeMember && activeContrat ? activeContrat.votes[activeMember.ID] : undefined;

  // Lock background page scroll while the contract detail overlay is open
  useEffect(() => {
    if (!activeContrat) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [activeContrat]);

  // Allow closing the overlay with Escape when the edit/create modal or PDF modal is not open
  useEffect(() => {
    if (!activeContrat || modalMode !== null || activeDoc !== null) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setSelectedId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeContrat, modalMode, activeDoc]);

  const openCreateModal = () => {
    if (!isAdmin) return;
    setModalMode('create');
    setEditingContratId(null);
    setNumero('');
    setTitre('');
    setDate('');
    setHeureRdv('');
    setPlageHoraire('');
    setLieu('');
    setTenue('Jaune & Noir');
    setTarif('');
    setStatut('Proposition');
    setNotes('');
    setLienDrive('');
    setDriveFormatHint('');
    setFormError('');
  };

  const openEditModal = (contrat: Contrat) => {
    if (!isAdmin) return;
    setModalMode('edit');
    setEditingContratId(contrat.id);
    setNumero(contrat.numero);
    setTitre(contrat.titre);
    setDate(contrat.date);
    setHeureRdv(contrat.heureRdv);
    setPlageHoraire(contrat.plageHoraire);
    setLieu(contrat.lieu);
    setTenue(contrat.tenue);
    setTarif((contrat.tarif ?? '').trim());
    setStatut(contrat.statut);
    setNotes(contrat.notes || '');
    setLienDrive(contrat.lienDrive || '');
    setDriveFormatHint('');
    setFormError('');
  };

  const closeModal = () => {
    setModalMode(null);
    setEditingContratId(null);
    setDriveFormatHint('');
    setFormError('');
  };

  const applyDriveFormatting = (rawValue: string) => {
    const res = normalizeDriveShareUrl(rawValue);
    setLienDrive(res.url);
    if (res.formatted) {
      setDriveFormatHint('Lien Google Drive formaté automatiquement.');
    } else if (!res.url) {
      setDriveFormatHint('');
    }
  };

  const handleSubmitForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    if (!numero.trim() || !lieu.trim()) {
      setFormError('Le numéro de contrat et le lieu sont requis.');
      return;
    }
    setFormError('');

    const payload: ContratEditableFields = {
      numero: numero.trim(),
      titre: titre.trim() || `Prestation ${numero.trim()}`,
      date: date.trim(),
      heureRdv: heureRdv.trim() || 'À confirmer',
      plageHoraire: plageHoraire.trim() || 'À confirmer',
      lieu: lieu.trim(),
      tenue: tenue.trim() || 'Jaune & Noir',
      tarif: getEffectiveTarif(tarif, statut),
      statut,
      notes: notes.trim(),
      lienDrive: normalizeDriveShareUrl(lienDrive).url,
    };

    if (modalMode === 'edit' && editingContratId) {
      onUpdateContrat(editingContratId, payload, `Contrat #${payload.numero} mis à jour`);
      setSelectedId(editingContratId);
    } else {
      onCreateContrat(payload);
    }
    closeModal();
  };

  const handleQuickDecision = (targetStatut: 'En attente' | 'Refusé') => {
    if (!activeContrat) return;
    onUpdateContrat(
      activeContrat.id,
      { statut: targetStatut },
      targetStatut === 'En attente'
        ? `Contrat #${activeContrat.numero} validé (En attente)`
        : `Contrat #${activeContrat.numero} refusé`
    );
  };

  const quorumStatusLabel =
    quorum.totalPresent >= TOTAL_QUORUM_TARGET
      ? 'Complet (10/10)'
      : quorum.isSufficient
      ? 'Jouable (pupitres couverts)'
      : quorum.totalPresent === 0
      ? 'En attente des votes'
      : 'Effectif incomplet';

  const activeStatutConfig = activeContrat
    ? getContratStatutConfig(activeContrat.statut)
    : null;

  return (
    <div className="space-y-4">
      {/* Header Row */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-3">
          <h1 className="font-display text-3xl sm:text-4xl font-extrabold tracking-tight text-neutral-950 dark:text-white leading-none truncate">
            Agenda &amp; Sondages
          </h1>
          {isAdmin && (
            <button
              type="button"
              onClick={openCreateModal}
              aria-label="Ajouter un contrat"
              className="inline-flex items-center gap-1 min-h-[32px] px-3 rounded-full border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#121215] text-xs font-semibold text-neutral-800 dark:text-neutral-200 hover:border-[#eab308] hover:text-neutral-950 dark:hover:text-[#facc15] active:scale-[0.98] transition whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5 stroke-[2.25]" />
              <span>Contrat</span>
            </button>
          )}
        </div>

        <div className="flex items-center justify-between gap-3">
          <p className="text-xs sm:text-sm text-neutral-600 dark:text-neutral-400 truncate">
            {contrats.length > 0
              ? `${contrats.length} ${contrats.length > 1 ? 'contrats' : 'contrat'} · Quorum sur 10 par pupitre`
              : 'Aucun contrat reçu du Google Sheet pour le moment'}
          </p>
          <div
            role="group"
            aria-label="Mode d’affichage des contrats"
            className="inline-flex p-0.5 rounded-lg bg-neutral-200/70 dark:bg-[#1b1b1f] border border-neutral-200/80 dark:border-neutral-800 gap-0.5 shrink-0"
          >
            <button
              type="button"
              onClick={() => changeViewMode('list')}
              aria-pressed={viewMode === 'list'}
              aria-label="Vue liste"
              title="Vue liste"
              className={`h-[26px] px-2 rounded-md inline-flex items-center gap-1 text-[11px] font-medium transition whitespace-nowrap ${
                viewMode === 'list'
                  ? 'bg-white dark:bg-neutral-800 text-neutral-950 dark:text-[#facc15] shadow-xs'
                  : 'text-neutral-500 dark:text-neutral-400 hover:text-neutral-800 dark:hover:text-neutral-200'
              }`}
            >
              <List className="w-3 h-3 shrink-0" />
              <span className="hidden sm:inline">Liste</span>
            </button>
            <button
              type="button"
              onClick={() => changeViewMode('compact')}
              aria-pressed={viewMode === 'compact'}
              aria-label="Vue compacte"
              title="Vue compacte"
              className={`h-[26px] px-2 rounded-md inline-flex items-center gap-1 text-[11px] font-medium transition whitespace-nowrap ${
                viewMode === 'compact'
                  ? 'bg-white dark:bg-neutral-800 text-neutral-950 dark:text-[#facc15] shadow-xs'
                  : 'text-neutral-500 dark:text-neutral-400 hover:text-neutral-800 dark:hover:text-neutral-200'
              }`}
            >
              <LayoutGrid className="w-3 h-3 shrink-0" />
              <span className="hidden sm:inline">Compact</span>
            </button>
          </div>
        </div>
      </div>

      {/* Status Filter Bar (Confirmé placed first & selected by default) */}
      <div
        role="tablist"
        aria-label="Filtrer les contrats par statut"
        className="flex items-center gap-2 overflow-x-auto pb-1 -mx-4 px-4 sm:mx-0 sm:px-0"
      >
        {ORDERED_FILTER_STATUTS.map((s, idx) => {
          const isActive = statutFilter === s.value;
          const count = statutCounts[s.value];
          return (
            <button
              key={s.value}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setStatutFilter(s.value)}
              className={`min-h-[40px] ${idx === 0 ? 'px-3.5' : 'px-3'} rounded-xl border text-xs font-bold whitespace-nowrap shrink-0 transition ${
                isActive
                  ? 'bg-[#0a0a0b] text-[#facc15] border-[#0a0a0b] dark:bg-[#facc15] dark:text-[#0a0a0b] dark:border-[#facc15]'
                  : `${s.badgeClass} opacity-90 hover:opacity-100`
              }`}
            >
              {s.label} ({count})
            </button>
          );
        })}

        <button
          type="button"
          role="tab"
          aria-selected={statutFilter === 'Tous'}
          onClick={() => setStatutFilter('Tous')}
          className={`min-h-[40px] px-3.5 rounded-xl border text-xs font-bold whitespace-nowrap shrink-0 transition ${
            statutFilter === 'Tous'
              ? 'bg-[#0a0a0b] text-[#facc15] border-[#0a0a0b] dark:bg-[#facc15] dark:text-[#0a0a0b] dark:border-[#facc15]'
              : 'bg-white dark:bg-[#121215] text-neutral-700 dark:text-neutral-300 border-neutral-200 dark:border-neutral-800 hover:border-neutral-400 dark:hover:border-neutral-600'
          }`}
        >
          Tous ({contrats.length})
        </button>
      </div>

      {/* Main Layout: Pure Contract Cards List */}
      <section className="space-y-3">
          {contrats.length === 0 ? (
            <div className="rounded-2xl bg-white dark:bg-[#121215] border border-neutral-200 dark:border-neutral-800 p-6">
              <div className="flex items-center gap-3 text-neutral-900 dark:text-white">
                <CalendarDays className="w-5 h-5 text-[#ca8a04] dark:text-[#facc15] shrink-0" />
                <h2 className="font-display text-xl font-bold tracking-tight">
                  Aucun contrat synchronisé
                </h2>
              </div>
              <p className="mt-2.5 text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">
                La feuille <strong>contrats</strong> de votre API Google Apps Script est actuellement vide. Dès que vous y ajoutez une date, elle apparaîtra ici automatiquement.
              </p>
              {isAdmin && (
                <>
                  <p className="mt-2 text-xs text-neutral-500 dark:text-neutral-500">
                    Vous pouvez aussi créer un brouillon local pour tester le tarif, les statuts, le vote et la décision du groupe dès maintenant.
                  </p>
                  <button
                    type="button"
                    onClick={openCreateModal}
                    className="mt-5 w-full min-h-[48px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#facc15] text-[#0a0a0b] text-sm font-bold hover:bg-[#eab308] transition"
                  >
                    <Plus className="w-4 h-4 stroke-[2.5]" />
                    <span>Créer un contrat local</span>
                  </button>
                </>
              )}
            </div>
          ) : filteredContrats.length === 0 ? (
            <div className="rounded-2xl bg-white dark:bg-[#121215] border border-neutral-200 dark:border-neutral-800 p-6 text-center">
              <p className="text-sm font-semibold text-neutral-900 dark:text-white">
                Aucun contrat au statut « {statutFilter} »
              </p>
              <button
                type="button"
                onClick={() => setStatutFilter('Tous')}
                className="mt-3 min-h-[40px] px-4 rounded-xl bg-neutral-100 dark:bg-[#1b1b1f] text-xs font-bold text-neutral-900 dark:text-[#facc15] hover:opacity-90 transition"
              >
                Afficher tous les contrats
              </button>
            </div>
          ) : viewMode === 'compact' ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {filteredContrats.map((c) => {
                const isSelected = activeContrat?.id === c.id;
                const cq = computeQuorum(membres, c.votes);
                const userVote = activeMember ? c.votes[activeMember.ID] : undefined;
                const stCfg = getContratStatutConfig(c.statut);
                const voteBadgeClass =
                  userVote === 'present'
                    ? isSelected
                      ? 'bg-[#facc15]/20 text-[#facc15] border-[#facc15]/40'
                      : 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/70'
                    : userVote === 'absent'
                    ? isSelected
                      ? 'bg-red-500/20 text-red-200 border-red-400/40'
                      : 'bg-red-50 text-red-700 border-red-200 dark:bg-red-950/50 dark:text-red-300 dark:border-red-800/70'
                    : userVote === 'incertain'
                    ? isSelected
                      ? 'bg-amber-500/20 text-amber-200 border-amber-400/40'
                      : 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/70'
                    : isSelected
                    ? 'bg-white/10 text-neutral-300 border-white/15'
                    : 'bg-neutral-100 text-neutral-500 border-neutral-200 dark:bg-neutral-800 dark:text-neutral-400 dark:border-neutral-700';
                const secondaryPlace = c.lieu || c.tenue || 'Lieu à confirmer';
                return (
                  <div
                    key={c.id}
                    role="button"
                    tabIndex={0}
                    aria-expanded={isSelected}
                    onClick={() => setSelectedId((prev) => (prev === c.id ? null : c.id))}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelectedId((prev) => (prev === c.id ? null : c.id));
                      }
                    }}
                    className={`w-full text-left rounded-xl px-2.5 py-2 border transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-[#0a0a0b] text-white border-[#facc15] dark:bg-[#1b1b1f]'
                        : 'bg-white dark:bg-[#121215] text-neutral-950 dark:text-white border-neutral-200 dark:border-neutral-800 hover:border-neutral-400 dark:hover:border-neutral-600'
                    }`}
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span
                          className={`text-[10px] font-mono-num font-bold whitespace-nowrap shrink-0 leading-none ${
                            isSelected ? 'text-[#facc15]' : 'text-[#ca8a04] dark:text-[#facc15]'
                          }`}
                        >
                          {formatShortFrenchDate(c.date)}
                        </span>
                        <h3 className="font-display text-[15px] font-bold leading-tight truncate min-w-0 flex-1">
                          {c.titre}
                        </h3>
                      </div>
                      <div className="flex items-center justify-between gap-2 min-w-0">
                        <div
                          className={`text-[10.5px] truncate flex items-center gap-1 min-w-0 flex-1 ${
                            isSelected ? 'text-neutral-300' : 'text-neutral-500 dark:text-neutral-400'
                          }`}
                        >
                          <span className="font-mono-num font-semibold shrink-0">#{c.numero}</span>
                          <span aria-hidden="true">·</span>
                          <span className="truncate">{secondaryPlace}</span>
                          <span aria-hidden="true">·</span>
                          <span className="shrink-0 font-semibold">{stCfg.label}</span>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <span
                            className={`px-1.5 py-0.5 rounded-md border text-[10px] font-bold whitespace-nowrap leading-none ${voteBadgeClass}`}
                          >
                            {userVote ? VOTE_LABELS[userVote] : 'Non voté'}
                          </span>
                          <span
                            className={`font-mono-num text-[11px] font-bold whitespace-nowrap ${
                              isSelected ? 'text-[#facc15]' : 'text-neutral-700 dark:text-neutral-300'
                            }`}
                          >
                            {cq.totalPresent}/{TOTAL_QUORUM_TARGET}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="space-y-3">
              {filteredContrats.map((c) => {
                const isSelected = activeContrat?.id === c.id;
                const cq = computeQuorum(membres, c.votes);
                const userVote = activeMember ? c.votes[activeMember.ID] : undefined;
                const stCfg = getContratStatutConfig(c.statut);
                const cardTarif = isAdmin ? getEffectiveTarif(c.tarif, c.statut) : '';
                const gcalUrl = buildGoogleCalendarUrl(c, isAdmin);
                return (
                  <div
                    key={c.id}
                    role="button"
                    tabIndex={0}
                    aria-expanded={isSelected}
                    onClick={() => setSelectedId((prev) => (prev === c.id ? null : c.id))}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelectedId((prev) => (prev === c.id ? null : c.id));
                      }
                    }}
                    className={`w-full text-left rounded-2xl p-4 border transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-[#0a0a0b] text-white border-[#facc15] dark:bg-[#1b1b1f]'
                        : 'bg-white dark:bg-[#121215] text-neutral-950 dark:text-white border-neutral-200 dark:border-neutral-800 hover:border-neutral-400 dark:hover:border-neutral-600'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-bold leading-tight ${
                              isSelected ? stCfg.badgeOnDarkClass : stCfg.badgeClass
                            }`}
                          >
                            {stCfg.label}
                          </span>
                          <span
                            className={`text-xs font-mono-num font-bold ${
                              isSelected ? 'text-neutral-200' : 'text-neutral-700 dark:text-neutral-300'
                            }`}
                          >
                            #{c.numero}
                          </span>
                        </div>
                        <div
                          className={`mt-1 text-xs font-mono-num font-bold ${
                            isSelected ? 'text-[#facc15]' : 'text-[#ca8a04] dark:text-[#facc15]'
                          }`}
                        >
                          {formatFrenchDate(c.date)}
                        </div>
                        <h3 className="mt-1 font-display text-xl font-bold tracking-tight truncate">
                          {c.titre}
                        </h3>
                        <p
                          className={`mt-1 text-xs truncate ${
                            isSelected ? 'text-neutral-300' : 'text-neutral-600 dark:text-neutral-400'
                          }`}
                        >
                          {c.lieu || 'Lieu à confirmer'}
                          {cardTarif ? ` · ${formatTarif(cardTarif)}` : ''}
                          {c.source === 'local' ? ' · Local' : ''}
                        </p>
                      </div>
                      <div className="flex flex-col items-end shrink-0 gap-1.5">
                        <div className="flex items-center gap-2">
                          <a
                            href={gcalUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            title="Ajouter à Google Agenda"
                            aria-label={`Ajouter ${c.titre} à Google Agenda`}
                            className={`w-8 h-8 rounded-lg inline-flex items-center justify-center border transition ${
                              isSelected
                                ? 'border-neutral-700 text-neutral-300 hover:border-[#facc15] hover:text-[#facc15]'
                                : 'border-neutral-200 dark:border-neutral-700 text-neutral-500 dark:text-neutral-400 hover:border-[#eab308] hover:text-[#ca8a04] dark:hover:text-[#facc15]'
                            }`}
                          >
                            <CalendarPlus className="w-4 h-4 pointer-events-none" />
                          </a>
                          <div
                            className={`font-mono-num text-xl font-bold leading-none ${
                              isSelected ? 'text-[#facc15]' : 'text-neutral-950 dark:text-white'
                            }`}
                          >
                            {cq.totalPresent}
                            <span
                              className={`text-sm font-medium ${
                                isSelected ? 'text-neutral-400' : 'text-neutral-500'
                              }`}
                            >
                              /{TOTAL_QUORUM_TARGET}
                            </span>
                          </div>
                        </div>
                        <div
                          className={`text-[11px] font-semibold ${
                            userVote === 'present'
                              ? isSelected
                                ? 'text-[#facc15]'
                                : 'text-emerald-700 dark:text-emerald-400'
                              : userVote === 'absent'
                              ? isSelected
                                ? 'text-red-300'
                                : 'text-red-700 dark:text-red-400'
                              : userVote === 'incertain'
                              ? isSelected
                                ? 'text-amber-300'
                                : 'text-amber-700 dark:text-amber-400'
                              : isSelected
                              ? 'text-neutral-400'
                              : 'text-neutral-500'
                          }`}
                        >
                          {userVote ? VOTE_LABELS[userVote] : 'Non voté'}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

      {/* Fullscreen Contract Detail Overlay (Mode Scène style) */}
      {activeContrat && activeStatutConfig && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Détails du contrat #${activeContrat.numero} : ${activeContrat.titre}`}
          className="fixed inset-0 z-[55] flex flex-col bg-neutral-100 dark:bg-[#0a0a0b]"
        >
          {/* Sticky Stage-Style Header */}
          <header className="flex items-center justify-between gap-3 px-4 min-h-[64px] bg-[#0a0a0b] text-white border-b border-neutral-800 pt-safe shrink-0">
            <div className="min-w-0 flex-1">
              <div className="text-[11px] font-mono-num text-neutral-300 font-bold leading-tight truncate">
                CONTRAT #{activeContrat.numero}
              </div>
              <div className="text-xs font-mono-num text-[#facc15] font-bold leading-tight truncate">
                {formatFrenchDate(activeContrat.date)}
              </div>
              <h2 className="mt-0.5 font-display text-xl sm:text-2xl font-extrabold leading-tight truncate text-white">
                {activeContrat.titre}
              </h2>
            </div>

            <button
              type="button"
              onClick={() => setSelectedId(null)}
              aria-label="Fermer les détails du contrat"
              className="min-h-[44px] px-4 rounded-xl bg-[#facc15] text-[#0a0a0b] text-sm font-bold inline-flex items-center gap-1.5 hover:bg-[#eab308] active:scale-[0.98] transition shrink-0"
            >
              <X className="w-4 h-4 stroke-[2.5]" />
              <span>Quitter</span>
            </button>
          </header>

          {/* Scrollable Overlay Content */}
          <div className="flex-1 overflow-y-auto overscroll-contain px-4 sm:px-6 py-5 pb-12">
            <div className="max-w-3xl mx-auto space-y-5">
            <div className="rounded-2xl bg-white dark:bg-[#121215] border border-neutral-200 dark:border-neutral-800 p-5 sm:p-6 space-y-5">
              {/* Contract Headline + Status Badge + Edit/Delete */}
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      title={activeStatutConfig.description}
                      className={`inline-flex items-center px-2.5 py-0.5 rounded-md border text-xs font-bold ${activeStatutConfig.badgeClass}`}
                    >
                      {activeStatutConfig.label}
                    </span>
                    <span className="text-xs font-mono-num font-bold text-neutral-700 dark:text-neutral-300">
                      Contrat #{activeContrat.numero}
                      {activeContrat.source === 'local' ? ' · Local' : ''}
                    </span>
                  </div>
                  <div className="mt-1.5 text-xs font-mono-num font-bold text-[#ca8a04] dark:text-[#facc15]">
                    {formatFrenchDate(activeContrat.date)}
                  </div>
                  <h2 className="mt-1 font-display text-3xl font-extrabold tracking-tight text-neutral-950 dark:text-white leading-tight">
                    {activeContrat.titre}
                  </h2>
                  <p className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
                    {activeStatutConfig.description}
                  </p>
                </div>

                {isAdmin && (
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => openEditModal(activeContrat)}
                      className="min-h-[44px] px-3 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-[#1b1b1f] text-xs font-bold text-neutral-900 dark:text-white hover:border-[#eab308] inline-flex items-center gap-1.5 transition whitespace-nowrap"
                    >
                      <Pencil className="w-4 h-4" />
                      <span className="hidden sm:inline">Modifier</span>
                    </button>
                    {activeContrat.source === 'local' && (
                      <button
                        type="button"
                        onClick={() => {
                          onDeleteLocalContrat(activeContrat.id);
                          setSelectedId(null);
                        }}
                        aria-label="Supprimer ce contrat local"
                        className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-neutral-500 hover:text-red-600 dark:hover:text-red-400 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition shrink-0"
                      >
                        <Trash2 className="w-5 h-5" />
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Quick Group Decision Box when status is Proposition and quorum is sufficient (Admin only) */}
              {isAdmin && activeContrat.statut === 'Proposition' && quorum.isSufficient && (
                <div className="rounded-xl border border-emerald-300 dark:border-emerald-700/80 bg-emerald-50 dark:bg-emerald-950/40 p-4 space-y-3">
                  <div className="flex items-start gap-3">
                    <CheckCircle2 className="w-5 h-5 text-emerald-700 dark:text-emerald-400 mt-0.5 shrink-0" />
                    <div className="min-w-0">
                      <h3 className="font-display text-xl font-bold text-emerald-950 dark:text-emerald-100 leading-tight">
                        Décision du groupe
                      </h3>
                      <p className="mt-0.5 text-xs text-emerald-900/90 dark:text-emerald-200/90">
                        Effectif suffisant atteint (<strong className="font-mono-num">{quorum.totalPresent}/{TOTAL_QUORUM_TARGET} présents</strong>
                        {quorum.allGroupsCovered ? ', tous les pupitres représentés' : ''}). Souhaitez-vous valider cette proposition ?
                      </p>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => handleQuickDecision('En attente')}
                      className="min-h-[46px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold inline-flex items-center justify-center gap-2 active:scale-[0.99] transition"
                    >
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>Valider (passer en attente)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleQuickDecision('Refusé')}
                      className="min-h-[46px] px-4 rounded-xl border border-rose-300 dark:border-rose-700 bg-white dark:bg-[#1b1b1f] text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-sm font-bold inline-flex items-center justify-center gap-2 active:scale-[0.99] transition"
                    >
                      <XCircle className="w-4 h-4 shrink-0" />
                      <span>Refuser</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Essential Metadata Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 py-4 border-y border-neutral-200 dark:border-neutral-800">
                <div className="flex items-start gap-3">
                  <Clock className="w-4 h-4 text-[#ca8a04] dark:text-[#facc15] mt-0.5 shrink-0" />
                  <div>
                    <div className="text-xs text-neutral-500 dark:text-neutral-400">
                      Heure de rendez-vous
                    </div>
                    <div className="mt-0.5 text-sm font-semibold text-neutral-950 dark:text-white font-mono-num">
                      {activeContrat.heureRdv || 'À confirmer'}
                    </div>
                  </div>
                </div>

                <div className="flex items-start gap-3">
                  <CalendarDays className="w-4 h-4 text-[#ca8a04] dark:text-[#facc15] mt-0.5 shrink-0" />
                  <div>
                    <div className="text-xs text-neutral-500 dark:text-neutral-400">
                      Plage horaire signée
                    </div>
                    <div className="mt-0.5 text-sm font-semibold text-neutral-950 dark:text-white font-mono-num">
                      {activeContrat.plageHoraire || 'À confirmer'}
                    </div>
                  </div>
                </div>

                {isAdmin && (
                  <div className="flex items-start gap-3">
                    <Euro className="w-4 h-4 text-[#ca8a04] dark:text-[#facc15] mt-0.5 shrink-0" />
                    <div>
                      <div className="text-xs text-neutral-500 dark:text-neutral-400">Tarif</div>
                      <div className="mt-0.5 text-sm font-bold text-neutral-950 dark:text-white font-mono-num">
                        {formatTarif(getEffectiveTarif(activeContrat.tarif, activeContrat.statut))}
                      </div>
                    </div>
                  </div>
                )}

                <div className="flex items-start gap-3">
                  <Shirt className="w-4 h-4 text-[#ca8a04] dark:text-[#facc15] mt-0.5 shrink-0" />
                  <div>
                    <div className="text-xs text-neutral-500 dark:text-neutral-400">Tenue</div>
                    <div className="mt-0.5 text-sm font-semibold text-neutral-950 dark:text-white">
                      {activeContrat.tenue || 'Jaune & Noir'}
                    </div>
                  </div>
                </div>

                <div className="flex items-start gap-3 sm:col-span-2">
                  <MapPin className="w-4 h-4 text-[#ca8a04] dark:text-[#facc15] mt-0.5 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div className="text-xs text-neutral-500 dark:text-neutral-400">Lieu</div>
                    <div className="mt-0.5 flex flex-wrap items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-neutral-950 dark:text-white">
                        {activeContrat.lieu || 'À confirmer'}
                      </span>
                      {activeContrat.lieu && (
                        <a
                          href={getMapsUrl(activeContrat.lieu, activeContrat.gpsUrl)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 text-xs font-bold text-[#ca8a04] dark:text-[#facc15] hover:underline whitespace-nowrap"
                        >
                          <Navigation className="w-3.5 h-3.5" />
                          <span>Ouvrir dans le GPS</span>
                        </a>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {activeContrat.notes && (
                <p className="text-sm text-neutral-700 dark:text-neutral-300 leading-relaxed">
                  {activeContrat.notes}
                </p>
              )}

              {/* Contract PDF / Google Drive Document Access */}
              {activeContrat.lienDrive && (() => {
                const rawDoc = activeContrat.lienDrive.trim();
                const docUrl = normalizeDriveShareUrl(rawDoc).url || rawDoc;
                if (!isSafeHttpUrl(docUrl)) return null;
                const docFallback = getExternalPdfFallbackUrl(docUrl);
                const docMeta: PdfCacheMeta = {
                  pieceId: `contrat-${activeContrat.id}`,
                  pupitre: 'Contrat',
                };
                const isDocCached = isPdfCachedInSet(cachedUrls, docUrl, docMeta);
                return (
                  <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#1b1b1f] p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-9 h-9 rounded-lg bg-[#0a0a0b] text-[#facc15] dark:bg-[#facc15] dark:text-[#0a0a0b] flex items-center justify-center shrink-0">
                        <FileText className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-neutral-950 dark:text-white truncate">
                          Document du contrat (PDF / Drive)
                        </div>
                        <div className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate">
                          {isDocCached ? 'Disponible hors ligne sur cet appareil' : 'Consulter ou télécharger le document'}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                      <button
                        type="button"
                        onClick={() =>
                          setActiveDoc({
                            contratId: activeContrat.id,
                            numero: activeContrat.numero,
                            title: activeContrat.titre || `Contrat #${activeContrat.numero}`,
                            url: docUrl,
                          })
                        }
                        className="flex-1 sm:flex-none min-h-[40px] px-3.5 rounded-xl bg-[#0a0a0b] text-[#facc15] dark:bg-[#facc15] dark:text-[#0a0a0b] text-xs font-bold inline-flex items-center justify-center gap-1.5 hover:opacity-90 transition whitespace-nowrap"
                      >
                        <FileText className="w-3.5 h-3.5 shrink-0" />
                        <span>Consulter le PDF</span>
                      </button>
                      {onDownloadPdf && (
                        <button
                          type="button"
                          disabled={downloadingDocId === activeContrat.id}
                          onClick={async () => {
                            setDownloadingDocId(activeContrat.id);
                            try {
                              await onDownloadPdf(
                                docUrl,
                                `Contrat_${activeContrat.numero}_${activeContrat.titre}`,
                                docMeta
                              );
                            } finally {
                              setDownloadingDocId(null);
                            }
                          }}
                          title="Télécharger / enregistrer hors ligne"
                          aria-label="Télécharger le document du contrat"
                          className={`min-h-[40px] px-3 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-1 transition disabled:opacity-60 ${
                            isDocCached
                              ? 'border-emerald-400/70 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200'
                              : 'border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#121215] text-neutral-800 dark:text-neutral-200 hover:border-[#eab308]'
                          }`}
                        >
                          {downloadingDocId === activeContrat.id ? (
                            <span className="w-3.5 h-3.5 rounded-full border-2 border-current border-t-transparent animate-spin shrink-0" />
                          ) : isDocCached ? (
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          ) : (
                            <Download className="w-3.5 h-3.5 shrink-0" />
                          )}
                          <span className="hidden sm:inline">{isDocCached ? 'Hors ligne' : 'Télécharger'}</span>
                        </button>
                      )}
                      <a
                        href={docFallback}
                        target="_blank"
                        rel="noopener noreferrer"
                        title="Ouvrir dans Google Drive"
                        aria-label="Ouvrir le contrat dans Google Drive"
                        className="min-h-[40px] min-w-[40px] rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#121215] text-neutral-700 dark:text-neutral-200 hover:border-[#eab308] hover:text-[#ca8a04] dark:hover:text-[#facc15] inline-flex items-center justify-center transition"
                      >
                        <ExternalLink className="w-4 h-4" />
                      </a>
                    </div>
                  </div>
                );
              })()}

              {/* Voting Controls */}
              <div>
                <div className="flex items-center justify-between gap-2 mb-3">
                  <h3 className="text-sm font-bold text-neutral-950 dark:text-white">
                    Ma disponibilité
                  </h3>
                  <span className="text-xs text-neutral-500 dark:text-neutral-400 truncate">
                    {activeMember ? activeMember.Nom : 'Aucun musicien sélectionné'}
                  </span>
                </div>

                {activeMember ? (
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        { id: 'present', label: 'Présent', icon: Check },
                        { id: 'incertain', label: 'Incertain', icon: HelpCircle },
                        { id: 'absent', label: 'Absent', icon: X },
                      ] as const
                    ).map(({ id, label, icon: Icon }) => {
                      const active = myVote === id;
                      let classes =
                        'border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#1b1b1f] text-neutral-700 dark:text-neutral-300 hover:border-neutral-400 dark:hover:border-neutral-600';
                      if (active && id === 'present') {
                        classes = 'bg-[#facc15] border-[#facc15] text-[#0a0a0b] font-bold';
                      } else if (active && id === 'incertain') {
                        classes = 'bg-amber-600 border-amber-600 text-white font-bold';
                      } else if (active && id === 'absent') {
                        classes =
                          'bg-neutral-900 dark:bg-red-600 border-neutral-900 dark:border-red-600 text-white font-bold';
                      }
                      return (
                        <button
                          key={id}
                          type="button"
                          aria-pressed={active}
                          onClick={() =>
                            onVote(activeContrat.id, activeMember.ID, active ? '' : id)
                          }
                          title={active ? 'Cliquer à nouveau pour retirer votre vote' : undefined}
                          className={`min-h-[56px] sm:min-h-[48px] px-1.5 sm:px-3 py-1.5 rounded-xl border inline-flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 text-xs sm:text-sm font-semibold whitespace-nowrap active:scale-[0.98] transition ${classes}`}
                        >
                          <Icon className="w-4 h-4 shrink-0" />
                          <span>{label}</span>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-sm text-neutral-600 dark:text-neutral-400">
                    Choisissez votre nom dans l’onglet <strong>Profil</strong> pour voter.
                  </p>
                )}

                <div className="mt-3 flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      const targetId = activeContrat.id;
                      setSelectedId(null);
                      onSelectForSetlist(targetId);
                    }}
                    className="min-h-[44px] inline-flex items-center gap-1.5 text-sm font-bold text-[#ca8a04] dark:text-[#facc15] hover:underline"
                  >
                    <span>Préparer la setlist de ce contrat →</span>
                  </button>
                </div>
              </div>
            </div>

          {/* Quorum Gauge Panel */}
          <div className="rounded-2xl bg-white dark:bg-[#121215] border border-neutral-200 dark:border-neutral-800 p-5 sm:p-6">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <h3 className="font-display text-2xl font-bold tracking-tight text-neutral-950 dark:text-white">
                  Quorum par pupitre
                </h3>
                <p className="mt-0.5 text-xs text-neutral-600 dark:text-neutral-400">
                  {activeContrat
                    ? `${quorumStatusLabel} · ${quorum.totalIncertain} incertain${quorum.totalIncertain > 1 ? 's' : ''} · ${quorum.totalAbsent} absent${quorum.totalAbsent > 1 ? 's' : ''}`
                    : 'Effectif complet du brass band : 10 musiciens'}
                </p>
              </div>
              <div className="font-mono-num text-3xl font-bold text-neutral-950 dark:text-white leading-none">
                {quorum.totalPresent}
                <span className="text-lg font-medium text-neutral-400">
                  /{TOTAL_QUORUM_TARGET}
                </span>
              </div>
            </div>

            {/* Overall Progress Bar */}
            <div className="mt-4 h-2.5 w-full rounded-full bg-neutral-200 dark:bg-neutral-800 overflow-hidden flex">
              <div
                className="h-full bg-[#eab308] dark:bg-[#facc15] transition-all duration-300"
                style={{ width: `${(quorum.totalPresent / TOTAL_QUORUM_TARGET) * 100}%` }}
              />
              <div
                className="h-full bg-neutral-400/70 dark:bg-neutral-500/70 transition-all duration-300"
                style={{ width: `${(quorum.totalIncertain / TOTAL_QUORUM_TARGET) * 100}%` }}
              />
            </div>

            {/* Per-Pupitre Segmented Bars */}
            <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-4">
              {quorum.byGroup.map((group) => (
                <div key={group.key}>
                  <div className="flex items-center justify-between gap-2 text-sm">
                    <span className="inline-flex items-center gap-2 font-semibold text-neutral-900 dark:text-neutral-100">
                      <InstrumentIcon
                        groupKey={group.key}
                        className="w-4 h-4 shrink-0 text-[#ca8a04] dark:text-[#facc15]"
                      />
                      <span>{group.label}</span>
                    </span>
                    <span className="font-mono-num text-xs font-bold text-neutral-700 dark:text-neutral-300">
                      {group.present}/{group.target}
                      {group.incertain > 0 && (
                        <span className="ml-1.5 text-neutral-500 font-medium">
                          (+{group.incertain}?)
                        </span>
                      )}
                    </span>
                  </div>
                  <div className="mt-1.5 flex gap-1.5">
                    {Array.from({ length: group.target }).map((_, slotIdx) => {
                      let slotColor = 'bg-neutral-200 dark:bg-neutral-800';
                      if (slotIdx < group.present) {
                        slotColor = 'bg-[#eab308] dark:bg-[#facc15]';
                      } else if (slotIdx < group.present + group.incertain) {
                        slotColor = 'bg-neutral-400 dark:bg-neutral-500';
                      }
                      return (
                        <div
                          key={slotIdx}
                          className={`h-3 flex-1 rounded-sm transition-colors ${slotColor}`}
                        />
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>

            {/* Collapsible Roster Votes (No Personal Contact Data) */}
            {activeContrat && membres.length > 0 && (
              <div className="mt-5 pt-4 border-t border-neutral-200 dark:border-neutral-800">
                <button
                  type="button"
                  onClick={() => setShowRoster((v) => !v)}
                  className="w-full min-h-[44px] flex items-center justify-between text-sm font-semibold text-neutral-900 dark:text-neutral-100 hover:text-[#ca8a04] dark:hover:text-[#facc15] transition"
                >
                  <span>Détail des réponses ({membres.length} musiciens)</span>
                  <span className="text-xs font-bold">
                    {showRoster ? 'Masquer' : 'Afficher'}
                  </span>
                </button>
                {showRoster && (
                  <ul className="mt-2 divide-y divide-neutral-200 dark:divide-neutral-800">
                    {membres.map((m) => {
                      const v = activeContrat.votes[m.ID];
                      return (
                        <li
                          key={m.ID}
                          className="py-2.5 flex items-center justify-between gap-3 text-sm"
                        >
                          <div className="min-w-0">
                            <div className="font-medium text-neutral-900 dark:text-neutral-100 truncate">
                              {m.Nom}
                            </div>
                            <div className="text-xs text-neutral-500 dark:text-neutral-400">
                              {m.Pupitre_Principal}
                            </div>
                          </div>
                          <span
                            className={`text-xs font-bold shrink-0 ${
                              v === 'present'
                                ? 'text-[#ca8a04] dark:text-[#facc15]'
                                : v === 'absent'
                                ? 'text-red-600 dark:text-red-400'
                                : v === 'incertain'
                                ? 'text-neutral-600 dark:text-neutral-300'
                                : 'text-neutral-400 dark:text-neutral-500'
                            }`}
                          >
                            {v ? VOTE_LABELS[v] : 'En attente'}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            )}
          </div>
            </div>
          </div>
        </div>
      )}

      {/* Create / Edit Contract Modal */}
      {modalMode !== null && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 pt-[max(env(safe-area-inset-top),16px)] pb-[max(env(safe-area-inset-bottom),16px)]"
          onClick={closeModal}
        >
          <form
            onSubmit={handleSubmitForm}
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-lg max-h-[92dvh] flex flex-col overflow-hidden rounded-2xl bg-white dark:bg-[#121215] border border-neutral-200 dark:border-neutral-800 shadow-2xl"
          >
            {/* Fixed Modal Header */}
            <div className="shrink-0 flex items-start justify-between gap-4 px-5 pt-4 pb-3 border-b border-neutral-100 dark:border-neutral-800">
              <div className="min-w-0">
                <h2 className="font-display text-2xl font-bold tracking-tight text-neutral-950 dark:text-white leading-tight">
                  {modalMode === 'edit' ? 'Modifier le contrat' : 'Nouveau contrat'}
                </h2>
                <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
                  {modalMode === 'edit'
                    ? 'Sauvegardé en local et transmis via action « updateContrat »'
                    : 'Enregistré en local et transmis à votre API si disponible'}
                </p>
              </div>
              <button
                type="button"
                onClick={closeModal}
                aria-label="Fermer"
                className="min-h-[40px] min-w-[40px] -mt-1 -mr-2 flex items-center justify-center rounded-xl text-neutral-500 hover:text-neutral-900 hover:bg-neutral-100 dark:hover:text-white dark:hover:bg-neutral-800 shrink-0 transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Scrollable Form Fields */}
            <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-3.5">
              {formError && (
                <p className="text-sm font-medium text-red-600 dark:text-red-400">{formError}</p>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block min-w-0">
                  <span className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                    N° contrat *
                  </span>
                  <input
                    type="text"
                    value={numero}
                    onChange={(e) => setNumero(e.target.value)}
                    placeholder="LZB-C2027-XXX"
                    required
                    className="mt-1 block w-full min-w-0 min-h-[44px] h-[44px] px-3 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-[#1b1b1f] text-sm text-neutral-950 dark:text-white font-mono-num focus:outline-none focus:border-[#eab308]"
                  />
                </label>
                <label className="block min-w-0">
                  <span className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                    Statut
                  </span>
                  <select
                    value={statut}
                    onChange={(e) => setStatut(e.target.value as ContratStatut)}
                    className="mt-1 block w-full min-w-0 min-h-[44px] h-[44px] px-3 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-[#1b1b1f] text-sm font-semibold text-neutral-950 dark:text-white focus:outline-none focus:border-[#eab308]"
                  >
                    {CONTRAT_STATUTS.map((s) => (
                      <option key={s.value} value={s.value}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <label className="block min-w-0">
                <span className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                  Titre / Événement
                </span>
                <input
                  type="text"
                  value={titre}
                  onChange={(e) => setTitre(e.target.value)}
                  placeholder="Fête de la Musique — Scène Place Royale"
                  className="mt-1 block w-full min-w-0 min-h-[44px] h-[44px] px-3 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-[#1b1b1f] text-sm text-neutral-950 dark:text-white focus:outline-none focus:border-[#eab308]"
                />
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block min-w-0">
                  <span className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                    Date
                  </span>
                  <input
                    type="date"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="mt-1 block w-full min-w-0 min-h-[44px] h-[44px] px-3 py-2 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-[#1b1b1f] text-sm leading-normal text-neutral-950 dark:text-white appearance-none focus:outline-none focus:border-[#eab308]"
                  />
                </label>
                <label className="block min-w-0">
                  <span className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                    Tarif (€)
                  </span>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={tarif}
                    onChange={(e) => setTarif(e.target.value)}
                    placeholder="800"
                    className="mt-1 block w-full min-w-0 min-h-[44px] h-[44px] px-3 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-[#1b1b1f] text-sm font-mono-num text-neutral-950 dark:text-white focus:outline-none focus:border-[#eab308]"
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block min-w-0">
                  <span className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                    Heure de RDV
                  </span>
                  <input
                    type="text"
                    value={heureRdv}
                    onChange={(e) => setHeureRdv(e.target.value)}
                    placeholder="18h00"
                    className="mt-1 block w-full min-w-0 min-h-[44px] h-[44px] px-3 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-[#1b1b1f] text-sm text-neutral-950 dark:text-white font-mono-num focus:outline-none focus:border-[#eab308]"
                  />
                </label>
                <label className="block min-w-0">
                  <span className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                    Plage horaire signée
                  </span>
                  <input
                    type="text"
                    value={plageHoraire}
                    onChange={(e) => setPlageHoraire(e.target.value)}
                    placeholder="19h00 – 22h30"
                    className="mt-1 block w-full min-w-0 min-h-[44px] h-[44px] px-3 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-[#1b1b1f] text-sm text-neutral-950 dark:text-white font-mono-num focus:outline-none focus:border-[#eab308]"
                  />
                </label>
              </div>

              <label className="block min-w-0">
                <span className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                  Lieu (utilisé pour le lien GPS) *
                </span>
                <input
                  type="text"
                  value={lieu}
                  onChange={(e) => setLieu(e.target.value)}
                  placeholder="Place du Capitole, Toulouse"
                  required
                  className="mt-1 block w-full min-w-0 min-h-[44px] h-[44px] px-3 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-[#1b1b1f] text-sm text-neutral-950 dark:text-white focus:outline-none focus:border-[#eab308]"
                />
              </label>

              <label className="block min-w-0">
                <span className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                  Tenue
                </span>
                <input
                  type="text"
                  value={tenue}
                  onChange={(e) => setTenue(e.target.value)}
                  placeholder="Jaune & Noir"
                  className="mt-1 block w-full min-w-0 min-h-[44px] h-[44px] px-3 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-[#1b1b1f] text-sm text-neutral-950 dark:text-white focus:outline-none focus:border-[#eab308]"
                />
              </label>

              <label className="block min-w-0">
                <span className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                  Notes logistiques
                </span>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Accès camion, balance, nombre de sets..."
                  className="mt-1 block w-full min-w-0 px-3 py-2.5 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-[#1b1b1f] text-sm text-neutral-950 dark:text-white focus:outline-none focus:border-[#eab308]"
                />
              </label>

              <div className="space-y-1.5 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="contrat-drive-url-input"
                    className="text-xs font-semibold text-neutral-700 dark:text-neutral-300"
                  >
                    Lien PDF ou Google Drive (optionnel)
                  </label>
                  <a
                    href="https://drive.google.com/drive/my-drive"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[28px] px-2.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-[#1b1b1f] text-[11px] font-semibold text-[#ca8a04] dark:text-[#facc15] hover:border-[#eab308] inline-flex items-center gap-1 transition whitespace-nowrap shrink-0"
                  >
                    <ExternalLink className="w-3 h-3 shrink-0" />
                    <span>Ouvrir Drive</span>
                  </a>
                </div>
                <input
                  id="contrat-drive-url-input"
                  type="text"
                  inputMode="url"
                  value={lienDrive}
                  onChange={(e) => {
                    setLienDrive(e.target.value);
                    if (driveFormatHint) setDriveFormatHint('');
                  }}
                  onPaste={(e) => {
                    const pasted = e.clipboardData.getData('text');
                    const formatted = normalizeDriveShareUrl(pasted);
                    if (formatted.formatted) {
                      e.preventDefault();
                      setLienDrive(formatted.url);
                      setDriveFormatHint('Lien Google Drive formaté automatiquement.');
                    }
                  }}
                  onBlur={(e) => applyDriveFormatting(e.target.value)}
                  placeholder="Lien Google Drive, ID de fichier ou URL PDF..."
                  className="block w-full min-w-0 min-h-[44px] h-[44px] px-3 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-[#1b1b1f] text-sm text-neutral-950 dark:text-white focus:outline-none focus:border-[#eab308]"
                />
                <p
                  className={`text-[11px] leading-snug ${
                    driveFormatHint
                      ? 'font-medium text-emerald-700 dark:text-emerald-400'
                      : 'text-neutral-500 dark:text-neutral-400'
                  }`}
                >
                  {driveFormatHint ||
                    'Astuce : collez un lien Drive incomplet ou un ID de fichier, il sera converti automatiquement.'}
                </p>
              </div>
            </div>

            {/* Always-accessible Sticky Footer Buttons */}
            <div className="shrink-0 flex gap-2 px-5 pt-3 pb-4 border-t border-neutral-100 dark:border-neutral-800 bg-white dark:bg-[#121215]">
              <button
                type="button"
                onClick={closeModal}
                className="flex-1 min-h-[46px] rounded-xl border border-neutral-300 dark:border-neutral-700 text-sm font-semibold text-neutral-800 dark:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition"
              >
                Annuler
              </button>
              <button
                type="submit"
                className="flex-1 min-h-[46px] rounded-xl bg-[#facc15] text-[#0a0a0b] text-sm font-bold hover:bg-[#eab308] transition"
              >
                {modalMode === 'edit' ? 'Mettre à jour' : 'Enregistrer'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Fullscreen Contract PDF / Drive Viewer */}
      {activeDoc && (
        <PdfViewerModal
          title={activeDoc.title}
          pieceId={`contrat-${activeDoc.contratId}`}
          pupitreLabel={`Contrat #${activeDoc.numero}`}
          url={activeDoc.url}
          showLyricsToggle={false}
          initialZoom={pdfZoom}
          isCached={isPdfCachedInSet(cachedUrls, activeDoc.url, {
            pieceId: `contrat-${activeDoc.contratId}`,
            pupitre: 'Contrat',
          })}
          onCacheToggle={onCacheToggle}
          onPdfCached={onPdfCached}
          onClose={() => setActiveDoc(null)}
        />
      )}
    </div>
  );
};
