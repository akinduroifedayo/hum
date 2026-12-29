import {
  type Returnable,
  restoreFocus,
  returnTarget,
} from "../focus-return.ts";

export interface LabelTrip {
  home: string;
  studio: string;
  access: string;
}

export function replayLabels(
  trip: LabelTrip | undefined,
  current: string | null,
  access: string,
) {
  return trip && trip.studio === current && trip.access === access
    ? { step: "labels" as const, entry: trip.home }
    : null;
}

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
