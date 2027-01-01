import { STORAGE_KEYS, getPupitreGroupKey } from './constants';

export type TimeSignatureId =
  | '2/4'
  | '3/4'
  | '4/4'
  | '2/2'
  | '6/8'
  | '9/8'
  | '12/8'
  | '5/4'
  | '7/8';

export interface TimeSignatureConfig {
  id: TimeSignatureId;
  label: string;
  hint: string;
  /** Number of clicks per bar */
  beats: number;
  /** Multiplier relative to quarter-note BPM (e.g. 2 for eighth-note subdivisions, 0.5 for half-note alla breve) */
  clickRate: number;
  /** 2 = strong downbeat, 1 = secondary accent, 0 = weak beat */
  accents: number[];
}

export const TIME_SIGNATURES: TimeSignatureConfig[] = [
  { id: '2/4', label: '2/4', hint: 'Marche', beats: 2, clickRate: 1, accents: [2, 0] },
  { id: '3/4', label: '3/4', hint: 'Valse', beats: 3, clickRate: 1, accents: [2, 0, 0] },
  { id: '4/4', label: '4/4', hint: 'Standard', beats: 4, clickRate: 1, accents: [2, 0, 1, 0] },
  { id: '2/2', label: '2/2', hint: 'Alla breve', beats: 2, clickRate: 0.5, accents: [2, 0] },
  { id: '6/8', label: '6/8', hint: 'Binaire 2×3', beats: 6, clickRate: 2, accents: [2, 0, 0, 1, 0, 0] },
  { id: '9/8', label: '9/8', hint: '3×3', beats: 9, clickRate: 2, accents: [2, 0, 0, 1, 0, 0, 1, 0, 0] },
  { id: '12/8', label: '12/8', hint: '4×3', beats: 12, clickRate: 2, accents: [2, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0] },
  { id: '5/4', label: '5/4', hint: '3+2', beats: 5, clickRate: 1, accents: [2, 0, 0, 1, 0] },
  { id: '7/8', label: '7/8', hint: '3+2+2', beats: 7, clickRate: 2, accents: [2, 0, 0, 1, 0, 1, 0] },
];

export function getTimeSignatureConfig(id: string): TimeSignatureConfig {
  return TIME_SIGNATURES.find((t) => t.id === id) ?? TIME_SIGNATURES[2];
}

export type TunerInstrumentId =
  | 'trompette'
  | 'sax_alto'
  | 'sax_tenor'
  | 'trombone'
  | 'souba';

export type TranspositionKey = 'UT' | 'SI♭' | 'MI♭';

export interface TunerInstrumentConfig {
  id: TunerInstrumentId;
  label: string;
  shortLabel: string;
  defaultTransposition: TranspositionKey;
  options: TranspositionKey[];
}

export const TUNER_INSTRUMENTS: TunerInstrumentConfig[] = [
  {
    id: 'trompette',
    label: 'Trompette',
    shortLabel: 'Trompette',
    defaultTransposition: 'SI♭',
    options: ['SI♭'],
  },
  {
    id: 'sax_alto',
    label: 'Saxophone alto',
    shortLabel: 'Sax alto',
    defaultTransposition: 'MI♭',
    options: ['MI♭'],
  },
  {
    id: 'sax_tenor',
    label: 'Saxophone ténor',
    shortLabel: 'Sax ténor',
    defaultTransposition: 'SI♭',
    options: ['SI♭'],
  },
  {
    id: 'trombone',
    label: 'Trombone',
    shortLabel: 'Trombone',
    defaultTransposition: 'UT',
    options: ['UT', 'SI♭'],
  },
  {
    id: 'souba',
    label: 'Sousbassophone',
    shortLabel: 'Souba',
    defaultTransposition: 'SI♭',
    options: ['SI♭', 'UT'],
  },
];

export function getTunerInstrumentConfig(id: string): TunerInstrumentConfig {
  return TUNER_INSTRUMENTS.find((i) => i.id === id) ?? TUNER_INSTRUMENTS[0];
}

export function getDefaultTunerInstrumentForPupitre(pupitre?: string): TunerInstrumentId {
  const key = getPupitreGroupKey(pupitre || '');
  if (key === 'trompettes') return 'trompette';
  if (key === 'sax_altos') return 'sax_alto';
  if (key === 'sax_tenor') return 'sax_tenor';
  if (key === 'trombone') return 'trombone';
  if (key === 'souba') return 'souba';
  return 'trombone';
}

