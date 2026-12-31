import type { RecordPlace } from "../record-place.ts";

/** The job a person opened, and how much of the list was drawn. */
export interface WorkReturn extends RecordPlace {
  all: boolean;
}

/** How many jobs a list draws: enough for the row a person comes back to. */
export function jobsDrawn(
  rows: readonly string[],
  fit: number,
  open: boolean,
  back: WorkReturn | null,
): number {
  const further = back !== null && rows.indexOf(back.record) >= fit;
  return open || back?.all || further
    ? rows.length
    : Math.min(fit, rows.length);
}

/**
 * Whether the row a person comes back to is there. The list kept from before
 * can hold it at once; only a list read since can say that it's gone.
 */
export const backTo = (
  back: WorkReturn,
  rows: readonly string[],
  readSince: boolean,
): "there" | "waiting" | "gone" =>
  rows.includes(back.record) ? "there" : readSince ? "gone" : "waiting";
