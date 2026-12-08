/** Game state machine: bets, wallet, outcome, settlement, history. No React, no DOM. */
import { RandomNumberGenerator } from './RandomNumberGenerator';
import { BetSlip, type SlipResult } from './BetSlip';
import { VirtualWallet } from './VirtualWallet';
import { SpinHistory, type StatsData } from './SpinHistory';
import { settle, settleExact, totalStake, type Bets, type Settlement } from './PayoutCalculator';
import { AutoController } from './AutoMode';
import { isRCString, isSafeRC, tryRC, type RCInput } from './rc';
import { limitIssue, normalizeLimits, type BetLimits } from './limits';

export type Phase = 'idle' | 'spinning';

export interface PendingRound {
  result: number;
  bets: Bets;
  stake: number;
  /** Only set for rounds run through an external RoundBank (the casino hub's shared wallet). */
  roundId?: string;
}

/** What a roulette round stores with the bank so it can be settled after a reload without the UI. */
export interface RouletteRoundMeta {
  result: number;
  bets: Bets;
}

/** Return owed for a pending round: pure, so a host can settle it after a reload. */
export function payoutForRound(meta: RouletteRoundMeta): number {
  return settle(meta.bets, meta.result).totalReturn;
}

/** Exact (BigInt) return for a pending round, computed independently of settle(): the hub's payout verifier. */
export function payoutForRoundExact(meta: RouletteRoundMeta): bigint {
  if (!meta || typeof meta !== 'object') throw new RangeError('bad round data');
  return settleExact(meta.bets, meta.result).totalReturn;
}

/** Total stake of a round's bets, exact; throws on invalid bets. */
export function stakeForRoundExact(meta: RouletteRoundMeta): bigint {
  if (!meta || typeof meta !== 'object') throw new RangeError('bad round data');
  return settleExact(meta.bets, meta.result).totalStake;
}

/**
 * External credit store used when the game runs inside the casino hub. The hub's shared wallet implements it.
 * Standalone play never uses this; it keeps the built-in VirtualWallet and localStorage save.
 */
export interface RoundBank {
  /** Exact balance (bigint). A number is accepted from older hosts and must be a safe integer. */
  readonly balance: bigint | number;
  /** Take `stake` and persist the round (with its already-decided result) as pending, before the spin is shown. */
  begin(round: { roundId: string; stake: number; meta: RouletteRoundMeta }): Promise<{ ok: true } | { ok: false; reason: string }>;
  /**
   * Pay the round. Idempotent: a round that was already settled pays nothing again (ok + already).
   * On failure, `retryable: false` means retrying can never succeed (the bank does not know the round);
   * anything else (lock timeout, storage error, a thrown exception) is retried.
   */
  settle(roundId: string, payout: number): Promise<BankSettleResult>;
  canRefill(): boolean;
  refill(): Promise<boolean>;
  subscribe(fn: () => void): () => void;
}

export type BankSettleResult = { ok: boolean; already?: boolean; reason?: string; retryable?: boolean };

/** A banked round whose payout has not been confirmed by the bank yet (the round stays pending until it is). */
export interface SettleIssue {
  roundId: string;
  /** Failed settle attempts so far. */
  attempts: number;
  reason: string;
  /** false: the bank will never accept this round (e.g. its wallet was reset); the table is released. */
  retryable: boolean;
  /** An automatic retry is scheduled. */
  autoRetry: boolean;
}

/** Automatic retry delays after a failed settle; after these, the player retries with the Retry button. */
export const SETTLE_RETRY_MS = [400, 1000, 2500, 5000, 10000];

export interface WalletLike {
  readonly balance: bigint;
  canAfford(amount: RCInput): boolean;
  debit(amount: RCInput): void;
  credit(amount: RCInput): void;
  set(amount: RCInput): void;
}

/** Read-only view of a RoundBank for bet-slip affordability checks. Credits move only through begin/settle. */
class BankWalletView implements WalletLike {
  constructor(private bank: RoundBank) {}
  get balance(): bigint {
    return tryRC(this.bank.balance) ?? 0n;
  }
  canAfford(amount: RCInput) {
    const a = tryRC(amount);
    return a !== null && a >= 0n && a <= this.balance;
  }
  debit(): void {
    throw new Error('credits move only through the bank');
  }
  credit(): void {
    throw new Error('credits move only through the bank');
  }
  set(): void {
    throw new Error('credits move only through the bank');
  }
}

/**
 * Standalone save. `balanceExact` is the exact balance (decimal string). `balance` is still written as a number
 * (exact below 2^53, 0 above it) so an older build reading this save loads it instead of resetting it.
 */
