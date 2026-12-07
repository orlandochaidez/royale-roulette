/** Auto-play decisions (pure). The UI runs one round at a time and asks `decide` before each. */
export interface AutoConfig {
  rounds: number; // 0 = until stopped
  stopOnProfit: number; // 0 = off; stop once session net >= this
  stopOnLoss: number; // 0 = off; stop once session net <= -this
  pauseWhenHidden: boolean;
}

export type AutoStopReason = 'user' | 'rounds' | 'profit' | 'loss' | 'credits' | 'empty' | 'hidden';

export const DEFAULT_AUTO: AutoConfig = { rounds: 10, stopOnProfit: 0, stopOnLoss: 0, pauseWhenHidden: true };

export class AutoController {
  active = false;
  stopRequested: AutoStopReason | null = null;
  played = 0;
  net = 0;
  cfg: AutoConfig = { ...DEFAULT_AUTO };
  lastStop: AutoStopReason | null = null;

  start(cfg: AutoConfig) {
    this.cfg = { ...cfg };
    this.active = true;
    this.stopRequested = null;
    this.played = 0;
    this.net = 0;
    this.lastStop = null;
  }

  /** Ask to stop; takes effect after the round in progress (if any). */
  requestStop(reason: AutoStopReason = 'user') {
    if (this.active) this.stopRequested = reason;
  }

  roundSettled(net: number) {
    this.played++;
    this.net += net;
  }

  /** Should another round start? `stake` is the table total, `balance` the credits available. */
  decide(balance: number, stake: number): { go: true } | { go: false; reason: AutoStopReason } {
    const c = this.cfg;
    let reason: AutoStopReason | null = this.stopRequested;
    if (!reason && c.rounds > 0 && this.played >= c.rounds) reason = 'rounds';
    if (!reason && c.stopOnProfit > 0 && this.net >= c.stopOnProfit) reason = 'profit';
    if (!reason && c.stopOnLoss > 0 && this.net <= -c.stopOnLoss) reason = 'loss';
    if (!reason && stake <= 0) reason = 'empty';
    if (!reason && stake > balance) reason = 'credits';
    if (reason) {
      this.active = false;
      this.stopRequested = null;
      this.lastStop = reason;
      return { go: false, reason };
    }
    return { go: true };
  }

  get remaining(): number | null {
    return this.cfg.rounds > 0 ? Math.max(0, this.cfg.rounds - this.played) : null;
  }
}
