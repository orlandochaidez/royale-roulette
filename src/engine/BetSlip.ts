/** Bets currently on the table, with undo history. All amounts are integer credits. */
import { BETS } from './bets';
import { totalStake, type Bets } from './PayoutCalculator';
import { betUnit, limitIssue, STANDALONE_LIMITS, type BetLimits } from './limits';
import type { RCInput } from './rc';
import { toRC } from './rc';

/**
 * 'limit': the bet would break the game's per-spot or table limits.
 * 'min': halving would leave every bet below the minimum, so nothing changes.
 */
export type SlipResult = { ok: true } | { ok: false; reason: 'insufficient' | 'empty' | 'invalid' | 'nothing' | 'limit' | 'min' };

/** a <= balance, exactly, for a number a and a bigint (or number) balance. */
const fits = (a: number, balance: RCInput) => BigInt(a) <= toRC(balance);

export class BetSlip {
  private bets: Record<string, number> = {};
  private undoStack: Record<string, number>[] = [];
  /** Per-spot and table limits (the hub sets its own per game). */
  limits: BetLimits = STANDALONE_LIMITS;
  /** Last placed bet id, for chip-out animation hints. */
  lastAction: { kind: 'place' | 'undo' | 'clear' | 'half' | 'double' | 'restore'; betId?: string } | null = null;

  get current(): Bets {
    return this.bets;
  }
  get total(): number {
    return totalStake(this.bets);
  }
  get isEmpty(): boolean {
    return Object.keys(this.bets).length === 0;
  }
  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  private push() {
    this.undoStack.push({ ...this.bets });
    if (this.undoStack.length > 200) this.undoStack.shift();
  }

  /** Place `amount` credits on a bet. `balance` caps the table total. */
  place(betId: string, amount: number, balance: RCInput): SlipResult {
    if (!BETS.has(betId) || !Number.isSafeInteger(amount) || amount <= 0) return { ok: false, reason: 'invalid' };
    const spot = (this.bets[betId] ?? 0) + amount;
    if (spot > this.limits.maxBet || spot < this.limits.minBet || this.total + amount > this.limits.maxRoundStake) return { ok: false, reason: 'limit' };
    if (!fits(this.total + amount, balance)) return { ok: false, reason: 'insufficient' };
    this.push();
    this.bets = { ...this.bets, [betId]: (this.bets[betId] ?? 0) + amount };
    this.lastAction = { kind: 'place', betId };
    return { ok: true };
  }

  undo(): SlipResult {
    const prev = this.undoStack.pop();
    if (!prev) return { ok: false, reason: 'nothing' };
    this.bets = prev;
    this.lastAction = { kind: 'undo' };
    return { ok: true };
  }

  clear(): SlipResult {
    if (this.isEmpty) return { ok: false, reason: 'empty' };
    this.push();
    this.bets = {};
    this.lastAction = { kind: 'clear' };
    return { ok: true };
  }

  /**
   * The bets ½× / 2× act on: the table, or when the table is empty the `fallback` pattern (last round's bets),
   * so an empty table can be halved/doubled straight from the previous round. null when there is nothing to scale.
   */
  private scaleBase(fallback?: Bets | null): Record<string, number> | null {
    if (!this.isEmpty) return this.bets;
    if (!fallback) return null;
    const entries = Object.entries(fallback).filter(([id, v]) => BETS.has(id) && Number.isSafeInteger(v) && v > 0);
    return entries.length ? Object.fromEntries(entries) : null;
  }

  /** True when ½× / 2× have something to act on (the table, or the fallback pattern when the table is empty). */
  canScale(fallback?: Bets | null): boolean {
    return this.scaleBase(fallback) !== null;
  }

  /**
   * ½×: halve every bet, rounding down to the game's bet unit (the chip step), exact in BigInt. Bets that would fall
   * below the minimum bet are removed. If every bet would be removed, nothing changes ('min'). One undo step.
   * On an empty table it acts on `fallback` (last round's bets), which must fit `balance`.
   */
  half(balance?: RCInput, fallback?: Bets | null): SlipResult {
    const base = this.scaleBase(fallback);
    if (!base) return { ok: false, reason: 'empty' };
    const unit = BigInt(betUnit(this.limits));
    const min = BigInt(this.limits.minBet);
    const next: Record<string, number> = {};
    for (const [id, v] of Object.entries(base)) {
      const h = (BigInt(v) / 2n / unit) * unit; // BigInt division truncates: round down to the unit
      if (h > 0n && h >= min) next[id] = Number(h);
    }
    if (Object.keys(next).length === 0) return { ok: false, reason: 'min' };
    if (limitIssue(next, this.limits)) return { ok: false, reason: 'limit' };
    // Halving the table never needs more credits; halving last round's bets onto an empty table does.
    if (base !== this.bets && balance !== undefined && !fits(totalStake(next), balance)) return { ok: false, reason: 'insufficient' };
    this.push();
    this.bets = next;
    this.lastAction = { kind: 'half' };
    return { ok: true };
  }

  /**
   * 2×: double every bet, all or nothing. Refused ('limit') if any spot or the table total would pass the limits,
   * and ('insufficient') if the doubled total is more than `balance`; the table is then left exactly as it was.
   * On an empty table it doubles `fallback` (last round's bets). One undo step.
   */
  double(balance: RCInput, fallback?: Bets | null): SlipResult {
    const base = this.scaleBase(fallback);
    if (!base) return { ok: false, reason: 'empty' };
    const next: Record<string, number> = {};
    let total = 0n;
    for (const [id, v] of Object.entries(base)) {
      const d = BigInt(v) * 2n;
      if (d > BigInt(this.limits.maxBet)) return { ok: false, reason: 'limit' };
      next[id] = Number(d); // <= maxBet <= HARD_MAX_BET, so exact
      total += d;
    }
    if (total > BigInt(this.limits.maxRoundStake) || limitIssue(next, this.limits)) return { ok: false, reason: 'limit' };
    if (total > toRC(balance)) return { ok: false, reason: 'insufficient' };
    this.push();
    this.bets = next;
    this.lastAction = { kind: 'double' };
    return { ok: true };
  }

  /** Replace the table with a saved pattern (Repeat bet). */
  restore(pattern: Bets, balance: RCInput): SlipResult {
    const entries = Object.entries(pattern).filter(([id, v]) => BETS.has(id) && Number.isSafeInteger(v) && v > 0);
    if (entries.length === 0) return { ok: false, reason: 'empty' };
    const next = Object.fromEntries(entries);
    if (limitIssue(next, this.limits)) return { ok: false, reason: 'limit' };
    if (!fits(totalStake(next), balance)) return { ok: false, reason: 'insufficient' };
    this.push();
    this.bets = next;
    this.lastAction = { kind: 'restore' };
    return { ok: true };
  }

  /** Load without touching undo history (used when restoring a save). */
  load(pattern: Bets) {
    const l = this.limits;
    this.bets = Object.fromEntries(Object.entries(pattern ?? {}).filter(([id, v]) => BETS.has(id) && Number.isSafeInteger(v) && v >= l.minBet && v <= l.maxBet));
    if (limitIssue(this.bets, l)) this.bets = {};
    this.undoStack = [];
  }

  resetUndo() {
    this.undoStack = [];
  }
}
