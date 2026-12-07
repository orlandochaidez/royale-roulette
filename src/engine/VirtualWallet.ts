/** Integer virtual credits. No monetary value. */
export class VirtualWallet {
  private bal: number;
  constructor(balance: number) {
    VirtualWallet.check(balance);
    this.bal = balance;
  }
  static check(v: number) {
    if (!Number.isSafeInteger(v) || v < 0) throw new RangeError(`credits must be a non-negative integer: ${v}`);
  }
  get balance() {
    return this.bal;
  }
  canAfford(amount: number) {
    return Number.isSafeInteger(amount) && amount >= 0 && amount <= this.bal;
  }
  debit(amount: number) {
    VirtualWallet.check(amount);
    if (amount > this.bal) throw new Error('insufficient credits');
    this.bal -= amount;
  }
  credit(amount: number) {
    VirtualWallet.check(amount);
    this.bal += amount;
  }
  set(amount: number) {
    VirtualWallet.check(amount);
    this.bal = amount;
  }
}
