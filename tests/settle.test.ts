/**
 * Regression tests: a banked (casino hub) round is only recorded and released after the bank confirms its payout.
 * Failed / thrown settles keep the round pending and retry; retries and reload recovery pay exactly once.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { GameEngine, payoutForRound, SETTLE_RETRY_MS, type RoundBank, type BankSettleResult } from '../src/engine';

type Mode = 'ok' | 'fail' | 'throw-before' | 'throw-after' | 'refuse';

/** In-memory bank with the hub wallet's contract, plus switchable failure modes for settle and begin. */
function bank(start = 10_000) {
  let balance = start;
  const pending = new Map<string, { stake: number; meta: any }>();
  const settled = new Set<string>();
  const payouts: { roundId: string; amount: number }[] = [];
  const subs = new Set<() => void>();
  const state = { settleMode: 'ok' as Mode, beginThrowsAfterReserve: false, refillMode: 'ok' as 'ok' | 'false' | 'throw', settleCalls: 0 };
  const doSettle = (roundId: string, payout: number): BankSettleResult => {
    if (settled.has(roundId)) return { ok: true, already: true };
    if (!pending.has(roundId)) return { ok: false, reason: 'unknown-round', retryable: false };
    pending.delete(roundId);
    settled.add(roundId);
    balance += payout;
    payouts.push({ roundId, amount: payout });
    subs.forEach((f) => f());
    return { ok: true, already: false };
  };
  const b: RoundBank = {
    get balance() {
      return balance;
    },
    async begin({ roundId, stake, meta }) {
      if (stake > balance) return { ok: false, reason: 'insufficient' };
      balance -= stake;
      pending.set(roundId, { stake, meta });
      if (state.beginThrowsAfterReserve) throw new Error('channel closed after write');
      return { ok: true };
    },
    async settle(roundId, payout) {
      state.settleCalls++;
      await Promise.resolve();
      switch (state.settleMode) {
        case 'fail':
          return { ok: false, reason: 'lock-timeout' };
        case 'throw-before':
          throw new Error('QuotaExceededError');
        case 'throw-after':
          doSettle(roundId, payout); // the write landed, then something after it threw
          throw new Error('post-write failure');
        case 'refuse':
          return { ok: false, reason: 'unknown-round', retryable: false };
        default:
          return doSettle(roundId, payout);
      }
    },
    canRefill: () => balance < 1000,
    async refill() {
      if (state.refillMode === 'throw') throw new Error('storage');
      if (state.refillMode === 'false') return false;
      balance = start;
      return true;
    },
    subscribe(f) {
      subs.add(f);
      return () => subs.delete(f);
    },
  };
  /** What the casino hub does on a reload / new tab: settle every pending round once from its stored meta. */
  const recover = async () => {
    for (const [id, p] of [...pending]) doSettle(id, payoutForRound(p.meta));
  };
  return { b, state, pending, payouts, recover, get balance() {
    return balance;
  } };
}

async function startRound(e: GameEngine, bet = 'n:17', amount = 100) {
  e.place(bet, amount);
  const r = await e.beginRound();
  expect(r.ok).toBe(true);
}

afterEach(() => {
  vi.useRealTimers();
});

