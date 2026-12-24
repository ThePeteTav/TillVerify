// The change fund kept in a store's safe: rolled coin and bills of $20 or less. $50s and $100s
// land there when they are broken down, and stay until they go to the bank.
// Shared by the server and the screens. No dependencies.

/** Counted toward the total, but never part of what the safe should hold or what gets ordered. */
export const BIG_BILLS = [
  { key: "hundreds", label: "$100 bills", value: 100 },
  { key: "fifties", label: "$50 bills", value: 50 },
] as const;

export type BigKey = (typeof BIG_BILLS)[number]["key"];

export const SAFE_DENOMS = [
  { key: "twenties", label: "$20 bills", value: 20, unit: "bills" },
  { key: "tens", label: "$10 bills", value: 10, unit: "bills" },
  { key: "fives", label: "$5 bills", value: 5, unit: "bills" },
  { key: "ones", label: "$1 bills", value: 1, unit: "bills" },
  { key: "quarters", label: "Quarter rolls ($10 each)", value: 10, unit: "rolls" },
  { key: "dimes", label: "Dime rolls ($5 each)", value: 5, unit: "rolls" },
  { key: "nickels", label: "Nickel rolls ($2 each)", value: 2, unit: "rolls" },
  { key: "pennies", label: "Penny rolls ($0.50 each)", value: 0.5, unit: "rolls" },
] as const;

export type SafeKey = (typeof SAFE_DENOMS)[number]["key"];
/** How many bills or rolls of each. */
export type SafeMix = Record<SafeKey, number>;
/** What was found in the safe: bills and rolls, plus the dollar value of any loose coins. */
export type SafeCounted = SafeMix & Partial<Record<BigKey, number>> & { loose: number };

export interface SafeSettings {
  amount: number; // what the safe should hold
  countDay: number; // the weekday it gets counted, 0 = Sunday
  mix: SafeMix; // the bills and rolls that make up that amount
}

export const DEFAULT_SAFE: SafeSettings = {
  amount: 350,
  countDay: 1,
  // Pennies are hard to get, so none are expected or ordered unless an admin adds them.
  mix: { twenties: 2, tens: 8, fives: 24, ones: 76, quarters: 2, dimes: 2, nickels: 2, pennies: 0 },
};

const cents = (n: number) => Math.round(n * 100);

export const emptyMix = (): SafeMix =>
  ({ twenties: 0, tens: 0, fives: 0, ones: 0, quarters: 0, dimes: 0, nickels: 0, pennies: 0 });

export const mixTotal = (mix: SafeMix): number =>
  SAFE_DENOMS.reduce((sum, d) => sum + cents((mix[d.key] || 0) * d.value), 0) / 100;

export const bigTotal = (counted: SafeCounted): number =>
  BIG_BILLS.reduce((sum, d) => sum + (counted[d.key] || 0) * d.value, 0);

export const countedTotal = (counted: SafeCounted): number =>
  (cents(mixTotal(counted)) + cents(bigTotal(counted)) + cents(counted.loose || 0)) / 100;

// Coins run out first at a register, so they win ties.
const PRIORITY: SafeKey[] = ["quarters", "dimes", "nickels", "ones", "fives", "tens", "twenties", "pennies"];

/**
 * A change order worth up to `amount`: one bill or roll at a time, always the one the safe is
 * proportionally shortest of. That fills the shortages first, then spreads the rest like the target mix.
 * `left` is what couldn't be made with whole bills and rolls.
 */
export function suggestOrder(have: SafeMix, mix: SafeMix, amount: number): { order: SafeMix; left: number } {
  const order = emptyMix();
  let left = cents(Math.min(amount, 20_000));
  for (;;) {
    let best: SafeKey | null = null;
    let bestRatio = Infinity;
    for (const key of PRIORITY) {
      const unit = cents(SAFE_DENOMS.find((d) => d.key === key)!.value);
      if (!mix[key] || unit > left) continue;
      const ratio = ((have[key] || 0) + order[key]) / mix[key];
      if (ratio < bestRatio) {
        best = key;
        bestRatio = ratio;
      }
    }
    if (!best) break;
    order[best] += 1;
    left -= cents(SAFE_DENOMS.find((d) => d.key === best)!.value);
  }
  return { order, left: left / 100 };
}
