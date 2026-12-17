import { roundQty } from "./stock-quantity.ts";

export interface StockCounts {
  on_hand: number;
  reserved: number;
  available: number;
  on_order: number;
}

export function countsFrom(
  onHand: number,
  reserved: number,
  onOrder: number,
): StockCounts {
  const oh = roundQty(onHand);
  const res = roundQty(reserved);
  return {
    on_hand: oh,
    reserved: res,
    available: roundQty(oh - res),
    on_order: roundQty(onOrder),
  };
}
