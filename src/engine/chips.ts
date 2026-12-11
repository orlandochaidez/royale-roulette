/** Chip denominations and credit formatting. */
import { formatRCCompact, formatRCFull } from './rc';
export const ALL_DENOMS = [1, 10, 100, 1_000, 10_000, 100_000, 1_000_000, 10_000_000, 100_000_000, 1_000_000_000] as const;
export const DEFAULT_DENOMS = [1, 10, 100, 1_000, 10_000, 100_000, 1_000_000, 10_000_000, 100_000_000, 1_000_000_000];

/** Chip / stack label: the shared compact RC format (1K, 10M, 1B, 1.5T). */
export function chipLabel(v: number | bigint): string {
  return formatRCCompact(typeof v === 'number' ? Math.floor(v) : v);
}

/** Exact grouped amount (any size). Numbers are rounded to whole coins first. */
export function fmt(v: number | bigint | string): string {
  if (typeof v === 'number') return Number.isSafeInteger(Math.round(v)) ? formatRCFull(Math.round(v)) : Math.round(v).toLocaleString('en-US');
  return formatRCFull(v);
}

/** Greedy split of an amount into chip values, largest first (for drawing stacks). */
export function chipBreakdown(amount: number, denoms: readonly number[] = ALL_DENOMS): number[] {
  const ds = [...denoms].sort((a, b) => b - a);
  const out: number[] = [];
  let left = amount;
  for (const d of ds) {
    while (left >= d && out.length < 64) {
      out.push(d);
      left -= d;
    }
  }
  return out;
}

export const CHIP_COLORS: Record<number, { base: string; edge: string; text: string }> = {
  1: { base: '#e8edf2', edge: '#9aa8b4', text: '#1a2c38' },
  5: { base: '#d63a2f', edge: '#8f1f16', text: '#fff' },
  10: { base: '#2f7de1', edge: '#1b4f99', text: '#fff' },
  25: { base: '#0e9aa7', edge: '#076670', text: '#fff' },
  100: { base: '#21b35a', edge: '#137036', text: '#fff' },
  500: { base: '#6d28d9', edge: '#42157f', text: '#fff' },
  1000: { base: '#f2a93b', edge: '#a96a12', text: '#2a1a00' },
  10000: { base: '#8f45e8', edge: '#5b22a3', text: '#fff' },
  50000: { base: '#5d6bf0', edge: '#2e3aa8', text: '#fff' },
  100000: { base: '#e2365b', edge: '#931b36', text: '#fff' },
  500000: { base: '#f06a2e', edge: '#9c3b10', text: '#fff' },
  1000000: { base: '#c98a5a', edge: '#7f4f2b', text: '#fff' },
  5000000: { base: '#3fa34d', edge: '#1f6128', text: '#fff' },
  10000000: { base: '#16b5c2', edge: '#0b6d75', text: '#fff' },
  50000000: { base: '#d4447e', edge: '#86204a', text: '#fff' },
  100000000: { base: '#2b2f3a', edge: '#e2b44a', text: '#f5d27a' },
  1000000000: { base: '#f5d27a', edge: '#a3741c', text: '#3a2500' },
};
export const chipColor = (v: number) => CHIP_COLORS[v] ?? { base: '#7a8a99', edge: '#465561', text: '#fff' };