/**
 * Semitones to add to the heard pitch MIDI number to display the written note
 * for the selected instrument and transposition.
 */
export function getTranspositionSemitones(
  instrumentId: TunerInstrumentId,
  transposition: TranspositionKey
): number {
  if (transposition === 'UT') return 0;
  if (instrumentId === 'sax_alto') return 9; // Written C4 sounds Eb3 (major 6th lower)
  if (instrumentId === 'sax_tenor') return 14; // Written C4 sounds Bb2 (major 9th lower)
  return 2; // Trompette SI♭, Trombone SI♭, Sousbassophone SI♭
}

export const FRENCH_NOTE_NAMES = [
  'DO',
  'DO#',
  'RÉ',
  'MI♭',
  'MI',
  'FA',
  'FA#',
  'SOL',
  'SOL#',
  'LA',
  'SI♭',
  'SI',
] as const;

export interface NoteReading {
  note: string;
  octave: number;
  frequency: number;
  cents: number;
  midi: number;
}

export function frequencyToNoteInfo(
  frequency: number,
  referenceA4: number,
  semitoneOffset: number
): NoteReading {
  const safeRef = Number.isFinite(referenceA4) && referenceA4 >= 435 && referenceA4 <= 446 ? referenceA4 : 442;
  const exactMidi = 69 + 12 * Math.log2(frequency / safeRef);
  const roundedMidi = Math.round(exactMidi);
  const cents = Math.max(-50, Math.min(50, Math.round((exactMidi - roundedMidi) * 100)));
  const displayedMidi = roundedMidi + semitoneOffset;
  const noteIdx = ((displayedMidi % 12) + 12) % 12;
  const octave = Math.floor(displayedMidi / 12) - 1;
  return {
    note: FRENCH_NOTE_NAMES[noteIdx],
    octave,
    frequency,
    cents,
    midi: displayedMidi,
  };
}

/**
 * Time-domain autocorrelation pitch detection with RMS noise gate and parabolic peak interpolation.
 * Tuned for brass and woodwind fundamentals (~50 Hz to ~1800 Hz).
 */
export function detectPitchAutocorrelation(
  buffer: Float32Array,
  sampleRate: number,
  rmsThreshold = 0.012
): number | null {
  const size = buffer.length;
  let rmsSum = 0;
  for (let i = 0; i < size; i += 1) {
    const v = buffer[i];
    rmsSum += v * v;
  }
  const rms = Math.sqrt(rmsSum / size);
  if (rms < rmsThreshold) return null;

  // Trim silent leading/trailing edges to sharpen periodicity
  const trimThreshold = 0.15;
  let r1 = 0;
  let r2 = size - 1;
  for (let i = 0; i < size / 2; i += 1) {
    if (Math.abs(buffer[i]) < trimThreshold) {
      r1 = i;
      break;
    }
  }
  for (let i = 1; i < size / 2; i += 1) {
    if (Math.abs(buffer[size - i]) < trimThreshold) {
      r2 = size - i;
      break;
    }
  }

  const trimmedLen = r2 - r1;
  if (trimmedLen < 64) return null;

  const minLag = Math.max(2, Math.floor(sampleRate / 1800));
  const maxLag = Math.min(Math.floor(trimmedLen / 2), Math.floor(sampleRate / 50));
  if (maxLag <= minLag) return null;

  const corr = new Float32Array(maxLag + 1);
  let zeroLagEnergy = 0;
  for (let i = 0; i < trimmedLen; i += 1) {
    const x = buffer[r1 + i];
    zeroLagEnergy += x * x;
  }
  if (zeroLagEnergy <= 0) return null;

  for (let lag = minLag; lag <= maxLag; lag += 1) {
    let sum = 0;
    const limit = trimmedLen - lag;
    for (let i = 0; i < limit; i += 1) {
      sum += buffer[r1 + i] * buffer[r1 + i + lag];
    }
    corr[lag] = sum / zeroLagEnergy;
  }

  // Skip initial downward slope from lag 0
  let d = minLag;
  while (d + 1 <= maxLag && corr[d] > corr[d + 1]) {
    d += 1;
  }

  // Find first strong local maximum above confidence threshold
  let maxVal = -1;
  let bestLag = -1;
  for (let i = d; i <= maxLag; i += 1) {
    if (corr[i] > maxVal) {
      maxVal = corr[i];
      bestLag = i;
    }
  }

  if (bestLag < minLag || maxVal < 0.35) return null;

  // Parabolic interpolation around peak
  let refinedLag = bestLag;
  if (bestLag > minLag && bestLag < maxLag) {
    const x1 = corr[bestLag - 1];
    const x2 = corr[bestLag];
    const x3 = corr[bestLag + 1];
    const a = (x1 + x3 - 2 * x2) / 2;
    const b = (x3 - x1) / 2;
    if (a !== 0) {
      const shift = -b / (2 * a);
      if (Math.abs(shift) <= 1) refinedLag = bestLag + shift;
    }
  }

  const freq = sampleRate / refinedLag;
  if (!Number.isFinite(freq) || freq < 50 || freq > 1800) return null;
  return freq;
}

