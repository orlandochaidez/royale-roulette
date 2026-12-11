/**
 * Per-game bet limits. Round amounts (each bet spot, the table total, the round's return) are plain numbers, and these
 * limits keep them exact: the hard table ceiling times the best payout (36x) stays below 2^53. Balances, stats and the
 * ledger are BigInt (see rc.ts), so only round arithmetic relies on this bound.
 */
export interface BetLimits {
  /** Smallest stake on one bet spot. */
  minBet: number;
  /** Largest stake on one bet spot. */
  maxBet: number;
  /** Largest table total for one round. */
  maxRoundStake: number;
  /** Chip presets offered by the game. */
  presets: number[];
}

/** Best return of any roulette bet, as a multiple of its stake (straight up 35:1 plus the stake). */
export const ROULETTE_MAX_RETURN_MULTIPLE = 36;
/** Hard ceiling on a table total, whatever a host configures: 36 x this < Number.MAX_SAFE_INTEGER. */
export const HARD_MAX_ROUND_STAKE = 100_000_000_000_000; // 100T
export const HARD_MAX_BET = HARD_MAX_ROUND_STAKE;

/** Royale Casino hub limits for Roulette: low chips 5 to 1K plus the big 10K to 100M RC presets. */
export const HUB_ROULETTE_PRESETS = [5, 10, 25, 100, 500, 1_000, 10_000, 50_000, 100_000, 500_000, 1_000_000, 5_000_000, 10_000_000, 50_000_000, 100_000_000];
export const HUB_ROULETTE_LIMITS: BetLimits = {
  minBet: 5,
  maxBet: 100_000_000,
  maxRoundStake: 1_000_000_000,
  presets: HUB_ROULETTE_PRESETS,
};

/** Standalone Royale Roulette keeps its existing chips (1 to 1B) and gets only the hard precision ceiling. */
export const STANDALONE_LIMITS: BetLimits = {
  minBet: 1,
  maxBet: HARD_MAX_BET,
  maxRoundStake: HARD_MAX_ROUND_STAKE,
  presets: [1, 10, 100, 1_000, 10_000, 100_000, 1_000_000, 10_000_000, 100_000_000, 1_000_000_000],
};

const posInt = (n: unknown): n is number => Number.isSafeInteger(n) && (n as number) > 0;

/** Validate and clamp a host-supplied config. Anything unusable falls back to the defaults given. */
export function normalizeLimits(l: Partial<BetLimits> | undefined, fallback: BetLimits = STANDALONE_LIMITS): BetLimits {
  if (!l) return fallback;
  const maxRoundStake = Math.min(HARD_MAX_ROUND_STAKE, posInt(l.maxRoundStake) ? l.maxRoundStake : fallback.maxRoundStake);
  const maxBet = Math.min(maxRoundStake, posInt(l.maxBet) ? l.maxBet : fallback.maxBet);
  const minBet = Math.min(maxBet, posInt(l.minBet) ? l.minBet : fallback.minBet);
  const presets = (Array.isArray(l.presets) ? l.presets : fallback.presets).filter((p) => posInt(p) && p >= minBet && p <= maxBet).sort((a, b) => a - b);
  return { minBet, maxBet, maxRoundStake, presets: presets.length ? [...new Set(presets)] : [minBet] };
}

/** Why a set of bets breaks the limits, or null when it is fine. */
export function limitIssue(bets: Readonly<Record<string, number>>, l: BetLimits): 'below-min' | 'above-max' | 'table-max' | 'invalid' | null {
  let total = 0;
  for (const v of Object.values(bets)) {
    if (!posInt(v)) return 'invalid';
    if (v < l.minBet) return 'below-min';
    if (v > l.maxBet) return 'above-max';
    total += v;
    if (total > l.maxRoundStake) return 'table-max';
  }
  return null;
}

/**
 * Smallest bet step for this game: the greatest common divisor of its chip presets (1 standalone, 10K in the hub).
 * Every amount a player can build from the chips is a multiple of it, so ½× rounds down to it.
 */
export function betUnit(l: BetLimits): number {
  const gcd = (a: bigint, b: bigint): bigint => (b === 0n ? a : gcd(b, a % b));
  let g = 0n;
  for (const p of l.presets) if (posInt(p)) g = gcd(BigInt(p), g);
  return g > 0n ? Number(g) : 1;
}
