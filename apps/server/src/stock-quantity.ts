const QUANTITY_SCALE = 1000;

export function quantityMillis(value: number): number {
  return Math.round(value * QUANTITY_SCALE);
}

export function quantityFromMillis(value: number): number {
  return value / QUANTITY_SCALE;
}

export function roundQty(value: number): number {
  return quantityFromMillis(quantityMillis(value));
}