describe('completeRound checks the bank result before recording or releasing the round', () => {
  it('failed settle keeps the round pending and locked, then an automatic retry pays exactly once', async () => {
    vi.useFakeTimers();
    const k = bank();
    const e = new GameEngine({ bank: k.b, forcedResults: [17] });
    const late: number[] = [];
    e.onLateSettle((s) => late.push(s.totalReturn));
    await startRound(e);
    k.state.settleMode = 'fail';
    expect(await e.completeRound()).toBeNull();
    expect(e.phase).toBe('spinning');
    expect(e.pending).not.toBeNull();
    expect(e.history.data.spins).toBe(0);
    expect(e.lastSettlement).toBeNull();
    expect(e.settleIssue).toMatchObject({ attempts: 1, reason: 'lock-timeout', retryable: true, autoRetry: true });
    expect(e.place('red', 10).ok).toBe(false); // table stays locked while unsettled
    expect(k.payouts).toHaveLength(0);
    // second failure, then the bank recovers
    await vi.advanceTimersByTimeAsync(SETTLE_RETRY_MS[0]);
    expect(e.settleIssue!.attempts).toBe(2);
    k.state.settleMode = 'ok';
    await vi.advanceTimersByTimeAsync(SETTLE_RETRY_MS[1]);
    expect(k.payouts).toEqual([{ roundId: expect.any(String), amount: 3600 }]);
    expect(e.phase).toBe('idle');
    expect(e.pending).toBeNull();
    expect(e.settleIssue).toBeNull();
    expect(e.history.data.spins).toBe(1);
    expect(late).toEqual([3600]);
    expect(k.balance).toBe(10_000 - 100 + 3600);
    // nothing else fires later
    await vi.advanceTimersByTimeAsync(60_000);
    expect(k.payouts).toHaveLength(1);
  });

  it('a settle that throws before writing is retried; the Retry button and timers together still pay once', async () => {
    vi.useFakeTimers();
    const k = bank();
    const e = new GameEngine({ bank: k.b, forcedResults: [17] });
    await startRound(e);
    k.state.settleMode = 'throw-before';
    expect(await e.completeRound()).toBeNull();
    expect(e.settleIssue).toMatchObject({ reason: 'QuotaExceededError', retryable: true });
    k.state.settleMode = 'ok';
    const results = await Promise.all([e.retrySettle(), e.retrySettle(), e.retrySettle()]);
    expect(results.filter(Boolean)).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(k.payouts).toHaveLength(1);
    expect(e.history.data.spins).toBe(1);
  });

  it('a throw mid-settle (payout written, then an error) retries into "already settled": one payout, round recorded', async () => {
    vi.useFakeTimers();
    const k = bank();
    const e = new GameEngine({ bank: k.b, forcedResults: [17] });
    await startRound(e);
    k.state.settleMode = 'throw-after';
    expect(await e.completeRound()).toBeNull();
    expect(k.payouts).toHaveLength(1); // the bank did pay
    expect(e.phase).toBe('spinning'); // but the engine did not see the confirmation
    k.state.settleMode = 'ok';
    await vi.advanceTimersByTimeAsync(SETTLE_RETRY_MS[0]);
    expect(e.phase).toBe('idle');
    expect(e.lastSettlement!.totalReturn).toBe(3600);
    expect(k.payouts).toHaveLength(1);
    expect(k.balance).toBe(13_500);
  });

  it('recovery after a reload settles a stuck round once, and the old engine’s late retry pays nothing more', async () => {
    vi.useFakeTimers();
    const k = bank();
    const e = new GameEngine({ bank: k.b, forcedResults: [17] });
    await startRound(e);
    k.state.settleMode = 'throw-before';
    await e.completeRound();
    expect(k.pending.size).toBe(1);
    // "reload": a new engine for the same bank (bank mode never settles from its own save), then hub recovery
    const e2 = new GameEngine({ bank: k.b, save: e.serialize() });
    expect(e2.phase).toBe('idle');
    expect(e2.pending).toBeNull();
    k.state.settleMode = 'ok';
    await k.recover();
    await k.recover(); // a second recovery (another tab, another reload) is a no-op
    expect(k.payouts).toEqual([{ roundId: expect.any(String), amount: 3600 }]);
    // the old page's timer fires late
    await vi.advanceTimersByTimeAsync(60_000);
    expect(k.payouts).toHaveLength(1);
    expect(k.balance).toBe(13_500);
    expect(e.phase).toBe('idle'); // old engine saw "already" and released
  });

  it('after the automatic retries run out it waits for the Retry button (no endless loop)', async () => {
    vi.useFakeTimers();
    const k = bank();
    const e = new GameEngine({ bank: k.b, forcedResults: [0] });
    await startRound(e, 'red');
    k.state.settleMode = 'fail';
    await e.completeRound();
    await vi.advanceTimersByTimeAsync(SETTLE_RETRY_MS.reduce((a, b) => a + b, 0) + 1000);
    expect(k.state.settleCalls).toBe(SETTLE_RETRY_MS.length + 1);
    expect(e.settleIssue).toMatchObject({ autoRetry: false, retryable: true });
    await vi.advanceTimersByTimeAsync(600_000);
    expect(k.state.settleCalls).toBe(SETTLE_RETRY_MS.length + 1);
    k.state.settleMode = 'ok';
    const s = await e.retrySettle();
    expect(s!.totalReturn).toBe(0);
    expect(k.payouts).toEqual([{ roundId: expect.any(String), amount: 0 }]);
  });

  it('a round the bank refuses for good releases the table without recording a win', async () => {
    const k = bank();
    const e = new GameEngine({ bank: k.b, forcedResults: [17] });
    await startRound(e);
    k.state.settleMode = 'refuse';
    expect(await e.completeRound()).toBeNull();
    expect(e.phase).toBe('idle');
    expect(e.pending).toBeNull();
    expect(e.history.data.spins).toBe(0);
    expect(e.settleIssue).toMatchObject({ retryable: false, reason: 'unknown-round' });
    e.dismissSettleIssue();
    expect(e.settleIssue).toBeNull();
  });

  it('dispose() stops scheduled retries (leaving the game hands the round to the hub’s recovery)', async () => {
    vi.useFakeTimers();
    const k = bank();
    const e = new GameEngine({ bank: k.b, forcedResults: [17] });
    await startRound(e);
    k.state.settleMode = 'fail';
    await e.completeRound();
    e.dispose();
    k.state.settleMode = 'ok';
    await vi.advanceTimersByTimeAsync(60_000);
    expect(k.payouts).toHaveLength(0);
    await k.recover();
    expect(k.payouts).toHaveLength(1);
  });
});

