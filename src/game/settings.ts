import { DEFAULT_DENOMS, DEFAULT_AUTO, type AutoConfig } from '../engine';
import { loadJSON, saveJSON } from './storage';

export interface Settings {
  volume: number;
  muted: boolean;
  fastSpin: boolean;
  /** Skip the wheel animation: the decided result shows at once. Saved with the settings (per storage prefix). */
  skipSpin: boolean;
  reducedMotion: boolean;
  startingBalance: number;
  denoms: number[];
  /** true once the player picks their chip rack themselves in settings */
  denomsSet?: boolean;
  chip: number;
  auto: AutoConfig;
}

export const SETTINGS_KEY = 'royale-roulette:settings:v1';
export const SAVE_KEY = 'royale-roulette:save:v1';

export function defaultSettings(): Settings {
  let reduced = false;
  try {
    reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    /* ignore */
  }
  return {
    volume: 0.6,
    muted: false,
    fastSpin: false,
    skipSpin: false,
    reducedMotion: reduced,
    startingBalance: 1_000_000,
    denoms: [...DEFAULT_DENOMS],
    chip: 1_000,
    auto: { ...DEFAULT_AUTO },
  };
}

export function loadSettings(key: string = SETTINGS_KEY): Settings {
  const d = defaultSettings();
  const s = loadJSON<Partial<Settings>>(key);
  if (!s) return d;
  const denoms = Array.isArray(s.denoms) ? s.denoms.filter((v) => Number.isSafeInteger(v) && v > 0).sort((a, b) => a - b) : d.denoms;
  const out: Settings = {
    ...d,
    ...s,
    denoms: denoms.length ? denoms : d.denoms,
    auto: { ...d.auto, ...(s.auto ?? {}) },
  };
  out.skipSpin = out.skipSpin === true;
  if (!out.denoms.includes(out.chip)) out.chip = out.denoms[Math.min(3, out.denoms.length - 1)];
  if (!Number.isSafeInteger(out.startingBalance) || out.startingBalance <= 0) out.startingBalance = d.startingBalance;
  return out;
}

export const saveSettings = (s: Settings, key: string = SETTINGS_KEY) => saveJSON(key, s);

/** `?result=N` or `?result=N,M,...` forces outcomes. Only honoured in dev and `--mode test` builds. */
export function forcedResultsFromUrl(): number[] {
  if (!(import.meta.env.DEV || import.meta.env.MODE === 'test')) return [];
  try {
    const q = new URLSearchParams(window.location.search).get('result');
    if (!q) return [];
    return q.split(',').map((x) => parseInt(x, 10)).filter((n) => Number.isInteger(n) && n >= 0 && n <= 36);
  } catch {
    return [];
  }
}
