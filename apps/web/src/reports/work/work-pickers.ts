import type { BacklogFilters } from "@hum/session";
import { backlogFilterFields } from "@hum/session";

/** The filters the fields last had, and how often they were set from outside. */
export interface PickersSeen {
  filters: BacklogFilters;
  round: number;
}

/** A choice made in a field. The fields stay, with focus and typed text. */
export const pickedIn = (
  { round }: PickersSeen,
  filters: BacklogFilters,
): PickersSeen => ({ filters, round });

/** `Clear filters`: the fields start again, so half-typed text goes too. */
export const clearedOf = (
  { round }: PickersSeen,
  filters: BacklogFilters,
): PickersSeen => ({ filters, round: round + 1 });

/** Filters that Back, Forward or a link set make the fields start again. */
export const pickersFor = (
  seen: PickersSeen,
  filters: BacklogFilters,
): PickersSeen =>
  backlogFilterFields.every((field) => seen.filters[field] === filters[field])
    ? seen
    : clearedOf(seen, filters);
