import { describe, it, expect } from 'vitest';
import {
  ALL_BETS, BETS, getBet, insideBetId, settle, betReturn, RED_NUMBERS, colorOf, WHEEL_ORDER,
  BetSlip, VirtualWallet, GameEngine, RandomNumberGenerator, SpinHistory, AutoController, DEFAULT_AUTO,
} from '../src/engine';

const red = [1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36];

describe('wheel basics', () => {
  it('has the European order and 18 red / 18 black / 1 green', () => {
    expect(WHEEL_ORDER.join(',')).toBe('0,32,15,19,4,21,2,25,17,34,6,27,13,36,11,30,8,23,10,5,24,16,33,1,20,14,31,9,22,18,29,7,28,12,35,3,26');
    expect(new Set(WHEEL_ORDER).size).toBe(37);
    expect([...RED_NUMBERS].sort((a, b) => a - b)).toEqual(red);
    expect(WHEEL_ORDER.filter((n) => colorOf(n) === 'black').length).toBe(18);
    expect(colorOf(0)).toBe('green');
    // Colors alternate around the wheel
    for (let i = 1; i < 36; i++) expect(colorOf(WHEEL_ORDER[i])).not.toBe(colorOf(WHEEL_ORDER[i + 1]));
  });
});

describe('bet catalogue', () => {
  const count = (t: string) => ALL_BETS.filter((b) => b.type === t).length;
  it('has every standard bet', () => {
    expect(count('straight')).toBe(37);
    expect(count('split')).toBe(60); // 57 + 3 zero splits
    expect(count('street')).toBe(14); // 12 + 2 trios
    expect(count('corner')).toBe(23); // 22 + basket 0-1-2-3
    expect(count('sixline')).toBe(11);
    expect(count('dozen')).toBe(3);
    expect(count('column')).toBe(3);
    for (const t of ['red', 'black', 'odd', 'even', 'low', 'high']) expect(count(t)).toBe(1);
  });
  it('payouts per type', () => {
    const p: Record<string, number> = { straight: 35, split: 17, street: 11, corner: 8, sixline: 5, dozen: 2, column: 2, red: 1, black: 1, odd: 1, even: 1, low: 1, high: 1 };
    for (const b of ALL_BETS) expect(b.payout).toBe(p[b.type]);
  });
  it('every bet has a fair-structure house edge of exactly 1/37', () => {
    for (const b of ALL_BETS) {
      // expected return per credit = (k/37) * (payout+1)
      expect((b.numbers.length * (b.payout + 1)) / 37).toBeCloseTo(36 / 37, 12);
    }
  });
  it('outside bets never include 0; columns and dozens are correct', () => {
    for (const b of ALL_BETS.filter((x) => x.outside)) expect(b.numbers.includes(0)).toBe(false);
    expect(getBet('col:1').numbers[0]).toBe(1);
    expect(getBet('col:3').numbers).toContain(36);
    expect(getBet('col:2').numbers).toEqual([2, 5, 8, 11, 14, 17, 20, 23, 26, 29, 32, 35]);
    expect(getBet('d:2').numbers[0]).toBe(13);
    expect(getBet('red').numbers).toEqual(red);
  });
  it('zero inside bets exist', () => {
    for (const id of ['sp:0-1', 'sp:0-2', 'sp:0-3', 'st:0-1-2', 'st:0-2-3', 'c:0-1-2-3']) expect(BETS.has(id)).toBe(true);
    expect(insideBetId('split', [3, 0])).toBe('sp:0-3');
  });
  it('splits only join adjacent numbers', () => {
    expect(BETS.has('sp:3-4')).toBe(false);
    expect(BETS.has('sp:1-2')).toBe(true);
    expect(BETS.has('sp:33-36')).toBe(true);
  });
});

