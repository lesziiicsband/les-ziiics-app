import { useCallback, useEffect, useRef, useState } from 'react';

export type TimerMode = 'chrono' | 'minuteur';

export interface StageTimerController {
  mode: TimerMode;
  setMode: (mode: TimerMode) => void;
  // Stopwatch
  chronoRunning: boolean;
  chronoElapsedMs: number;
  toggleChrono: () => void;
  resetChrono: () => void;
  // Countdown
  countdownDurationMin: number;
  countdownRemainingMs: number;
  countdownRunning: boolean;
  countdownDone: boolean;
  applyCountdownMinutes: (mins: number) => void;
  toggleCountdown: () => void;
  resetCountdown: () => void;
  // Derived active banner helper for Stage Mode
  stageActiveKind: TimerMode | null;
}

export function formatTimerMs(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function useStageTimer(): StageTimerController {
  const [mode, setMode] = useState<TimerMode>('chrono');

  const [chronoRunning, setChronoRunning] = useState(false);
  const [chronoElapsedMs, setChronoElapsedMs] = useState(0);
  const chronoStartRef = useRef<number>(0);
  const chronoBaseRef = useRef<number>(0);

  const [countdownDurationMin, setCountdownDurationMin] = useState<number>(20);
  const [countdownRemainingMs, setCountdownRemainingMs] = useState<number>(20 * 60 * 1000);
  const [countdownRunning, setCountdownRunning] = useState(false);
  const [countdownDone, setCountdownDone] = useState(false);
  const countdownEndRef = useRef<number>(0);

  useEffect(() => {
    if (!chronoRunning) return;
    const id = window.setInterval(() => {
      setChronoElapsedMs(chronoBaseRef.current + (Date.now() - chronoStartRef.current));
    }, 100);
    return () => window.clearInterval(id);
  }, [chronoRunning]);

  useEffect(() => {
    if (!countdownRunning) return;
    const id = window.setInterval(() => {
      const rem = countdownEndRef.current - Date.now();
      if (rem <= 0) {
        setCountdownRemainingMs(0);
        setCountdownRunning(false);
        setCountdownDone(true);
        try {
          if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
            navigator.vibrate([250, 120, 250, 120, 450]);
          }
        } catch {
          // ignore vibration errors
        }
      } else {
        setCountdownRemainingMs(rem);
      }
    }, 100);
    return () => window.clearInterval(id);
  }, [countdownRunning]);

  const toggleChrono = useCallback(() => {
    setChronoRunning((running) => {
      if (running) {
        chronoBaseRef.current += Date.now() - chronoStartRef.current;
        setChronoElapsedMs(chronoBaseRef.current);
        return false;
      }
      chronoStartRef.current = Date.now();
      return true;
    });
  }, []);

  const resetChrono = useCallback(() => {
    setChronoRunning(false);
    chronoBaseRef.current = 0;
    setChronoElapsedMs(0);
  }, []);

  const applyCountdownMinutes = useCallback((mins: number) => {
    const safe = Math.max(1, Math.min(180, Math.round(mins)));
    setCountdownRunning(false);
    setCountdownDone(false);
    setCountdownDurationMin(safe);
    setCountdownRemainingMs(safe * 60 * 1000);
  }, []);

  const toggleCountdown = useCallback(() => {
    setCountdownRunning((running) => {
      if (running) return false;
      setCountdownRemainingMs((currentRem) => {
        const base = currentRem <= 0 ? countdownDurationMin * 60 * 1000 : currentRem;
        countdownEndRef.current = Date.now() + base;
        return base;
      });
      setCountdownDone(false);
      return true;
    });
  }, [countdownDurationMin]);

  const resetCountdown = useCallback(() => {
    setCountdownRunning(false);
    setCountdownDone(false);
    setCountdownRemainingMs(countdownDurationMin * 60 * 1000);
  }, [countdownDurationMin]);

  const hasChrono = chronoRunning || chronoElapsedMs > 0;
  const hasCountdown =
    countdownRunning ||
    countdownDone ||
    countdownRemainingMs < countdownDurationMin * 60 * 1000;

  let stageActiveKind: TimerMode | null = null;
  if (chronoRunning && !countdownRunning) stageActiveKind = 'chrono';
  else if (countdownRunning && !chronoRunning) stageActiveKind = 'minuteur';
  else if (mode === 'minuteur' && hasCountdown) stageActiveKind = 'minuteur';
  else if (mode === 'chrono' && hasChrono) stageActiveKind = 'chrono';
  else if (hasCountdown) stageActiveKind = 'minuteur';
  else if (hasChrono) stageActiveKind = 'chrono';

  return {
    mode,
    setMode,
    chronoRunning,
    chronoElapsedMs,
    toggleChrono,
    resetChrono,
    countdownDurationMin,
    countdownRemainingMs,
    countdownRunning,
    countdownDone,
    applyCountdownMinutes,
    toggleCountdown,
    resetCountdown,
    stageActiveKind,
  };
}