export interface OutilsPreferences {
  bpm: number;
  timeSignature: TimeSignatureId;
  soundEnabled: boolean;
  tunerRefA4: number;
  tunerInstrument: TunerInstrumentId;
  tunerInstrumentCustomized?: boolean;
  tunerTranspositionByInstrument: {
    trombone: 'UT' | 'SI♭';
    souba: 'SI♭' | 'UT';
  };
  randomExcludeDrawn: boolean;
}

export const DEFAULT_OUTILS_PREFS: OutilsPreferences = {
  bpm: 120,
  timeSignature: '4/4',
  soundEnabled: true,
  tunerRefA4: 442,
  tunerInstrument: 'trompette',
  tunerInstrumentCustomized: false,
  tunerTranspositionByInstrument: {
    trombone: 'UT',
    souba: 'SI♭',
  },
  randomExcludeDrawn: true,
};

export function loadOutilsPrefs(): OutilsPreferences {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.outilsPrefs);
    if (!raw) return DEFAULT_OUTILS_PREFS;
    const parsed = JSON.parse(raw) as Partial<OutilsPreferences>;
    const bpmNum = Number(parsed.bpm);
    const safeBpm = Number.isFinite(bpmNum) ? Math.max(40, Math.min(220, Math.round(bpmNum))) : 120;
    const safeSig = TIME_SIGNATURES.some((t) => t.id === parsed.timeSignature)
      ? (parsed.timeSignature as TimeSignatureId)
      : '4/4';
    const refNum = Number(parsed.tunerRefA4);
    const safeRef = Number.isFinite(refNum) ? Math.max(435, Math.min(446, Math.round(refNum))) : 442;
    const safeInst = TUNER_INSTRUMENTS.some((i) => i.id === parsed.tunerInstrument)
      ? (parsed.tunerInstrument as TunerInstrumentId)
      : 'trompette';
    const tromboneT: 'UT' | 'SI♭' =
      parsed.tunerTranspositionByInstrument?.trombone === 'SI♭' ? 'SI♭' : 'UT';
    const soubaT: 'SI♭' | 'UT' =
      parsed.tunerTranspositionByInstrument?.souba === 'UT' ? 'UT' : 'SI♭';

    return {
      bpm: safeBpm,
      timeSignature: safeSig,
      soundEnabled: parsed.soundEnabled !== false,
      tunerRefA4: safeRef,
      tunerInstrument: safeInst,
      tunerInstrumentCustomized: parsed.tunerInstrumentCustomized === true,
      tunerTranspositionByInstrument: {
        trombone: tromboneT,
        souba: soubaT,
      },
      randomExcludeDrawn: parsed.randomExcludeDrawn !== false,
    };
  } catch {
    return DEFAULT_OUTILS_PREFS;
  }
}

export function saveOutilsPrefs(prefs: OutilsPreferences): void {
  try {
    localStorage.setItem(STORAGE_KEYS.outilsPrefs, JSON.stringify(prefs));
  } catch {
    // ignore storage quota errors
  }
}

export function getActiveTranspositionForInstrument(
  prefs: OutilsPreferences,
  instrumentId: TunerInstrumentId
): TranspositionKey {
  if (instrumentId === 'trombone') return prefs.tunerTranspositionByInstrument.trombone;
  if (instrumentId === 'souba') return prefs.tunerTranspositionByInstrument.souba;
  return getTunerInstrumentConfig(instrumentId).defaultTransposition;
}
