import { describe, it, expect, beforeEach } from 'vitest';
import { BetSlip, GameEngine, HUB_ROULETTE_LIMITS, STANDALONE_LIMITS, betUnit, settle, normalizeLimits, type RoundBank } from '../src/engine';
import { loadSettings, saveSettings, defaultSettings, SETTINGS_KEY } from '../src/game/settings';

const hubSlip = () => {
  const s = new BetSlip();
  s.limits = HUB_ROULETTE_LIMITS;
  return s;
};

describe('bet unit', () => {
  it('is the chip step: 1 standalone, 10K in the hub', () => {
    expect(betUnit(STANDALONE_LIMITS)).toBe(1);
    expect(betUnit(HUB_ROULETTE_LIMITS)).toBe(10_000);
    expect(betUnit(normalizeLimits({ minBet: 25, maxBet: 1000, maxRoundStake: 5000, presets: [25, 100, 250] }))).toBe(25);
  });
});

describe('2× (double)', () => {
  it('doubles every bet on the table', () => {
    const s = new BetSlip();
    s.place('red', 30, 1000);
    s.place('n:17', 7, 1000);
    s.place('c:1-2-4-5', 1, 1000);
    expect(s.double(1000)).toEqual({ ok: true });
    expect(s.current).toEqual({ red: 60, 'n:17': 14, 'c:1-2-4-5': 2 });
    expect(s.total).toBe(76);
  });
  it('is all or nothing against the balance (bigint balance, exact)', () => {
    const s = new BetSlip();
    s.place('red', 50, 100n);
    s.place('black', 50, 100n);
    expect(s.double(199n)).toEqual({ ok: false, reason: 'insufficient' });
    expect(s.current).toEqual({ red: 50, black: 50 });
    expect(s.double(200n)).toEqual({ ok: true });
    expect(s.total).toBe(200);
  });
  it('refuses when a spot would pass the max bet, leaving the table untouched', () => {
    const s = hubSlip();
    s.place('red', 60_000_000, 10n ** 12n);
    s.place('n:5', 10_000, 10n ** 12n);
    expect(s.double(10n ** 12n)).toEqual({ ok: false, reason: 'limit' }); // 120M > 100M per spot
    expect(s.current).toEqual({ red: 60_000_000, 'n:5': 10_000 });
  });
  it('refuses when the table total would pass the round limit', () => {
    const s = hubSlip();
    for (const id of ['red', 'black', 'odd', 'even', 'low', 'high']) s.place(id, 100_000_000, 10n ** 12n); // 600M
    expect(s.double(10n ** 12n)).toEqual({ ok: false, reason: 'limit' }); // 1.2B > 1B
    expect(s.total).toBe(600_000_000);
  });
  it('works near the precision ceiling without rounding', () => {
    const s = new BetSlip();
    const big = 40_000_000_000_000; // 40T
    s.place('red', big, 10n ** 20n);
    expect(s.double(10n ** 20n)).toEqual({ ok: true });
    expect(s.current.red).toBe(80_000_000_000_000);
    expect(s.double(10n ** 20n)).toEqual({ ok: false, reason: 'limit' }); // 160T > 100T hard ceiling
  });
});

describe('½× (half)', () => {
  it('rounds down to the chip step and drops bets below the minimum (hub)', () => {
    const s = hubSlip();
    const bal = 10n ** 12n;
    s.place('red', 50_000, bal); // -> 25K -> 20K
    s.place('n:3', 10_000, bal); // -> 5K < 10K min: dropped
    s.place('d:1', 1_000_000, bal); // -> 500K
    expect(s.half(bal)).toEqual({ ok: true });
    expect(s.current).toEqual({ red: 20_000, 'd:1': 500_000 });
    for (const v of Object.values(s.current)) expect(v % 10_000).toBe(0);
  });
  it('standalone halves to whole credits', () => {
    const s = new BetSlip();
    s.place('red', 11, 1000);
    s.place('n:1', 1, 1000);
    expect(s.half()).toEqual({ ok: true });
    expect(s.current).toEqual({ red: 5 });
  });
  it('refuses when every bet would fall below the minimum (table unchanged)', () => {
    const s = hubSlip();
    s.place('red', 10_000, 10n ** 9n);
    s.place('black', 10_000, 10n ** 9n);
    expect(s.half(10n ** 9n)).toEqual({ ok: false, reason: 'min' });
    expect(s.current).toEqual({ red: 10_000, black: 10_000 });
    const t = new BetSlip();
    t.place('red', 1, 10);
    expect(t.half()).toEqual({ ok: false, reason: 'min' });
    expect(t.current).toEqual({ red: 1 });
  });
});

