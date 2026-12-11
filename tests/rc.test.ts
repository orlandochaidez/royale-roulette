/** Royale Coins in Roulette: exact BigInt balances, save compatibility, limits, exact settlement, formatting. */
import { describe, it, expect } from 'vitest';
import { GameEngine, savedBalance, payoutForRound, payoutForRoundExact, type SaveData } from '../src/engine/GameEngine';
import { VirtualWallet } from '../src/engine/VirtualWallet';
import { SpinHistory } from '../src/engine/SpinHistory';
import { AutoController } from '../src/engine/AutoMode';
import { settle, settleExact } from '../src/engine/PayoutCalculator';
import { ALL_BETS } from '../src/engine/bets';
import { chipLabel, fmt } from '../src/engine/chips';
import { HARD_MAX_ROUND_STAKE, HUB_ROULETTE_LIMITS, normalizeLimits, limitIssue, ROULETTE_MAX_RETURN_MULTIPLE } from '../src/engine/limits';
import { formatRCCompact, formatRCFull, rcForHook } from '../src/engine/rc';

const BIG = 2n ** 60n + 12_345n; // far above 2^53

describe('exact balances (standalone)', () => {
  it('VirtualWallet is exact above 2^53 and refuses unsafe numbers', () => {
    const w = new VirtualWallet(BIG);
    w.credit(1);
    w.debit(2);
    expect(w.balance).toBe(BIG - 1n);
    expect(() => w.credit(2 ** 60)).toThrow();
    expect(() => new VirtualWallet(-1)).toThrow();
    expect(w.canAfford(BIG)).toBe(false);
    expect(w.canAfford(BIG - 1n)).toBe(true);
  });

  it('a round on a huge balance pays exactly, and the save round-trips exactly', () => {
    const save: SaveData = { v: 1, balance: 0, balanceExact: BIG.toString(), bets: {}, lastBets: null, stats: undefined as any, pending: null, startingBalance: 1_000_000 };
    const g = new GameEngine({ save, forcedResults: [17] });
    expect(g.balance).toBe(BIG);
    g.place('n:17', 1_000_000_000);
    expect(g.startRound()).toEqual({ ok: true, result: 17 });
    const s = g.finishRound()!;
    expect(s.totalReturn).toBe(36_000_000_000);
    expect(g.balance).toBe(BIG + 35_000_000_000n);
    const out = g.serialize();
    expect(out.balanceExact).toBe((BIG + 35_000_000_000n).toString());
    expect(out.balance).toBe(0); // above 2^53: the legacy number field is zeroed, never rounded
    expect(new GameEngine({ save: JSON.parse(JSON.stringify(out)) }).balance).toBe(BIG + 35_000_000_000n);
  });

  it('old number saves still load (and are written back readable by the old build)', () => {
    const old = { v: 1, balance: 123_456, bets: { red: 100 }, lastBets: null, stats: { spins: 2, counts: Array(37).fill(0), wagered: 300, won: 200, recent: [1, 2] }, pending: null, startingBalance: 1_000_000 } as SaveData;
    const g = new GameEngine({ save: old });
    expect(g.balance).toBe(123_456n);
    expect(g.history.wagered).toBe(300n);
    const out = g.serialize();
    expect(out.balance).toBe(123_456);
    expect(out.balanceExact).toBe('123456');
    expect(out.stats.wagered).toBe(300);
    expect(out.stats.wageredExact).toBe('300');
    expect(savedBalance({ balance: 2 ** 60 } as any)).toBeNull(); // an unsafe legacy number is not trusted
  });

  it('stats and auto-mode nets accumulate exactly past 2^53', () => {
    const h = new SpinHistory();
    h.record(1, BIG, 0);
    h.record(2, BIG, BIG * 2n);
    expect(h.wagered).toBe(BIG * 2n);
    expect(h.won).toBe(BIG * 2n);
    expect(h.net).toBe(0n);
    expect(new SpinHistory(JSON.parse(JSON.stringify(h.data))).wagered).toBe(BIG * 2n);
    const a = new AutoController();
    a.start({ rounds: 0, stopOnProfit: 1_000, stopOnLoss: 0, pauseWhenHidden: false });
    a.roundSettled(BIG);
    expect(a.net).toBe(BIG);
    expect(a.decide(BIG, 10)).toEqual({ go: false, reason: 'profit' });
  });
});

