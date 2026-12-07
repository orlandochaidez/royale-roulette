/** Chip denominations and credit formatting. */
export const ALL_DENOMS = [1, 10, 100, 1_000, 10_000, 100_000, 1_000_000, 10_000_000, 100_000_000, 1_000_000_000] as const;
export const DEFAULT_DENOMS = [1, 10, 100, 1_000, 10_000, 100_000, 1_000_000, 10_000_000, 100_000_000, 1_000_000_000];

export function chipLabel(v: number): string {
  if (v >= 1e9) return trim(v / 1e9) + 'B';
  if (v >= 1e6) return trim(v / 1e6) + 'M';
  if (v >= 1e3) return trim(v / 1e3) + 'K';
  return String(v);
}
function trim(x: number) {
  return Number.isInteger(x) ? String(x) : x.toFixed(1).replace(/\.0$/, '');
}

export function fmt(v: number): string {
  return Math.round(v).toLocaleString('en-US');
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
  10: { base: '#2f7de1', edge: '#1b4f99', text: '#fff' },
  100: { base: '#21b35a', edge: '#137036', text: '#fff' },
  1000: { base: '#f2a93b', edge: '#a96a12', text: '#2a1a00' },
  10000: { base: '#8f45e8', edge: '#5b22a3', text: '#fff' },
  100000: { base: '#e2365b', edge: '#931b36', text: '#fff' },
  1000000: { base: '#c98a5a', edge: '#7f4f2b', text: '#fff' },
  10000000: { base: '#16b5c2', edge: '#0b6d75', text: '#fff' },
  100000000: { base: '#2b2f3a', edge: '#e2b44a', text: '#f5d27a' },
  1000000000: { base: '#f5d27a', edge: '#a3741c', text: '#3a2500' },
};
export const chipColor = (v: number) => CHIP_COLORS[v] ?? { base: '#7a8a99', edge: '#465561', text: '#fff' };
