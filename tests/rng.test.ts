import { describe, it, expect } from 'vitest';
import { RandomNumberGenerator } from '../src/engine';

describe('RNG', () => {
  it('chi-square over 370k crypto draws is consistent with uniform 1/37', () => {
    const rng = new RandomNumberGenerator();
    const N = 370_000;
    const counts = new Array(37).fill(0);
    for (let i = 0; i < N; i++) counts[rng.rouletteNumber()]++;
    const e = N / 37;
    const chi = counts.reduce((s, c) => s + ((c - e) ** 2) / e, 0);
    // df = 36. p=0.999 critical value ~ 67.99; p=0.001 lower tail ~ 16.0
    expect(chi).toBeLessThan(67.99);
    expect(chi).toBeGreaterThan(14);
    expect(counts.every((c) => c > 0)).toBe(true);
  });

  it('rejection sampling discards the biased tail', () => {
    // Values >= limit (the top 2^32 % 37 values) must be rejected, otherwise low numbers would be favoured.
    const limit = 2 ** 32 - (2 ** 32 % 37);
    const rejected = Array.from({ length: 2 ** 32 % 37 }, (_, k) => 2 ** 32 - 1 - k);
    const vals = [...rejected, limit - 1, 36];
    let i = 0;
    const rng = new RandomNumberGenerator(() => vals[i++]);
    expect(rng.rouletteNumber()).toBe((limit - 1) % 37);
    expect(i).toBe(rejected.length + 1);
    expect((limit - 1) % 37).toBe(36); // limit is a multiple of 37
  });

  it('always in range', () => {
    const rng = new RandomNumberGenerator();
    for (let i = 0; i < 10000; i++) {
      const n = rng.rouletteNumber();
      expect(Number.isInteger(n) && n >= 0 && n <= 36).toBe(true);
    }
  });

  it('does not use Math.random', () => {
    const orig = Math.random;
    Math.random = () => { throw new Error('Math.random used'); };
    try {
      new RandomNumberGenerator().rouletteNumber();
    } finally {
      Math.random = orig;
    }
  });
});
