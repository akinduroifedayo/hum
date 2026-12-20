import type { Returnable } from "./focus-return.ts";

/** Where focus goes when Back leaves a Purchases detail pane (#1121). */
export function purchaseReturnTarget<T extends Returnable>(input: {
  opener: T | null;
  row: T | null;
  record: T | null;
  pageHeading: () => T | null;
}): T | null {
  return input.opener;
}
