/** Results history and informational statistics. Past results don't predict future spins. */
import { colorOf } from './wheel';

export interface StatsData {
  spins: number;
  counts: number[]; // 37 entries
  wagered: number;
  won: number; // total credits returned
  recent: number[]; // newest first, max 100
}

export const emptyStats = (): StatsData => ({ spins: 0, counts: Array(37).fill(0), wagered: 0, won: 0, recent: [] });

export class SpinHistory {
  data: StatsData;
  constructor(data?: StatsData) {
    this.data = data && Array.isArray(data.counts) && data.counts.length === 37 ? data : emptyStats();
  }
  record(result: number, wagered: number, returned: number) {
    const d = this.data;
    const counts = d.counts.slice();
    counts[result]++;
    this.data = {
      spins: d.spins + 1,
      counts,
      wagered: d.wagered + wagered,
      won: d.won + returned,
      recent: [result, ...d.recent].slice(0, 100),
    };
  }
  /** Last n results, newest first. */
  last(n = 50) {
    return this.data.recent.slice(0, n);
  }
  get net() {
    return this.data.won - this.data.wagered;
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
  }
}