export interface SaveData {
  v: 1;
  balance: number;
  balanceExact?: string;
  bets: Bets;
  lastBets: Bets | null;
  stats: StatsData;
  pending: PendingRound | null;
  startingBalance: number;
}

export type StartResult = { ok: true; result: number } | { ok: false; reason: 'busy' | 'empty' | 'insufficient' | 'unavailable' | 'limit' };

/** Balance from a save: the exact string when present, else the old number field. null when unusable. */
export function savedBalance(s: Partial<SaveData> | null | undefined): bigint | null {
  if (!s) return null;
  if (isRCString(s.balanceExact)) return BigInt(s.balanceExact);
  return Number.isSafeInteger(s.balance) && (s.balance as number) >= 0 ? BigInt(s.balance as number) : null;
}

export class GameEngine {
  readonly wallet: WalletLike;
  readonly bank: RoundBank | null;
  readonly slip = new BetSlip();
  readonly history: SpinHistory;
  readonly auto = new AutoController();
  phase: Phase = 'idle';
  pending: PendingRound | null = null;
  lastBets: Bets | null = null;
  lastSettlement: Settlement | null = null;
  startingBalance: number;
  private forced: number[];
  private forcedIdx = 0;
  private listeners = new Set<() => void>();
  version = 0;

  /** Per-spot / table limits for this game (the hub passes its registry config; standalone keeps its chips). */
  readonly limits: BetLimits;

  constructor(opts: { rng?: RandomNumberGenerator; startingBalance?: number; save?: SaveData | null; forcedResults?: number[]; bank?: RoundBank; limits?: Partial<BetLimits> } = {}) {
    this.limits = normalizeLimits(opts.limits);
    this.slip.limits = this.limits;
    this.rng = opts.rng ?? new RandomNumberGenerator();
    this.startingBalance = opts.startingBalance ?? 1_000_000;
    this.forced = (opts.forcedResults ?? []).filter((n) => Number.isInteger(n) && n >= 0 && n <= 36);
    const s = opts.save;
    this.bank = opts.bank ?? null;
    this.wallet = this.bank
      ? new BankWalletView(this.bank)
      : new VirtualWallet(savedBalance(s) ?? BigInt(this.startingBalance));
    this.history = new SpinHistory(s?.stats);
    if (s) {
      if (Number.isSafeInteger(s.startingBalance) && s.startingBalance > 0) this.startingBalance = s.startingBalance;
      this.slip.load(s.bets ?? {});
      this.lastBets = s.lastBets ?? null;
      // A round interrupted by a reload already had its result decided and stake taken: settle it now.
      // With a bank, pending rounds live in the bank and the host settles them; never settle them from this save.
      if (!this.bank && s.pending && Number.isInteger(s.pending.result)) {
        this.phase = 'spinning';
        this.pending = s.pending;
        this.finishRound();
      }
    }
  }
  private rng: RandomNumberGenerator;
  /** Re-render when the bank's balance changes (another tab, a refill). Returns the unsubscribe. */
  attachBank(): () => void {
    if (!this.bank) return () => {};
    const off = this.bank.subscribe(() => {
      this.emit();
      // The bank just committed a write (here or in another tab), so storage works again: retry a stuck settle.
      // A failing retry commits nothing and so cannot trigger itself again.
      if (this.settleIssue?.retryable && !this.settling) void this.completeRound();
    });
    return () => {
      off();
    };
  }

  subscribe(fn: () => void) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  emit() {
    this.version++;
    this.listeners.forEach((f) => f());
  }

  /** Exact balance. */
  get balance(): bigint {
    return this.wallet.balance;
  }
  get tableTotal() {
    return this.slip.total;
  }

  private slipOp(fn: () => SlipResult): SlipResult {
    if (this.phase !== 'idle') return { ok: false, reason: 'invalid' };
    const r = fn();
    if (r.ok) {
      this.lastSettlement = null;
      this.emit();
    }
    return r;
  }

  place(betId: string, amount: number) {
    return this.slipOp(() => this.slip.place(betId, amount, this.wallet.balance));
  }
  undo() {
    return this.slipOp(() => this.slip.undo());
  }
  clear() {
    return this.slipOp(() => this.slip.clear());
  }
  /** ½×: halve the table's bets (or last round's, onto an empty table). One undo step. */
  half() {
    return this.slipOp(() => this.slip.half(this.wallet.balance, this.lastBets));
  }
  /** 2×: double the table's bets (or last round's, onto an empty table), all or nothing. One undo step. */
  double() {
    return this.slipOp(() => this.slip.double(this.wallet.balance, this.lastBets));
  }
  /** ½× / 2× are usable: no round in progress and something to scale. */
  get canScale(): boolean {
    return this.phase === 'idle' && this.slip.canScale(this.lastBets);
  }
  repeat() {
    if (!this.lastBets) return { ok: false, reason: 'nothing' } as SlipResult;
    const lb = this.lastBets;
    return this.slipOp(() => this.slip.restore(lb, this.wallet.balance));
  }

