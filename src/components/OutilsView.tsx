import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  Check,
  ClipboardCheck,
  Clock,
  Copy,
  Dices,
  ExternalLink,
  FileMusic,
  Globe,
  IdCard,
  Mail,
  MessageCircle,
  Mic,
  MicOff,
  Minus,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Share2,
  Shuffle,
  Timer,
  Volume2,
  VolumeX,
  WifiOff,
  X,
} from 'lucide-react';
import {
  BAND_BUSINESS_CARD,
  BAND_ENGAGEMENT_FORM_URL,
  BAND_VCARD_URL,
  findPartitionUrlForPupitre,
  getPieceTypeConfig,
  normalizePieceType,
  PIECE_TYPES,
} from '../lib/constants';
import { isPdfCachedInSet, type PdfCacheMeta } from '../lib/pdfCache';
import {
  detectPitchAutocorrelation,
  frequencyToNoteInfo,
  getActiveTranspositionForInstrument,
  getDefaultTunerInstrumentForPupitre,
  getTimeSignatureConfig,
  getTranspositionSemitones,
  getTunerInstrumentConfig,
  loadOutilsPrefs,
  saveOutilsPrefs,
  TIME_SIGNATURES,
  TUNER_INSTRUMENTS,
  type NoteReading,
  type OutilsPreferences,
  type TimeSignatureId,
  type TranspositionKey,
  type TunerInstrumentId,
} from '../lib/outilsAudio';
import { useWakeLock } from '../lib/useWakeLock';
import type { StageTimerController } from '../lib/useStageTimer';
import type { PieceType, RepertoirePiece } from '../types';
import { AudioPlayButton } from './AudioPlayButton';
import { PdfViewerModal } from './PdfViewerModal';

type ToolId = 'metronome' | 'accordeur' | 'chrono' | 'tirage' | 'carte';

interface OutilsViewProps {
  repertoire: RepertoirePiece[];
  pupitrePrincipal: string;
  pupitreSecondaire?: string;
  pdfZoom: number;
  cachedUrls: Set<string>;
  onCacheToggle: (url: string, currentlyCached: boolean, meta?: PdfCacheMeta) => Promise<void>;
  onPdfCached: () => Promise<void> | void;
  stageTimer: StageTimerController;
  isOnline: boolean;
}

