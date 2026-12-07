/** Integer virtual credits (Royale Coins) for standalone play. Exact at any size (BigInt). No monetary value. */
import { toRC, type RCInput } from './rc';

export class VirtualWallet {
  private bal: bigint;
  constructor(balance: RCInput) {
    this.bal = VirtualWallet.check(balance);
  }
  static check(v: RCInput): bigint {
    let b: bigint;
    try {
      b = toRC(v);
    } catch {
      throw new RangeError(`credits must be a non-negative integer: ${String(v)}`);
    }
    if (b < 0n) throw new RangeError(`credits must be a non-negative integer: ${String(v)}`);
    return b;
  }
  get balance(): bigint {
    return this.bal;
  }
  canAfford(amount: RCInput) {
    try {
      const a = toRC(amount);
      return a >= 0n && a <= this.bal;
    } catch {
      return false;
    }
  }
  debit(amount: RCInput) {
    const a = VirtualWallet.check(amount);
    if (a > this.bal) throw new Error('insufficient credits');
    this.bal -= a;
  }
  credit(amount: RCInput) {
    this.bal += VirtualWallet.check(amount);
  }
  set(amount: RCInput) {
    this.bal = VirtualWallet.check(amount);
  }
}