  /** Decide the outcome and take the stake. The result never depends on the bets. */
  startRound(): StartResult {
    if (this.phase !== 'idle' || this.bank) return { ok: false, reason: 'busy' }; // banked rounds go through beginRound()
    const bets = { ...this.slip.current };
    const stake = totalStake(bets);
    if (stake <= 0) return { ok: false, reason: 'empty' };
    if (limitIssue(bets, this.limits)) return { ok: false, reason: 'limit' };
    if (!this.wallet.canAfford(stake)) return { ok: false, reason: 'insufficient' };
    const result = this.drawResult();
    this.wallet.debit(stake);
    this.pending = { result, bets, stake };
    this.phase = 'spinning';
    this.lastSettlement = null;
    this.emit();
    return { ok: true, result };
  }

  private drawResult(): number {
    if (this.forced.length) {
      const n = this.forced[this.forcedIdx % this.forced.length];
      this.forcedIdx++;
      return n;
    }
    return this.rng.rouletteNumber();
  }

  /** Async round start for both modes. With a bank, the stake is reserved and the round persisted before it returns. */
  async beginRound(): Promise<StartResult> {
    if (!this.bank) return this.startRound();
    if (this.phase !== 'idle') return { ok: false, reason: 'busy' };
    const bets = { ...this.slip.current };
    const stake = totalStake(bets);
    if (stake <= 0) return { ok: false, reason: 'empty' };
    if (limitIssue(bets, this.limits)) return { ok: false, reason: 'limit' };
    if (!this.wallet.canAfford(stake)) return { ok: false, reason: 'insufficient' };
    this.phase = 'spinning'; // claim the round locally before the await, so a second click is refused
    this.emit();
    const result = this.drawResult();
    const roundId = newRoundId();
    let r: { ok: true } | { ok: false; reason: string };
    let threw = false;
    try {
      r = await this.bank.begin({ roundId, stake, meta: { result, bets } });
    } catch {
      threw = true;
      r = { ok: false, reason: 'exception' };
    }
    if (!r || r.ok !== true) {
      const reason = (r as { reason?: string })?.reason ?? 'exception';
      if (threw) {
        // We cannot tell whether the stake was taken before the error. If it was, the round is pending in the bank
        // with its result already decided: settle it now exactly like a reload would (settle is idempotent, and a
        // round the bank never stored is simply refused), so no credits are ever stranded.
        try {
          await this.bank.settle(roundId, settle(bets, result).totalReturn);
        } catch {
          /* the hub's recovery settles it on the next load */
        }
      }
      this.phase = 'idle';
      this.emit();
      return { ok: false, reason: reason === 'insufficient' ? 'insufficient' : reason === 'busy' || reason === 'duplicate-round' ? 'busy' : 'unavailable' };
    }
    this.pending = { result, bets, stake, roundId };
    this.lastSettlement = null;
    this.settleIssue = null;
    this.emit();
    return { ok: true, result };
  }

  /**
   * Async settle for both modes. With a bank, the payout is idempotent per round id, and the round is recorded and
   * released ONLY after the bank confirms it. A failed or thrown settle keeps the round pending (table locked,
   * `settleIssue` set) and retries automatically; `retrySettle()` retries on demand. Because the bank settles by
   * round id, any number of retries (or a reload's recovery racing them) pays exactly once.
   */
  async completeRound(): Promise<Settlement | null> {
    if (!this.bank) return this.finishRound();
    if (this.phase !== 'spinning' || !this.pending || !this.pending.roundId || this.settling) return null;
    this.settling = true;
    this.clearRetryTimer();
    const { result, bets, stake, roundId } = this.pending;
    const wasRetry = this.settleIssue?.roundId === roundId;
    const s = settle(bets, result);
    let r: BankSettleResult;
    try {
      r = await this.bank.settle(roundId, s.totalReturn);
    } catch (e) {
      r = { ok: false, reason: e instanceof Error && e.message ? e.message : 'exception', retryable: true };
    } finally {
      this.settling = false;
    }
    if (!this.pending || this.pending.roundId !== roundId) return null; // released elsewhere meanwhile
    if (!r || r.ok !== true) {
      const attempts = (this.settleIssue?.roundId === roundId ? this.settleIssue.attempts : 0) + 1;
      const retryable = !r || r.retryable !== false;
      const reason = (r && r.reason) || 'unknown';
      if (!retryable) {
        // The bank will never accept this round (its wallet no longer has it). Release the table without
        // recording a win; the bank's own ledger is the record of what happened to the stake.
        this.pending = null;
        this.phase = 'idle';
        this.settleIssue = { roundId, attempts, reason, retryable: false, autoRetry: false };
        this.emit();
        return null;
      }
      const delay = SETTLE_RETRY_MS[attempts - 1];
      this.settleIssue = { roundId, attempts, reason, retryable: true, autoRetry: delay !== undefined };
      if (delay !== undefined) this.retryTimer = setTimeout(() => void this.completeRound(), delay);
      this.emit();
      return null;
    }
    this.history.record(result, stake, s.totalReturn);
    this.lastBets = bets;
    this.lastSettlement = s;
    this.pending = null;
    this.phase = 'idle';
    this.settleIssue = null;
    this.slip.resetUndo();
    this.emit();
    if (wasRetry) this.settledListeners.forEach((f) => f(s));
    return s;
  }
  private settling = false;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private settledListeners = new Set<(s: Settlement) => void>();
  /** Set while a banked round's payout is not confirmed (or could not be, when `retryable` is false). */
  settleIssue: SettleIssue | null = null;

