/** Auto-play decisions (pure). The UI runs one round at a time and asks `decide` before each. */
import { toRC, type RCInput } from './rc';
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
  /** Session net, exact. */
  net = 0n;
  cfg: AutoConfig = { ...DEFAULT_AUTO };
  lastStop: AutoStopReason | null = null;

  start(cfg: AutoConfig) {
    this.cfg = { ...cfg };
    this.active = true;
    this.stopRequested = null;
    this.played = 0;
    this.net = 0n;
    this.lastStop = null;
  }

  /** Ask to stop; takes effect after the round in progress (if any). */
  requestStop(reason: AutoStopReason = 'user') {
    if (this.active) this.stopRequested = reason;
  }

  roundSettled(net: RCInput) {
    this.played++;
    this.net += toRC(net);
  }

  /** Should another round start? `stake` is the table total, `balance` the credits available. */
  decide(balance: RCInput, stake: number): { go: true } | { go: false; reason: AutoStopReason } {
    const c = this.cfg;
    const lim = (v: unknown) => (Number.isSafeInteger(v) && (v as number) > 0 ? BigInt(v as number) : 0n);
    const profit = lim(c.stopOnProfit), loss = lim(c.stopOnLoss);
    let reason: AutoStopReason | null = this.stopRequested;
    if (!reason && c.rounds > 0 && this.played >= c.rounds) reason = 'rounds';
    if (!reason && profit > 0n && this.net >= profit) reason = 'profit';
    if (!reason && loss > 0n && this.net <= -loss) reason = 'loss';
    if (!reason && stake <= 0) reason = 'empty';
    if (!reason && BigInt(stake) > toRC(balance)) reason = 'credits';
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
