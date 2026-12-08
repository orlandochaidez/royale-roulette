import { describe, it, expect } from 'vitest';
import { GameEngine, payoutForRound, type RoundBank } from '../src/engine';

/** Minimal in-memory bank with the same contract the casino hub's wallet implements. */
function fakeBank(start = 10_000) {
  let balance = start;
  const pending = new Map<string, { stake: number; meta: any }>();
  const settled = new Set<string>();
  const subs = new Set<() => void>();
  const log: string[] = [];
  const bank: RoundBank & { pending: typeof pending; log: string[]; settled: Set<string> } = {
    get balance() {
      return balance;
    },
    pending,
    settled,
    log,
    async begin({ roundId, stake, meta }) {
      if (pending.has(roundId) || settled.has(roundId)) return { ok: false, reason: 'duplicate' };
      if (stake > balance) return { ok: false, reason: 'insufficient' };
      balance -= stake;
      pending.set(roundId, { stake, meta });
      log.push(`bet ${stake}`);
      subs.forEach((f) => f());
      return { ok: true };
    },
    async settle(roundId, payout) {
      if (settled.has(roundId)) return { ok: true, already: true };
      if (!pending.has(roundId)) return { ok: false };
      pending.delete(roundId);
      settled.add(roundId);
      balance += payout;
      log.push(`payout ${payout}`);
      subs.forEach((f) => f());
      return { ok: true };
    },
    canRefill: () => balance < 1000,
    async refill() {
      balance = start;
      return true;
    },
    subscribe(f) {
      subs.add(f);
      return () => subs.delete(f);
    },
  };
  return bank;
}

describe('GameEngine with an external RoundBank (casino hub mode)', () => {
  it('reserves the stake before the result, then pays once', async () => {
    const bank = fakeBank();
    const e = new GameEngine({ bank, forcedResults: [17] });
    e.place('n:17', 100);
    const r = await e.beginRound();
    expect(r).toEqual({ ok: true, result: 17 });
    expect(bank.balance).toBe(9_900);
    const [id] = [...bank.pending.keys()];
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    expect(bank.pending.get(id)!.meta).toEqual({ result: 17, bets: { 'n:17': 100 } });
    const s = await e.completeRound();
    expect(s!.totalReturn).toBe(3_600);
    expect(bank.balance).toBe(13_500);
    expect(await e.completeRound()).toBeNull();
    expect(bank.log).toEqual(['bet 100', 'payout 3600']);
  });

  it('refuses a second round while one is starting or running, and the sync path entirely', async () => {
    const bank = fakeBank();
    const e = new GameEngine({ bank, forcedResults: [0] });
    e.place('red', 100);
    expect(e.startRound()).toEqual({ ok: false, reason: 'busy' });
    const [a, b] = await Promise.all([e.beginRound(), e.beginRound()]);
    expect([a.ok, b.ok].sort()).toEqual([false, true]);
    expect(bank.balance).toBe(9_900);
    expect(e.finishRound()).toBeNull(); // the local wallet path can never pay a banked round
    await Promise.all([e.completeRound(), e.completeRound()]);
    expect(bank.log).toEqual(['bet 100', 'payout 0']);
  });

  it('never touches credits directly and ignores a pending round in its own save', () => {
    const bank = fakeBank();
    const e = new GameEngine({
      bank,
      save: { v: 1, balance: 99_999_999, bets: {}, lastBets: null, stats: undefined as any, pending: { result: 17, bets: { 'n:17': 100 }, stake: 100 }, startingBalance: 1_000_000 },
    });
    expect(e.balance).toBe(BigInt(10_000));
    expect(e.phase).toBe('idle');
    expect(() => e.wallet.credit(5)).toThrow();
    e.resetAll();
    expect(bank.balance).toBe(10_000);
    expect(e.serialize().balance).toBe(0);
  });

  it('refuses a round the bank cannot cover and releases the table', async () => {
    const bank = fakeBank(50);
    const e = new GameEngine({ bank });
    expect(e.place('red', 100).ok).toBe(false);
    e.place('red', 50);
    (bank as any).begin = async () => ({ ok: false, reason: 'insufficient' });
    expect(await e.beginRound()).toEqual({ ok: false, reason: 'insufficient' });
    expect(e.phase).toBe('idle');
  });

  it('payoutForRound matches the engine settlement', () => {
    expect(payoutForRound({ result: 17, bets: { 'n:17': 10, black: 10, red: 10 } })).toBe(360 + 20);
    expect(payoutForRound({ result: 0, bets: { 'sp:0-3': 10, red: 10 } })).toBe(180);
  });
});