  /** Retry a failed settle now (the Retry button). Safe to call any number of times. */
  retrySettle(): Promise<Settlement | null> {
    return this.completeRound();
  }
  /** Dismiss the notice for a round the bank refused for good. */
  dismissSettleIssue() {
    if (this.settleIssue && !this.settleIssue.retryable) {
      this.settleIssue = null;
      this.emit();
    }
  }
  /** Called when a round that failed to settle is settled later by a retry. */
  onLateSettle(fn: (s: Settlement) => void) {
    this.settledListeners.add(fn);
    return () => {
      this.settledListeners.delete(fn);
    };
  }
  private clearRetryTimer() {
    if (this.retryTimer !== null) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
  }
  /** Stop timers (the game is being unmounted). A still-pending round is left to the host's recovery. */
  dispose() {
    this.clearRetryTimer();
  }

  /** Pay out the pending round (call when the ball has landed). */
  finishRound(): Settlement | null {
    if (this.phase !== 'spinning' || !this.pending || this.bank) return null;
    const { result, bets, stake } = this.pending;
    const s = settle(bets, result);
    this.wallet.credit(s.totalReturn);
    this.history.record(result, stake, s.totalReturn);
    this.lastBets = bets;
    this.lastSettlement = s;
    this.pending = null;
    this.phase = 'idle';
    this.slip.resetUndo();
    this.emit();
    return s;
  }

  /** Free refill when credits are low (below 10% of the starting balance or unable to cover the table). */
  get canRefill() {
    if (this.bank) return this.phase === 'idle' && this.bank.canRefill();
    return this.phase === 'idle' && this.wallet.balance < BigInt(Math.max(1, Math.floor(this.startingBalance / 10)));
  }
  refill(): boolean {
    if (!this.canRefill) return false;
    if (this.bank) {
      void this.refillAsync();
      return true;
    }
    this.wallet.set(this.startingBalance);
    this.emit();
    return true;
  }

  /** Refill for both modes; resolves true only when credits were actually added. Never throws. */
  async refillAsync(): Promise<boolean> {
    if (!this.canRefill) return false;
    if (!this.bank) return this.refill();
    let ok = false;
    try {
      ok = (await this.bank.refill()) === true;
    } catch {
      ok = false;
    }
    this.emit();
    return ok;
  }

  setStartingBalance(v: number) {
    if (!Number.isSafeInteger(v) || v <= 0) return;
    this.startingBalance = v;
    this.emit();
  }

  /** Full reset of credits and stats. */
  resetAll() {
    if (this.phase !== 'idle') return;
    if (!this.bank) this.wallet.set(this.startingBalance); // the shared wallet is never reset by a game
    this.slip.load({});
    this.history.reset();
    this.lastBets = null;
    this.lastSettlement = null;
    this.emit();
  }

  serialize(): SaveData {
    const bal = this.bank ? 0n : this.wallet.balance;
    return {
      v: 1,
      balance: isSafeRC(bal) ? Number(bal) : 0,
      balanceExact: bal.toString(),
      bets: this.slip.current,
      lastBets: this.lastBets,
      stats: this.history.data,
      pending: this.bank ? null : this.pending,
      startingBalance: this.startingBalance,
    };
  }
}

function newRoundId(): string {
  const c: Crypto | undefined = (globalThis as any).crypto;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  // Fallback for very old browsers: 128 random bits from getRandomValues, formatted as a v4 UUID.
  const b = new Uint8Array(16);
  c!.getRandomValues(b);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
