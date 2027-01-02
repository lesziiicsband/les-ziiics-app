import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Download,
  ExternalLink,
  FileMusic,
  LayoutGrid,
  List,
  Pencil,
  Plus,
  ScrollText,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  ALL_PUPITRES,
  PIECE_TYPES,
  findPartitionUrlForPupitre,
  getPieceTypeConfig,
  normalizeDriveShareUrl,
  normalizePieceType,
  normalizeText,
} from '../lib/constants';
import { isPdfCachedInSet, type PdfCacheMeta } from '../lib/pdfCache';
import { AudioPlayButton } from './AudioPlayButton';
import { LyricsViewerModal } from './LyricsViewerModal';
import { PdfViewerModal } from './PdfViewerModal';
import type { PieceType, RepertoirePiece, RepertoireSort, ViewMode } from '../types';

export interface SaveMorceauInput {
  existingPieceId?: string;
  Numero: number;
  Titre_Morceau: string;
  Style: string;
  Annee: string;
  paroles: string;
  typeMorceau: PieceType;
  pupitre: string;
  lienPdf: string;
  lienAudio?: string;
}

interface PartitionsViewProps {
  repertoire: RepertoirePiece[];
  pupitrePrincipal: string;
  pupitreSecondaire: string;
  pdfZoom: number;
  sortMode: RepertoireSort;
  defaultViewMode?: ViewMode;
  cachedUrls: Set<string>;
  onCacheToggle: (url: string, currentlyCached: boolean, meta?: PdfCacheMeta) => Promise<void>;
  onDownloadPdf?: (url: string, filename: string, meta?: PdfCacheMeta) => Promise<void>;
  onPdfCached?: () => Promise<void> | void;
  onSaveMorceau: (input: SaveMorceauInput) => void;
  onDeleteLocalPiece: (pieceId: string) => void;
  isAdmin: boolean;
}

type FilterMode = 'principal' | 'secondaire' | 'tous';
type TypeFilterMode = 'tous' | PieceType;

