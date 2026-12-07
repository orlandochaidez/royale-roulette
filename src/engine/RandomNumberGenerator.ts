/**
 * Fair, unbiased random integers from the Web Crypto API.
 * Uses rejection sampling so every value in [0, n) is exactly equally likely.
 * Math.random is never used for outcomes.
 */
export type Uint32Source = () => number;

/** Default source: one 32-bit value from crypto.getRandomValues. */
export function cryptoUint32(): number {
  const buf = new Uint32Array(1);
  globalThis.crypto.getRandomValues(buf);
  return buf[0];
}

const RANGE = 0x1_0000_0000; // 2^32

export class RandomNumberGenerator {
  constructor(private source: Uint32Source = cryptoUint32) {}

  /** Uniform integer in [0, n). */
  int(n: number): number {
    if (!Number.isInteger(n) || n <= 0 || n > RANGE) throw new RangeError('n must be an integer in 1..2^32');
    // Largest multiple of n that fits in 2^32; values at or above it are rejected.
    const limit = RANGE - (RANGE % n);
    for (;;) {
      const v = this.source() >>> 0;
      if (v < limit) return v % n;
    }
  }

  /** A European roulette number 0..36, each with probability 1/37. */
  rouletteNumber(): number {
    return this.int(37);
  }
}
