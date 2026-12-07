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
  readonly wallet: VirtualWallet;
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

  constructor(opts: { rng?: RandomNumberGenerator; startingBalance?: number; save?: SaveData | null; forcedResults?: number[] } = {}) {
    this.rng = opts.rng ?? new RandomNumberGenerator();
    this.startingBalance = opts.startingBalance ?? 1_000_000;
    this.forced = (opts.forcedResults ?? []).filter((n) => Number.isInteger(n) && n >= 0 && n <= 36);
    const s = opts.save;
    this.wallet = new VirtualWallet(s && Number.isSafeInteger(s.balance) && s.balance >= 0 ? s.balance : this.startingBalance);
    this.history = new SpinHistory(s?.stats);
    if (s) {
      if (Number.isSafeInteger(s.startingBalance) && s.startingBalance > 0) this.startingBalance = s.startingBalance;
      this.slip.load(s.bets ?? {});
      this.lastBets = s.lastBets ?? null;
      // A round interrupted by a reload already had its result decided and stake taken: settle it now.
      if (s.pending && Number.isInteger(s.pending.result)) {
        this.phase = 'spinning';
        this.pending = s.pending;
        this.finishRound();
      }
    }
  }
  private rng: RandomNumberGenerator;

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
    if (this.phase !== 'idle') return { ok: false, reason: 'busy' };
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

  /** Pay out the pending round (call when the ball has landed). */
  finishRound(): Settlement | null {
    if (this.phase !== 'spinning' || !this.pending) return null;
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
    return this.phase === 'idle' && this.wallet.balance < Math.max(1, Math.floor(this.startingBalance / 10));
  }
  refill(): boolean {
    if (!this.canRefill) return false;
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
    this.wallet.set(this.startingBalance);
    this.slip.load({});
    this.history.reset();
    this.lastBets = null;
    this.lastSettlement = null;
    this.emit();
  }

  serialize(): SaveData {
    return {
      v: 1,
      balance: this.wallet.balance,
      bets: this.slip.current,
      lastBets: this.lastBets,
      stats: this.history.data,
      pending: this.pending,
      startingBalance: this.startingBalance,
    };
  }
}
