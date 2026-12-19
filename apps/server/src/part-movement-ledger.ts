import { issuePrice, returnCost } from "./part-issue-cost.ts";

export function decimalUnits(value: string, places: number): bigint {
  const negative = value.startsWith("-");
  const [integer, fraction = ""] = value.replace(/^-/, "").split(".");
  const units =
    BigInt(integer ?? "0") * 10n ** BigInt(places) +
    BigInt(fraction.padEnd(places, "0"));
  return negative ? -units : units;
}

export function decimalText(units: bigint, places: number) {
  const digits = (units < 0n ? -units : units)
    .toString()
    .padStart(places + 1, "0");
  return `${units < 0n ? "-" : ""}${digits.slice(0, -places)}.${digits.slice(-places)}`;
}

const positive = (value: bigint) => (value > 0n ? value : 0n);
function least(first: bigint, second: bigint) {
  if (second < first) return second;
  return first;
}
const divide = (dividend: bigint, divisor: bigint) =>
  (dividend + divisor / 2n) / divisor;
export const extendedCost = (quantity: bigint, price: bigint) =>
  divide(quantity * price, 1000n);

export interface PartCostBook {
  onHand: bigint;
  value: bigint;
  average: bigint | null;
}

export interface PartHole {
  issue: string;
  remaining: bigint;
  unitCost: bigint;
}

export function costPartIssue(
  book: PartCostBook,
  quantity: bigint,
  preferred: bigint | null,
) {
  const price = issuePrice(book.average, preferred);
  const amount = extendedCost(quantity, price.unitCost);
  const onHand = book.onHand - quantity;
  const hole = positive(-onHand) - positive(-book.onHand);
  const stockRemoved =
    onHand > 0n && book.onHand > 0n
      ? least(book.value, amount)
      : positive(book.value);
  const value = book.value - stockRemoved - extendedCost(hole, price.unitCost);
  return {
    ...price,
    amount,
    hole,
    onHand,
    value,
    variance: book.value - value - amount,
  };
}

/** Apply a stock receipt to the cost book, including any FIFO negative layers. */
export function costPartReceipt(
  book: PartCostBook,
  quantity: bigint,
  receipt: { receiptUnitCost: bigint; receiptValue: bigint },
  holes: readonly PartHole[],
  options?: { valueOfRemaining(units: bigint): bigint },
) {
  const onHand = book.onHand + quantity;
  let unallocated = quantity;
  let holeValueReleased = 0n;
  const filled: { issue: string; remaining: bigint }[] = [];
  for (const hole of holes) {
    if (unallocated === 0n) break;
    const used = least(unallocated, hole.remaining);
    const remaining = hole.remaining - used;
    holeValueReleased +=
      extendedCost(hole.remaining, hole.unitCost) -
      extendedCost(remaining, hole.unitCost);
    filled.push({ issue: hole.issue, remaining });
    unallocated -= used;
  }
  const added =
    unallocated === quantity
      ? receipt.receiptValue
      : (options?.valueOfRemaining(unallocated) ??
        extendedCost(unallocated, receipt.receiptUnitCost));
  const value = book.value + holeValueReleased + added;
  const average =
    book.onHand <= 0n
      ? receipt.receiptUnitCost
      : divide(positive(value) * 1000n, onHand);
  return { onHand, value, average, filled };
}

export function costPartReturn(
  book: PartCostBook,
  issue: {
    unitCost: bigint;
    noCost: boolean;
    issuedMillis: bigint;
    returnedMillis: bigint;
  },
  quantity: bigint,
  holes: readonly PartHole[],
) {
  const receipt = returnCost(issue, quantity, book.average ?? 0n);
  const next = costPartReceipt(book, quantity, receipt, holes);
  return {
    ...next,
    receiptUnitCost: receipt.receiptUnitCost,
    amount: receipt.credit,
    variance: receipt.credit + book.value - next.value,
  };
}
