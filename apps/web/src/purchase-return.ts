import { type Returnable, returnTarget } from "./focus-return.ts";

/**
 * Where focus goes when Back leaves a Purchases detail pane (#1121): the
 * button that opened it, else the same row in the list (the list may have
 * loaded again), else the record Back returned to, else the page heading.
 */
export function purchaseReturnTarget<T extends Returnable>(input: {
  toRecord: boolean;
  opener: T | null;
  row: T | null;
  record: T | null;
  pageHeading: () => T | null;
}): T | null {
  return returnTarget(input.opener, () =>
    returnTarget(input.row, () =>
      returnTarget(input.record, input.pageHeading),
    ),
  );
}