describe('other bank calls are checked too', () => {
  it('begin that throws after reserving: the decided round is settled at once, nothing stays stranded', async () => {
    const k = bank();
    const e = new GameEngine({ bank: k.b, forcedResults: [17] });
    e.place('n:17', 100);
    k.state.beginThrowsAfterReserve = true;
    expect(await e.beginRound()).toEqual({ ok: false, reason: 'unavailable' });
    expect(e.phase).toBe('idle');
    expect(k.pending.size).toBe(0);
    expect(k.payouts).toEqual([{ roundId: expect.any(String), amount: 3600 }]);
    k.state.beginThrowsAfterReserve = false;
    expect((await e.beginRound()).ok).toBe(true); // the table works again
  });

  it('begin refused for a storage or lock problem reports "unavailable", not "round in progress"', async () => {
    const k = bank();
    const e = new GameEngine({ bank: k.b });
    e.place('red', 10);
    (k.b as any).begin = async () => ({ ok: false, reason: 'storage' });
    expect(await e.beginRound()).toEqual({ ok: false, reason: 'unavailable' });
    (k.b as any).begin = async () => ({ ok: false, reason: 'lock-timeout' });
    expect(await e.beginRound()).toEqual({ ok: false, reason: 'unavailable' });
    expect(e.phase).toBe('idle');
  });

  it('refillAsync resolves true only when credits were added, and never throws', async () => {
    const k = bank(5_000);
    const e = new GameEngine({ bank: k.b, forcedResults: [0] });
    await startRound(e, 'red', 4_500);
    await e.completeRound();
    expect(e.canRefill).toBe(true);
    k.state.refillMode = 'throw';
    await expect(e.refillAsync()).resolves.toBe(false);
    k.state.refillMode = 'false';
    await expect(e.refillAsync()).resolves.toBe(false);
    k.state.refillMode = 'ok';
    await expect(e.refillAsync()).resolves.toBe(true);
    expect(k.balance).toBe(5_000);
  });

  it('standalone mode is unchanged: refillAsync uses the local wallet synchronously underneath', async () => {
    const e = new GameEngine({ startingBalance: 1000, forcedResults: [0] });
    e.place('red', 950);
    e.startRound();
    e.finishRound();
    expect(await e.refillAsync()).toBe(true);
    expect(e.balance).toBe(BigInt(1000));
  });
});
