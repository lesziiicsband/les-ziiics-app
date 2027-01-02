import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  FileMusic,
  GripVertical,
  Pause,
  Play,
  Plus,
  RotateCcw,
  ScrollText,
  Search,
  Timer,
  Trash2,
  X,
} from 'lucide-react';
import {
  findPartitionUrlForPupitre,
  getPieceTypeConfig,
  makeDefaultSetParts,
  MAX_SETLIST_PARTS,
  normalizeSetParts,
  normalizeText,
} from '../lib/constants';
import { isPdfCachedInSet, type PdfCacheMeta } from '../lib/pdfCache';
import { formatTimerMs, type StageTimerController } from '../lib/useStageTimer';
import { AudioPlayButton } from './AudioPlayButton';
import { LyricsViewerModal } from './LyricsViewerModal';
import { PdfViewerModal } from './PdfViewerModal';
import type {
  Contrat,
  ContractSetlist,
  RepertoirePiece,
  RepertoireSort,
  SetPart,
  SetlistItem,
} from '../types';

interface SetlistsViewProps {
  contrats: Contrat[];
  repertoire: RepertoirePiece[];
  setlists: Record<string, ContractSetlist>;
  selectedContratId: string;
  onSelectContratId: (id: string) => void;
  onUpdateSetlist: (contratId: string, sets: SetPart[]) => void;
  onValidateSetlist: (contratId: string, sets: SetPart[]) => void;
  pupitrePrincipal: string;
  pupitreSecondaire: string;
  pdfZoom: number;
  sortMode: RepertoireSort;
  cachedUrls: Set<string>;
  onCacheToggle: (url: string, currentlyCached: boolean, meta?: PdfCacheMeta) => Promise<void>;
  onPdfCached?: () => Promise<void> | void;
  stageTimer: StageTimerController;
  isAdmin: boolean;
}

const FREE_SESSION_ID = '__session_libre__';
const MAX_SETS = MAX_SETLIST_PARTS;

function makeDefaultSets(): SetPart[] {
  return makeDefaultSetParts();
}

