/** Every bet on a European single-zero table, with numbers covered and payout (profit ratio : 1). */
import { RED_NUMBERS } from './wheel';

export type BetType =
  | 'straight'
  | 'split'
  | 'street'
  | 'corner'
  | 'sixline'
  | 'dozen'
  | 'column'
  | 'red'
  | 'black'
  | 'odd'
  | 'even'
  | 'low'
  | 'high';

export interface BetDef {
  id: string;
  type: BetType;
  numbers: readonly number[];
  payout: number; // profit multiple: 35 means 35:1
  label: string;
  outside: boolean;
}

export const PAYOUTS: Record<BetType, number> = {
  straight: 35,
  split: 17,
  street: 11,
  corner: 8,
  sixline: 5,
  dozen: 2,
  column: 2,
  red: 1,
  black: 1,
  odd: 1,
  even: 1,
  low: 1,
  high: 1,
};

const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

function inside(type: BetType, nums: number[]): BetDef {
  const sorted = [...nums].sort((a, b) => a - b);
  const prefix = { straight: 'n', split: 'sp', street: 'st', corner: 'c', sixline: 'sl' }[type as 'split'];
  return {
    id: `${prefix}:${sorted.join('-')}`,
    type,
    numbers: sorted,
    payout: PAYOUTS[type],
    label: type === 'straight' ? String(sorted[0]) : `${type} ${sorted.join('-')}`,
    outside: false,
  };
}

function outsideBet(id: string, type: BetType, numbers: number[], label: string): BetDef {
  return { id, type, numbers, payout: PAYOUTS[type], label, outside: true };
}

function buildBets(): BetDef[] {
  const out: BetDef[] = [];
  for (let n = 0; n <= 36; n++) out.push(inside('straight', [n]));
  // Splits: horizontal neighbours on the layout (n, n+3) and vertical (n, n+1) inside one street.
  for (let n = 1; n <= 33; n++) out.push(inside('split', [n, n + 3]));
  for (let n = 1; n <= 35; n++) if (n % 3 !== 0) out.push(inside('split', [n, n + 1]));
  out.push(inside('split', [0, 1]), inside('split', [0, 2]), inside('split', [0, 3]));
  // Streets and the two zero trios.
  for (let s = 1; s <= 34; s += 3) out.push(inside('street', [s, s + 1, s + 2]));
  out.push(inside('street', [0, 1, 2]), inside('street', [0, 2, 3]));
  // Corners and the 0-1-2-3 basket (first four), which pays as a corner.
  for (let n = 1; n <= 32; n++) if (n % 3 !== 0) out.push(inside('corner', [n, n + 1, n + 3, n + 4]));
  out.push(inside('corner', [0, 1, 2, 3]));
  // Six-lines: two adjacent streets.
  for (let s = 1; s <= 31; s += 3) out.push(inside('sixline', range(s, s + 5)));
  // Outside bets.
  out.push(outsideBet('d:1', 'dozen', range(1, 12), '1 to 12'));
  out.push(outsideBet('d:2', 'dozen', range(13, 24), '13 to 24'));
  out.push(outsideBet('d:3', 'dozen', range(25, 36), '25 to 36'));
  for (let c = 1; c <= 3; c++) out.push(outsideBet(`col:${c}`, 'column', range(1, 36).filter((n) => n % 3 === c % 3), '2:1'));
  out.push(outsideBet('red', 'red', range(1, 36).filter((n) => RED_NUMBERS.has(n)), 'Red'));
  out.push(outsideBet('black', 'black', range(1, 36).filter((n) => !RED_NUMBERS.has(n)), 'Black'));
  out.push(outsideBet('odd', 'odd', range(1, 36).filter((n) => n % 2 === 1), 'Odd'));
  out.push(outsideBet('even', 'even', range(1, 36).filter((n) => n % 2 === 0), 'Even'));
  out.push(outsideBet('low', 'low', range(1, 18), '1 to 18'));
  out.push(outsideBet('high', 'high', range(19, 36), '19 to 36'));
  return out;
}

export const ALL_BETS: readonly BetDef[] = buildBets();
export const BETS: ReadonlyMap<string, BetDef> = new Map(ALL_BETS.map((b) => [b.id, b]));

export function getBet(id: string): BetDef {
  const b = BETS.get(id);
  if (!b) throw new Error(`unknown bet: ${id}`);
  return b;
}

/** Bet id for an inside bet covering exactly these numbers (any order). */
export function insideBetId(type: Exclude<BetType, 'dozen' | 'column' | 'red' | 'black' | 'odd' | 'even' | 'low' | 'high'>, nums: number[]): string {
  return inside(type, nums).id;
}
