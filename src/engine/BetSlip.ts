/** Bets currently on the table, with undo history. All amounts are integer credits. */
import { BETS } from './bets';
import { totalStake, type Bets } from './PayoutCalculator';

export type SlipResult = { ok: true } | { ok: false; reason: 'insufficient' | 'empty' | 'invalid' | 'nothing' };

export class BetSlip {
  private bets: Record<string, number> = {};
  private undoStack: Record<string, number>[] = [];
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
  place(betId: string, amount: number, balance: number): SlipResult {
    if (!BETS.has(betId) || !Number.isSafeInteger(amount) || amount <= 0) return { ok: false, reason: 'invalid' };
    if (this.total + amount > balance) return { ok: false, reason: 'insufficient' };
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

  /** Halve every bet (rounding down to whole credits); bets that would become 0 are removed. */
  half(): SlipResult {
    if (this.isEmpty) return { ok: false, reason: 'empty' };
    const next: Record<string, number> = {};
    for (const [id, v] of Object.entries(this.bets)) {
      const h = Math.floor(v / 2);
      if (h > 0) next[id] = h;
    }
    this.push();
    this.bets = next;
    this.lastAction = { kind: 'half' };
    return { ok: true };
  }

  /** Double every bet if the new total fits the balance; otherwise nothing changes. */
  double(balance: number): SlipResult {
    if (this.isEmpty) return { ok: false, reason: 'empty' };
    if (this.total * 2 > balance) return { ok: false, reason: 'insufficient' };
    const next: Record<string, number> = {};
    for (const [id, v] of Object.entries(this.bets)) next[id] = v * 2;
    this.push();
    this.bets = next;
    this.lastAction = { kind: 'double' };
    return { ok: true };
  }

  /** Replace the table with a saved pattern (Repeat bet). */
  restore(pattern: Bets, balance: number): SlipResult {
    const entries = Object.entries(pattern).filter(([id, v]) => BETS.has(id) && Number.isSafeInteger(v) && v > 0);
    if (entries.length === 0) return { ok: false, reason: 'empty' };
    const next = Object.fromEntries(entries);
    if (totalStake(next) > balance) return { ok: false, reason: 'insufficient' };
    this.push();
    this.bets = next;
    this.lastAction = { kind: 'restore' };
    return { ok: true };
  }

  /** Load without touching undo history (used when restoring a save). */
  load(pattern: Bets) {
    this.bets = Object.fromEntries(Object.entries(pattern).filter(([id, v]) => BETS.has(id) && Number.isSafeInteger(v) && v > 0));
    this.undoStack = [];
  }

  resetUndo() {
    this.undoStack = [];
  }
}