export const SetlistsView: React.FC<SetlistsViewProps> = ({
  contrats,
  repertoire,
  setlists,
  selectedContratId,
  onSelectContratId,
  onUpdateSetlist,
  onValidateSetlist,
  pupitrePrincipal,
  pupitreSecondaire,
  pdfZoom,
  sortMode,
  cachedUrls,
  onCacheToggle,
  onPdfCached,
  stageTimer,
  isAdmin,
}) => {
  const confirmedContrats = useMemo(
    () => contrats.filter((c) => c.statut === 'Confirmé'),
    [contrats]
  );

  const effectiveContratId =
    selectedContratId &&
    (selectedContratId === FREE_SESSION_ID ||
      confirmedContrats.some((c) => c.id === selectedContratId))
      ? selectedContratId
      : confirmedContrats[0]?.id ?? FREE_SESSION_ID;

  const currentSetlistRecord = setlists[effectiveContratId];
  const isValidated = Boolean(currentSetlistRecord?.validated);

  const currentSets = useMemo<SetPart[]>(() => {
    const saved = currentSetlistRecord?.sets;
    return normalizeSetParts(saved && saved.length > 0 ? saved : []);
  }, [currentSetlistRecord]);

  const totalItems = useMemo(
    () => currentSets.reduce((sum, s) => sum + s.items.length, 0),
    [currentSets]
  );

  const [activeSetIdx, setActiveSetIdx] = useState(0);
  const [confirmClearPart, setConfirmClearPart] = useState(false);
  const [repSearch, setRepSearch] = useState('');
  const [stageMode, setStageMode] = useState(false);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const [activePdf, setActivePdf] = useState<{
    title: string;
    numero: number;
    pieceId: string;
    pupitreLabel: string;
    url: string;
  } | null>(null);
  const [activeLyrics, setActiveLyrics] = useState<{
    pieceId: string;
    title: string;
    numero: number;
    paroles: string;
  } | null>(null);

  const setListRef = useRef<HTMLUListElement | null>(null);
  const repListRef = useRef<HTMLUListElement | null>(null);
  const pendingScrollRef = useRef<{
    pid: string;
    anchorTop: number | null;
    repListScrollTop: number | null;
  } | null>(null);
  const pointerDragCleanupRef = useRef<(() => void) | null>(null);
  const currentSetsRef = useRef(currentSets);
  currentSetsRef.current = currentSets;
  const activeSetIdxRef = useRef(activeSetIdx);
  activeSetIdxRef.current = activeSetIdx;
  const effectiveContratIdRef = useRef(effectiveContratId);
  effectiveContratIdRef.current = effectiveContratId;
  const onUpdateSetlistRef = useRef(onUpdateSetlist);
  onUpdateSetlistRef.current = onUpdateSetlist;

  useEffect(() => {
    setConfirmClearPart(false);
  }, [effectiveContratId, activeSetIdx]);

  useEffect(() => {
    return () => {
      if (pointerDragCleanupRef.current) {
        pointerDragCleanupRef.current();
        pointerDragCleanupRef.current = null;
      }
    };
  }, []);

  useLayoutEffect(() => {
    const pending = pendingScrollRef.current;
    if (!pending) return;
    pendingScrollRef.current = null;
    if (repListRef.current && pending.repListScrollTop !== null) {
      repListRef.current.scrollTop = pending.repListScrollTop;
    }
    if (pending.anchorTop !== null) {
      const escapedPid =
        typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
          ? CSS.escape(pending.pid)
          : pending.pid.replace(/["\\]/g, '\\$&');
      const row = repListRef.current?.querySelector<HTMLElement>(
        `li[data-rep-pid="${escapedPid}"]`
      );
      if (row) {
        const delta = row.getBoundingClientRect().top - pending.anchorTop;
        if (Math.abs(delta) > 0.5) {
          window.scrollBy({ top: delta, behavior: 'auto' });
        }
      }
    }
  }, [currentSets]);

  const safeSetIdx = Math.min(activeSetIdx, currentSets.length - 1);
  const activeSet = currentSets[safeSetIdx];

  useEffect(() => {
    if (activeSetIdx !== safeSetIdx) {
      setActiveSetIdx(safeSetIdx);
    }
  }, [activeSetIdx, safeSetIdx]);

  const activeContratObj = confirmedContrats.find((c) => c.id === effectiveContratId);

  const sortedRepertoire = useMemo(() => {
    const q = normalizeText(repSearch);
    const filtered = repertoire.filter((p) => {
      if (!q) return true;
      return (
        String(p.numero).includes(q) ||
        normalizeText(p.titre).includes(q) ||
        normalizeText(p.style || '').includes(q)
      );
    });
    return [...filtered].sort((a, b) =>
      sortMode === 'titre'
        ? a.titre.localeCompare(b.titre, 'fr')
        : a.numero - b.numero
    );
  }, [repertoire, repSearch, sortMode]);

  const placedPartsMap = useMemo(() => {
    const byId = new Map<string, Set<number>>();
    const byNum = new Map<number, Set<number>>();
    currentSets.forEach((setPart, setIdx) => {
      const partNum = setIdx + 1;
      for (const item of setPart.items) {
        if (item.pieceId) {
          if (!byId.has(item.pieceId)) byId.set(item.pieceId, new Set());
          byId.get(item.pieceId)!.add(partNum);
        }
        if (Number.isFinite(item.numero) && item.numero > 0) {
          if (!byNum.has(item.numero)) byNum.set(item.numero, new Set());
          byNum.get(item.numero)!.add(partNum);
        }
      }
    });
    return { byId, byNum };
  }, [currentSets]);

  const getPlacedPartLabels = (piece: { id: string; numero: number }): string[] => {
    const parts = new Set<number>();
    const fromId = placedPartsMap.byId.get(piece.id);
    if (fromId) fromId.forEach((n) => parts.add(n));
    const fromNum = placedPartsMap.byNum.get(piece.numero);
    if (fromNum) fromNum.forEach((n) => parts.add(n));
    return Array.from(parts)
      .sort((a, b) => a - b)
      .map((n) => `P${n}`);
  };

  const saveSets = (nextSets: SetPart[]) => {
    onUpdateSetlist(effectiveContratId, normalizeSetParts(nextSets));
  };

  const addItemToActiveSet = (
    piece: { id: string; numero: number; titre: string },
    anchorEl?: HTMLElement | null
  ) => {
    if (anchorEl) {
      pendingScrollRef.current = {
        pid: piece.id,
        anchorTop: anchorEl.getBoundingClientRect().top,
        repListScrollTop: repListRef.current ? repListRef.current.scrollTop : null,
      };
    }
    const newItem: SetlistItem = {
      instanceId: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      pieceId: piece.id,
      numero: piece.numero,
      titre: piece.titre,
      played: false,
    };
    const next = currentSets.map((s, idx) =>
      idx === safeSetIdx ? { ...s, items: [...s.items, newItem] } : s
    );
    saveSets(next);
  };

  const removeItem = (instanceId: string) => {
    const next = currentSets.map((s, idx) =>
      idx === safeSetIdx
        ? { ...s, items: s.items.filter((it) => it.instanceId !== instanceId) }
        : s
    );
    saveSets(next);
  };

  const clearActivePart = () => {
    const next = normalizeSetParts(
      currentSets.map((s, idx) => (idx === safeSetIdx ? { ...s, items: [] } : s))
    );
    setConfirmClearPart(false);
    saveSets(next);
  };

  const moveItem = (fromIndex: number, toIndex: number) => {
    if (toIndex < 0 || toIndex >= activeSet.items.length || fromIndex === toIndex) return;
    const nextItems = [...activeSet.items];
    const [moved] = nextItems.splice(fromIndex, 1);
    nextItems.splice(toIndex, 0, moved);
    const next = currentSets.map((s, idx) =>
      idx === safeSetIdx ? { ...s, items: nextItems } : s
    );
    saveSets(next);
  };

  const startPointerDrag = useCallback((e: React.PointerEvent<HTMLElement>, fromIdx: number) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const handleEl = e.currentTarget;
    const cardEl = handleEl.closest('li[data-set-item-idx]') as HTMLElement | null;
    const listEl = setListRef.current;
    if (!cardEl || !listEl) return;

    const cards = Array.from(listEl.querySelectorAll<HTMLElement>('li[data-set-item-idx]'));
    if (cards.length < 2) return;

    e.preventDefault();
    if (pointerDragCleanupRef.current) {
      pointerDragCleanupRef.current();
    }

    const pointerId = e.pointerId;
    try {
      handleEl.setPointerCapture(pointerId);
    } catch {
      // Ignore if pointer capture is unsupported
    }

    const startY = e.clientY;
    const startScrollY = window.scrollY;

    // Snapshot resting positions (in document coordinates) before any transform is applied
    const rects = cards.map((c) => c.getBoundingClientRect());
    const restingMids = rects.map((r) => r.top + r.height / 2 + startScrollY);
    const draggedHeight = rects[fromIdx].height;
    const gap =
      rects.length > 1
        ? Math.max(0, Math.round(rects[1].top - rects[0].bottom))
        : 8;
    const shiftDistance = draggedHeight + gap;

    let overIdx = fromIdx;
    setDragIndex(fromIdx);
    setDragOverIndex(fromIdx);

    const updateSiblingShifts = (targetIdx: number) => {
      cards.forEach((c, i) => {
        if (i === fromIdx) return;
        let offset = 0;
        if (targetIdx > fromIdx && i > fromIdx && i <= targetIdx) {
          offset = -shiftDistance;
        } else if (targetIdx < fromIdx && i >= targetIdx && i < fromIdx) {
          offset = shiftDistance;
        }
        c.style.transition = 'transform 150ms cubic-bezier(0.22, 1, 0.36, 1)';
        c.style.transform = offset ? `translate3d(0, ${offset}px, 0)` : '';
      });
    };

    const handleMove = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      ev.preventDefault();
      // Gentle edge auto-scroll during touch/mouse drag near viewport edges
      if (ev.clientY < 80) {
        window.scrollBy(0, -10);
      } else if (ev.clientY > window.innerHeight - 80) {
        window.scrollBy(0, 10);
      }

      const scrollDelta = window.scrollY - startScrollY;
      const dy = ev.clientY - startY + scrollDelta;
      cardEl.style.transition = 'none';
      cardEl.style.transform = `translate3d(0, ${dy}px, 0) scale(1.02)`;

      const pointerDocY = ev.clientY + window.scrollY;
      // Symmetric bidirectional target lookup against pre-drag resting midpoints
      let nextOver = fromIdx;
      for (let i = 0; i < restingMids.length; i++) {
        if (i === fromIdx) continue;
        if (i < fromIdx && pointerDocY < restingMids[i]) {
          nextOver = i;
          break;
        }
        if (i > fromIdx && pointerDocY > restingMids[i]) {
          nextOver = i;
        }
      }

      if (nextOver !== overIdx) {
        overIdx = nextOver;
        setDragOverIndex(nextOver);
        updateSiblingShifts(nextOver);
      }
    };

    const finish = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      const shouldCommit = ev.type === 'pointerup' && overIdx !== fromIdx;
      cleanup();
      if (shouldCommit) {
        const setsNow = currentSetsRef.current;
        const si = Math.min(activeSetIdxRef.current, setsNow.length - 1);
        const setNow = setsNow[si];
        if (setNow && overIdx >= 0 && overIdx < setNow.items.length) {
          const nextItems = [...setNow.items];
          const [moved] = nextItems.splice(fromIdx, 1);
          nextItems.splice(overIdx, 0, moved);
          const nextSets = setsNow.map((s, idx) =>
            idx === si ? { ...s, items: nextItems } : s
          );
          onUpdateSetlistRef.current(effectiveContratIdRef.current, nextSets.slice(0, MAX_SETS));
        }
      }
    };

    const cleanup = () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', finish);
      window.removeEventListener('pointercancel', finish);
      try {
        if (handleEl.hasPointerCapture(pointerId)) {
          handleEl.releasePointerCapture(pointerId);
        }
      } catch {
        // Ignore
      }
      cards.forEach((c) => {
        c.style.transform = '';
        c.style.transition = '';
      });
      setDragIndex(null);
      setDragOverIndex(null);
      pointerDragCleanupRef.current = null;
    };

    pointerDragCleanupRef.current = cleanup;
    window.addEventListener('pointermove', handleMove, { passive: false });
    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', finish);
  }, []);

  const togglePlayed = (instanceId: string) => {
    const next = currentSets.map((s, idx) =>
      idx === safeSetIdx
        ? {
            ...s,
            items: s.items.map((it) =>
              it.instanceId === instanceId ? { ...it, played: !it.played } : it
            ),
          }
        : s
    );
    saveSets(next);
  };

  const resetPlayed = () => {
    const next = currentSets.map((s, idx) =>
      idx === safeSetIdx
        ? { ...s, items: s.items.map((it) => ({ ...it, played: false })) }
        : s
    );
    saveSets(next);
  };

  const addSetPart = () => {
    if (currentSets.length >= MAX_SETS) return;
    const next = normalizeSetParts([
      ...currentSets,
      { id: `set-${Date.now()}`, name: `Partie ${currentSets.length + 1}`, items: [] },
    ]);
    saveSets(next);
    setActiveSetIdx(next.length - 1);
  };

  const removeSetPart = (idxToRemove: number) => {
    const remaining = currentSets.filter((_, idx) => idx !== idxToRemove);
    const next = remaining.length > 0 ? normalizeSetParts(remaining) : makeDefaultSets();
    const nextActiveIdx =
      remaining.length === 0
        ? 0
        : idxToRemove < safeSetIdx
        ? Math.max(0, safeSetIdx - 1)
        : Math.max(0, Math.min(safeSetIdx, next.length - 1));
    setConfirmClearPart(false);
    setActiveSetIdx(nextActiveIdx);
    saveSets(next);
  };

  const openPartitionForItem = (item: SetlistItem) => {
    const piece =
      repertoire.find((p) => p.id === item.pieceId) ??
      repertoire.find((p) => p.numero === item.numero);
    if (!piece) return;
    const match = findPartitionUrlForPupitre(
      piece.partitions,
      pupitrePrincipal,
      pupitreSecondaire
    );
    if (!match) return;
    setActivePdf({
      title: piece.titre,
      numero: piece.numero,
      pieceId: piece.id,
      pupitreLabel: match.matchedLabel,
      url: match.url,
    });
  };

  const hasPartitionForItem = (item: SetlistItem): boolean => {
    const piece =
      repertoire.find((p) => p.id === item.pieceId) ??
      repertoire.find((p) => p.numero === item.numero);
    if (!piece) return false;
    return Boolean(
      findPartitionUrlForPupitre(piece.partitions, pupitrePrincipal, pupitreSecondaire)
    );
  };

  const getLyricsForItem = (item: SetlistItem): string => {
    const piece =
      repertoire.find((p) => p.id === item.pieceId) ??
      repertoire.find((p) => p.numero === item.numero);
    if (!piece || !piece.paroles || !piece.paroles.trim()) return '';
    return piece.paroles;
  };

  const openLyricsForItem = (item: SetlistItem) => {
    const lyrics = getLyricsForItem(item);
    if (!lyrics) return;
    setActiveLyrics({
      pieceId: item.pieceId,
      title: resolveItemTitle(item),
      numero: item.numero,
      paroles: lyrics,
    });
  };

  const resolveItemTitle = (item: SetlistItem): string => {
    const piece =
      repertoire.find((p) => p.id === item.pieceId) ??
      repertoire.find((p) => p.numero === item.numero);
    if (piece && piece.titre.trim() !== '') {
      return piece.titre;
    }
    return item.titre || `Morceau #${item.numero}`;
  };

  const playedCount = activeSet.items.filter((i) => i.played).length;

  // Fullscreen Stage Mode
  if (stageMode) {
    return (
      <div className="fixed inset-0 z-50 bg-[#0a0a0b] text-white flex flex-col">
        {/* Stage Top Bar */}
        <div className="flex items-center justify-between gap-3 px-4 min-h-[60px] border-b border-neutral-800 pt-safe shrink-0">
          <div className="min-w-0">
            <div className="text-xs font-mono-num text-[#facc15] font-bold">
              MODE SCÈNE · {playedCount}/{activeSet.items.length} joués
            </div>
            <h2 className="font-display text-2xl font-extrabold leading-none truncate">
              {activeSet.name}
              {activeContratObj ? ` — #${activeContratObj.numero}` : ''}
            </h2>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {playedCount > 0 && (
              <button
                type="button"
                onClick={resetPlayed}
                aria-label="Réinitialiser les morceaux cochés"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border border-neutral-700 text-neutral-300 hover:text-white"
              >
                <RotateCcw className="w-5 h-5" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setStageMode(false)}
              className="min-h-[44px] px-4 rounded-xl bg-[#facc15] text-[#0a0a0b] text-sm font-bold inline-flex items-center gap-1.5"
            >
              <X className="w-4 h-4 stroke-[2.5]" />
              <span>Quitter</span>
            </button>
          </div>
        </div>

        {/* Stage Progress Bar */}
        <div className="h-2 bg-neutral-900 shrink-0">
          <div
            className="h-full bg-[#facc15] transition-all duration-300"
            style={{
              width:
                activeSet.items.length > 0
                  ? `${(playedCount / activeSet.items.length) * 100}%`
                  : '0%',
            }}
          />
        </div>

        {/* Synchronized Compact Timer / Stopwatch Bar (always visible in Stage Mode) */}
        {(() => {
          const effectiveKind = stageTimer.stageActiveKind ?? stageTimer.mode;
          const isChrono = effectiveKind === 'chrono';
          const isRunning = isChrono ? stageTimer.chronoRunning : stageTimer.countdownRunning;
          const isDone = !isChrono && stageTimer.countdownDone;
          const displayTime = isChrono
            ? formatTimerMs(stageTimer.chronoElapsedMs)
            : formatTimerMs(stageTimer.countdownRemainingMs);
          const isLow =
            !isChrono && isRunning && stageTimer.countdownRemainingMs <= 60000;
          return (
            <div
              className={`w-full px-3 sm:px-4 py-1.5 flex items-center justify-between gap-2 border-b shrink-0 transition-colors ${
                isDone
                  ? 'bg-rose-600 border-rose-400 text-white animate-pulse'
                  : isLow
                  ? 'bg-rose-950/80 border-rose-700 text-rose-200'
                  : 'bg-[#141418] border-neutral-800 text-white'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <Timer
                  className={`w-3.5 h-3.5 shrink-0 ${
                    isDone ? 'text-white' : isLow ? 'text-rose-300' : 'text-[#facc15]'
                  }`}
                />
                <span
                  className={`text-[10px] font-bold uppercase tracking-wider shrink-0 ${
                    isDone ? 'text-white' : 'text-neutral-400'
                  }`}
                >
                  {isDone ? 'Terminé !' : isChrono ? 'Chrono' : 'Minuteur'}
                </span>
                <span className="font-mono-num text-sm sm:text-base font-extrabold leading-none truncate">
                  {displayTime}
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={isChrono ? stageTimer.toggleChrono : stageTimer.toggleCountdown}
                  className={`min-h-[30px] px-2.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 transition ${
                    isDone
                      ? 'bg-white text-rose-700'
                      : isRunning
                      ? 'bg-neutral-800 text-[#facc15] border border-[#facc15]/40'
                      : 'bg-[#facc15] text-[#0a0a0b]'
                  }`}
                >
                  {isRunning ? (
                    <>
                      <Pause className="w-3 h-3 fill-current" />
                      <span>Pause</span>
                    </>
                  ) : (
                    <>
                      <Play className="w-3 h-3 fill-current" />
                      <span>Démarrer</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={isChrono ? stageTimer.resetChrono : stageTimer.resetCountdown}
                  aria-label="Réinitialiser le chronomètre"
                  title="Réinitialiser"
                  className={`min-h-[30px] px-2 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 border transition ${
                    isDone
                      ? 'border-white/50 text-white hover:bg-white/15'
                      : 'border-neutral-700 text-neutral-300 hover:text-white hover:bg-neutral-800'
                  }`}
                >
                  <RotateCcw className="w-3 h-3" />
                  <span className="hidden sm:inline">Réinitialiser</span>
                </button>
              </div>
            </div>
          );
        })()}

        {/* Stage Set Switcher (adaptive, no horizontal scroll) */}
        {currentSets.length > 1 && (
          <div className="flex items-stretch gap-1.5 px-3 py-2 border-b border-neutral-800 shrink-0">
            {currentSets.map((s, idx) => {
              const p = s.items.filter((i) => i.played).length;
              const isAct = idx === safeSetIdx;
              const isDense = currentSets.length >= 4;
              const isMedium = currentSets.length === 3;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setActiveSetIdx(idx)}
                  aria-label={`${s.name} (${p}/${s.items.length})`}
                  className={`flex-1 min-w-0 h-[44px] px-1.5 sm:px-3 rounded-xl font-bold transition flex items-center justify-center ${
                    isDense ? 'flex-col gap-0.5 leading-none' : 'gap-1'
                  } ${
                    isAct
                      ? 'bg-[#facc15] text-[#0a0a0b]'
                      : 'bg-neutral-900 text-neutral-300 border border-neutral-700'
                  }`}
                >
                  <span className={`${isDense ? 'text-xs' : 'text-xs sm:text-sm'} truncate`}>
                    {isDense ? (
                      `P${idx + 1}`
                    ) : isMedium ? (
                      <>
                        <span className="sm:hidden">P{idx + 1}</span>
                        <span className="hidden sm:inline">{s.name}</span>
                      </>
                    ) : (
                      s.name
                    )}
                  </span>
                  <span className={`font-mono-num opacity-80 ${isDense ? 'text-[10px]' : 'text-[11px]'}`}>
                    {isDense ? `${p}/${s.items.length}` : `(${p}/${s.items.length})`}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {/* Stage Track List */}
        <div className="flex-1 overflow-y-auto overflow-x-hidden p-4 pb-8 space-y-2.5 max-w-4xl w-full mx-auto box-border">
          {activeSet.items.length === 0 ? (
            <div className="py-16 text-center text-neutral-400">
              <p className="font-display text-2xl font-bold text-white">
                Set vide
              </p>
              <p className="mt-2 text-sm">
                Quittez le mode scène pour ajouter des numéros à cette partie.
              </p>
            </div>
          ) : (
            activeSet.items.map((item, idx) => {
              const piece =
                repertoire.find((p) => p.id === item.pieceId) ??
                repertoire.find((p) => p.numero === item.numero);
              const hasPdf = hasPartitionForItem(item);
              const hasLyrics = Boolean(getLyricsForItem(item));
              const audioUrl = (piece?.audioUrl || '').trim();
              const title = resolveItemTitle(item);
              return (
                <div
                  key={item.instanceId}
                  className={`flex items-stretch justify-between w-full max-w-full min-w-0 box-border overflow-hidden rounded-2xl border transition ${
                    item.played
                      ? 'bg-neutral-900/60 border-neutral-800 opacity-55'
                      : 'bg-[#151518] border-neutral-700'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => togglePlayed(item.instanceId)}
                    className="flex-1 min-w-0 min-h-[72px] px-3.5 sm:px-4 py-3 flex items-center gap-3 sm:gap-4 text-left overflow-hidden"
                  >
                    <span
                      className={`w-[48px] h-[48px] rounded-xl font-mono-num text-xl font-extrabold flex items-center justify-center shrink-0 transition ${
                        item.played
                          ? 'bg-neutral-800 text-neutral-400'
                          : 'bg-[#facc15] text-[#0a0a0b]'
                      }`}
                    >
                      {item.played ? <Check className="w-6 h-6 stroke-[3]" /> : item.numero}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-mono-num text-neutral-400 truncate">
                        #{idx + 1}
                      </div>
                      <div
                        className={`font-display text-lg sm:text-xl font-extrabold leading-tight line-clamp-2 break-words ${
                          item.played ? 'line-through text-neutral-400' : 'text-white'
                        }`}
                      >
                        {title}
                      </div>
                    </div>
                  </button>

                  {audioUrl && (
                    <div
                      className={`flex items-center justify-center shrink-0 border-l border-neutral-800 px-1.5 sm:px-2 ${
                        !hasLyrics && !hasPdf ? 'rounded-r-2xl' : ''
                      }`}
                    >
                      <AudioPlayButton
                        pieceId={piece?.id || item.pieceId}
                        numero={item.numero}
                        title={title}
                        audioUrl={audioUrl}
                        variant="dark"
                      />
                    </div>
                  )}

                  {hasLyrics && (
                    <button
                      type="button"
                      onClick={() => openLyricsForItem(item)}
                      aria-label={`Ouvrir les paroles de ${title}`}
                      title="Ouvrir les paroles"
                      className={`w-14 sm:w-16 shrink-0 border-l border-neutral-800 flex flex-col items-center justify-center text-white hover:text-[#facc15] hover:bg-neutral-800 transition ${
                        !hasPdf ? 'rounded-r-2xl' : ''
                      }`}
                    >
                      <ScrollText className="w-5 h-5 shrink-0" />
                      <span className="text-[10px] font-bold mt-1">Texte</span>
                    </button>
                  )}

                  {hasPdf && (
                    <button
                      type="button"
                      onClick={() => openPartitionForItem(item)}
                      aria-label={`Ouvrir la partition ${title}`}
                      className="w-14 sm:w-16 shrink-0 rounded-r-2xl border-l border-neutral-800 flex flex-col items-center justify-center text-[#facc15] hover:bg-neutral-800 transition"
                    >
                      <FileMusic className="w-5 h-5 shrink-0" />
                      <span className="text-[10px] font-bold mt-1">PDF</span>
                    </button>
                  )}
                </div>
              );
            })
          )}
        </div>

        {activePdf && (
          <PdfViewerModal
            title={activePdf.title}
            numero={activePdf.numero}
            pieceId={activePdf.pieceId}
            pupitreLabel={activePdf.pupitreLabel}
            url={activePdf.url}
            paroles={
              (
                repertoire.find((p) => p.id === activePdf.pieceId) ??
                repertoire.find((p) => p.numero === activePdf.numero)
              )?.paroles || ''
            }
            audioUrl={
              (
                repertoire.find((p) => p.id === activePdf.pieceId) ??
                repertoire.find((p) => p.numero === activePdf.numero)
              )?.audioUrl || ''
            }
            initialZoom={pdfZoom}
            isCached={isPdfCachedInSet(cachedUrls, activePdf.url, {
              pieceId: activePdf.pieceId,
              pupitre: activePdf.pupitreLabel,
            })}
            onCacheToggle={onCacheToggle}
            onPdfCached={onPdfCached}
            onClose={() => setActivePdf(null)}
          />
        )}

        {activeLyrics && (() => {
          const piece =
            repertoire.find((p) => p.id === activeLyrics.pieceId) ??
            repertoire.find((p) => p.numero === activeLyrics.numero);
          const match = piece
            ? findPartitionUrlForPupitre(piece.partitions, pupitrePrincipal, pupitreSecondaire)
            : null;
          return (
            <LyricsViewerModal
              pieceId={piece?.id || activeLyrics.pieceId}
              title={activeLyrics.title}
              numero={activeLyrics.numero}
              paroles={activeLyrics.paroles}
              audioUrl={piece?.audioUrl || ''}
              onOpenPartition={
                piece && match
                  ? () => {
                      setActiveLyrics(null);
                      setActivePdf({
                        title: piece.titre,
                        numero: piece.numero,
                        pieceId: piece.id,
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
  }

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <h1 className="font-display text-2xl sm:text-4xl font-extrabold tracking-tight text-neutral-950 dark:text-white leading-none truncate min-w-0">
            Setlists &amp; Live
          </h1>

          <div className="flex items-center gap-1.5 shrink-0">
            {isAdmin && (
              <button
                type="button"
                disabled={totalItems === 0}
                onClick={() => onValidateSetlist(effectiveContratId, currentSets)}
                aria-label={
                  isValidated
                    ? 'Setlist validée — cliquer pour renvoyer la notification'
                    : 'Valider la setlist et notifier les musiciens'
                }
                title={
                  totalItems === 0
                    ? 'Ajoutez au moins un morceau pour valider'
                    : isValidated
                    ? 'Setlist prête — cliquer pour renvoyer la notification'
                    : 'Valider la setlist et notifier les musiciens'
                }
                className={`inline-flex items-center gap-1 min-h-[32px] px-2.5 sm:px-3 rounded-full border text-xs font-semibold active:scale-[0.98] transition whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed ${
                  isValidated
                    ? 'border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-200 hover:bg-emerald-100 dark:hover:bg-emerald-900/60'
                    : 'border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#121215] text-neutral-800 dark:text-neutral-200 hover:border-neutral-400 dark:hover:border-neutral-500'
                }`}
              >
                <Check className="w-3.5 h-3.5 stroke-[2.25] shrink-0" />
                <span>{isValidated ? 'Validé' : 'Valider'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setStageMode(true)}
              aria-label="Ouvrir le mode scène"
              title="Mode scène"
              className="inline-flex items-center gap-1 min-h-[32px] px-2.5 sm:px-3 rounded-full border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#121215] text-xs font-semibold text-neutral-800 dark:text-neutral-200 hover:border-[#eab308] hover:text-neutral-950 dark:hover:text-[#facc15] active:scale-[0.98] transition whitespace-nowrap"
            >
              <Play className="w-3 h-3 fill-current shrink-0" />
              <span className="sm:hidden">Scène</span>
              <span className="hidden sm:inline">Mode scène</span>
            </button>
          </div>
        </div>
        <p className="text-xs sm:text-sm text-neutral-600 dark:text-neutral-400 truncate">
          1 à 5 parties maximum · Modification rapide avant de jouer
        </p>
      </div>

      {isValidated ? (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 dark:border-emerald-900/70 bg-emerald-50 dark:bg-emerald-950/30 px-3.5 py-2 text-xs font-semibold text-emerald-800 dark:text-emerald-200">
          <Check className="w-4 h-4 shrink-0" />
          <span>Setlist prête et validée — vous pouvez continuer à la modifier et la re-valider à tout moment.</span>
        </div>
      ) : totalItems > 0 ? (
        <div className="flex items-center gap-2 rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/80 dark:bg-amber-950/25 px-3.5 py-2 text-xs font-medium text-amber-900 dark:text-amber-200">
          <span>
            {isAdmin
              ? 'Brouillon local — cliquez sur « Valider » pour enregistrer la setlist sur Google Sheets.'
              : 'Brouillon local — non envoyé sur Google Sheets tant que la setlist n’est pas validée.'}
          </span>
        </div>
      ) : null}

      {/* Contract Selector (Confirmé + Session libre only) */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-3">
        <label className="flex-1 min-w-0">
          <span className="sr-only">Contrat sélectionné</span>
          <select
            value={effectiveContratId}
            onChange={(e) => {
              onSelectContratId(e.target.value);
              setActiveSetIdx(0);
            }}
            className="w-full min-h-[48px] px-4 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#121215] text-sm font-semibold text-neutral-950 dark:text-white focus:outline-none focus:border-[#eab308]"
          >
            {confirmedContrats.map((c) => (
              <option key={c.id} value={c.id}>
                Contrat #{c.numero} — {c.titre}
              </option>
            ))}
            <option value={FREE_SESSION_ID}>Répétition / Session libre</option>
          </select>
        </label>
      </div>

      {/* 1 to 5 Sets Tabs (adaptive, no horizontal scroll) */}
      <div className="flex items-stretch gap-1.5">
        {currentSets.map((s, idx) => {
          const isAct = idx === safeSetIdx;
          const totalParts = currentSets.length;
          const isDense = totalParts >= 4;
          const isMedium = totalParts === 3;
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => setActiveSetIdx(idx)}
              aria-label={`${s.name} (${s.items.length} morceaux)`}
              className={`flex-1 min-w-0 h-[42px] px-1.5 sm:px-3 rounded-xl font-bold transition flex items-center justify-center ${
                isDense ? 'flex-col gap-0.5 leading-none' : 'gap-1'
              } ${
                isAct
                  ? 'bg-[#0a0a0b] text-[#facc15] dark:bg-[#facc15] dark:text-[#0a0a0b]'
                  : 'bg-white dark:bg-[#121215] text-neutral-700 dark:text-neutral-300 border border-neutral-200 dark:border-neutral-800 hover:border-[#eab308]'
              }`}
            >
              <span className={`${isDense ? 'text-xs' : totalParts === 1 ? 'text-sm' : 'text-xs sm:text-sm'} truncate`}>
                {isDense ? (
                  `P${idx + 1}`
                ) : isMedium ? (
                  <>
                    <span className="sm:hidden">P{idx + 1}</span>
                    <span className="hidden sm:inline">{s.name}</span>
                  </>
                ) : totalParts === 2 ? (
                  <>
                    <span className="sm:hidden">P{idx + 1}</span>
                    <span className="hidden sm:inline">{s.name}</span>
                  </>
                ) : (
                  s.name
                )}
              </span>
              <span className={`font-mono-num opacity-75 ${isDense ? 'text-[10px]' : 'text-[11px]'}`}>
                {isDense ? s.items.length : `(${s.items.length})`}
              </span>
            </button>
          );
        })}

        {currentSets.length > 1 && (
          <button
            type="button"
            onClick={() => removeSetPart(safeSetIdx)}
            aria-label={`Supprimer ${activeSet.name}`}
            title={`Supprimer ${activeSet.name}`}
            className="h-[42px] w-[36px] shrink-0 flex items-center justify-center rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#121215] text-neutral-500 hover:text-red-600 dark:hover:text-red-400 hover:border-red-300 dark:hover:border-red-800 transition"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        )}

        {currentSets.length < MAX_SETS && (
          <button
            type="button"
            onClick={addSetPart}
            aria-label={`Ajouter une partie (${currentSets.length}/${MAX_SETS})`}
            title={`Ajouter partie (${currentSets.length}/${MAX_SETS})`}
            className={`h-[42px] rounded-xl border border-dashed border-neutral-400 dark:border-neutral-600 text-xs font-bold text-neutral-700 dark:text-neutral-300 hover:border-[#eab308] hover:text-[#ca8a04] dark:hover:text-[#facc15] inline-flex items-center justify-center gap-1 whitespace-nowrap shrink-0 transition ${
              currentSets.length >= 3 ? 'w-[42px] px-0' : 'px-2.5 sm:px-3.5'
            }`}
          >
            <Plus className="w-4 h-4 shrink-0" />
            {currentSets.length < 3 && (
              <>
                <span className="sm:hidden">{currentSets.length}/{MAX_SETS}</span>
                <span className="hidden sm:inline">Ajouter partie ({currentSets.length}/{MAX_SETS})</span>
              </>
            )}
          </button>
        )}
      </div>

      {/* Main Split: Active Set Editor + Repertoire */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left: Active Set Builder */}
        <section className="xl:col-span-7 rounded-2xl bg-white dark:bg-[#121215] border border-neutral-200 dark:border-neutral-800 p-4 sm:p-5 space-y-4">
          {/* Set Header Info */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <h2 className="font-display text-2xl font-bold text-neutral-950 dark:text-white truncate">
                  {activeSet.name}
                </h2>
                <span className="font-mono-num text-xs text-neutral-500 dark:text-neutral-400 whitespace-nowrap shrink-0">
                  {activeSet.items.length} morceau{activeSet.items.length > 1 ? 'x' : ''} · {playedCount} joué{playedCount > 1 ? 's' : ''}
                </span>
              </div>
              {activeSet.items.length > 0 && (
                <button
                  type="button"
                  onClick={() => setConfirmClearPart((v) => !v)}
                  aria-label={`Vider ${activeSet.name}`}
                  title={`Vider tous les morceaux de ${activeSet.name}`}
                  className="min-h-[34px] min-w-[34px] rounded-lg flex items-center justify-center text-neutral-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition shrink-0"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
            </div>
            {confirmClearPart && activeSet.items.length > 0 && (
              <div className="rounded-xl border border-rose-300/80 dark:border-rose-800/70 bg-rose-50 dark:bg-rose-950/30 px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-rose-900 dark:text-rose-200">
                  Vider les {activeSet.items.length} morceau{activeSet.items.length > 1 ? 'x' : ''} de {activeSet.name} ?
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setConfirmClearPart(false)}
                    className="min-h-[32px] px-2.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#1b1b1f] text-xs font-semibold text-neutral-700 dark:text-neutral-200"
                  >
                    Annuler
                  </button>
                  <button
                    type="button"
                    onClick={clearActivePart}
                    className="min-h-[32px] px-2.5 rounded-lg bg-rose-600 text-white text-xs font-bold hover:bg-rose-700 transition"
                  >
                    Vider
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Editable List with Drag & Drop + Arrow Buttons */}
          {activeSet.items.length === 0 ? (
            <div className="py-10 text-center border border-dashed border-neutral-300 dark:border-neutral-700 rounded-xl px-4">
              <p className="text-sm font-semibold text-neutral-800 dark:text-neutral-200">
                Aucun morceau dans {activeSet.name}
              </p>
              <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
                Ajoutez des morceaux depuis le répertoire annuel.
              </p>
            </div>
          ) : (
            <ul ref={setListRef} className="space-y-2 relative">
              {activeSet.items.map((item, idx) => {
                const piece =
                  repertoire.find((p) => p.id === item.pieceId) ??
                  repertoire.find((p) => p.numero === item.numero);
                const typeConfig = getPieceTypeConfig(piece?.typeMorceau);
                const isStandard = typeConfig.value === 'standard';
                const hasPdf = hasPartitionForItem(item);
                const hasLyrics = Boolean(getLyricsForItem(item));
                const isDragging = dragIndex === idx;
                const isDragOver = dragOverIndex === idx && dragIndex !== null && dragIndex !== idx;
                return (
                  <li
                    key={item.instanceId}
                    data-set-item-idx={idx}
                    className={`flex items-center gap-1.5 sm:gap-2 w-full max-w-full min-w-0 box-border overflow-hidden rounded-xl border p-2 select-none ${
                      isDragging
                        ? 'relative z-30 shadow-xl ring-2 ring-[#facc15] border-[#facc15] opacity-95 ' + typeConfig.cardClass
                        : isDragOver
                        ? 'border-[#facc15] ring-2 ring-[#facc15]/50 bg-[#facc15]/10 transition'
                        : item.played
                        ? `${typeConfig.cardClass} opacity-60 transition`
                        : `${typeConfig.cardClass} transition`
                    }`}
                  >
                    <button
                      type="button"
                      onPointerDown={(e) => startPointerDrag(e, idx)}
                      title="Maintenir et glisser pour réorganiser"
                      aria-label="Glisser pour réorganiser"
                      className={`min-h-[40px] w-6 sm:w-7 -ml-0.5 flex items-center justify-center rounded-lg cursor-grab active:cursor-grabbing touch-none select-none shrink-0 transition ${
                        isStandard
                          ? 'text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200'
                          : 'text-neutral-600/80 hover:text-neutral-900 dark:text-neutral-300 dark:hover:text-white'
                      }`}
                    >
                      <GripVertical className="w-4 h-4 pointer-events-none" />
                    </button>

                    <button
                      type="button"
                      onClick={() => togglePlayed(item.instanceId)}
                      aria-label={item.played ? 'Marquer non joué' : 'Marquer joué'}
                      className={`min-w-[38px] h-[38px] sm:min-w-[42px] sm:h-[42px] rounded-lg font-mono-num text-sm font-bold flex items-center justify-center shrink-0 transition ${
                        item.played
                          ? 'bg-[#0a0a0b] text-[#facc15] dark:bg-[#facc15] dark:text-[#0a0a0b]'
                          : isStandard
                          ? 'bg-neutral-50 dark:bg-[#1b1b1f] border border-neutral-300 dark:border-neutral-700 text-neutral-950 dark:text-white'
                          : 'bg-white/85 dark:bg-[#121215]/85 border border-black/15 dark:border-white/20 text-neutral-950 dark:text-white'
                      }`}
                    >
                      {item.played ? <Check className="w-4 h-4 stroke-[3]" /> : item.numero}
                    </button>

                    <div className="flex-1 min-w-0 grid grid-cols-[minmax(0,1fr)_auto] sm:flex sm:items-center sm:justify-between gap-x-1.5 gap-y-1 sm:gap-2 items-center">
                      <div className="col-span-2 sm:col-span-1 min-w-0 sm:flex-1">
                        <div
                          className={`text-sm font-semibold leading-snug line-clamp-2 break-words ${
                            item.played
                              ? 'line-through text-neutral-500 dark:text-neutral-400'
                              : 'text-neutral-950 dark:text-white'
                          }`}
                        >
                          {resolveItemTitle(item)}
                        </div>
                        <div className="hidden sm:flex mt-0.5 flex-wrap items-center gap-1.5 min-w-0">
                          <span className={`text-[11px] font-mono-num font-medium shrink-0 ${typeConfig.metaClass}`}>
                            #{idx + 1}
                          </span>
                          {typeConfig.badgeLabel && (
                            <span
                              className={`text-[10px] font-medium px-1.5 py-0.5 rounded-full whitespace-nowrap shrink-0 leading-none ${typeConfig.badgeClass}`}
                            >
                              {typeConfig.badgeLabel}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex sm:hidden flex-wrap items-center gap-1.5 min-w-0">
                        <span className={`text-[11px] font-mono-num font-medium shrink-0 ${typeConfig.metaClass}`}>
                          #{idx + 1}
                        </span>
                        {typeConfig.badgeLabel && (
                          <span
                            className={`text-[10px] font-medium px-1.5 py-0.5 rounded-full whitespace-nowrap shrink-0 leading-none ${typeConfig.badgeClass}`}
                          >
                            {typeConfig.badgeLabel}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center justify-end gap-1 shrink-0">
                        <AudioPlayButton
                          pieceId={piece?.id || item.pieceId}
                          numero={item.numero}
                          title={resolveItemTitle(item)}
                          audioUrl={piece?.audioUrl}
                          variant="compact"
                        />
                        <button
                          type="button"
                          disabled={!hasLyrics}
                          onClick={() => openLyricsForItem(item)}
                          aria-label={
                            hasLyrics
                              ? `Voir les paroles de ${resolveItemTitle(item)}`
                              : 'Aucune parole renseignée'
                          }
                          title={hasLyrics ? 'Voir les paroles' : 'Aucune parole'}
                          className={`w-8 h-8 flex items-center justify-center rounded-lg shrink-0 transition ${
                            hasLyrics
                              ? 'text-neutral-800 dark:text-[#facc15] hover:bg-black/5 dark:hover:bg-neutral-800'
                              : 'text-neutral-400 opacity-25 cursor-default'
                          }`}
                        >
                          <ScrollText className="w-4 h-4" />
                        </button>
                        {hasPdf && (
                          <button
                            type="button"
                            onClick={() => openPartitionForItem(item)}
                            aria-label={`Ouvrir la partition ${resolveItemTitle(item)}`}
                            title="Ouvrir la partition"
                            className="w-8 h-8 flex items-center justify-center rounded-lg text-[#ca8a04] dark:text-[#facc15] hover:bg-black/5 dark:hover:bg-neutral-800 transition shrink-0"
                          >
                            <FileMusic className="w-4 h-4" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => removeItem(item.instanceId)}
                          aria-label="Retirer de la setlist"
                          title="Retirer de la setlist"
                          className="w-8 h-8 flex items-center justify-center rounded-lg text-neutral-500 hover:text-red-600 dark:hover:text-red-400 hover:bg-black/5 dark:hover:bg-neutral-800 transition shrink-0"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* Right: Annual Numbered Repertoire */}
        <section className="xl:col-span-5 rounded-2xl bg-white dark:bg-[#121215] border border-neutral-200 dark:border-neutral-800 p-4 sm:p-5 space-y-3">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="font-display text-2xl font-bold text-neutral-950 dark:text-white">
              Répertoire annuel
            </h2>
            <span className="text-xs text-neutral-500 dark:text-neutral-400">
              Tri : {sortMode === 'titre' ? 'A–Z' : 'Numéro'}
            </span>
          </div>

          <label className="relative block">
            <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={repSearch}
              onChange={(e) => setRepSearch(e.target.value)}
              placeholder="Filtrer le répertoire..."
              className="w-full min-h-[44px] pl-9 pr-3 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#1b1b1f] text-sm text-neutral-950 dark:text-white focus:outline-none focus:border-[#eab308]"
            />
          </label>

          {sortedRepertoire.length === 0 ? (
            <p className="py-6 text-sm text-neutral-500 dark:text-neutral-400">
              {repertoire.length === 0
                ? 'Le répertoire du Google Sheet est vide pour le moment.'
                : 'Aucun morceau ne correspond au filtre.'}
            </p>
          ) : (
            <ul ref={repListRef} className="space-y-1.5 max-h-[420px] overflow-y-auto pr-1">
              {sortedRepertoire.map((p) => {
                const placedLabels = getPlacedPartLabels(p);
                const isPlaced = placedLabels.length > 0;
                const typeConfig = getPieceTypeConfig(p.typeMorceau);
                const isStandard = typeConfig.value === 'standard';
                return (
                  <li
                    key={p.id}
                    data-rep-pid={p.id}
                    className={`rounded-xl border px-3 py-2 flex items-center justify-between gap-2.5 transition ${typeConfig.cardClass}`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <span
                        className={`font-mono-num text-xs font-bold min-w-[28px] shrink-0 ${
                          isStandard
                            ? 'text-[#ca8a04] dark:text-[#facc15]'
                            : 'text-neutral-900 dark:text-[#facc15]'
                        }`}
                      >
                        #{p.numero}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                          <div className="text-sm font-semibold text-neutral-950 dark:text-white truncate max-w-full">
                            {p.titre}
                          </div>
                          {typeConfig.badgeLabel && (
                            <span
                              className={`text-[11px] font-medium px-2 py-0.5 rounded-full whitespace-nowrap shrink-0 leading-tight ${typeConfig.badgeClass}`}
                            >
                              {typeConfig.badgeLabel}
                            </span>
                          )}
                          {isPlaced && (
                            <span
                              title={`Déjà présent dans ${placedLabels.join(', ')}`}
                              className="text-[10px] font-mono-num font-bold px-1.5 py-0.5 rounded-md bg-white/80 text-amber-950 dark:bg-[#facc15]/20 dark:text-[#facc15] border border-[#eab308]/60 whitespace-nowrap shrink-0 leading-none"
                            >
                              {placedLabels.join(' · ')}
                            </span>
                          )}
                        </div>
                        {p.style && (
                          <div className={`text-xs truncate ${typeConfig.metaClass}`}>
                            {p.style}
                          </div>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={(e) =>
                        addItemToActiveSet(
                          { id: p.id, numero: p.numero, titre: p.titre },
                          e.currentTarget.closest('li[data-rep-pid]') as HTMLElement | null
                        )
                      }
                      title={
                        isPlaced
                          ? `Déjà dans ${placedLabels.join(', ')} — cliquer pour ajouter à ${activeSet.name}`
                          : `Ajouter à ${activeSet.name}`
                      }
                      aria-label={
                        isPlaced
                          ? `${p.titre} déjà dans ${placedLabels.join(', ')} — ajouter encore à ${activeSet.name}`
                          : `Ajouter ${p.titre} à ${activeSet.name}`
                      }
                      className={`min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl transition shrink-0 ${
                        isPlaced
                          ? 'bg-[#facc15] text-[#0a0a0b] border border-[#eab308] hover:bg-[#eab308] shadow-sm'
                          : isStandard
                          ? 'bg-neutral-100 dark:bg-[#1b1b1f] text-neutral-900 dark:text-[#facc15] hover:bg-[#facc15] hover:text-[#0a0a0b]'
                          : 'bg-white/75 dark:bg-[#1b1b1f] border border-black/15 dark:border-neutral-700 text-neutral-900 dark:text-[#facc15] hover:bg-[#facc15] hover:border-[#eab308] hover:text-[#0a0a0b]'
                      }`}
                    >
                      <Plus className="w-4 h-4 stroke-[2.5]" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>

      {activePdf && (
        <PdfViewerModal
          title={activePdf.title}
          numero={activePdf.numero}
          pieceId={activePdf.pieceId}
          pupitreLabel={activePdf.pupitreLabel}
          url={activePdf.url}
          paroles={
            (
              repertoire.find((p) => p.id === activePdf.pieceId) ??
              repertoire.find((p) => p.numero === activePdf.numero)
            )?.paroles || ''
          }
          audioUrl={
            (
              repertoire.find((p) => p.id === activePdf.pieceId) ??
              repertoire.find((p) => p.numero === activePdf.numero)
            )?.audioUrl || ''
          }
          initialZoom={pdfZoom}
          isCached={isPdfCachedInSet(cachedUrls, activePdf.url, {
            pieceId: activePdf.pieceId,
            pupitre: activePdf.pupitreLabel,
          })}
          onCacheToggle={onCacheToggle}
          onPdfCached={onPdfCached}
          onClose={() => setActivePdf(null)}
        />
      )}

      {activeLyrics && (() => {
        const piece =
          repertoire.find((p) => p.id === activeLyrics.pieceId) ??
          repertoire.find((p) => p.numero === activeLyrics.numero);
        const match = piece
          ? findPartitionUrlForPupitre(piece.partitions, pupitrePrincipal, pupitreSecondaire)
          : null;
        return (
          <LyricsViewerModal
            pieceId={piece?.id || activeLyrics.pieceId}
            title={activeLyrics.title}
            numero={activeLyrics.numero}
            paroles={activeLyrics.paroles}
            audioUrl={piece?.audioUrl || ''}
            onOpenPartition={
              piece && match
                ? () => {
                    setActiveLyrics(null);
                    setActivePdf({
                      title: piece.titre,
                      numero: piece.numero,
                      pieceId: piece.id,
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