describe('empty table: scale last round', () => {
  it('has nothing to act on with no table and no last bets', () => {
    const s = new BetSlip();
    expect(s.canScale(null)).toBe(false);
    expect(s.double(1000, null)).toEqual({ ok: false, reason: 'empty' });
    expect(s.half(1000, null)).toEqual({ ok: false, reason: 'empty' });
  });
  it('doubles / halves the last round onto an empty table', () => {
    const last = { red: 40, 'n:7': 6 };
    const s = new BetSlip();
    expect(s.canScale(last)).toBe(true);
    expect(s.double(1000, last)).toEqual({ ok: true });
    expect(s.current).toEqual({ red: 80, 'n:7': 12 });
    s.clear();
    expect(s.half(1000, last)).toEqual({ ok: true });
    expect(s.current).toEqual({ red: 20, 'n:7': 3 });
    expect(last).toEqual({ red: 40, 'n:7': 6 }); // the pattern itself is never mutated
  });
  it('the last round is ignored when the table already has bets', () => {
    const s = new BetSlip();
    s.place('black', 5, 100);
    expect(s.double(100, { red: 40 })).toEqual({ ok: true });
    expect(s.current).toEqual({ black: 10 });
  });
  it('blocks when last round x2 (or x½) does not fit the balance', () => {
    const s = new BetSlip();
    expect(s.double(79, { red: 40 })).toEqual({ ok: false, reason: 'insufficient' });
    expect(s.half(19, { red: 40 })).toEqual({ ok: false, reason: 'insufficient' });
    expect(s.isEmpty).toBe(true);
  });
});

describe('undo treats ½× / 2× as one step', () => {
  it('undoes a multi-bet double and half in one step each', () => {
    const s = new BetSlip();
    s.place('red', 10, 1000);
    s.place('n:1', 4, 1000);
    s.place('d:2', 6, 1000);
    s.double(1000);
    expect(s.current).toEqual({ red: 20, 'n:1': 8, 'd:2': 12 });
    s.undo();
    expect(s.current).toEqual({ red: 10, 'n:1': 4, 'd:2': 6 });
    s.half();
    expect(s.current).toEqual({ red: 5, 'n:1': 2, 'd:2': 3 });
    s.undo();
    expect(s.current).toEqual({ red: 10, 'n:1': 4, 'd:2': 6 });
  });
  it('undo after scaling last round onto an empty table goes back to empty', () => {
    const s = new BetSlip();
    s.double(1000, { red: 40 });
    s.undo();
    expect(s.isEmpty).toBe(true);
  });
  it('a refused 2× adds no undo step', () => {
    const s = new BetSlip();
    s.place('red', 60, 100);
    expect(s.double(100).ok).toBe(false);
    s.undo();
    expect(s.isEmpty).toBe(true);
    expect(s.canUndo).toBe(false);
  });
});

describe('GameEngine ½× / 2×', () => {
  it('uses last round bets on an empty table, disabled with nothing to scale', () => {
    const e = new GameEngine({ startingBalance: 10_000, forcedResults: [0] });
    expect(e.canScale).toBe(false);
    expect(e.double().ok).toBe(false);
    e.place('red', 100);
    expect(e.startRound().ok).toBe(true);
    expect(e.canScale).toBe(false); // spinning
    expect(e.double()).toEqual({ ok: false, reason: 'invalid' });
    e.finishRound();
    e.clear(); // bets stay on the table after a round; clear it to reach the empty-table case
    expect(e.slip.isEmpty).toBe(true);
    expect(e.canScale).toBe(true);
    expect(e.double()).toEqual({ ok: true });
    expect(e.slip.current).toEqual({ red: 200 });
    e.undo();
    expect(e.half()).toEqual({ ok: true });
    expect(e.slip.current).toEqual({ red: 50 });
  });
  it('2× is blocked by the wallet balance (exact)', () => {
    const e = new GameEngine({ startingBalance: 1_000 });
    e.place('red', 300);
    e.place('black', 200);
    expect(e.double()).toEqual({ ok: true }); // 1000 = balance
    expect(e.double()).toEqual({ ok: false, reason: 'insufficient' });
    expect(e.tableTotal).toBe(1000);
    expect(e.balance).toBe(1_000n);
  });
  it('2× in hub mode checks the bank balance and the hub limits', async () => {
    const bank = fakeBank(300_000n);
    const e = new GameEngine({ bank, limits: HUB_ROULETTE_LIMITS, forcedResults: [1] });
    e.place('red', 100_000);
    expect(e.double()).toEqual({ ok: true });
    expect(e.double()).toEqual({ ok: false, reason: 'insufficient' }); // 400K > 300K
    e.half();
    e.half(); // 50K
    expect(e.slip.current).toEqual({ red: 50_000 });
    expect(e.half()).toEqual({ ok: true }); // 25K -> 20K (10K step)
    expect(e.slip.current).toEqual({ red: 20_000 });
  });
});

