/** Results history and informational statistics. Past results don't predict future spins. */
import { colorOf } from './wheel';
import { isRCString, isSafeRC, toRC, type RCInput } from './rc';

/**
 * Saved stats. `wageredExact` / `wonExact` are the exact totals (decimal strings). `wagered` / `won` are kept as
 * numbers too (exact while below 2^53, 0 above it) only so an older build reading this save still loads it.
 */
export interface StatsData {
  spins: number;
  counts: number[]; // 37 entries
  wagered: number;
  won: number; // total credits returned
  recent: number[]; // newest first, max 100
  wageredExact?: string;
  wonExact?: string;
}

export const emptyStats = (): StatsData => ({ spins: 0, counts: Array(37).fill(0), wagered: 0, won: 0, recent: [], wageredExact: '0', wonExact: '0' });

/** Exact total from a save: the exact string when present, else the old number field (older saves). */
function exactOf(str: unknown, num: unknown): bigint {
  if (isRCString(str)) return BigInt(str);
  return Number.isSafeInteger(num) && (num as number) >= 0 ? BigInt(num as number) : 0n;
}
const legacyNum = (b: bigint) => (isSafeRC(b) ? Number(b) : 0);

export class SpinHistory {
  data: StatsData;
  private w = 0n;
  private r = 0n;
  constructor(data?: StatsData) {
    const ok = data && Array.isArray(data.counts) && data.counts.length === 37;
    this.data = ok ? { ...data!, recent: Array.isArray(data!.recent) ? data!.recent : [] } : emptyStats();
    this.w = ok ? exactOf(data!.wageredExact, data!.wagered) : 0n;
    this.r = ok ? exactOf(data!.wonExact, data!.won) : 0n;
    this.sync();
  }
  private sync() {
    this.data = { ...this.data, wagered: legacyNum(this.w), won: legacyNum(this.r), wageredExact: this.w.toString(), wonExact: this.r.toString() };
  }
  /** Exact totals. */
  get wagered(): bigint {
    return this.w;
  }
  get won(): bigint {
    return this.r;
  }
  record(result: number, wagered: RCInput, returned: RCInput) {
    const d = this.data;
    const counts = d.counts.slice();
    counts[result]++;
    this.w += toRC(wagered);
    this.r += toRC(returned);
    this.data = {
      ...d,
      spins: d.spins + 1,
      counts,
      recent: [result, ...d.recent].slice(0, 100),
    };
    this.sync();
  }
  /** Last n results, newest first. */
  last(n = 50) {
    return this.data.recent.slice(0, n);
  }
  get net(): bigint {
    return this.r - this.w;
  }
  summary() {
    let red = 0, black = 0, green = 0, odd = 0, even = 0, low = 0, high = 0;
    this.data.counts.forEach((c, n) => {
      const col = colorOf(n);
      if (col === 'red') red += c;
      else if (col === 'black') black += c;
      else green += c;
      if (n === 0) return;
      if (n % 2) odd += c;
      else even += c;
      if (n <= 18) low += c;
      else high += c;
    });
    return { red, black, green, odd, even, low, high };
  }
  reset() {
    this.data = emptyStats();
    this.w = 0n;
    this.r = 0n;
  }
}