describe('payouts', () => {
  const cases: [string, number, number, number][] = [
    // bet, stake, result, expected total return (stake + profit)
    ['n:17', 10, 17, 360],
    ['n:17', 10, 18, 0],
    ['n:0', 5, 0, 180],
    ['sp:17-20', 10, 20, 180],
    ['sp:0-2', 10, 0, 180],
    ['sp:0-2', 10, 2, 180],
    ['st:13-14-15', 10, 14, 120],
    ['st:0-1-2', 10, 0, 120],
    ['st:0-2-3', 10, 3, 120],
    ['c:17-18-20-21', 10, 21, 90],
    ['c:0-1-2-3', 10, 0, 90],
    ['sl:31-32-33-34-35-36', 10, 36, 60],
    ['d:1', 10, 12, 30],
    ['d:3', 10, 0, 0],
    ['col:3', 10, 36, 30],
    ['col:1', 10, 0, 0],
    ['red', 10, 1, 20],
    ['red', 10, 0, 0],
    ['black', 10, 2, 20],
    ['odd', 10, 35, 20],
    ['even', 10, 0, 0], // 0 is not even for betting
    ['low', 10, 18, 20],
    ['high', 10, 19, 20],
    ['high', 10, 0, 0],
  ];
  it.each(cases)('%s stake %d on %d returns %d', (id, stake, res, expected) => {
    expect(betReturn(id, stake, res)).toBe(expected);
  });

  it('every bet wins on each of its numbers and loses elsewhere', () => {
    for (const b of ALL_BETS) {
      for (let n = 0; n <= 36; n++) {
        const r = settle({ [b.id]: 7 }, n);
        if (b.numbers.includes(n)) expect(r.totalReturn).toBe(7 * (b.payout + 1));
        else expect(r.totalReturn).toBe(0);
      }
    }
  });

  it('on 0, every outside bet loses (no La Partage)', () => {
    const bets = Object.fromEntries(ALL_BETS.filter((b) => b.outside).map((b) => [b.id, 100]));
    const r = settle(bets, 0);
    expect(r.totalReturn).toBe(0);
    expect(r.net).toBe(-100 * 12);
  });

  it('overlapping bets settle independently', () => {
    const bets = { 'n:17': 10, 'sp:17-20': 10, 'c:17-18-20-21': 10, 'black': 10, 'odd': 10, 'd:2': 10, 'col:2': 10, 'red': 10 };
    const r = settle(bets, 17);
    // 360 + 180 + 90 + 20 + 20 + 30 + 30 + 0
    expect(r.totalReturn).toBe(730);
    expect(r.totalStake).toBe(80);
    expect(r.net).toBe(650);
    expect(r.winningBetIds.sort()).toEqual(['black', 'c:17-18-20-21', 'col:2', 'd:2', 'n:17', 'odd', 'sp:17-20'].sort());
    expect(settle(bets, 0).totalReturn).toBe(0);
  });

  it('handles huge integer stakes exactly', () => {
    const r = settle({ 'n:36': 1_000_000_000 }, 36);
    expect(r.totalReturn).toBe(36_000_000_000);
    expect(Number.isSafeInteger(r.totalReturn)).toBe(true);
  });
  it('rejects non-integer stakes', () => {
    expect(() => settle({ red: 1.5 }, 1)).toThrow();
  });
});

describe('wallet and bet slip', () => {
  it('wallet debit/credit and insufficient funds', () => {
    const w = new VirtualWallet(100);
    w.debit(40);
    expect(w.balance).toBe(BigInt(60));
    expect(() => w.debit(61)).toThrow();
    w.credit(5);
    expect(w.balance).toBe(BigInt(65));
    expect(() => w.credit(0.5)).toThrow();
    expect(() => new VirtualWallet(-1)).toThrow();
  });
  it('total can never exceed balance', () => {
    const s = new BetSlip();
    expect(s.place('red', 60, 100).ok).toBe(true);
    expect(s.place('black', 50, 100)).toEqual({ ok: false, reason: 'insufficient' });
    expect(s.place('black', 40, 100).ok).toBe(true);
    expect(s.total).toBe(100);
    expect(s.place('n:1', 1, 100).ok).toBe(false);
  });
  it('stacks chips on the same spot', () => {
    const s = new BetSlip();
    s.place('n:5', 10, 1000);
    s.place('n:5', 100, 1000);
    expect(s.current['n:5']).toBe(110);
  });
  it('rejects unknown bets and bad amounts', () => {
    const s = new BetSlip();
    expect(s.place('sp:3-4', 1, 100).ok).toBe(false);
    expect(s.place('red', 0, 100).ok).toBe(false);
    expect(s.place('red', 2.5, 100).ok).toBe(false);
  });
  it('half rounds down and drops zeroed bets', () => {
    const s = new BetSlip();
    s.place('red', 11, 1000);
    s.place('n:1', 1, 1000);
    s.half();
    expect(s.current).toEqual({ red: 5 });
    expect(s.half().ok).toBe(true);
    expect(s.current).toEqual({ red: 2 });
  });
  it('double only when the balance allows', () => {
    const s = new BetSlip();
    s.place('red', 30, 100);
    s.place('n:1', 10, 100);
    expect(s.double(100).ok).toBe(true);
    expect(s.current).toEqual({ red: 60, 'n:1': 20 });
    expect(s.double(100)).toEqual({ ok: false, reason: 'insufficient' });
    expect(s.total).toBe(80);
  });
  it('undo walks back placements, clear, half and double', () => {
    const s = new BetSlip();
    s.place('red', 10, 1000);
    s.place('n:1', 5, 1000);
    s.place('n:1', 5, 1000);
    s.double(1000);
    s.clear();
    expect(s.isEmpty).toBe(true);
    s.undo();
    expect(s.current).toEqual({ red: 20, 'n:1': 20 });
    s.undo();
    expect(s.current).toEqual({ red: 10, 'n:1': 10 });
    s.undo();
    expect(s.current).toEqual({ red: 10, 'n:1': 5 });
    s.undo();
    s.undo();
    expect(s.isEmpty).toBe(true);
    expect(s.undo().ok).toBe(false);
    expect(s.clear()).toEqual({ ok: false, reason: 'empty' });
  });
});

