import { type Returnable, returnTarget } from "./focus-return.ts";

/**
 * Where focus goes when Back leaves a Purchases detail pane (#1121). Back to
 * a record stays in that record. Back to the list goes to the button that
 * opened the pane, else the same row (the list may have loaded again). When
 * neither is shown, focus goes to the record, else the page heading.
 */
export function purchaseReturnTarget<T extends Returnable>(input: {
  toRecord: boolean;
  opener: T | null;
  row: T | null;
  record: T | null;
  pageHeading: () => T | null;
}): T | null {
  const { toRecord, opener, row, record } = input;
  const order = toRecord ? [record, opener, row] : [opener, row, record];
  return order.reduceRight<() => T | null>(
    (next, element) => () => returnTarget(element, next),
    input.pageHeading,
  )();
}
