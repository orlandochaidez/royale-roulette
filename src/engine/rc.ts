/**
 * Royale Coins (RC): exact integer amounts and the one shared formatter used by Roulette and the Royale Casino hub.
 * Virtual credits only. No monetary value. Not real gambling. Nothing here can be bought, sold or cashed out.
 *
 * Amounts are BigInt in memory and canonical decimal strings in storage ("0", "5000000000"; no sign, no leading zeros,
 * no exponent). Numbers are accepted on input only when they are safe integers, so a value above 2^53 can never be
 * rounded on its way in.
 */
export type RCInput = bigint | number | string;

export const RC_NAME = 'Royale Coins';
export const RC_CODE = 'RC';
/** Sanity ceiling for any single amount or balance (10^30 RC): far beyond any reachable value, keeps storage bounded. */
export const RC_MAX = 10n ** 30n;
const CANON = /^(0|[1-9]\d{0,40})$/;

/** Exact BigInt from a bigint, a safe-integer number, or a canonical decimal string. Throws on anything else. */
export function toRC(v: RCInput): bigint {
  if (typeof v === 'bigint') return v;
  if (typeof v === 'number') {
    if (!Number.isSafeInteger(v)) throw new RangeError(`RC amount is not a safe integer: ${v}`);
    return BigInt(v);
  }
  if (typeof v === 'string') {
    const neg = v.startsWith('-');
    const body = neg ? v.slice(1) : v;
    if (!CANON.test(body) || (neg && body === '0')) throw new RangeError(`RC amount is not a canonical integer string: ${JSON.stringify(v)}`);
    return neg ? -BigInt(body) : BigInt(body);
  }
  throw new TypeError('RC amount must be a bigint, number or string');
}

/** Like toRC but returns null instead of throwing. */
export function tryRC(v: unknown): bigint | null {
  try {
    return toRC(v as RCInput);
  } catch {
    return null;
  }
}

/** A canonical, non-negative stored amount ("0", "123"). */
export function isRCString(v: unknown): v is string {
  return typeof v === 'string' && CANON.test(v) && BigInt(v) <= RC_MAX;
}

/** Storage form of an amount. */
export const rcString = (v: RCInput): string => toRC(v).toString();

/** Number for UI math (animation, ratios). Exact only up to 2^53; never use it for balances or ledger values. */
export const rcApprox = (v: RCInput): number => Number(toRC(v));

export const isSafeRC = (v: bigint) => v >= BigInt(Number.MIN_SAFE_INTEGER) && v <= BigInt(Number.MAX_SAFE_INTEGER);

/** Exact, grouped: 5000000000 -> "5,000,000,000". */
export function formatRCFull(v: RCInput): string {
  const b = toRC(v);
  const neg = b < 0n;
  const s = (neg ? -b : b).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return (neg ? '-' : '') + s;
}

/** Short scale used everywhere in the hub: K, M, B, T, then Qa (10^15), Qi, Sx, Sp, Oc, No, Dc (10^33). */
const UNITS: [bigint, string][] = [
  [10n ** 33n, 'Dc'],
  [10n ** 30n, 'No'],
  [10n ** 27n, 'Oc'],
  [10n ** 24n, 'Sp'],
  [10n ** 21n, 'Sx'],
  [10n ** 18n, 'Qi'],
  [10n ** 15n, 'Qa'],
  [10n ** 12n, 'T'],
  [10n ** 9n, 'B'],
  [10n ** 6n, 'M'],
  [10n ** 3n, 'K'],
];

/**
 * Compact: 5000 -> "5K", 100000 -> "100K", 5e6 -> "5M", 2e10 -> "20B", 1.5e12 -> "1.5T". Below 1,000 the full number.
 * One decimal at most, TRUNCATED (never rounded up), so a compact balance never shows more than the player has:
 * 999,999 is "999.9K", not "1M". Exact for any size (BigInt).
 */
export function formatRCCompact(v: RCInput): string {
  const b = toRC(v);
  const neg = b < 0n;
  const a = neg ? -b : b;
  const sign = neg ? '-' : '';
  for (const [u, s] of UNITS) {
    if (a >= u) {
      const tenths = (a * 10n) / u; // truncated
      const whole = tenths / 10n;
      const frac = tenths % 10n;
      return `${sign}${whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',')}${frac ? '.' + frac.toString() : ''}${s}`;
    }
  }
  return sign + a.toString();
}

/** "5B RC" / "5,000,000,000 RC". */
export const formatRC = (v: RCInput, mode: 'compact' | 'full' = 'compact') => `${mode === 'compact' ? formatRCCompact(v) : formatRCFull(v)} ${RC_CODE}`;

/** Signed, for nets: "+1.5M", "-200K", "0". */
export function formatRCSigned(v: RCInput, mode: 'compact' | 'full' = 'compact'): string {
  const b = toRC(v);
  const body = mode === 'compact' ? formatRCCompact(b) : formatRCFull(b);
  return b > 0n ? `+${body}` : body;
}

export const rcMin = (a: bigint, b: bigint) => (a < b ? a : b);
export const rcMax = (a: bigint, b: bigint) => (a > b ? a : b);

/** For test hooks / JSON: a number while exact, else the decimal string. */
export const rcForHook = (v: RCInput): number | string => {
  const b = toRC(v);
  return isSafeRC(b) ? Number(b) : b.toString();
};