function formatElapsed(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function arcPoint(cx: number, cy: number, r: number, cents: number): { x: number; y: number } {
  const deg = 90 - (cents / 50) * 90;
  const rad = (deg * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy - r * Math.sin(rad),
  };
}

function describeArc(cx: number, cy: number, r: number, startCents: number, endCents: number): string {
  const s = arcPoint(cx, cy, r, startCents);
  const e = arcPoint(cx, cy, r, endCents);
  return `M ${s.x.toFixed(2)} ${s.y.toFixed(2)} A ${r} ${r} 0 0 1 ${e.x.toFixed(2)} ${e.y.toFixed(2)}`;
}

const TIMER_PRESETS_MIN = [15, 20, 30, 45];

export const OutilsView: React.FC<OutilsViewProps> = ({
  repertoire,
  pupitrePrincipal,
  pupitreSecondaire,
  pdfZoom,
  cachedUrls,
  onCacheToggle,
  onPdfCached,
  stageTimer,
  isOnline,
}) => {
  const [activeTool, setActiveTool] = useState<ToolId | null>(null);
  const [outilsPrefs, setOutilsPrefs] = useState<OutilsPreferences>(() => loadOutilsPrefs());
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [offlineEngagementNotice, setOfflineEngagementNotice] = useState(false);
  const [cardLinkNotice, setCardLinkNotice] = useState<string>('');
  const copiedTimerRef = useRef<number | null>(null);

  const handleCopyText = useCallback(async (text: string, key: string) => {
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      setCopiedKey(key);
      if (copiedTimerRef.current !== null) window.clearTimeout(copiedTimerRef.current);
      copiedTimerRef.current = window.setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 2200);
    } catch {
      setCardLinkNotice('Impossible de copier automatiquement sur cet appareil.');
    }
  }, []);

  const handleShareCard = useCallback(async () => {
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: 'Les Ziiics — Carte de visite',
          text: `${BAND_BUSINESS_CARD.name} · ${BAND_BUSINESS_CARD.tagline}`,
          url: BAND_VCARD_URL,
        });
        return;
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return;
      }
    }
    await handleCopyText(BAND_VCARD_URL, 'vcard');
  }, [handleCopyText]);

  useEffect(() => {
    if (isOnline) {
      setOfflineEngagementNotice(false);
      setCardLinkNotice('');
    }
  }, [isOnline]);

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current !== null) window.clearTimeout(copiedTimerRef.current);
    };
  }, []);

  const updateOutilsPrefs = useCallback((patch: Partial<OutilsPreferences>) => {
    setOutilsPrefs((prev) => {
      const next: OutilsPreferences = {
        ...prev,
        ...patch,
        tunerTranspositionByInstrument: patch.tunerTranspositionByInstrument
          ? { ...prev.tunerTranspositionByInstrument, ...patch.tunerTranspositionByInstrument }
          : prev.tunerTranspositionByInstrument,
      };
      saveOutilsPrefs(next);
      return next;
    });
  }, []);

  // =========================================================================
  // 1. MÉTRONOME & TAP TEMPO
  // =========================================================================
  const [metroRunning, setMetroRunning] = useState(false);
  const [currentBeat, setCurrentBeat] = useState<number>(-1);
  const [beatAccent, setBeatAccent] = useState<number>(0);
  const [flashPulse, setFlashPulse] = useState<number>(0);
  const metroAudioCtxRef = useRef<AudioContext | null>(null);
  const metroTimerRef = useRef<number | null>(null);
  const metroNextNoteTimeRef = useRef<number>(0);
  const metroBeatIndexRef = useRef<number>(0);
  const metroUiTimersRef = useRef<number[]>([]);
  const tapTimesRef = useRef<number[]>([]);
  const bpmRef = useRef<number>(outilsPrefs.bpm);
  const timeSigRef = useRef<TimeSignatureId>(outilsPrefs.timeSignature);
  const soundEnabledRef = useRef<boolean>(outilsPrefs.soundEnabled);

  useEffect(() => {
    bpmRef.current = outilsPrefs.bpm;
  }, [outilsPrefs.bpm]);

  useEffect(() => {
    timeSigRef.current = outilsPrefs.timeSignature;
  }, [outilsPrefs.timeSignature]);

  useEffect(() => {
    soundEnabledRef.current = outilsPrefs.soundEnabled;
  }, [outilsPrefs.soundEnabled]);

  const stopMetronome = useCallback(() => {
    if (metroTimerRef.current !== null) {
      window.clearTimeout(metroTimerRef.current);
      metroTimerRef.current = null;
    }
    for (const id of metroUiTimersRef.current) {
      window.clearTimeout(id);
    }
    metroUiTimersRef.current = [];
    setMetroRunning(false);
    setCurrentBeat(-1);
    setBeatAccent(0);
  }, []);

  const scheduleMetroClick = useCallback((time: number, accent: number) => {
    const ctx = metroAudioCtxRef.current;
    if (!ctx || !soundEnabledRef.current) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = accent === 2 ? 'triangle' : 'sine';
    const freq = accent === 2 ? 1280 : accent === 1 ? 920 : 680;
    const peak = accent === 2 ? 0.55 : accent === 1 ? 0.34 : 0.2;
    osc.frequency.setValueAtTime(freq, time);
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.exponentialRampToValueAtTime(peak, time + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.055);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(time);
    osc.stop(time + 0.065);
  }, []);

  const startMetronome = useCallback(async () => {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    if (!metroAudioCtxRef.current || metroAudioCtxRef.current.state === 'closed') {
      metroAudioCtxRef.current = new AudioCtx();
    }
    const ctx = metroAudioCtxRef.current;
    if (ctx.state === 'suspended') {
      try {
        await ctx.resume();
      } catch {
        // ignore resume errors
      }
    }

    metroBeatIndexRef.current = 0;
    metroNextNoteTimeRef.current = ctx.currentTime + 0.04;
    setMetroRunning(true);

    const lookaheadMs = 25;
    const scheduleAheadSec = 0.1;

    const scheduler = () => {
      const activeCtx = metroAudioCtxRef.current;
      if (!activeCtx) return;
      while (metroNextNoteTimeRef.current < activeCtx.currentTime + scheduleAheadSec) {
        const sig = getTimeSignatureConfig(timeSigRef.current);
        const beatIdx = metroBeatIndexRef.current % sig.beats;
        const accent = sig.accents[beatIdx] ?? 0;
        const noteTime = metroNextNoteTimeRef.current;

        scheduleMetroClick(noteTime, accent);

        const delayMs = Math.max(0, (noteTime - activeCtx.currentTime) * 1000);
        const uiTimer = window.setTimeout(() => {
          setCurrentBeat(beatIdx);
          setBeatAccent(accent);
          setFlashPulse((p) => p + 1);
          metroUiTimersRef.current = metroUiTimersRef.current.filter((t) => t !== uiTimer);
        }, delayMs);
        metroUiTimersRef.current.push(uiTimer);

        const secondsPerBeat = 60 / bpmRef.current / sig.clickRate;
        metroNextNoteTimeRef.current += secondsPerBeat;
        metroBeatIndexRef.current = (beatIdx + 1) % sig.beats;
      }
      metroTimerRef.current = window.setTimeout(scheduler, lookaheadMs);
    };

    scheduler();
  }, [scheduleMetroClick]);

  const handleToggleMetronome = useCallback(() => {
    if (metroRunning) stopMetronome();
    else void startMetronome();
  }, [metroRunning, startMetronome, stopMetronome]);

  const handleSetBpm = useCallback(
    (nextVal: number) => {
      const clamped = Math.max(40, Math.min(220, Math.round(nextVal)));
      updateOutilsPrefs({ bpm: clamped });
    },
    [updateOutilsPrefs]
  );

  const handleTapTempo = useCallback(() => {
    const now = performance.now();
    const history = tapTimesRef.current;
    if (history.length > 0 && now - history[history.length - 1] > 2500) {
      history.length = 0;
    }
    history.push(now);
    if (history.length > 7) history.shift();
    if (history.length >= 2) {
      let sum = 0;
      for (let i = 1; i < history.length; i += 1) {
        sum += history[i] - history[i - 1];
      }
      const avgMs = sum / (history.length - 1);
      if (avgMs > 0) {
        handleSetBpm(60000 / avgMs);
      }
    }
  }, [handleSetBpm]);

  // =========================================================================
  // 2. ACCORDEUR CHROMATIQUE (MICRO UNIQUEMENT)
  // =========================================================================
  const [tunerActive, setTunerActive] = useState(false);
  const [tunerError, setTunerError] = useState<string>('');
  const [tunerReading, setTunerReading] = useState<NoteReading | null>(null);
  const [smoothedCents, setSmoothedCents] = useState<number>(0);
  const [signalActive, setSignalActive] = useState<boolean>(false);

  const tunerStreamRef = useRef<MediaStream | null>(null);
  const tunerAudioCtxRef = useRef<AudioContext | null>(null);
  const tunerAnalyserRef = useRef<AnalyserNode | null>(null);
  const tunerRafRef = useRef<number | null>(null);
  const tunerBufferRef = useRef<Float32Array<ArrayBuffer> | null>(null);
  const tunerSmoothedFreqRef = useRef<number | null>(null);
  const tunerLastSignalAtRef = useRef<number>(0);
  const activeTunerInstrument: TunerInstrumentId = outilsPrefs.tunerInstrumentCustomized
    ? outilsPrefs.tunerInstrument
    : getDefaultTunerInstrumentForPupitre(pupitrePrincipal);

  const activeTransposition = getActiveTranspositionForInstrument(
    outilsPrefs,
    activeTunerInstrument
  );

  const tunerRefA4Ref = useRef<number>(outilsPrefs.tunerRefA4);
  const tunerInstRef = useRef<TunerInstrumentId>(activeTunerInstrument);
  const tunerTransRef = useRef<TranspositionKey>(activeTransposition);

  useEffect(() => {
    tunerRefA4Ref.current = outilsPrefs.tunerRefA4;
    tunerInstRef.current = activeTunerInstrument;
    tunerTransRef.current = activeTransposition;
  }, [outilsPrefs.tunerRefA4, activeTunerInstrument, activeTransposition]);

  const stopTuner = useCallback(() => {
    if (tunerRafRef.current !== null) {
      window.cancelAnimationFrame(tunerRafRef.current);
      tunerRafRef.current = null;
    }
    if (tunerStreamRef.current) {
      tunerStreamRef.current.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // ignore
        }
      });
      tunerStreamRef.current = null;
    }
    if (tunerAudioCtxRef.current && tunerAudioCtxRef.current.state !== 'closed') {
      tunerAudioCtxRef.current.close().catch(() => {});
    }
    tunerAudioCtxRef.current = null;
    tunerAnalyserRef.current = null;
    tunerBufferRef.current = null;
    tunerSmoothedFreqRef.current = null;
    setTunerActive(false);
    setSignalActive(false);
    setTunerReading(null);
    setSmoothedCents(0);
  }, []);

  const startTuner = useCallback(async () => {
    setTunerError('');
    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
      setTunerError('Microphone non supporté sur ce navigateur.');
      return;
    }
    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false,
          },
        });
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      }
      tunerStreamRef.current = stream;

      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 4096;
      analyser.smoothingTimeConstant = 0;
      source.connect(analyser);

      tunerAudioCtxRef.current = ctx;
      tunerAnalyserRef.current = analyser;
      tunerBufferRef.current = new Float32Array(new ArrayBuffer(analyser.fftSize * 4));
      tunerSmoothedFreqRef.current = null;
      setTunerActive(true);

      const loop = () => {
        const an = tunerAnalyserRef.current;
        const buf = tunerBufferRef.current;
        const ac = tunerAudioCtxRef.current;
        if (!an || !buf || !ac) return;

        an.getFloatTimeDomainData(buf);
        const freq = detectPitchAutocorrelation(buf, ac.sampleRate, 0.012);
        const now = performance.now();

        if (freq !== null) {
          tunerLastSignalAtRef.current = now;
          const prev = tunerSmoothedFreqRef.current;
          // Smooth gently unless jumping to a different note
          const nextFreq =
            prev === null || Math.abs(12 * Math.log2(freq / prev)) > 0.8
              ? freq
              : prev * 0.72 + freq * 0.28;
          tunerSmoothedFreqRef.current = nextFreq;

          const semitones = getTranspositionSemitones(tunerInstRef.current, tunerTransRef.current);
          const info = frequencyToNoteInfo(nextFreq, tunerRefA4Ref.current, semitones);
          setTunerReading(info);
          setSmoothedCents((c) => c * 0.6 + info.cents * 0.4);
          setSignalActive(true);
        } else if (now - tunerLastSignalAtRef.current > 650) {
          setSignalActive(false);
        }

        tunerRafRef.current = window.requestAnimationFrame(loop);
      };

      tunerRafRef.current = window.requestAnimationFrame(loop);
    } catch {
      stopTuner();
      setTunerError('Accès au microphone refusé ou indisponible. Vérifiez les autorisations du navigateur.');
    }
  }, [stopTuner]);

  const handleToggleTuner = useCallback(() => {
    if (tunerActive) stopTuner();
    else void startTuner();
  }, [startTuner, stopTuner, tunerActive]);

  const handleSelectInstrument = useCallback(
    (instId: TunerInstrumentId) => {
      updateOutilsPrefs({ tunerInstrument: instId, tunerInstrumentCustomized: true });
      if (tunerSmoothedFreqRef.current !== null) {
        const trans =
          instId === 'trombone'
            ? outilsPrefs.tunerTranspositionByInstrument.trombone
            : instId === 'souba'
            ? outilsPrefs.tunerTranspositionByInstrument.souba
            : getTunerInstrumentConfig(instId).defaultTransposition;
        const info = frequencyToNoteInfo(
          tunerSmoothedFreqRef.current,
          outilsPrefs.tunerRefA4,
          getTranspositionSemitones(instId, trans)
        );
        setTunerReading(info);
      }
    },
    [outilsPrefs, updateOutilsPrefs]
  );

  const handleSelectTransposition = useCallback(
    (trans: 'UT' | 'SI♭') => {
      const instId = activeTunerInstrument;
      if (instId !== 'trombone' && instId !== 'souba') return;
      updateOutilsPrefs({
        tunerInstrument: instId,
        tunerInstrumentCustomized: true,
        tunerTranspositionByInstrument: {
          ...outilsPrefs.tunerTranspositionByInstrument,
          [instId]: trans,
        },
      });
      if (tunerSmoothedFreqRef.current !== null) {
        const info = frequencyToNoteInfo(
          tunerSmoothedFreqRef.current,
          outilsPrefs.tunerRefA4,
          getTranspositionSemitones(instId, trans)
        );
        setTunerReading(info);
      }
    },
    [activeTunerInstrument, outilsPrefs, updateOutilsPrefs]
  );

  // =========================================================================
  // 3. CHRONOMÈTRE DE SET / MINUTEUR DE PARTIE (PARTAGÉ AVEC MODE SCÈNE)
  // =========================================================================
  const {
    mode: timerMode,
    setMode: setTimerMode,
    chronoRunning,
    chronoElapsedMs,
    toggleChrono: handleChronoToggle,
    resetChrono: handleChronoReset,
    countdownDurationMin,
    countdownRemainingMs,
    countdownRunning,
    countdownDone,
    applyCountdownMinutes,
    toggleCountdown: handleCountdownToggle,
    resetCountdown: handleCountdownReset,
  } = stageTimer;

  // =========================================================================
  // 4. TIRAGE ALÉATOIRE (« MORCEAU SURPRISE » / « RAPPEL »)
  // =========================================================================
  const [randomFilter, setRandomFilter] = useState<'tous' | PieceType>('tous');
  const [drawnIds, setDrawnIds] = useState<string[]>([]);
  const [pickedPieceId, setPickedPieceId] = useState<string | null>(null);
  const [drawPulse, setDrawPulse] = useState<number>(0);
  const [openPdfState, setOpenPdfState] = useState<{
    title: string;
    numero: number;
    pieceId: string;
    pupitreLabel: string;
    url: string;
  } | null>(null);

  const filteredPool = useMemo(() => {
    if (randomFilter === 'tous') return repertoire;
    return repertoire.filter((p) => normalizePieceType(p.typeMorceau) === randomFilter);
  }, [randomFilter, repertoire]);

  const availablePool = useMemo(() => {
    if (!outilsPrefs.randomExcludeDrawn) return filteredPool;
    const set = new Set(drawnIds);
    return filteredPool.filter((p) => !set.has(p.id));
  }, [drawnIds, filteredPool, outilsPrefs.randomExcludeDrawn]);

  const pickedPiece = useMemo(
    () => (pickedPieceId ? repertoire.find((p) => p.id === pickedPieceId) ?? null : null),
    [pickedPieceId, repertoire]
  );

  const pickedMatch = useMemo(() => {
    if (!pickedPiece) return null;
    return findPartitionUrlForPupitre(pickedPiece.partitions, pupitrePrincipal, pupitreSecondaire);
  }, [pickedPiece, pupitrePrincipal, pupitreSecondaire]);

  const handleDrawRandom = useCallback(() => {
    if (availablePool.length === 0) return;
    let candidates = availablePool;
    if (!outilsPrefs.randomExcludeDrawn && candidates.length > 1 && pickedPieceId) {
      const others = candidates.filter((p) => p.id !== pickedPieceId);
      if (others.length > 0) candidates = others;
    }
    const chosen = candidates[Math.floor(Math.random() * candidates.length)];
    setPickedPieceId(chosen.id);
    setDrawPulse((n) => n + 1);
    if (outilsPrefs.randomExcludeDrawn) {
      setDrawnIds((prev) => (prev.includes(chosen.id) ? prev : [...prev, chosen.id]));
    }
  }, [availablePool, outilsPrefs.randomExcludeDrawn, pickedPieceId]);

  const drawnInFilterCount = useMemo(() => {
    const ids = new Set(drawnIds);
    return filteredPool.filter((p) => ids.has(p.id)).length;
  }, [drawnIds, filteredPool]);

  // Keep screen awake when a live tool is running
  useWakeLock(metroRunning || tunerActive || chronoRunning || countdownRunning);

  // Clean up audio & mic resources when closing modal or unmounting
  const closeTool = useCallback(() => {
    stopMetronome();
    stopTuner();
    setActiveTool(null);
  }, [stopMetronome, stopTuner]);

  useEffect(() => {
    return () => {
      stopMetronome();
      if (metroAudioCtxRef.current && metroAudioCtxRef.current.state !== 'closed') {
        metroAudioCtxRef.current.close().catch(() => {});
      }
      stopTuner();
    };
  }, [stopMetronome, stopTuner]);

  useEffect(() => {
    if (!activeTool) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !openPdfState) closeTool();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeTool, closeTool, openPdfState]);

  const activeSigConfig = getTimeSignatureConfig(outilsPrefs.timeSignature);
  const activeInstConfig = getTunerInstrumentConfig(activeTunerInstrument);

  // Tuner status styling
  const absCents = Math.abs(tunerReading?.cents ?? 0);
  const isInTune = signalActive && tunerReading !== null && absCents <= 6;
  const isNearTune = signalActive && tunerReading !== null && absCents > 6 && absCents <= 25;
  const centsColorClass = !signalActive || !tunerReading
    ? 'text-neutral-400 dark:text-neutral-500'
    : isInTune
    ? 'text-emerald-600 dark:text-emerald-400'
    : isNearTune
    ? 'text-amber-600 dark:text-amber-400'
    : 'text-rose-600 dark:text-rose-400';

  const countdownTotalMs = countdownDurationMin * 60 * 1000;
  const countdownRatio =
    countdownTotalMs > 0 ? Math.max(0, Math.min(1, countdownRemainingMs / countdownTotalMs)) : 0;

  return (
    <div className="space-y-5">
      {/* Sober header matching Les Ziiics aesthetic */}
      <div className="space-y-1">
        <h1 className="font-display text-3xl sm:text-4xl font-extrabold tracking-tight text-neutral-950 dark:text-white leading-none">
          Outils
        </h1>
        <p className="text-xs sm:text-sm text-neutral-600 dark:text-neutral-400">
          Utilitaires scène, répétition &amp; liens du groupe
        </p>
      </div>

      {/* Responsive Tool Grid (2 cols mobile, 3 cols desktop) */}
      <div className="grid grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">
        <button
          type="button"
          onClick={() => setActiveTool('metronome')}
          className="group text-left rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#121215] p-4 sm:p-5 flex flex-col justify-between gap-4 min-h-[152px] hover:border-[#eab308] active:scale-[0.98] transition"
        >
          <div className="w-11 h-11 rounded-xl bg-[#facc15] text-[#0a0a0b] flex items-center justify-center shrink-0">
            <Activity className="w-5 h-5 stroke-[2.25]" />
          </div>
          <div className="space-y-1">
            <h2 className="font-display text-lg sm:text-xl font-bold text-neutral-950 dark:text-white leading-tight">
              Métronome
            </h2>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 leading-snug">
              Tap Tempo · <span className="font-mono-num">{outilsPrefs.bpm} BPM</span> · {outilsPrefs.timeSignature}
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setActiveTool('accordeur')}
          className="group text-left rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#121215] p-4 sm:p-5 flex flex-col justify-between gap-4 min-h-[152px] hover:border-[#eab308] active:scale-[0.98] transition"
        >
          <div className="w-11 h-11 rounded-xl bg-[#0a0a0b] text-[#facc15] dark:bg-[#facc15] dark:text-[#0a0a0b] flex items-center justify-center shrink-0">
            <Mic className="w-5 h-5 stroke-[2.25]" />
          </div>
          <div className="space-y-1">
            <h2 className="font-display text-lg sm:text-xl font-bold text-neutral-950 dark:text-white leading-tight">
              Accordeur
            </h2>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 leading-snug">
              Micro · LA4 <span className="font-mono-num">{outilsPrefs.tunerRefA4} Hz</span>
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setActiveTool('chrono')}
          className="group text-left rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#121215] p-4 sm:p-5 flex flex-col justify-between gap-4 min-h-[152px] hover:border-[#eab308] active:scale-[0.98] transition"
        >
          <div className="w-11 h-11 rounded-xl bg-neutral-100 dark:bg-neutral-800 text-neutral-900 dark:text-[#facc15] flex items-center justify-center shrink-0">
            <Timer className="w-5 h-5 stroke-[2.25]" />
          </div>
          <div className="space-y-1">
            <h2 className="font-display text-lg sm:text-xl font-bold text-neutral-950 dark:text-white leading-tight">
              Chrono &amp; Minuteur
            </h2>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 leading-snug">
              Durée de set &amp; rappel scène
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setActiveTool('tirage')}
          className="group text-left rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#121215] p-4 sm:p-5 flex flex-col justify-between gap-4 min-h-[152px] hover:border-[#eab308] active:scale-[0.98] transition"
        >
          <div className="w-11 h-11 rounded-xl bg-amber-100 dark:bg-amber-950/60 text-amber-900 dark:text-[#facc15] flex items-center justify-center shrink-0">
            <Dices className="w-5 h-5 stroke-[2.25]" />
          </div>
          <div className="space-y-1">
            <h2 className="font-display text-lg sm:text-xl font-bold text-neutral-950 dark:text-white leading-tight">
              Morceau surprise
            </h2>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 leading-snug">
              Tirage aléatoire · <span className="font-mono-num">{repertoire.length}</span> titres
            </p>
          </div>
        </button>

        <a
          href={BAND_ENGAGEMENT_FORM_URL}
          target="_blank"
          rel="noopener noreferrer"
          onClick={(e) => {
            if (!isOnline) {
              e.preventDefault();
              setOfflineEngagementNotice(true);
            }
          }}
          className="group text-left rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#121215] p-4 sm:p-5 flex flex-col justify-between gap-4 min-h-[152px] hover:border-[#eab308] active:scale-[0.98] transition"
        >
          <div className="flex items-start justify-between gap-2 w-full">
            <div className="w-11 h-11 rounded-xl bg-[#facc15] text-[#0a0a0b] flex items-center justify-center shrink-0">
              <ClipboardCheck className="w-5 h-5 stroke-[2.25]" />
            </div>
            <ExternalLink className="w-4 h-4 text-neutral-400 group-hover:text-[#ca8a04] dark:group-hover:text-[#facc15] transition shrink-0 mt-1" />
          </div>
          <div className="space-y-1">
            <h2 className="font-display text-lg sm:text-xl font-bold text-neutral-950 dark:text-white leading-tight">
              Formulaire d&apos;engagement
            </h2>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 leading-snug">
              {isOnline ? 'Ouvrir · Google Forms' : 'Connexion requise · Hors ligne'}
            </p>
          </div>
        </a>

        <button
          type="button"
          onClick={() => {
            setCardLinkNotice('');
            setActiveTool('carte');
          }}
          className="group text-left rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#121215] p-4 sm:p-5 flex flex-col justify-between gap-4 min-h-[152px] hover:border-[#eab308] active:scale-[0.98] transition"
        >
          <div className="w-11 h-11 rounded-xl bg-[#0a0a0b] text-[#facc15] dark:bg-[#facc15] dark:text-[#0a0a0b] flex items-center justify-center shrink-0">
            <IdCard className="w-5 h-5 stroke-[2.25]" />
          </div>
          <div className="space-y-1">
            <h2 className="font-display text-lg sm:text-xl font-bold text-neutral-950 dark:text-white leading-tight">
              Carte de visite
            </h2>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 leading-snug">
              Infos, contact &amp; réseaux
            </p>
          </div>
        </button>
      </div>

      {/* Offline notice when tapping Formulaire d'engagement offline */}
      {offlineEngagementNotice && (
        <div
          role="alert"
          className="rounded-2xl border border-amber-400/70 bg-amber-50 dark:bg-amber-950/35 p-4 space-y-3"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0">
              <WifiOff className="w-4 h-4 text-amber-700 dark:text-[#facc15] shrink-0 mt-0.5" />
              <div className="min-w-0 space-y-1">
                <p className="text-sm font-bold text-neutral-950 dark:text-white">
                  Connexion Internet requise
                </p>
                <p className="text-xs text-neutral-700 dark:text-neutral-300 leading-relaxed">
                  Le formulaire d&apos;engagement est hébergé sur Google Forms et ne peut pas se charger hors ligne. Reconnectez-vous pour y accéder ou copiez le lien pour plus tard.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setOfflineEngagementNotice(false)}
              aria-label="Fermer le message"
              className="min-h-[34px] min-w-[34px] rounded-lg flex items-center justify-center text-neutral-600 dark:text-neutral-300 hover:bg-amber-200/50 dark:hover:bg-neutral-800 shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                void handleCopyText(BAND_ENGAGEMENT_FORM_URL, 'engagement');
              }}
              className="min-h-[38px] px-3.5 rounded-xl bg-[#0a0a0b] text-[#facc15] dark:bg-[#facc15] dark:text-[#0a0a0b] text-xs font-bold inline-flex items-center gap-1.5"
            >
              {copiedKey === 'engagement' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedKey === 'engagement' ? 'Lien copié' : 'Copier le lien'}</span>
            </button>
            <a
              href={BAND_ENGAGEMENT_FORM_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[38px] px-3.5 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#121215] text-xs font-semibold text-neutral-900 dark:text-neutral-100 inline-flex items-center gap-1.5"
            >
              <span>Essayer d&apos;ouvrir</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        </div>
      )}

      {/* Tool Panel Modal */}
      {activeTool && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={
            activeTool === 'metronome'
              ? 'Métronome'
              : activeTool === 'accordeur'
              ? 'Accordeur chromatique'
              : activeTool === 'chrono'
              ? 'Chronomètre et Minuteur'
              : activeTool === 'carte'
              ? 'Carte de visite virtuelle'
              : 'Morceau surprise'
          }
          className="fixed inset-0 z-50 flex flex-col sm:items-center sm:justify-center bg-black/70 backdrop-blur-xs sm:p-4"
        >
          <div className="flex flex-col w-full h-full sm:h-auto sm:max-h-[90vh] sm:max-w-lg bg-[#f4f4f2] dark:bg-[#0a0a0b] sm:rounded-3xl sm:border sm:border-neutral-200 sm:dark:border-neutral-800 overflow-hidden shadow-2xl">
            {/* Modal Top Bar */}
            <div className="shrink-0 flex items-center justify-between gap-2 px-4 py-3 bg-white dark:bg-[#121215] border-b border-neutral-200 dark:border-neutral-800 pt-safe">
              <button
                type="button"
                onClick={closeTool}
                className="min-h-[40px] px-3 rounded-xl inline-flex items-center gap-1.5 text-sm font-semibold text-neutral-800 dark:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Retour</span>
              </button>
              <h2 className="font-display text-lg font-bold text-neutral-950 dark:text-white truncate">
                {activeTool === 'metronome'
                  ? 'Métronome'
                  : activeTool === 'accordeur'
                  ? 'Accordeur'
                  : activeTool === 'chrono'
                  ? 'Chrono & Minuteur'
                  : activeTool === 'carte'
                  ? 'Carte de visite'
                  : 'Morceau surprise'}
              </h2>
              <button
                type="button"
                onClick={closeTool}
                aria-label="Fermer l’outil"
                className="min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Scrollable Body */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
              {/* -------------------- 1. MÉTRONOME -------------------- */}
              {activeTool === 'metronome' && (
                <>
                  {/* Strong Visual Flash Display + Immediate Start/Stop Button at Top */}
                  <div className="flex items-stretch gap-3">
                    <div
                      key={flashPulse}
                      className={`flex-1 min-w-0 rounded-3xl border-2 px-4 py-4 text-center transition-colors duration-75 flex flex-col justify-center ${
                        metroRunning && currentBeat >= 0
                          ? beatAccent === 2
                            ? 'bg-[#facc15] border-[#eab308] text-[#0a0a0b]'
                            : beatAccent === 1
                            ? 'bg-amber-200 dark:bg-amber-500/80 border-amber-400 text-[#0a0a0b]'
                            : 'bg-neutral-900 dark:bg-neutral-800 border-neutral-700 text-[#facc15]'
                          : 'bg-[#0a0a0b] border-neutral-800 text-white'
                      }`}
                    >
                      <div className="text-[11px] font-bold uppercase tracking-widest opacity-75">
                        {metroRunning ? `Temps · ${activeSigConfig.label}` : `Prêt · ${activeSigConfig.label}`}
                      </div>
                      <div className="font-mono-num text-5xl sm:text-6xl font-extrabold leading-none my-1.5">
                        {metroRunning && currentBeat >= 0 ? currentBeat + 1 : '—'}
                      </div>
                      <div className="flex flex-wrap items-center justify-center gap-1.5 mt-1.5">
                        {Array.from({ length: activeSigConfig.beats }).map((_, idx) => {
                          const isCur = metroRunning && currentBeat === idx;
                          const accent = activeSigConfig.accents[idx] ?? 0;
                          return (
                            <span
                              key={idx}
                              className={`h-2.5 rounded-full transition-all ${
                                isCur
                                  ? accent === 2
                                    ? 'w-6 bg-[#0a0a0b]'
                                    : 'w-5 bg-[#facc15]'
                                  : accent === 2
                                  ? 'w-3 bg-current opacity-50'
                                  : accent === 1
                                  ? 'w-2.5 bg-current opacity-35'
                                  : 'w-2 bg-current opacity-20'
                              }`}
                            />
                          );
                        })}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={handleToggleMetronome}
                      className={`w-[104px] sm:w-[120px] shrink-0 rounded-3xl text-sm font-extrabold flex flex-col items-center justify-center gap-1.5 active:scale-[0.97] transition ${
                        metroRunning
                          ? 'bg-rose-600 text-white hover:bg-rose-700'
                          : 'bg-[#facc15] text-[#0a0a0b] hover:bg-[#eab308]'
                      }`}
                    >
                      {metroRunning ? (
                        <>
                          <Pause className="w-6 h-6 fill-current" />
                          <span>Arrêter</span>
                        </>
                      ) : (
                        <>
                          <Play className="w-6 h-6 fill-current" />
                          <span>Démarrer</span>
                        </>
                      )}
                    </button>
                  </div>

                  {/* BPM Readout & Controls */}
                  <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#121215] p-4 space-y-4">
                    <div className="flex items-center justify-between gap-3">
                      <button
                        type="button"
                        onClick={() => handleSetBpm(outilsPrefs.bpm - 1)}
                        aria-label="Diminuer le tempo"
                        className="min-h-[48px] min-w-[48px] rounded-2xl border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-[#1b1b1f] flex items-center justify-center hover:border-[#eab308] active:scale-95 transition"
                      >
                        <Minus className="w-5 h-5" />
                      </button>
                      <div className="text-center">
                        <div className="font-mono-num text-4xl font-extrabold text-neutral-950 dark:text-white leading-none">
                          {outilsPrefs.bpm}
                        </div>
                        <div className="text-[11px] font-semibold uppercase tracking-wide text-neutral-500 dark:text-neutral-400 mt-1">
                          BPM
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleSetBpm(outilsPrefs.bpm + 1)}
                        aria-label="Augmenter le tempo"
                        className="min-h-[48px] min-w-[48px] rounded-2xl border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-[#1b1b1f] flex items-center justify-center hover:border-[#eab308] active:scale-95 transition"
                      >
                        <Plus className="w-5 h-5" />
                      </button>
                    </div>

                    <div>
                      <input
                        type="range"
                        min={40}
                        max={220}
                        step={1}
                        value={outilsPrefs.bpm}
                        onChange={(e) => handleSetBpm(Number(e.target.value))}
                        aria-label="Curseur de tempo en BPM"
                        className="w-full accent-[#facc15] cursor-pointer"
                      />
                      <div className="flex justify-between text-[10px] font-mono-num text-neutral-500 dark:text-neutral-400 mt-1">
                        <span>40</span>
                        <span>100</span>
                        <span>160</span>
                        <span>220</span>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={handleTapTempo}
                        className="min-h-[48px] rounded-xl border-2 border-neutral-900 dark:border-[#facc15] bg-white dark:bg-[#1b1b1f] text-sm font-bold text-neutral-950 dark:text-[#facc15] active:scale-[0.97] transition"
                      >
                        Tap Tempo
                      </button>
                      <button
                        type="button"
                        onClick={() => updateOutilsPrefs({ soundEnabled: !outilsPrefs.soundEnabled })}
                        aria-pressed={outilsPrefs.soundEnabled}
                        className={`min-h-[48px] rounded-xl border text-sm font-semibold inline-flex items-center justify-center gap-2 transition ${
                          outilsPrefs.soundEnabled
                            ? 'border-neutral-300 dark:border-neutral-700 bg-neutral-100 dark:bg-neutral-800 text-neutral-950 dark:text-white'
                            : 'border-dashed border-neutral-300 dark:border-neutral-700 text-neutral-500 dark:text-neutral-400'
                        }`}
                      >
                        {outilsPrefs.soundEnabled ? (
                          <>
                            <Volume2 className="w-4 h-4" />
                            <span>Son actif</span>
                          </>
                        ) : (
                          <>
                            <VolumeX className="w-4 h-4" />
                            <span>Muet</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>

                  {/* Time Signatures */}
                  <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#121215] p-4 space-y-2.5">
                    <div className="text-xs font-semibold text-neutral-600 dark:text-neutral-400">
                      Signature rythmique
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      {TIME_SIGNATURES.map((sig) => {
                        const selected = sig.id === outilsPrefs.timeSignature;
                        return (
                          <button
                            key={sig.id}
                            type="button"
                            onClick={() => {
                              updateOutilsPrefs({ timeSignature: sig.id });
                              metroBeatIndexRef.current = 0;
                            }}
                            aria-pressed={selected}
                            className={`min-h-[44px] px-2 rounded-xl border text-center transition ${
                              selected
                                ? 'bg-[#facc15] border-[#eab308] text-[#0a0a0b] font-bold'
                                : 'bg-neutral-50 dark:bg-[#1b1b1f] border-neutral-200 dark:border-neutral-800 text-neutral-800 dark:text-neutral-200 hover:border-[#eab308]/60'
                            }`}
                          >
                            <div className="font-mono-num text-sm font-bold leading-tight">
                              {sig.label}
                            </div>
                            <div className="text-[10px] opacity-75 leading-tight mt-0.5 truncate">
                              {sig.hint}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </>
              )}

              {/* -------------------- 2. ACCORDEUR (MICRO UNIQUEMENT) -------------------- */}
              {activeTool === 'accordeur' && (
                <>
                  {/* 1. Microphone Activation Button at Top */}
                  <button
                    type="button"
                    onClick={handleToggleTuner}
                    className={`w-full min-h-[50px] rounded-2xl text-base font-extrabold inline-flex items-center justify-center gap-2.5 active:scale-[0.98] transition ${
                      tunerActive
                        ? 'bg-rose-600 text-white hover:bg-rose-700'
                        : 'bg-[#facc15] text-[#0a0a0b] hover:bg-[#eab308]'
                    }`}
                  >
                    {tunerActive ? (
                      <>
                        <MicOff className="w-5 h-5" />
                        <span>Couper le micro</span>
                      </>
                    ) : (
                      <>
                        <Mic className="w-5 h-5" />
                        <span>Activer le micro</span>
                      </>
                    )}
                  </button>

                  {tunerError && (
                    <div className="rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-3.5 py-2.5 text-xs font-medium text-rose-900 dark:text-rose-200">
                      {tunerError}
                    </div>
                  )}

                  {/* 2. Semi-Circular SVG Meter + 3. Detected Note & Reference (442 Hz) */}
                  <div className="rounded-3xl border border-neutral-200 dark:border-neutral-800 bg-[#0a0a0b] text-white p-4 sm:p-5 text-center space-y-2">
                    <svg
                      viewBox="0 0 320 185"
                      className="w-full max-w-[320px] mx-auto overflow-visible"
                      role="img"
                      aria-label="Cadran d’accordage gradué de -50 à +50 cents"
                    >
                      <path
                        d={describeArc(160, 156, 118, -50, -25)}
                        fill="none"
                        stroke="#ef4444"
                        strokeWidth="16"
                        strokeLinecap="butt"
                      />
                      <path
                        d={describeArc(160, 156, 118, 25, 50)}
                        fill="none"
                        stroke="#ef4444"
                        strokeWidth="16"
                        strokeLinecap="butt"
                      />
                      <path
                        d={describeArc(160, 156, 118, -25, -6)}
                        fill="none"
                        stroke="#f59e0b"
                        strokeWidth="16"
                        strokeLinecap="butt"
                      />
                      <path
                        d={describeArc(160, 156, 118, 6, 25)}
                        fill="none"
                        stroke="#f59e0b"
                        strokeWidth="16"
                        strokeLinecap="butt"
                      />
                      <path
                        d={describeArc(160, 156, 118, -6, 6)}
                        fill="none"
                        stroke="#10b981"
                        strokeWidth="18"
                        strokeLinecap="butt"
                      />

                      {[-50, -40, -30, -20, -10, 0, 10, 20, 30, 40, 50].map((c) => {
                        const isMajor = c === -50 || c === -25 || c === 0 || c === 25 || c === 50;
                        const inner = arcPoint(160, 156, isMajor ? 96 : 102, c);
                        const outer = arcPoint(160, 156, 110, c);
                        return (
                          <line
                            key={c}
                            x1={inner.x}
                            y1={inner.y}
                            x2={outer.x}
                            y2={outer.y}
                            stroke={c === 0 ? '#10b981' : '#d4d4d8'}
                            strokeWidth={c === 0 ? 3 : 1.6}
                          />
                        );
                      })}

                      {[-50, -25, 0, 25, 50].map((c) => {
                        const pt = arcPoint(160, 156, 140, c);
                        const txt = c > 0 ? `+${c}` : String(c);
                        return (
                          <text
                            key={c}
                            x={pt.x}
                            y={pt.y + 4}
                            textAnchor="middle"
                            fontSize="11"
                            fontWeight={c === 0 ? '700' : '600'}
                            fill={c === 0 ? '#34d399' : '#a1a1aa'}
                          >
                            {txt}
                          </text>
                        );
                      })}

                      <g
                        style={{
                          transform: `rotate(${signalActive && tunerReading ? (smoothedCents / 50) * 90 : 0}deg)`,
                          transformOrigin: '160px 156px',
                          transition: 'transform 85ms linear',
                        }}
                      >
                        <line
                          x1="160"
                          y1="156"
                          x2="160"
                          y2="46"
                          stroke={
                            !signalActive || !tunerReading
                              ? '#52525b'
                              : isInTune
                              ? '#10b981'
                              : isNearTune
                              ? '#facc15'
                              : '#f87171'
                          }
                          strokeWidth="4.5"
                          strokeLinecap="round"
                        />
                        <circle
                          cx="160"
                          cy="156"
                          r="9"
                          fill="#facc15"
                          stroke="#0a0a0b"
                          strokeWidth="2.5"
                        />
                      </g>
                    </svg>

                    {/* Detected note + frequency + cents */}
                    <div className="pt-1">
                      <div className="font-display text-6xl font-extrabold leading-none tracking-tight flex items-baseline justify-center gap-1">
                        <span
                          className={
                            signalActive && tunerReading
                              ? isInTune
                                ? 'text-emerald-400'
                                : 'text-white'
                              : 'text-neutral-600'
                          }
                        >
                          {tunerReading && signalActive ? tunerReading.note : '—'}
                        </span>
                        {tunerReading && signalActive && (
                          <span className="font-mono-num text-2xl font-bold text-[#facc15]">
                            {tunerReading.octave}
                          </span>
                        )}
                      </div>

                      <div className="mt-2 flex items-center justify-center gap-4 text-sm font-mono-num">
                        <span className="text-neutral-300">
                          {tunerReading && signalActive
                            ? `${tunerReading.frequency.toFixed(1)} Hz`
                            : '— Hz'}
                        </span>
                        <span className={`font-bold ${centsColorClass}`}>
                          {tunerReading && signalActive
                            ? `${tunerReading.cents > 0 ? '+' : ''}${tunerReading.cents} cents`
                            : '0 cents'}
                        </span>
                      </div>

                      <div className="mt-1.5 min-h-[22px]">
                        {!tunerActive ? (
                          <span className="text-xs text-neutral-400">
                            Activez le micro pour accorder votre instrument
                          </span>
                        ) : !signalActive || !tunerReading ? (
                          <span className="text-xs text-[#facc15]">
                            En écoute… jouez une note tenue
                          </span>
                        ) : isInTune ? (
                          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
                            Juste
                          </span>
                        ) : tunerReading.cents < 0 ? (
                          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-500/20 text-amber-300 border border-amber-500/40">
                            Trop bas (monter)
                          </span>
                        ) : (
                          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-500/20 text-amber-300 border border-amber-500/40">
                            Trop haut (baisser)
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Reference Pitch A4 (default 442 Hz) right under the detected note */}
                  <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#121215] px-4 py-3 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-neutral-600 dark:text-neutral-400">
                        Référence (LA4)
                      </span>
                      <div className="flex items-center gap-1.5">
                        {[442, 440].map((hz) => (
                          <button
                            key={hz}
                            type="button"
                            onClick={() => updateOutilsPrefs({ tunerRefA4: hz })}
                            aria-pressed={outilsPrefs.tunerRefA4 === hz}
                            className={`min-h-[30px] px-2.5 rounded-lg font-mono-num text-xs font-bold border transition ${
                              outilsPrefs.tunerRefA4 === hz
                                ? 'bg-[#facc15] border-[#eab308] text-[#0a0a0b]'
                                : 'bg-neutral-50 dark:bg-[#1b1b1f] border-neutral-300 dark:border-neutral-700 text-neutral-700 dark:text-neutral-300'
                            }`}
                          >
                            {hz} Hz
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="flex items-center justify-between gap-3">
                      <button
                        type="button"
                        onClick={() =>
                          updateOutilsPrefs({ tunerRefA4: Math.max(435, outilsPrefs.tunerRefA4 - 1) })
                        }
                        aria-label="Baisser la référence LA4"
                        className="min-h-[40px] min-w-[40px] rounded-xl border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-[#1b1b1f] flex items-center justify-center hover:border-[#eab308]"
                      >
                        <Minus className="w-4 h-4" />
                      </button>
                      <span className="font-mono-num text-2xl font-extrabold text-neutral-950 dark:text-white">
                        {outilsPrefs.tunerRefA4} Hz
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          updateOutilsPrefs({ tunerRefA4: Math.min(446, outilsPrefs.tunerRefA4 + 1) })
                        }
                        aria-label="Monter la référence LA4"
                        className="min-h-[40px] min-w-[40px] rounded-xl border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-[#1b1b1f] flex items-center justify-center hover:border-[#eab308]"
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* 4. Instrument & Transposition Selectors below Reference Note */}
                  <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#121215] p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-neutral-600 dark:text-neutral-400">
                        Pupitre &amp; transposition
                      </span>
                      <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-[#facc15] text-[#0a0a0b]">
                        {activeInstConfig.label} · {activeTransposition}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                      {TUNER_INSTRUMENTS.map((inst) => {
                        const selected = inst.id === activeTunerInstrument;
                        const labelKey =
                          inst.id === 'trombone'
                            ? outilsPrefs.tunerTranspositionByInstrument.trombone
                            : inst.id === 'souba'
                            ? outilsPrefs.tunerTranspositionByInstrument.souba
                            : inst.defaultTransposition;
                        return (
                          <button
                            key={inst.id}
                            type="button"
                            onClick={() => handleSelectInstrument(inst.id)}
                            aria-pressed={selected}
                            className={`min-h-[40px] px-2.5 py-1.5 rounded-xl border text-xs font-semibold transition truncate ${
                              selected
                                ? 'bg-[#0a0a0b] text-[#facc15] border-[#0a0a0b] dark:bg-[#facc15] dark:text-[#0a0a0b] dark:border-[#facc15]'
                                : 'bg-neutral-50 dark:bg-[#1b1b1f] border-neutral-200 dark:border-neutral-800 text-neutral-800 dark:text-neutral-200 hover:border-[#eab308]/60'
                            }`}
                          >
                            {inst.shortLabel} ({labelKey})
                          </button>
                        );
                      })}
                    </div>

                    {(activeTunerInstrument === 'trombone' ||
                      activeTunerInstrument === 'souba') && (
                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-neutral-100 dark:border-neutral-800">
                        <span className="text-xs font-medium text-neutral-600 dark:text-neutral-400">
                          Transposition {activeInstConfig.label} :
                        </span>
                        <div className="inline-flex p-0.5 rounded-lg bg-neutral-100 dark:bg-[#1b1b1f] border border-neutral-200 dark:border-neutral-700 gap-0.5">
                          {(activeInstConfig.options as Array<'UT' | 'SI♭'>).map((opt) => {
                            const active = activeTransposition === opt;
                            return (
                              <button
                                key={opt}
                                type="button"
                                onClick={() => handleSelectTransposition(opt)}
                                aria-pressed={active}
                                className={`min-h-[32px] px-3 rounded-md text-xs font-bold transition ${
                                  active
                                    ? 'bg-[#facc15] text-[#0a0a0b]'
                                    : 'text-neutral-600 dark:text-neutral-300 hover:text-neutral-950 dark:hover:text-white'
                                }`}
                              >
                                {opt}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                </>
              )}

              {/* -------------------- 3. CHRONOMÈTRE & MINUTEUR -------------------- */}
              {activeTool === 'chrono' && (
                <>
                  {/* Mode Switch */}
                  <div className="grid grid-cols-2 p-1 rounded-2xl bg-neutral-200/80 dark:bg-[#1b1b1f] gap-1">
                    <button
                      type="button"
                      onClick={() => setTimerMode('chrono')}
                      aria-pressed={timerMode === 'chrono'}
                      className={`min-h-[42px] rounded-xl text-sm font-bold inline-flex items-center justify-center gap-1.5 transition ${
                        timerMode === 'chrono'
                          ? 'bg-white dark:bg-neutral-800 text-neutral-950 dark:text-[#facc15] shadow-xs'
                          : 'text-neutral-600 dark:text-neutral-400'
                      }`}
                    >
                      <Clock className="w-4 h-4" />
                      <span>Chronomètre</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setTimerMode('minuteur')}
                      aria-pressed={timerMode === 'minuteur'}
                      className={`min-h-[42px] rounded-xl text-sm font-bold inline-flex items-center justify-center gap-1.5 transition ${
                        timerMode === 'minuteur'
                          ? 'bg-white dark:bg-neutral-800 text-neutral-950 dark:text-[#facc15] shadow-xs'
                          : 'text-neutral-600 dark:text-neutral-400'
                      }`}
                    >
                      <Timer className="w-4 h-4" />
                      <span>Minuteur</span>
                    </button>
                  </div>

                  {timerMode === 'chrono' ? (
                    <div className="space-y-4">
                      <div className="rounded-3xl bg-[#0a0a0b] border border-neutral-800 py-10 px-4 text-center">
                        <div className="text-[11px] font-bold uppercase tracking-widest text-[#facc15] mb-2">
                          Temps écoulé
                        </div>
                        <div className="font-mono-num text-6xl sm:text-7xl font-extrabold text-white tracking-tight leading-none">
                          {formatElapsed(chronoElapsedMs)}
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-3">
                        <button
                          type="button"
                          onClick={handleChronoToggle}
                          className={`min-h-[54px] rounded-2xl text-base font-extrabold inline-flex items-center justify-center gap-2 transition ${
                            chronoRunning
                              ? 'bg-neutral-900 dark:bg-neutral-800 text-[#facc15] border border-[#facc15]/40'
                              : 'bg-[#facc15] text-[#0a0a0b] hover:bg-[#eab308]'
                          }`}
                        >
                          {chronoRunning ? (
                            <>
                              <Pause className="w-5 h-5 fill-current" />
                              <span>Pause</span>
                            </>
                          ) : (
                            <>
                              <Play className="w-5 h-5 fill-current" />
                              <span>Démarrer</span>
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={handleChronoReset}
                          className="min-h-[54px] rounded-2xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#121215] text-sm font-bold text-neutral-900 dark:text-neutral-100 inline-flex items-center justify-center gap-2 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition"
                        >
                          <RotateCcw className="w-4 h-4" />
                          <span>Réinitialiser</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-4">
                      <div
                        className={`rounded-3xl border-2 py-9 px-4 text-center transition-colors ${
                          countdownDone
                            ? 'bg-rose-600 border-rose-400 text-white animate-pulse'
                            : countdownRunning && countdownRemainingMs <= 60000
                            ? 'bg-[#0a0a0b] border-rose-500 text-rose-400'
                            : 'bg-[#0a0a0b] border-neutral-800 text-white'
                        }`}
                      >
                        <div
                          className={`text-[11px] font-bold uppercase tracking-widest mb-2 ${
                            countdownDone ? 'text-white' : 'text-[#facc15]'
                          }`}
                        >
                          {countdownDone ? 'Temps écoulé !' : 'Compte à rebours'}
                        </div>
                        <div className="font-mono-num text-6xl sm:text-7xl font-extrabold tracking-tight leading-none">
                          {formatElapsed(countdownRemainingMs)}
                        </div>
                        <div className="mt-5 h-2 rounded-full bg-white/15 overflow-hidden">
                          <div
                            className={`h-full transition-all duration-150 ${
                              countdownDone || countdownRemainingMs <= 60000
                                ? 'bg-rose-400'
                                : countdownRatio < 0.2
                                ? 'bg-amber-400'
                                : 'bg-[#facc15]'
                            }`}
                            style={{ width: `${countdownRatio * 100}%` }}
                          />
                        </div>
                      </div>

                      {/* Quick presets */}
                      <div className="grid grid-cols-4 gap-2">
                        {TIMER_PRESETS_MIN.map((min) => (
                          <button
                            key={min}
                            type="button"
                            onClick={() => applyCountdownMinutes(min)}
                            aria-pressed={countdownDurationMin === min}
                            className={`min-h-[42px] rounded-xl font-mono-num text-xs font-bold border transition ${
                              countdownDurationMin === min
                                ? 'bg-[#facc15] border-[#eab308] text-[#0a0a0b]'
                                : 'bg-white dark:bg-[#121215] border-neutral-200 dark:border-neutral-800 text-neutral-800 dark:text-neutral-200 hover:border-[#eab308]'
                            }`}
                          >
                            {min} min
                          </button>
                        ))}
                      </div>

                      {/* Manual minutes adjustment */}
                      <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#121215] px-4 py-3 flex items-center justify-between gap-3">
                        <span className="text-xs font-semibold text-neutral-600 dark:text-neutral-400">
                          Durée manuelle
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => applyCountdownMinutes(countdownDurationMin - 1)}
                            aria-label="Retirer 1 minute"
                            className="min-h-[38px] min-w-[38px] rounded-xl border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-[#1b1b1f] flex items-center justify-center"
                          >
                            <Minus className="w-4 h-4" />
                          </button>
                          <input
                            type="number"
                            min={1}
                            max={180}
                            value={countdownDurationMin}
                            onChange={(e) => {
                              const n = parseInt(e.target.value, 10);
                              if (Number.isFinite(n)) applyCountdownMinutes(n);
                            }}
                            aria-label="Durée en minutes"
                            className="w-16 min-h-[38px] text-center font-mono-num text-sm font-bold rounded-xl border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-[#1b1b1f] text-neutral-950 dark:text-white"
                          />
                          <span className="text-xs text-neutral-500">min</span>
                          <button
                            type="button"
                            onClick={() => applyCountdownMinutes(countdownDurationMin + 1)}
                            aria-label="Ajouter 1 minute"
                            className="min-h-[38px] min-w-[38px] rounded-xl border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-[#1b1b1f] flex items-center justify-center"
                          >
                            <Plus className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <button
                          type="button"
                          onClick={handleCountdownToggle}
                          className={`min-h-[54px] rounded-2xl text-base font-extrabold inline-flex items-center justify-center gap-2 transition ${
                            countdownRunning
                              ? 'bg-neutral-900 dark:bg-neutral-800 text-[#facc15] border border-[#facc15]/40'
                              : 'bg-[#facc15] text-[#0a0a0b] hover:bg-[#eab308]'
                          }`}
                        >
                          {countdownRunning ? (
                            <>
                              <Pause className="w-5 h-5 fill-current" />
                              <span>Pause</span>
                            </>
                          ) : (
                            <>
                              <Play className="w-5 h-5 fill-current" />
                              <span>Démarrer</span>
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={handleCountdownReset}
                          className="min-h-[54px] rounded-2xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#121215] text-sm font-bold text-neutral-900 dark:text-neutral-100 inline-flex items-center justify-center gap-2 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition"
                        >
                          <RotateCcw className="w-4 h-4" />
                          <span>Réinitialiser</span>
                        </button>
                      </div>
                    </div>
                  )}
                </>
              )}

              {/* -------------------- 4. MORCEAU SURPRISE / RAPPEL -------------------- */}
              {activeTool === 'tirage' && (
                <>
                  {/* Type Filter */}
                  <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#121215] p-4 space-y-3">
                    <div className="text-xs font-semibold text-neutral-600 dark:text-neutral-400">
                      Filtrer par type
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => setRandomFilter('tous')}
                        aria-pressed={randomFilter === 'tous'}
                        className={`min-h-[34px] px-3 rounded-full text-xs font-semibold border transition ${
                          randomFilter === 'tous'
                            ? 'bg-[#0a0a0b] text-[#facc15] border-[#0a0a0b] dark:bg-[#facc15] dark:text-[#0a0a0b] dark:border-[#facc15]'
                            : 'bg-neutral-50 dark:bg-[#1b1b1f] border-neutral-200 dark:border-neutral-700 text-neutral-700 dark:text-neutral-300'
                        }`}
                      >
                        Tous ({repertoire.length})
                      </button>
                      {PIECE_TYPES.map((t) => {
                        const count = repertoire.filter(
                          (p) => normalizePieceType(p.typeMorceau) === t.value
                        ).length;
                        const selected = randomFilter === t.value;
                        return (
                          <button
                            key={t.value}
                            type="button"
                            onClick={() => setRandomFilter(t.value)}
                            aria-pressed={selected}
                            className={`min-h-[34px] px-3 rounded-full text-xs font-semibold border transition ${
                              selected
                                ? 'bg-[#0a0a0b] text-[#facc15] border-[#0a0a0b] dark:bg-[#facc15] dark:text-[#0a0a0b] dark:border-[#facc15]'
                                : 'bg-neutral-50 dark:bg-[#1b1b1f] border-neutral-200 dark:border-neutral-700 text-neutral-700 dark:text-neutral-300'
                            }`}
                          >
                            {t.shortLabel} ({count})
                          </button>
                        );
                      })}
                    </div>

                    {/* Exclude drawn toggle */}
                    <div className="pt-2.5 border-t border-neutral-100 dark:border-neutral-800 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-neutral-900 dark:text-white">
                          Exclure les morceaux déjà tirés
                        </div>
                        <div className="text-[11px] text-neutral-500 dark:text-neutral-400">
                          {outilsPrefs.randomExcludeDrawn
                            ? `${drawnInFilterCount} tiré(s) sur ${filteredPool.length} dans la session`
                            : 'Tout le filtre reste tirage possible'}
                        </div>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={outilsPrefs.randomExcludeDrawn}
                        onClick={() =>
                          updateOutilsPrefs({
                            randomExcludeDrawn: !outilsPrefs.randomExcludeDrawn,
                          })
                        }
                        className={`relative shrink-0 inline-flex h-7 w-12 items-center rounded-full transition-colors ${
                          outilsPrefs.randomExcludeDrawn
                            ? 'bg-[#facc15]'
                            : 'bg-neutral-300 dark:bg-neutral-700'
                        }`}
                      >
                        <span
                          className={`inline-block h-5 w-5 rounded-full bg-[#0a0a0b] transition-transform ${
                            outilsPrefs.randomExcludeDrawn ? 'translate-x-6' : 'translate-x-1'
                          }`}
                        />
                      </button>
                    </div>
                  </div>

                  {/* Result Card */}
                  {pickedPiece ? (
                    <div
                      key={drawPulse}
                      className={`rounded-3xl border-2 p-5 text-center space-y-3 ${
                        getPieceTypeConfig(pickedPiece.typeMorceau).cardClass
                      }`}
                    >
                      <div className="inline-flex items-center justify-center font-mono-num text-xl font-extrabold min-w-[56px] h-[56px] px-3 rounded-2xl bg-[#0a0a0b] text-[#facc15] dark:bg-[#facc15] dark:text-[#0a0a0b]">
                        #{String(pickedPiece.numero).padStart(2, '0')}
                      </div>
                      <h3 className="font-display text-2xl sm:text-3xl font-extrabold text-neutral-950 dark:text-white leading-tight">
                        {pickedPiece.titre}
                      </h3>
                      <div className="flex flex-wrap items-center justify-center gap-2 text-xs font-medium text-neutral-600 dark:text-neutral-300">
                        {pickedPiece.style && <span>{pickedPiece.style}</span>}
                        {getPieceTypeConfig(pickedPiece.typeMorceau).badgeLabel && (
                          <span
                            className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                              getPieceTypeConfig(pickedPiece.typeMorceau).badgeClass
                            }`}
                          >
                            {getPieceTypeConfig(pickedPiece.typeMorceau).badgeLabel}
                          </span>
                        )}
                      </div>

                      {pickedPiece.audioUrl && (
                        <AudioPlayButton
                          pieceId={pickedPiece.id}
                          numero={pickedPiece.numero}
                          title={pickedPiece.titre}
                          audioUrl={pickedPiece.audioUrl}
                          variant="pill"
                          className="w-full"
                        />
                      )}

                      {pickedMatch ? (
                        <button
                          type="button"
                          onClick={() =>
                            setOpenPdfState({
                              title: pickedPiece.titre,
                              numero: pickedPiece.numero,
                              pieceId: pickedPiece.id,
                              pupitreLabel: pickedMatch.matchedLabel,
                              url: pickedMatch.url,
                            })
                          }
                          className="w-full min-h-[48px] mt-2 rounded-2xl bg-[#0a0a0b] text-[#facc15] dark:bg-[#facc15] dark:text-[#0a0a0b] text-sm font-bold inline-flex items-center justify-center gap-2 hover:opacity-90 active:scale-[0.98] transition"
                        >
                          <FileMusic className="w-4 h-4" />
                          <span>Ouvrir la partition ({pickedMatch.matchedLabel})</span>
                        </button>
                      ) : (
                        <div className="mt-2 rounded-xl border border-dashed border-neutral-400/50 py-2.5 px-3 text-xs text-neutral-600 dark:text-neutral-300">
                          Aucune partition PDF liée pour {pupitrePrincipal}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="rounded-3xl border border-dashed border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#121215] py-10 px-5 text-center space-y-2">
                      <Dices className="w-8 h-8 mx-auto text-[#ca8a04] dark:text-[#facc15]" />
                      <p className="text-sm font-semibold text-neutral-800 dark:text-neutral-200">
                        Prêt pour un morceau surprise ou un rappel ?
                      </p>
                      <p className="text-xs text-neutral-500 dark:text-neutral-400">
                        {availablePool.length > 0
                          ? `${availablePool.length} morceau(x) disponible(s) dans le répertoire local.`
                          : repertoire.length === 0
                          ? 'Synchronisez le répertoire pour effectuer un tirage.'
                          : 'Tous les morceaux de ce filtre ont déjà été tirés.'}
                      </p>
                    </div>
                  )}

                  {/* Actions */}
                  <div className="space-y-2">
                    <button
                      type="button"
                      onClick={handleDrawRandom}
                      disabled={availablePool.length === 0}
                      className="w-full min-h-[54px] rounded-2xl bg-[#facc15] text-[#0a0a0b] text-base font-extrabold inline-flex items-center justify-center gap-2 hover:bg-[#eab308] disabled:opacity-45 disabled:cursor-not-allowed active:scale-[0.98] transition"
                    >
                      <Shuffle className="w-5 h-5" />
                      <span>{pickedPiece ? 'Relancer le tirage' : 'Tirer un morceau'}</span>
                    </button>

                    {drawnIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setDrawnIds([]);
                        }}
                        className="w-full min-h-[42px] rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#121215] text-xs font-semibold text-neutral-700 dark:text-neutral-300 inline-flex items-center justify-center gap-1.5 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Réinitialiser la session ({drawnIds.length} tiré{drawnIds.length > 1 ? 's' : ''})</span>
                      </button>
                    )}
                  </div>
                </>
              )}

              {/* -------------------- 5. CARTE DE VISITE VIRTUELLE -------------------- */}
              {activeTool === 'carte' && (
                <>
                  {/* Band Identity Card */}
                  <div className="rounded-3xl bg-[#0a0a0b] text-white border border-neutral-800 p-5 sm:p-6 space-y-4">
                    <div className="flex items-center gap-4">
                      <img
                        src="./logo.png"
                        alt="Logo Les Ziiics"
                        className="w-16 h-16 rounded-2xl object-contain bg-white/5 border border-[#facc15]/30 p-1 shrink-0"
                      />
                      <div className="min-w-0 space-y-0.5">
                        <h3 className="font-display text-3xl font-extrabold tracking-tight text-[#facc15] leading-none">
                          {BAND_BUSINESS_CARD.name}
                        </h3>
                        <p className="text-sm font-semibold text-white">
                          {BAND_BUSINESS_CARD.tagline}
                        </p>
                      </div>
                    </div>
                    <p className="text-xs sm:text-sm text-neutral-300 leading-relaxed">
                      {BAND_BUSINESS_CARD.description}
                    </p>
                  </div>

                  {/* Offline Notice */}
                  {(!isOnline || cardLinkNotice) && (
                    <div
                      role="status"
                      className="rounded-2xl border border-amber-400/60 bg-amber-50 dark:bg-amber-950/35 px-4 py-3 flex items-start gap-2.5 text-xs text-neutral-800 dark:text-amber-100"
                    >
                      <WifiOff className="w-4 h-4 text-amber-700 dark:text-[#facc15] shrink-0 mt-0.5" />
                      <span className="leading-relaxed">
                        {cardLinkNotice ||
                          'Mode hors ligne : la fiche et les coordonnées restent consultables et copiables ici. Une connexion Internet est requise pour ouvrir les liens externes.'}
                      </span>
                    </div>
                  )}

                  {/* Digital Card Direct Access */}
                  <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#121215] p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-neutral-600 dark:text-neutral-400">
                        Carte numérique
                      </span>
                      <span className="font-mono-num text-xs font-semibold text-neutral-500 dark:text-neutral-400 truncate">
                        {BAND_BUSINESS_CARD.vcardShortLabel}
                      </span>
                    </div>
                    <a
                      href={BAND_VCARD_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => {
                        if (!isOnline) {
                          setCardLinkNotice(
                            'Appareil hors ligne : la carte numérique en ligne pourra ne pas se charger tant que la connexion n’est pas rétablie.'
                          );
                        }
                      }}
                      className="w-full min-h-[48px] rounded-xl bg-[#facc15] text-[#0a0a0b] text-sm font-extrabold inline-flex items-center justify-center gap-2 hover:bg-[#eab308] active:scale-[0.98] transition"
                    >
                      <Globe className="w-4 h-4" />
                      <span>Ouvrir la carte virtuelle</span>
                      <ExternalLink className="w-3.5 h-3.5 opacity-80" />
                    </a>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          void handleCopyText(BAND_VCARD_URL, 'vcard');
                        }}
                        className="min-h-[44px] px-3 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-[#1b1b1f] text-xs font-bold text-neutral-900 dark:text-neutral-100 inline-flex items-center justify-center gap-1.5 hover:border-[#eab308] transition"
                      >
                        {copiedKey === 'vcard' ? (
                          <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                        ) : (
                          <Copy className="w-4 h-4" />
                        )}
                        <span>{copiedKey === 'vcard' ? 'Lien copié' : 'Copier le lien'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          void handleShareCard();
                        }}
                        className="min-h-[44px] px-3 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-[#1b1b1f] text-xs font-bold text-neutral-900 dark:text-neutral-100 inline-flex items-center justify-center gap-1.5 hover:border-[#eab308] transition"
                      >
                        <Share2 className="w-4 h-4" />
                        <span>Partager</span>
                      </button>
                    </div>
                  </div>

                  {/* Contact Details */}
                  <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#121215] p-4 space-y-2.5">
                    <div className="text-xs font-semibold text-neutral-600 dark:text-neutral-400">
                      Coordonnées du groupe
                    </div>

                    <div className="flex items-center gap-2 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#1b1b1f] p-2.5">
                      <a
                        href={`mailto:${BAND_BUSINESS_CARD.email}`}
                        className="flex items-center gap-3 min-w-0 flex-1"
                      >
                        <div className="w-9 h-9 rounded-lg bg-[#0a0a0b] text-[#facc15] flex items-center justify-center shrink-0">
                          <Mail className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <div className="text-[11px] font-semibold text-neutral-500 dark:text-neutral-400">
                            Email
                          </div>
                          <div className="text-xs sm:text-sm font-bold text-neutral-950 dark:text-white truncate">
                            {BAND_BUSINESS_CARD.email}
                          </div>
                        </div>
                      </a>
                      <button
                        type="button"
                        onClick={() => {
                          void handleCopyText(BAND_BUSINESS_CARD.email, 'email');
                        }}
                        aria-label="Copier l'email du groupe"
                        className="min-h-[38px] min-w-[38px] rounded-lg border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-[#121215] flex items-center justify-center text-neutral-700 dark:text-neutral-200 hover:border-[#eab308] shrink-0"
                      >
                        {copiedKey === 'email' ? (
                          <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                        ) : (
                          <Copy className="w-4 h-4" />
                        )}
                      </button>
                    </div>

                    <div className="flex items-center gap-2 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#1b1b1f] p-2.5">
                      <a
                        href={BAND_BUSINESS_CARD.whatsappUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() => {
                          if (!isOnline) {
                            setCardLinkNotice(
                              'Appareil hors ligne : WhatsApp nécessite une connexion Internet.'
                            );
                          }
                        }}
                        className="flex items-center gap-3 min-w-0 flex-1"
                      >
                        <div className="w-9 h-9 rounded-lg bg-[#facc15] text-[#0a0a0b] flex items-center justify-center shrink-0">
                          <MessageCircle className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <div className="text-[11px] font-semibold text-neutral-500 dark:text-neutral-400">
                            WhatsApp
                          </div>
                          <div className="font-mono-num text-xs sm:text-sm font-bold text-neutral-950 dark:text-white truncate">
                            {BAND_BUSINESS_CARD.phoneDisplay}
                          </div>
                        </div>
                      </a>
                      <button
                        type="button"
                        onClick={() => {
                          void handleCopyText(BAND_BUSINESS_CARD.phoneDisplay, 'phone');
                        }}
                        aria-label="Copier le numéro WhatsApp du groupe"
                        className="min-h-[38px] min-w-[38px] rounded-lg border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-[#121215] flex items-center justify-center text-neutral-700 dark:text-neutral-200 hover:border-[#eab308] shrink-0"
                      >
                        {copiedKey === 'phone' ? (
                          <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                        ) : (
                          <Copy className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  {/* Social Links */}
                  <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#121215] p-4 space-y-2.5">
                    <div className="text-xs font-semibold text-neutral-600 dark:text-neutral-400">
                      Réseaux sociaux
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      {BAND_BUSINESS_CARD.socials.map((soc) => (
                        <a
                          key={soc.id}
                          href={soc.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={() => {
                            if (!isOnline) {
                              setCardLinkNotice(
                                `Appareil hors ligne : ${soc.label} nécessite une connexion Internet.`
                              );
                            }
                          }}
                          className="min-h-[48px] px-3 py-2.5 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#1b1b1f] hover:border-[#eab308] flex sm:flex-col items-center sm:items-start justify-between gap-1 transition"
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-neutral-950 dark:text-white leading-tight">
                              {soc.label}
                            </div>
                            <div className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate">
                              {soc.handle}
                            </div>
                          </div>
                          <ExternalLink className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
                        </a>
                      ))}
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Direct PDF Viewer from Random Piece Picker */}
      {openPdfState && (
        <PdfViewerModal
          title={openPdfState.title}
          numero={openPdfState.numero}
          pieceId={openPdfState.pieceId}
          pupitreLabel={openPdfState.pupitreLabel}
          url={openPdfState.url}
          paroles={
            (
              repertoire.find((p) => p.id === openPdfState.pieceId) ??
              repertoire.find((p) => p.numero === openPdfState.numero)
            )?.paroles || ''
          }
          audioUrl={
            (
              repertoire.find((p) => p.id === openPdfState.pieceId) ??
              repertoire.find((p) => p.numero === openPdfState.numero)
            )?.audioUrl || ''
          }
          initialZoom={pdfZoom}
          isCached={isPdfCachedInSet(cachedUrls, openPdfState.url, {
            pieceId: openPdfState.pieceId,
            pupitre: openPdfState.pupitreLabel,
          })}
          onCacheToggle={onCacheToggle}
          onPdfCached={onPdfCached}
          onClose={() => setOpenPdfState(null)}
        />
      )}
    </div>
  );
};
