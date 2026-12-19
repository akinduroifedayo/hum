import { type PurchaseDelivery, receiptQuantities } from "@hum/session";
import {
  costPartReceipt,
  decimalText,
  decimalUnits,
  type PartCostBook,
  type PartHole,
} from "./part-movement-ledger.ts";

export function planPurchaseReceipt(
  delivery: PurchaseDelivery,
  terms: {
    packSize: number;
    packPrice: string;
    outstanding: number;
    wholePackOnly?: boolean;
  },
  book: PartCostBook,
  holes: readonly PartHole[],
) {
  const { packSize, packPrice } = terms;
  const totals = receiptQuantities(delivery, terms);
  if (!totals) return null;
  const { delivered, accepted, due: remaining, held: excess } = totals;
  if (accepted === 0)
    return { delivered, accepted, remaining, excess, posting: null };

  const quantity = BigInt(accepted) * 1000n;
  const packValue = decimalUnits(packPrice, 4);
  const divisor = BigInt(packSize);
  const receiptUnitCost = (packValue + divisor / 2n) / divisor;
  const receiptValue = (packValue * BigInt(accepted) + divisor / 2n) / divisor;
  const fixedValue = holes.reduce((sum, hole) => {
    const value = (hole.remaining * hole.unitCost + 500n) / 1000n;
    return sum + value;
  }, 0n);
  const holeUnits = holes.reduce((sum, hole) => sum + hole.remaining, 0n);
  if (
    holeUnits !== (book.onHand < 0n ? -book.onHand : 0n) ||
    (book.onHand < 0n && fixedValue !== -book.value)
  )
    return null;

  const next = costPartReceipt(
    book,
    quantity,
    { receiptUnitCost, receiptValue },
    holes,
    {
      valueOfRemaining: (units) =>
        (packValue * units + (divisor * 1000n) / 2n) / (divisor * 1000n),
    },
  );
  return {
    delivered,
    accepted,
    remaining,
    excess,
    posting: {
      onHand: decimalText(next.onHand, 3),
      value: decimalText(next.value, 4),
      average: decimalText(next.average, 4),
      receiptValue: decimalText(receiptValue, 4),
      variance: decimalText(receiptValue + book.value - next.value, 4),
      filled: next.filled,
    },
  };
}