describe('game engine rounds', () => {
  it('stake returned plus profit, balance updates', () => {
    const g = new GameEngine({ startingBalance: 1000, forcedResults: [17, 0, 4] });
    g.place('n:17', 10);
    g.place('red', 100);
    g.place('d:2', 50);
    const r = g.startRound();
    expect(r).toEqual({ ok: true, result: 17 });
    expect(g.balance).toBe(BigInt(840));
    expect(g.place('red', 1).ok).toBe(false); // locked during spin
    expect(g.startRound()).toEqual({ ok: false, reason: 'busy' }); // never two rounds at once
    const s = g.finishRound()!;
    expect(s.totalReturn).toBe(360 + 0 + 150);
    expect(g.balance).toBe(BigInt(840 + 510));
    expect(g.history.data.wagered).toBe(160);
    expect(g.history.data.won).toBe(510);
    // bets stay on table; next forced result 0 loses all
    g.startRound();
    g.finishRound();
    expect(g.balance).toBe(BigInt(1350 - 160));
    expect(g.history.last()).toEqual([0, 17]);
  });
  it('refuses to spin with insufficient credits or no bets', () => {
    const g = new GameEngine({ startingBalance: 100, forcedResults: [5] });
    expect(g.startRound()).toEqual({ ok: false, reason: 'empty' });
    g.place('black', 100);
    g.startRound();
    g.finishRound(); // 5 is red -> lose everything
    expect(g.balance).toBe(BigInt(0));
    expect(g.startRound()).toEqual({ ok: false, reason: 'insufficient' });
    expect(g.canRefill).toBe(true);
    g.refill();
    expect(g.balance).toBe(BigInt(100));
  });
  it('repeat bet restores last pattern', () => {
    const g = new GameEngine({ startingBalance: 1000, forcedResults: [1] });
    g.place('sp:0-1', 20);
    g.startRound();
    g.finishRound();
    g.clear();
    expect(g.tableTotal).toBe(0);
    expect(g.repeat().ok).toBe(true);
    expect(g.slip.current).toEqual({ 'sp:0-1': 20 });
  });
  it('the outcome does not depend on bets (same RNG stream, different bets)', () => {
    const seq = (k: number) => { let i = k; return () => (i = (Math.imul(i, 1664525) + 1013904223) >>> 0); };
    const a = new GameEngine({ rng: new RandomNumberGenerator(seq(42)), startingBalance: 1e9 });
    const b = new GameEngine({ rng: new RandomNumberGenerator(seq(42)), startingBalance: 1e9 });
    a.place('n:0', 1);
    b.place('red', 1_000_000);
    b.place('n:7', 5_000);
    for (let i = 0; i < 50; i++) {
      const ra = a.startRound(); a.finishRound();
      const rb = b.startRound(); b.finishRound();
      expect(ra).toEqual(rb);
    }
  });
  it('a round interrupted by reload is settled on load with its decided result', () => {
    const g = new GameEngine({ startingBalance: 1000, forcedResults: [9] });
    g.place('n:9', 10);
    g.startRound();
    const save = JSON.parse(JSON.stringify(g.serialize()));
    const g2 = new GameEngine({ save });
    expect(g2.phase).toBe('idle');
    expect(g2.balance).toBe(BigInt(990 + 360));
    expect(g2.history.last()).toEqual([9]);
  });
});

describe('stats', () => {
  it('summaries', () => {
    const h = new SpinHistory();
    [0, 1, 2, 19, 36].forEach((n) => h.record(n, 10, 0));
    expect(h.summary()).toEqual({ red: 3, black: 1, green: 1, odd: 2, even: 2, low: 2, high: 2 });
    expect(h.net).toBe(BigInt(-50));
  });
});

describe('auto mode', () => {
  it('off by default and stops on rounds / profit / loss / credits / user', () => {
    const g = new GameEngine();
    expect(g.auto.active).toBe(false);
    const a = new AutoController();
    a.start({ ...DEFAULT_AUTO, rounds: 2 });
    expect(a.decide(100, 10).go).toBe(true);
    a.roundSettled(-10);
    expect(a.decide(100, 10).go).toBe(true);
    a.roundSettled(-10);
    expect(a.decide(100, 10)).toEqual({ go: false, reason: 'rounds' });
    expect(a.active).toBe(false);

    a.start({ ...DEFAULT_AUTO, rounds: 0, stopOnProfit: 50 });
    a.roundSettled(60);
    expect(a.decide(100, 10)).toEqual({ go: false, reason: 'profit' });

    a.start({ ...DEFAULT_AUTO, rounds: 0, stopOnLoss: 20 });
    a.roundSettled(-20);
    expect(a.decide(100, 10)).toEqual({ go: false, reason: 'loss' });

    a.start({ ...DEFAULT_AUTO, rounds: 0 });
    expect(a.decide(5, 10)).toEqual({ go: false, reason: 'credits' });

    a.start({ ...DEFAULT_AUTO, rounds: 0 });
    a.requestStop();
    expect(a.decide(100, 10)).toEqual({ go: false, reason: 'user' });
  });
});