describe('settlement is unchanged by scaling (exactly once)', () => {
  it('a doubled table settles with the normal payout rules, once', () => {
    const e = new GameEngine({ startingBalance: 10_000, forcedResults: [17] });
    e.place('n:17', 10);
    e.place('red', 20);
    e.double(); // n:17 20, red 40
    const bets = { ...e.slip.current };
    expect(e.startRound()).toEqual({ ok: true, result: 17 });
    const s = e.finishRound()!;
    expect(s).toEqual(settle(bets, 17));
    expect(s.totalReturn).toBe(20 * 36); // 17 is black: red loses
    expect(e.balance).toBe(10_000n - 60n + 720n);
    expect(e.finishRound()).toBeNull(); // never twice
    expect(e.balance).toBe(10_660n);
  });
  it('results come from the RNG/forced sequence regardless of bet scaling', () => {
    const a = new GameEngine({ startingBalance: 10_000, forcedResults: [5, 0, 36] });
    const b = new GameEngine({ startingBalance: 10_000, forcedResults: [5, 0, 36] });
    const outA: number[] = [];
    const outB: number[] = [];
    for (let i = 0; i < 3; i++) {
      a.place('red', 10);
      b.place('red', 10);
      b.double();
      b.half();
      b.double();
      const ra = a.startRound();
      const rb = b.startRound();
      if (ra.ok) outA.push(ra.result);
      if (rb.ok) outB.push(rb.result);
      a.finishRound();
      b.finishRound();
      a.clear();
      b.clear();
    }
    expect(outA).toEqual([5, 0, 36]);
    expect(outB).toEqual(outA);
  });
});

describe('Skip spin setting persistence', () => {
  let store: Map<string, string>;
  beforeEach(() => {
    store = new Map();
    (globalThis as any).localStorage = {
      getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
      setItem: (k: string, v: string) => void store.set(k, String(v)),
      removeItem: (k: string) => void store.delete(k),
    };
  });
  it('defaults off', () => {
    expect(defaultSettings().skipSpin).toBe(false);
    expect(loadSettings().skipSpin).toBe(false);
  });
  it('survives a reload under the standalone key', () => {
    saveSettings({ ...loadSettings(), skipSpin: true });
    expect(JSON.parse(store.get(SETTINGS_KEY)!).skipSpin).toBe(true);
    expect(loadSettings().skipSpin).toBe(true);
  });
  it("survives a reload under the hub's storagePrefix key, independent of standalone", () => {
    const hubKey = 'royale-casino:roulette:settings';
    saveSettings({ ...loadSettings(hubKey), skipSpin: true }, hubKey);
    expect(loadSettings(hubKey).skipSpin).toBe(true);
    expect(loadSettings().skipSpin).toBe(false);
  });
  it('an older save without the field loads as off; junk values are not truthy', () => {
    store.set(SETTINGS_KEY, JSON.stringify({ fastSpin: true }));
    expect(loadSettings().skipSpin).toBe(false);
    expect(loadSettings().fastSpin).toBe(true);
    store.set(SETTINGS_KEY, JSON.stringify({ skipSpin: 'yes' }));
    expect(loadSettings().skipSpin).toBe(false);
  });
});

function fakeBank(start: bigint): RoundBank {
  let balance = start;
  const pend = new Map<string, number>();
  return {
    get balance() {
      return balance;
    },
    async begin({ roundId, stake }) {
      if (BigInt(stake) > balance) return { ok: false, reason: 'insufficient' };
      balance -= BigInt(stake);
      pend.set(roundId, stake);
      return { ok: true };
    },
    async settle(roundId, payout) {
      if (!pend.has(roundId)) return { ok: true, already: true };
      pend.delete(roundId);
      balance += BigInt(payout);
      return { ok: true };
    },
    canRefill: () => false,
    refill: async () => false,
    subscribe: () => () => {},
  };
}
