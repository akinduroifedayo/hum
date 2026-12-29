import {
  type Returnable,
  restoreFocus,
  returnTarget,
} from "../focus-return.ts";

export function restoreLabelRow(
  origin: string | null,
  current: string | null,
  row: Returnable | null,
  doc: Parameters<typeof restoreFocus>[1],
) {
  if (origin && origin === current)
    restoreFocus(
      returnTarget(row, () => null),
      doc,
    );
}
