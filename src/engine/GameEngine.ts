/** Game state machine: bets, wallet, outcome, settlement, history. No React, no DOM. */
import { RandomNumberGenerator } from './RandomNumberGenerator';
import { BetSlip, type SlipResult } from './BetSlip';
import { VirtualWallet } from './VirtualWallet';
import { SpinHistory, type StatsData } from './SpinHistory';
import { settle, totalStake, type Bets, type Settlement } from './PayoutCalculator';
import { AutoController } from './AutoMode';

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

/**
 * External credit store used when the game runs inside the casino hub. The hub's shared wallet implements it.
 * Standalone play never uses this; it keeps the built-in VirtualWallet and localStorage save.
 */
export interface RoundBank {
  readonly balance: number;
  /** Take `stake` and persist the round (with its already-decided result) as pending, before the spin is shown. */
  begin(round: { roundId: string; stake: number; meta: RouletteRoundMeta }): Promise<{ ok: true } | { ok: false; reason: string }>;
  /** Pay the round. Idempotent: a round that was already settled pays nothing again. */
  settle(roundId: string, payout: number): Promise<{ ok: boolean; already?: boolean }>;
  canRefill(): boolean;
  refill(): Promise<boolean>;
  subscribe(fn: () => void): () => void;
}

export interface WalletLike {
  readonly balance: number;
  canAfford(amount: number): boolean;
  debit(amount: number): void;
  credit(amount: number): void;
  set(amount: number): void;
}

/** Read-only view of a RoundBank for bet-slip affordability checks. Credits move only through begin/settle. */
class BankWalletView implements WalletLike {
  constructor(private bank: RoundBank) {}
  get balance() {
    return this.bank.balance;
  }
  canAfford(amount: number) {
    return Number.isSafeInteger(amount) && amount >= 0 && amount <= this.bank.balance;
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

export interface SaveData {
  v: 1;
  balance: number;
  bets: Bets;
  lastBets: Bets | null;
  stats: StatsData;
  pending: PendingRound | null;
  startingBalance: number;
}

export type StartResult = { ok: true; result: number } | { ok: false; reason: 'busy' | 'empty' | 'insufficient' };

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

  constructor(opts: { rng?: RandomNumberGenerator; startingBalance?: number; save?: SaveData | null; forcedResults?: number[]; bank?: RoundBank } = {}) {
    this.rng = opts.rng ?? new RandomNumberGenerator();
    this.startingBalance = opts.startingBalance ?? 1_000_000;
    this.forced = (opts.forcedResults ?? []).filter((n) => Number.isInteger(n) && n >= 0 && n <= 36);
    const s = opts.save;
    this.bank = opts.bank ?? null;
    this.wallet = this.bank
      ? new BankWalletView(this.bank)
      : new VirtualWallet(s && Number.isSafeInteger(s.balance) && s.balance >= 0 ? s.balance : this.startingBalance);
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
    const off = this.bank.subscribe(() => this.emit());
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

  get balance() {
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
  half() {
    return this.slipOp(() => this.slip.half());
  }
  double() {
    return this.slipOp(() => this.slip.double(this.wallet.balance));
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
    if (!this.wallet.canAfford(stake)) return { ok: false, reason: 'insufficient' };
    this.phase = 'spinning'; // claim the round locally before the await, so a second click is refused
    this.emit();
    const result = this.drawResult();
    const roundId = newRoundId();
    let r: { ok: true } | { ok: false; reason: string };
    try {
      r = await this.bank.begin({ roundId, stake, meta: { result, bets } });
    } catch {
      r = { ok: false, reason: 'busy' };
    }
    if (!r.ok) {
      this.phase = 'idle';
      this.emit();
      return { ok: false, reason: r.reason === 'insufficient' ? 'insufficient' : 'busy' };
    }
    this.pending = { result, bets, stake, roundId };
    this.lastSettlement = null;
    this.emit();
    return { ok: true, result };
  }

  /** Async settle for both modes. With a bank, the payout is idempotent per round id. */
  async completeRound(): Promise<Settlement | null> {
    if (!this.bank) return this.finishRound();
    if (this.phase !== 'spinning' || !this.pending || !this.pending.roundId || this.settling) return null;
    this.settling = true;
    try {
      const { result, bets, stake, roundId } = this.pending;
      const s = settle(bets, result);
      await this.bank.settle(roundId, s.totalReturn);
      this.history.record(result, stake, s.totalReturn);
      this.lastBets = bets;
      this.lastSettlement = s;
      this.pending = null;
      this.phase = 'idle';
      this.slip.resetUndo();
      this.emit();
      return s;
    } finally {
      this.settling = false;
    }
  }
  private settling = false;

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
    return this.phase === 'idle' && this.wallet.balance < Math.max(1, Math.floor(this.startingBalance / 10));
  }
  refill(): boolean {
    if (!this.canRefill) return false;
    if (this.bank) {
      void this.bank.refill().then(() => this.emit());
      return true;
    }
    this.wallet.set(this.startingBalance);
    this.emit();
    return true;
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
    return {
      v: 1,
      balance: this.bank ? 0 : this.wallet.balance,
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
