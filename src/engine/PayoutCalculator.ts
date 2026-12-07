import { getBet } from './bets';

export type Bets = Readonly<Record<string, number>>;

export interface Settlement {
  result: number;
  totalStake: number;
  /** Credits handed back: winning stakes plus profit. */
  totalReturn: number;
  /** totalReturn - totalStake */
  net: number;
  winningBetIds: string[];
}

/** A bet wins if it covers the number. Outside bets never cover 0, so they all lose on 0 (no La Partage). */
export function betWins(betId: string, result: number): boolean {
  return getBet(betId).numbers.includes(result);
}

/** Return for one winning bet: stake back plus stake x payout. */
export function betReturn(betId: string, stake: number, result: number): number {
  if (!betWins(betId, result)) return 0;
  return stake + stake * getBet(betId).payout;
}

export function totalStake(bets: Bets): number {
  let t = 0;
  for (const v of Object.values(bets)) t += v;
  return t;
}

export function settle(bets: Bets, result: number): Settlement {
  if (!Number.isInteger(result) || result < 0 || result > 36) throw new RangeError('bad result');
  let ret = 0;
  const winningBetIds: string[] = [];
  for (const [id, stake] of Object.entries(bets)) {
    if (!Number.isSafeInteger(stake) || stake <= 0) throw new RangeError(`bad stake on ${id}`);
    const r = betReturn(id, stake, result);
    if (r > 0) {
      ret += r;
      winningBetIds.push(id);
    }
  }
  const stake = totalStake(bets);
  return { result, totalStake: stake, totalReturn: ret, net: ret - stake, winningBetIds };
}