export const PartitionsView: React.FC<PartitionsViewProps> = ({
  repertoire,
  pupitrePrincipal,
  pupitreSecondaire,
  pdfZoom,
  sortMode,
  defaultViewMode = 'list',
  cachedUrls,
  onCacheToggle,
  onDownloadPdf,
  onPdfCached,
  onSaveMorceau,
  onDeleteLocalPiece,
  isAdmin,
}) => {
  const [filterMode, setFilterMode] = useState<FilterMode>('principal');
  const [typeFilter, setTypeFilter] = useState<TypeFilterMode>('tous');
  const [viewMode, setViewMode] = useState<ViewMode>(defaultViewMode);
  const [search, setSearch] = useState('');
  const [modalMode, setModalMode] = useState<'create' | 'edit' | null>(null);
  const [editingPiece, setEditingPiece] = useState<RepertoirePiece | null>(null);
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);
  const [activeLyrics, setActiveLyrics] = useState<{
    pieceId: string;
    title: string;
    numero: number;
    paroles: string;
  } | null>(null);
  const [activePdf, setActivePdf] = useState<{
    title: string;
    numero: number;
    pieceId: string;
    pupitreLabel: string;
    url: string;
  } | null>(null);

  useEffect(() => {
    setViewMode(defaultViewMode);
  }, [defaultViewMode]);

  useEffect(() => {
    if (!isAdmin) {
      setModalMode(null);
      setEditingPiece(null);
      setDriveFormatHint('');
      setAudioFormatHint('');
      setFormError('');
    }
  }, [isAdmin]);

  const changeViewMode = (mode: ViewMode) => {
    setViewMode(mode);
  };

  // Add / Edit piece form state
  const [newNum, setNewNum] = useState('');
  const [newTitle, setNewTitle] = useState('');
  const [newStyle, setNewStyle] = useState('');
  const [newAnnee, setNewAnnee] = useState(() => String(new Date().getFullYear()));
  const [newType, setNewType] = useState<PieceType>('standard');
  const [newPupitre, setNewPupitre] = useState(pupitrePrincipal || ALL_PUPITRES[0]);
  const [newPdfUrl, setNewPdfUrl] = useState('');
  const [newAudioUrl, setNewAudioUrl] = useState('');
  const [newParoles, setNewParoles] = useState('');
  const [driveFormatHint, setDriveFormatHint] = useState('');
  const [audioFormatHint, setAudioFormatHint] = useState('');
  const [formError, setFormError] = useState('');

  const targetPupitre =
    filterMode === 'secondaire' && pupitreSecondaire
      ? pupitreSecondaire
      : pupitrePrincipal;

  const typeCounts = useMemo(() => {
    const counts: Record<TypeFilterMode, number> = {
      tous: repertoire.length,
      standard: 0,
      a_limiter: 0,
      nouveau: 0,
      messe: 0,
    };
    for (const p of repertoire) {
      const t = normalizePieceType(p.typeMorceau);
      counts[t] += 1;
    }
    return counts;
  }, [repertoire]);

  const sortedPieces = useMemo(() => {
    const q = normalizeText(search);
    const list = repertoire.filter((p) => {
      if (typeFilter !== 'tous' && normalizePieceType(p.typeMorceau) !== typeFilter) {
        return false;
      }
      if (!q) return true;
      return (
        String(p.numero).includes(q) ||
        normalizeText(p.titre).includes(q) ||
        normalizeText(p.style || '').includes(q)
      );
    });

    return [...list].sort((a, b) =>
      sortMode === 'titre'
        ? a.titre.localeCompare(b.titre, 'fr')
        : a.numero - b.numero
    );
  }, [repertoire, search, sortMode, typeFilter]);

  const openCreateModal = () => {
    if (!isAdmin) return;
    setModalMode('create');
    setEditingPiece(null);
    setNewNum('');
    setNewTitle('');
    setNewStyle('');
    setNewAnnee(String(new Date().getFullYear()));
    setNewType('standard');
    const defaultPup = pupitrePrincipal || ALL_PUPITRES[0];
    setNewPupitre(defaultPup);
    setNewPdfUrl('');
    setNewAudioUrl('');
    setNewParoles('');
    setDriveFormatHint('');
    setAudioFormatHint('');
    setFormError('');
  };

  const openEditModal = (piece: RepertoirePiece) => {
    if (!isAdmin) return;
    setModalMode('edit');
    setEditingPiece(piece);
    setNewNum(String(piece.numero));
    setNewTitle(piece.titre);
    setNewStyle(piece.style || '');
    setNewAnnee((piece.annee || '').trim() || String(new Date().getFullYear()));
    setNewType(normalizePieceType(piece.typeMorceau));
    const preferredPupitre =
      piece.partitions[pupitrePrincipal] !== undefined
        ? pupitrePrincipal
        : Object.keys(piece.partitions)[0] || pupitrePrincipal || ALL_PUPITRES[0];
    setNewPupitre(preferredPupitre);
    setNewPdfUrl(piece.partitions[preferredPupitre] || '');
    setNewAudioUrl(piece.audioUrl || '');
    setNewParoles(piece.paroles || '');
    setDriveFormatHint('');
    setAudioFormatHint('');
    setFormError('');
  };

  const closeModal = () => {
    setModalMode(null);
    setEditingPiece(null);
    setDriveFormatHint('');
    setAudioFormatHint('');
    setFormError('');
  };

  const handlePupitreChangeInModal = (pupitreValue: string) => {
    setNewPupitre(pupitreValue);
    setDriveFormatHint('');
    if (modalMode === 'edit' && editingPiece) {
      setNewPdfUrl(editingPiece.partitions[pupitreValue] || '');
    }
  };

  const applyDriveFormatting = (rawValue: string) => {
    const res = normalizeDriveShareUrl(rawValue);
    setNewPdfUrl(res.url);
    if (res.formatted) {
      setDriveFormatHint('Lien Google Drive formaté automatiquement.');
    } else if (!res.url) {
      setDriveFormatHint('');
    }
  };

  const applyAudioDriveFormatting = (rawValue: string) => {
    const res = normalizeDriveShareUrl(rawValue);
    setNewAudioUrl(res.url);
    if (res.formatted) {
      setAudioFormatHint('Lien audio Google Drive formaté automatiquement.');
    } else if (!res.url) {
      setAudioFormatHint('');
    }
  };

  // Optional Google Picker integration — only activates if Picker env vars & SDK are present
  const pickerApiKey = String(import.meta.env.VITE_GOOGLE_PICKER_API_KEY ?? '').trim();
  const pickerClientId = String(import.meta.env.VITE_GOOGLE_PICKER_CLIENT_ID ?? '').trim();
  const hasGooglePickerConfig = Boolean(pickerApiKey && pickerClientId);

  const handleOpenGooglePicker = () => {
    const win = window as unknown as {
      google?: {
        picker?: {
          DocsView: new (viewId?: unknown) => {
            setMimeTypes: (mimes: string) => unknown;
          };
          ViewId?: { DOCS?: unknown };
          Action?: { PICKED?: string };
          PickerBuilder: new () => {
            addView: (view: unknown) => unknown;
            setOAuthToken: (token: string) => unknown;
            setDeveloperKey: (key: string) => unknown;
            setCallback: (cb: (data: { action?: string; docs?: Array<{ id?: string; url?: string }> }) => void) => unknown;
            build: () => { setVisible: (visible: boolean) => void };
          };
        };
        accounts?: {
          oauth2?: {
            initTokenClient: (cfg: {
              client_id: string;
              scope: string;
              callback: (resp: { access_token?: string }) => void;
            }) => { requestAccessToken: () => void };
          };
        };
      };
    };

    const pickerApi = win.google?.picker;
    const oauth2 = win.google?.accounts?.oauth2;
    if (!hasGooglePickerConfig || !pickerApi || !oauth2) {
      window.open('https://drive.google.com/drive/my-drive', '_blank', 'noopener,noreferrer');
      return;
    }

    const tokenClient = oauth2.initTokenClient({
      client_id: pickerClientId,
      scope: 'https://www.googleapis.com/auth/drive.readonly',
      callback: (tokenResp) => {
        if (!tokenResp?.access_token) return;
        const view = new pickerApi.DocsView(pickerApi.ViewId?.DOCS);
        view.setMimeTypes('application/pdf');
        const builder = new pickerApi.PickerBuilder();
        builder.addView(view);
        builder.setOAuthToken(tokenResp.access_token);
        builder.setDeveloperKey(pickerApiKey);
        builder.setCallback((data) => {
          if (data.action === pickerApi.Action?.PICKED && data.docs?.[0]) {
            const doc = data.docs[0];
            applyDriveFormatting(doc.url || doc.id || '');
          }
        });
        builder.build().setVisible(true);
      },
    });
    tokenClient.requestAccessToken();
  };

  const handleSubmitMorceau = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    const parsedNum = parseInt(newNum.trim(), 10);
    if (!Number.isFinite(parsedNum) || parsedNum <= 0 || !newTitle.trim()) {
      setFormError('Indiquez un numéro valide et un titre.');
      return;
    }
    setFormError('');

    const normalizedPdf = normalizeDriveShareUrl(newPdfUrl).url;
    const normalizedAudio = normalizeDriveShareUrl(newAudioUrl).url;
    onSaveMorceau({
      existingPieceId: modalMode === 'edit' ? editingPiece?.id : undefined,
      Numero: parsedNum,
      Titre_Morceau: newTitle.trim(),
      Style: newStyle.trim(),
      Annee: newAnnee.trim(),
      paroles: newParoles.replace(/\r\n?/g, '\n'),
      typeMorceau: newType,
      pupitre: newPupitre,
      lienPdf: normalizedPdf,
      lienAudio: normalizedAudio,
    });
    closeModal();
  };

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-3">
          <h1 className="font-display text-3xl sm:text-4xl font-extrabold tracking-tight text-neutral-950 dark:text-white leading-none truncate">
            Partitions
          </h1>
          {isAdmin && (
            <button
              type="button"
              onClick={openCreateModal}
              aria-label="Ajouter une partition"
              className="inline-flex items-center gap-1 min-h-[32px] px-3 rounded-full border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#121215] text-xs font-semibold text-neutral-800 dark:text-neutral-200 hover:border-[#eab308] hover:text-neutral-950 dark:hover:text-[#facc15] active:scale-[0.98] transition whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5 stroke-[2.25]" />
              <span>Partition</span>
            </button>
          )}
        </div>
        <div className="flex items-center justify-between gap-3">
          <p className="text-xs sm:text-sm text-neutral-600 dark:text-neutral-400 truncate">
            Pupitre actif : <strong className="text-neutral-900 dark:text-white">{pupitrePrincipal}</strong>
            {repertoire.length > 0 && (
              <>
                <span aria-hidden="true"> · </span>
                <span className="font-mono-num">{sortedPieces.length} morceaux</span>
              </>
            )}
          </p>
          <div
            role="group"
            aria-label="Mode d’affichage des partitions"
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
              title="Vue compacte 2×2"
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

      {/* Filter Segmented Control + Search */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="inline-flex p-1 rounded-xl bg-neutral-200/80 dark:bg-[#1b1b1f] gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setFilterMode('principal')}
            className={`min-h-[40px] px-3 rounded-lg text-xs font-bold transition whitespace-nowrap ${
              filterMode === 'principal'
                ? 'bg-[#0a0a0b] text-[#facc15] dark:bg-[#facc15] dark:text-[#0a0a0b]'
                : 'text-neutral-700 dark:text-neutral-300 hover:text-neutral-950 dark:hover:text-white'
            }`}
          >
            {pupitrePrincipal}
          </button>
          {pupitreSecondaire && pupitreSecondaire !== pupitrePrincipal && (
            <button
              type="button"
              onClick={() => setFilterMode('secondaire')}
              className={`min-h-[40px] px-3 rounded-lg text-xs font-bold transition whitespace-nowrap ${
                filterMode === 'secondaire'
                  ? 'bg-[#0a0a0b] text-[#facc15] dark:bg-[#facc15] dark:text-[#0a0a0b]'
                  : 'text-neutral-700 dark:text-neutral-300 hover:text-neutral-950 dark:hover:text-white'
              }`}
            >
              {pupitreSecondaire}
            </button>
          )}
          <button
            type="button"
            onClick={() => setFilterMode('tous')}
            className={`min-h-[40px] px-3 rounded-lg text-xs font-bold transition whitespace-nowrap ${
              filterMode === 'tous'
                ? 'bg-[#0a0a0b] text-[#facc15] dark:bg-[#facc15] dark:text-[#0a0a0b]'
                : 'text-neutral-700 dark:text-neutral-300 hover:text-neutral-950 dark:hover:text-white'
            }`}
          >
            Tous
          </button>
        </div>

        <label className="relative flex-1 min-w-0">
          <Search className="w-4 h-4 text-neutral-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Rechercher par numéro ou titre..."
            className="w-full min-h-[48px] pl-10 pr-4 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#121215] text-sm text-neutral-950 dark:text-white placeholder:text-neutral-400 focus:outline-none focus:border-[#eab308]"
          />
        </label>
      </div>

      {/* Compact Quick Filter Bar by Piece Type */}
      <div
        role="group"
        aria-label="Filtrer par type de morceau"
        className="flex items-center gap-2 overflow-x-auto pb-1 -mx-1 px-1"
      >
        <button
          type="button"
          onClick={() => setTypeFilter('tous')}
          className={`min-h-[34px] px-3 rounded-full text-xs font-semibold border transition whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 ${
            typeFilter === 'tous'
              ? 'bg-[#0a0a0b] text-[#facc15] border-[#0a0a0b] dark:bg-[#facc15] dark:text-[#0a0a0b] dark:border-[#facc15]'
              : 'bg-white dark:bg-[#121215] text-neutral-700 dark:text-neutral-300 border-neutral-200 dark:border-neutral-800 hover:border-neutral-400 dark:hover:border-neutral-600'
          }`}
        >
          <span>Tous</span>
          <span className="font-mono-num text-[11px] opacity-75">({typeCounts.tous})</span>
        </button>

        {PIECE_TYPES.map((t) => {
          const isActive = typeFilter === t.value;
          return (
            <button
              key={t.value}
              type="button"
              onClick={() => setTypeFilter(t.value)}
              className={`min-h-[34px] px-3 rounded-full text-xs font-semibold border transition whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 ${
                isActive
                  ? 'bg-[#0a0a0b] text-[#facc15] border-[#0a0a0b] dark:bg-[#facc15] dark:text-[#0a0a0b] dark:border-[#facc15]'
                  : 'bg-white dark:bg-[#121215] text-neutral-700 dark:text-neutral-300 border-neutral-200 dark:border-neutral-800 hover:border-neutral-400 dark:hover:border-neutral-600'
              }`}
            >
              <span
                aria-hidden="true"
                className={`w-2.5 h-2.5 rounded-full shrink-0 ${t.dotClass}`}
              />
              <span>{t.shortLabel}</span>
              {typeCounts[t.value] > 0 && (
                <span className="font-mono-num text-[11px] opacity-75">
                  ({typeCounts[t.value]})
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Repertoire / Partitions List */}
      {sortedPieces.length === 0 ? (
        <div className="rounded-2xl bg-white dark:bg-[#121215] border border-neutral-200 dark:border-neutral-800 p-6 sm:p-8">
          <div className="flex items-center gap-3 text-neutral-900 dark:text-white">
            <FileMusic className="w-5 h-5 text-[#ca8a04] dark:text-[#facc15] shrink-0" />
            <h2 className="font-display text-xl font-bold tracking-tight">
              {repertoire.length === 0
                ? 'Aucune partition dans le répertoire'
                : 'Aucun résultat pour ce filtre'}
            </h2>
          </div>
          <p className="mt-2.5 text-sm text-neutral-600 dark:text-neutral-400 max-w-xl">
            {repertoire.length === 0
              ? 'La feuille repertoire de votre Google Sheet est actuellement vide. Ajoutez vos morceaux et leurs liens PDF (ou Google Drive) dans le Sheet, ou ajoutez une fiche pour tester le lecteur intégré et le mode hors-ligne.'
              : 'Essayez un autre type de morceau, mot-clé ou numéro.'}
          </p>
          {isAdmin && repertoire.length === 0 && (
            <button
              type="button"
              onClick={openCreateModal}
              className="mt-5 min-h-[48px] px-5 inline-flex items-center gap-2 rounded-xl bg-[#facc15] text-[#0a0a0b] text-sm font-bold hover:bg-[#eab308] transition"
            >
              <Plus className="w-4 h-4 stroke-[2.5]" />
              <span>Ajouter un morceau / PDF</span>
            </button>
          )}
        </div>
      ) : viewMode === 'compact' ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
          {sortedPieces.map((piece) => {
            const matched =
              filterMode === 'tous'
                ? (() => {
                    const first = Object.entries(piece.partitions).find(([, u]) => Boolean(u));
                    return first ? { url: first[1], matchedLabel: first[0] } : null;
                  })()
                : findPartitionUrlForPupitre(
                    piece.partitions,
                    targetPupitre,
                    filterMode === 'principal' ? pupitreSecondaire : undefined
                  );
            const typeConfig = getPieceTypeConfig(piece.typeMorceau);
            const hasLyrics = Boolean(piece.paroles && piece.paroles.trim());
            const isCached = Boolean(
              matched &&
                isPdfCachedInSet(cachedUrls, matched.url, {
                  pieceId: piece.id,
                  pupitre: matched.matchedLabel,
                })
            );
            const openPiecePdf = () => {
              if (!matched) return;
              setActivePdf({
                title: piece.titre,
                numero: piece.numero,
                pieceId: piece.id,
                pupitreLabel: matched.matchedLabel,
                url: matched.url,
              });
            };
            return (
              <article
                key={piece.id}
                className={`rounded-2xl border p-3 flex flex-col justify-between gap-2 min-h-[144px] transition ${typeConfig.cardClass}`}
              >
                <div className="flex items-start justify-between gap-1.5">
                  <span className="font-mono-num text-sm font-bold bg-[#0a0a0b] text-[#facc15] dark:bg-[#facc15] dark:text-[#0a0a0b] min-w-[34px] h-[34px] px-1.5 rounded-lg inline-flex items-center justify-center shrink-0">
                    {String(piece.numero).padStart(2, '0')}
                  </span>
                  <div className="flex items-center gap-0.5 shrink-0">
                    <AudioPlayButton
                      pieceId={piece.id}
                      numero={piece.numero}
                      title={piece.titre}
                      audioUrl={piece.audioUrl}
                      variant="compact"
                    />
                    {hasLyrics && (
                      <button
                        type="button"
                        onClick={() =>
                          setActiveLyrics({
                            pieceId: piece.id,
                            title: piece.titre,
                            numero: piece.numero,
                            paroles: piece.paroles || '',
                          })
                        }
                        aria-label={`Paroles de ${piece.titre}`}
                        title="Paroles"
                        className="w-8 h-8 flex items-center justify-center rounded-lg text-neutral-600 dark:text-neutral-300 hover:text-[#ca8a04] dark:hover:text-[#facc15] hover:bg-black/5 dark:hover:bg-neutral-800 transition"
                      >
                        <ScrollText className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => openEditModal(piece)}
                        aria-label={`Modifier ${piece.titre}`}
                        title="Modifier"
                        className="w-8 h-8 flex items-center justify-center rounded-lg text-neutral-600 dark:text-neutral-300 hover:text-[#ca8a04] dark:hover:text-[#facc15] hover:bg-black/5 dark:hover:bg-neutral-800 transition"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                <h3
                  onClick={matched ? openPiecePdf : undefined}
                  className={`font-display text-base font-bold leading-tight text-neutral-950 dark:text-white line-clamp-2 break-words flex-1 flex items-center ${
                    matched ? 'cursor-pointer' : ''
                  }`}
                >
                  {piece.titre}
                </h3>

                {matched ? (
                  <button
                    type="button"
                    onClick={openPiecePdf}
                    className="w-full min-h-[38px] px-2.5 rounded-xl bg-[#0a0a0b] text-[#facc15] dark:bg-[#facc15] dark:text-[#0a0a0b] text-xs font-bold inline-flex items-center justify-center gap-1.5 hover:opacity-90 active:scale-[0.98] transition truncate"
                  >
                    <FileMusic className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">
                      Ouvrir{isCached ? ' ✓' : ''}
                    </span>
                  </button>
                ) : (
                  <span
                    className={`w-full min-h-[38px] px-2 rounded-xl border border-dashed border-black/15 dark:border-neutral-700 text-[11px] font-medium inline-flex items-center justify-center truncate ${typeConfig.metaClass}`}
                  >
                    Aucun PDF
                  </span>
                )}
              </article>
            );
          })}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {sortedPieces.map((piece) => {
            const matched =
              filterMode === 'tous'
                ? (() => {
                    const first = Object.entries(piece.partitions).find(([, u]) => Boolean(u));
                    return first ? { url: first[1], matchedLabel: first[0] } : null;
                  })()
                : findPartitionUrlForPupitre(
                    piece.partitions,
                    targetPupitre,
                    filterMode === 'principal' ? pupitreSecondaire : undefined
                  );

            const isCached = Boolean(
              matched &&
                isPdfCachedInSet(cachedUrls, matched.url, {
                  pieceId: piece.id,
                  pupitre: matched.matchedLabel,
                })
            );
            const allEntries = Object.entries(piece.partitions).filter(([, u]) => Boolean(u));
            const typeConfig = getPieceTypeConfig(piece.typeMorceau);

            return (
              <article
                key={piece.id}
                className={`rounded-2xl border p-4 flex flex-col justify-between gap-3 transition ${typeConfig.cardClass}`}
              >
                <div className="flex items-start gap-3">
                  <div className="font-mono-num text-base font-bold bg-[#0a0a0b] text-[#facc15] dark:bg-[#facc15] dark:text-[#0a0a0b] min-w-[44px] h-[44px] px-2 rounded-xl flex items-center justify-center shrink-0">
                    {String(piece.numero).padStart(2, '0')}
                  </div>
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <h3 className="font-display text-lg sm:text-xl font-bold tracking-tight text-neutral-950 dark:text-white leading-tight truncate min-w-0 flex-1">
                        {piece.titre}
                      </h3>
                      {typeConfig.badgeLabel && (
                        <span
                          className={`text-[10px] font-medium px-2 py-0.5 rounded-full whitespace-nowrap shrink-0 leading-tight ${typeConfig.badgeClass}`}
                        >
                          {typeConfig.badgeLabel}
                        </span>
                      )}
                    </div>
                    <div
                      className={`text-xs leading-snug truncate min-w-0 min-h-[1rem] ${typeConfig.metaClass}`}
                    >
                      {piece.style ? piece.style : <span className="opacity-45">—</span>}
                    </div>
                    <div
                      className={`text-xs font-mono-num leading-snug truncate min-w-0 min-h-[1rem] ${typeConfig.metaClass}`}
                    >
                      {piece.annee ? piece.annee : <span className="opacity-45">—</span>}
                      {piece.source === 'local' ? ' · Local' : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-0.5 shrink-0">
                    <AudioPlayButton
                      pieceId={piece.id}
                      numero={piece.numero}
                      title={piece.titre}
                      audioUrl={piece.audioUrl}
                      variant="icon"
                    />
                    {Boolean(piece.paroles && piece.paroles.trim()) && (
                      <button
                        type="button"
                        onClick={() =>
                          setActiveLyrics({
                            pieceId: piece.id,
                            title: piece.titre,
                            numero: piece.numero,
                            paroles: piece.paroles || '',
                          })
                        }
                        aria-label={`Paroles de ${piece.titre}`}
                        title="Paroles"
                        className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-neutral-600 dark:text-neutral-300 hover:text-[#ca8a04] dark:hover:text-[#facc15] hover:bg-black/5 dark:hover:bg-neutral-800 transition"
                      >
                        <ScrollText className="w-4 h-4" />
                      </button>
                    )}
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => openEditModal(piece)}
                        aria-label={`Modifier ${piece.titre}`}
                        title="Modifier"
                        className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-neutral-600 dark:text-neutral-300 hover:text-[#ca8a04] dark:hover:text-[#facc15] hover:bg-black/5 dark:hover:bg-neutral-800 transition"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                    )}
                    {isAdmin && piece.source === 'local' && (
                      <button
                        type="button"
                        onClick={() => onDeleteLocalPiece(piece.id)}
                        aria-label="Supprimer ce morceau local"
                        className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-neutral-500 hover:text-red-600 dark:hover:text-red-400 transition"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>

                {/* All Pupitres quick selector when filterMode === 'tous' */}
                {filterMode === 'tous' && allEntries.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {allEntries.map(([label, url]) => (
                      <button
                        key={label}
                        type="button"
                        onClick={() =>
                          setActivePdf({
                            title: piece.titre,
                            numero: piece.numero,
                            pieceId: piece.id,
                            pupitreLabel: label,
                            url,
                          })
                        }
                        className="min-h-[36px] px-2.5 rounded-lg border border-black/15 dark:border-neutral-700 bg-white/75 dark:bg-[#1b1b1f] text-xs font-semibold text-neutral-800 dark:text-neutral-200 hover:border-[#eab308] transition"
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                )}

                {/* Primary Actions */}
                <div className={`flex items-center gap-2 pt-2 border-t ${typeConfig.dividerClass}`}>
                  {matched ? (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          setActivePdf({
                            title: piece.titre,
                            numero: piece.numero,
                            pieceId: piece.id,
                            pupitreLabel: matched.matchedLabel,
                            url: matched.url,
                          })
                        }
                        className="flex-1 min-h-[44px] px-3 rounded-xl bg-[#0a0a0b] text-[#facc15] dark:bg-[#facc15] dark:text-[#0a0a0b] text-xs font-bold hover:opacity-90 active:scale-[0.98] transition truncate"
                      >
                        Ouvrir · {matched.matchedLabel}
                      </button>
                      <button
                        type="button"
                        disabled={downloadingKey === `${piece.id}::${matched.matchedLabel}`}
                        onClick={async () => {
                          if (!onDownloadPdf) return;
                          const dlKey = `${piece.id}::${matched.matchedLabel}`;
                          setDownloadingKey(dlKey);
                          try {
                            await onDownloadPdf(
                              matched.url,
                              `${String(piece.numero).padStart(2, '0')}_${piece.titre}_${matched.matchedLabel}`,
                              { pieceId: piece.id, pupitre: matched.matchedLabel }
                            );
                          } finally {
                            setDownloadingKey(null);
                          }
                        }}
                        title={
                          isCached
                            ? 'Enregistré hors ligne — cliquer pour télécharger le fichier sur le téléphone'
                            : 'Enregistrer hors ligne et télécharger le PDF'
                        }
                        aria-label={
                          isCached
                            ? `Télécharger ${piece.titre} (déjà enregistré hors ligne)`
                            : `Télécharger ${piece.titre}`
                        }
                        className={`min-h-[44px] px-3.5 rounded-xl border inline-flex items-center justify-center gap-1.5 text-xs font-bold whitespace-nowrap transition shrink-0 disabled:opacity-60 ${
                          isCached
                            ? 'border-emerald-400/80 dark:border-emerald-600/80 bg-emerald-50/90 dark:bg-emerald-950/50 text-emerald-900 dark:text-emerald-200 hover:border-emerald-500'
                            : 'border-black/15 dark:border-neutral-700 bg-white/75 dark:bg-[#1b1b1f] text-neutral-900 dark:text-white hover:border-[#eab308]'
                        }`}
                      >
                        {downloadingKey === `${piece.id}::${matched.matchedLabel}` ? (
                          <span className="w-4 h-4 rounded-full border-2 border-current border-t-transparent animate-spin shrink-0" />
                        ) : isCached ? (
                          <CheckCircle2 className="w-4 h-4 shrink-0" />
                        ) : (
                          <Download className="w-4 h-4 shrink-0" />
                        )}
                        <span>{isCached ? 'Hors ligne' : 'Télécharger'}</span>
                      </button>
                    </>
                  ) : (
                    <span className={`text-xs py-2 ${typeConfig.metaClass}`}>
                      Aucun PDF renseigné pour {targetPupitre}
                    </span>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Add / Edit Piece Modal */}
      {modalMode !== null && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-xs p-0 sm:p-4"
          onClick={closeModal}
        >
          <form
            onSubmit={handleSubmitMorceau}
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md max-h-[90dvh] overflow-y-auto rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#121215] border border-neutral-200 dark:border-neutral-800 p-6 pb-8 sm:pb-6 shadow-2xl space-y-4"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="font-display text-2xl font-bold tracking-tight text-neutral-950 dark:text-white">
                  {modalMode === 'edit' ? 'Modifier le morceau' : 'Ajouter un morceau'}
                </h2>
                <p className="text-xs text-neutral-500 dark:text-neutral-400">
                  Synchronisé avec votre Google Sheet via « saveMorceau »
                </p>
              </div>
              <button
                type="button"
                onClick={closeModal}
                aria-label="Fermer"
                className="min-h-[44px] min-w-[44px] -mt-2 -mr-2 flex items-center justify-center rounded-xl text-neutral-500 hover:text-neutral-900 dark:hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {formError && (
              <p className="text-sm font-medium text-red-600 dark:text-red-400">{formError}</p>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <label className="block col-span-1">
                <span className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                  N° *
                </span>
                <input
                  type="number"
                  min={1}
                  value={newNum}
                  onChange={(e) => setNewNum(e.target.value)}
                  placeholder="1"
                  required
                  className="mt-1 w-full min-h-[44px] px-3 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-[#1b1b1f] text-sm font-mono-num text-neutral-950 dark:text-white focus:outline-none focus:border-[#eab308]"
                />
              </label>
              <label className="block col-span-1">
                <span className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                  Année
                </span>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={10}
                  value={newAnnee}
                  onChange={(e) => setNewAnnee(e.target.value)}
                  placeholder={String(new Date().getFullYear())}
                  className="mt-1 w-full min-h-[44px] px-3 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-[#1b1b1f] text-sm font-mono-num text-neutral-950 dark:text-white focus:outline-none focus:border-[#eab308]"
                />
              </label>
              <label className="block col-span-2">
                <span className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                  Style
                </span>
                <input
                  type="text"
                  value={newStyle}
                  onChange={(e) => setNewStyle(e.target.value)}
                  placeholder="Funk, New Orleans..."
                  className="mt-1 w-full min-h-[44px] px-3 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-[#1b1b1f] text-sm text-neutral-950 dark:text-white focus:outline-none focus:border-[#eab308]"
                />
              </label>
            </div>

            <label className="block">
              <span className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                Titre du morceau *
              </span>
              <input
                type="text"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="Ex. Abba Gold"
                required
                className="mt-1 w-full min-h-[44px] px-3 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-[#1b1b1f] text-sm text-neutral-950 dark:text-white focus:outline-none focus:border-[#eab308]"
              />
            </label>

            <div>
              <span className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                Type de morceau
              </span>
              <div className="mt-1.5 grid grid-cols-2 gap-2">
                {PIECE_TYPES.map((t) => {
                  const selected = newType === t.value;
                  return (
                    <button
                      key={t.value}
                      type="button"
                      onClick={() => setNewType(t.value)}
                      className={`min-h-[44px] px-3 py-2 rounded-xl border text-left text-xs font-semibold flex items-center gap-2 transition ${
                        selected
                          ? t.selectedOptionClass
                          : 'bg-neutral-50 dark:bg-[#1b1b1f] border-neutral-200 dark:border-neutral-700 text-neutral-700 dark:text-neutral-300 hover:border-neutral-400'
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className={`w-3.5 h-3.5 rounded-full shrink-0 ${t.dotClass}`}
                      />
                      <span className="leading-tight">{t.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <label className="block">
              <span className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                Pupitre du PDF
              </span>
              <select
                value={newPupitre}
                onChange={(e) => handlePupitreChangeInModal(e.target.value)}
                className="mt-1 w-full min-h-[44px] px-3 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-[#1b1b1f] text-sm text-neutral-950 dark:text-white focus:outline-none focus:border-[#eab308]"
              >
                {ALL_PUPITRES.map((pup) => {
                  const hasExisting =
                    modalMode === 'edit' && Boolean(editingPiece?.partitions[pup]);
                  return (
                    <option key={pup} value={pup}>
                      {pup}
                      {hasExisting ? ' (PDF enregistré)' : ''}
                    </option>
                  );
                })}
              </select>
            </label>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="piece-pdf-url-input"
                  className="text-xs font-semibold text-neutral-700 dark:text-neutral-300"
                >
                  Lien PDF ou Google Drive (optionnel)
                </label>
                <div className="flex items-center gap-1.5 shrink-0">
                  {hasGooglePickerConfig && (
                    <button
                      type="button"
                      onClick={handleOpenGooglePicker}
                      className="min-h-[28px] px-2.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-[#1b1b1f] text-[11px] font-semibold text-neutral-800 dark:text-neutral-200 hover:border-[#eab308] transition"
                    >
                      Sélecteur Drive
                    </button>
                  )}
                  <a
                    href="https://drive.google.com/drive/my-drive"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[28px] px-2.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-[#1b1b1f] text-[11px] font-semibold text-[#ca8a04] dark:text-[#facc15] hover:border-[#eab308] inline-flex items-center gap-1 transition whitespace-nowrap"
                  >
                    <ExternalLink className="w-3 h-3 shrink-0" />
                    <span>Ouvrir Drive</span>
                  </a>
                </div>
              </div>
              <input
                id="piece-pdf-url-input"
                type="text"
                inputMode="url"
                value={newPdfUrl}
                onChange={(e) => {
                  setNewPdfUrl(e.target.value);
                  if (driveFormatHint) setDriveFormatHint('');
                }}
                onPaste={(e) => {
                  const pasted = e.clipboardData.getData('text');
                  const formatted = normalizeDriveShareUrl(pasted);
                  if (formatted.formatted) {
                    e.preventDefault();
                    setNewPdfUrl(formatted.url);
                    setDriveFormatHint('Lien Google Drive formaté automatiquement.');
                  }
                }}
                onBlur={(e) => applyDriveFormatting(e.target.value)}
                placeholder="Lien Google Drive, ID de fichier ou URL PDF..."
                className="w-full min-h-[44px] px-3 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-[#1b1b1f] text-sm text-neutral-950 dark:text-white focus:outline-none focus:border-[#eab308]"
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

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="piece-audio-url-input"
                  className="text-xs font-semibold text-neutral-700 dark:text-neutral-300"
                >
                  Lien Google Drive Audio (optionnel)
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
                id="piece-audio-url-input"
                type="text"
                inputMode="url"
                value={newAudioUrl}
                onChange={(e) => {
                  setNewAudioUrl(e.target.value);
                  if (audioFormatHint) setAudioFormatHint('');
                }}
                onPaste={(e) => {
                  const pasted = e.clipboardData.getData('text');
                  const formatted = normalizeDriveShareUrl(pasted);
                  if (formatted.formatted) {
                    e.preventDefault();
                    setNewAudioUrl(formatted.url);
                    setAudioFormatHint('Lien audio Google Drive formaté automatiquement.');
                  }
                }}
                onBlur={(e) => applyAudioDriveFormatting(e.target.value)}
                placeholder="Lien Google Drive audio (MP3/M4A/WAV) ou ID de fichier..."
                className="w-full min-h-[44px] px-3 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-[#1b1b1f] text-sm text-neutral-950 dark:text-white focus:outline-none focus:border-[#eab308]"
              />
              <p
                className={`text-[11px] leading-snug ${
                  audioFormatHint
                    ? 'font-medium text-emerald-700 dark:text-emerald-400'
                    : 'text-neutral-500 dark:text-neutral-400'
                }`}
              >
                {audioFormatHint ||
                  'Collez le lien de partage Google Drive du fichier audio (enregistré dans Lien_Audio_Drive).'}
              </p>
            </div>

            <label className="block">
              <span className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                Paroles (optionnel)
              </span>
              <textarea
                rows={5}
                value={newParoles}
                onChange={(e) => setNewParoles(e.target.value)}
                placeholder={'Couplet 1...\n\nRefrain...'}
                className="mt-1 w-full px-3 py-2.5 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-[#1b1b1f] text-sm leading-relaxed text-neutral-950 dark:text-white focus:outline-none focus:border-[#eab308] resize-y"
              />
              <p className="mt-1 text-[11px] text-neutral-500 dark:text-neutral-400 leading-snug">
                Les sauts de ligne et strophes sont conservés pour la lecture sur scène.
              </p>
            </label>

            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={closeModal}
                className="flex-1 min-h-[48px] rounded-xl border border-neutral-300 dark:border-neutral-700 text-sm font-semibold text-neutral-800 dark:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition"
              >
                Annuler
              </button>
              <button
                type="submit"
                className="flex-1 min-h-[48px] rounded-xl bg-[#facc15] text-[#0a0a0b] text-sm font-bold hover:bg-[#eab308] transition"
              >
                {modalMode === 'edit' ? 'Mettre à jour' : 'Enregistrer'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Fullscreen PDF Reader Modal */}
      {activePdf && (() => {
        const activePiece = repertoire.find((p) => p.id === activePdf.pieceId);
        return (
          <PdfViewerModal
            title={activePdf.title}
            numero={activePdf.numero}
            pieceId={activePdf.pieceId}
            pupitreLabel={activePdf.pupitreLabel}
            url={activePdf.url}
            paroles={activePiece?.paroles || ''}
            audioUrl={activePiece?.audioUrl || ''}
            initialZoom={pdfZoom}
            isCached={isPdfCachedInSet(cachedUrls, activePdf.url, {
              pieceId: activePdf.pieceId,
              pupitre: activePdf.pupitreLabel,
            })}
            onCacheToggle={onCacheToggle}
            onPdfCached={onPdfCached}
            onEditPiece={
              isAdmin && activePiece
                ? () => {
                    setActivePdf(null);
                    openEditModal(activePiece);
                  }
                : undefined
            }
            onClose={() => setActivePdf(null)}
          />
        );
      })()}
      {/* Fullscreen Lyrics Reader Modal */}
      {activeLyrics && (() => {
        const lyricsPiece =
          repertoire.find((p) => p.id === activeLyrics.pieceId) ??
          repertoire.find((p) => p.numero === activeLyrics.numero);
        const match = lyricsPiece
          ? findPartitionUrlForPupitre(
              lyricsPiece.partitions,
              pupitrePrincipal,
              pupitreSecondaire
            )
          : null;
        return (
          <LyricsViewerModal
            pieceId={lyricsPiece?.id || activeLyrics.pieceId}
            title={activeLyrics.title}
            numero={activeLyrics.numero}
            paroles={activeLyrics.paroles}
            audioUrl={lyricsPiece?.audioUrl || ''}
            onOpenPartition={
              lyricsPiece && match
                ? () => {
                    setActiveLyrics(null);
                    setActivePdf({
                      title: lyricsPiece.titre,
                      numero: lyricsPiece.numero,
                      pieceId: lyricsPiece.id,
                      pupitreLabel: match.matchedLabel,
                      url: match.url,
                    });
                  }
                : undefined
            }
            onClose={() => setActiveLyrics(null)}
          />
        );
      })()}
    </div>
  );
};