describe('limits and exact settlement', () => {
  it('table ceiling keeps every round amount below 2^53', () => {
    expect(HARD_MAX_ROUND_STAKE * ROULETTE_MAX_RETURN_MULTIPLE).toBeLessThan(Number.MAX_SAFE_INTEGER);
    const l = normalizeLimits({ minBet: 1, maxBet: 1e300, maxRoundStake: 1e300 });
    expect(l.maxRoundStake).toBe(HARD_MAX_ROUND_STAKE);
    expect(l.maxBet).toBe(HARD_MAX_ROUND_STAKE);
  });

  it('hub limits: low chips 5 to 1K plus big presets to 100M, separate min / per-spot max / per-round max', () => {
    expect(HUB_ROULETTE_LIMITS.presets).toEqual([5, 10, 25, 100, 500, 1_000, 10_000, 50_000, 100_000, 500_000, 1_000_000, 5_000_000, 10_000_000, 50_000_000, 100_000_000]);
    expect(limitIssue({ red: 4 }, HUB_ROULETTE_LIMITS)).toBe('below-min');
    expect(limitIssue({ red: 5 }, HUB_ROULETTE_LIMITS)).toBeNull();
    expect(limitIssue({ red: 100_000_001 }, HUB_ROULETTE_LIMITS)).toBe('above-max');
    const many: Record<string, number> = {};
    for (let i = 0; i <= 10; i++) many[`n:${i}`] = 100_000_000;
    expect(limitIssue(many, HUB_ROULETTE_LIMITS)).toBe('table-max');
    expect(limitIssue({ red: 100_000_000 }, HUB_ROULETTE_LIMITS)).toBeNull();
  });

  it('a host cannot raise limits past the precision ceiling; presets outside the limits are dropped', () => {
    const l = normalizeLimits({ minBet: 10_000, maxBet: 100_000_000, maxRoundStake: 1e9, presets: [1, 10_000, 100_000_000, 1e12] });
    expect(l.presets).toEqual([10_000, 100_000_000]);
  });

  it('settleExact (BigInt) matches settle for every single bet on every result', () => {
    for (const b of ALL_BETS)
      for (let r = 0; r <= 36; r++) {
        const bets = { [b.id]: 100_000_000 };
        expect(settleExact(bets, r).totalReturn).toBe(BigInt(settle(bets, r).totalReturn));
      }
  });

  it('jackpot-scale table: the largest legal standalone round settles exactly', () => {
    const bets = { 'n:7': HARD_MAX_ROUND_STAKE };
    expect(payoutForRound({ result: 7, bets })).toBe(HARD_MAX_ROUND_STAKE * 36);
    expect(payoutForRoundExact({ result: 7, bets })).toBe(BigInt(HARD_MAX_ROUND_STAKE) * 36n);
    expect(() => settle({ 'n:7': Number.MAX_SAFE_INTEGER }, 7)).toThrow(); // would overflow: refused, never rounded
  });

  it('standalone keeps its 1 to 1B chips', () => {
    const g = new GameEngine({ startingBalance: 1_000_000 });
    expect(g.place('red', 1)).toEqual({ ok: true });
    expect(g.limits.presets).toContain(1_000_000_000);
  });
});

describe('formatting', () => {
  it('chip labels and full amounts use the shared RC formatter', () => {
    expect(chipLabel(10_000)).toBe('10K');
    expect(chipLabel(50_000_000)).toBe('50M');
    expect(chipLabel(1_000_000_000)).toBe('1B');
    expect(chipLabel(1_500_000_000_000)).toBe('1.5T'); // was "1500B" before
    expect(fmt(BIG)).toBe(formatRCFull(BIG));
    expect(fmt(1234.6)).toBe('1,235');
    expect(formatRCCompact(BIG)).toBe('1.1Qi');
    expect(rcForHook(5_000_000_000n)).toBe(5_000_000_000);
    expect(rcForHook(BIG)).toBe(BIG.toString());
  });
});
