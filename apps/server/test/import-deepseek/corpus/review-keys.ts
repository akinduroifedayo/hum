import type { AskState, Question } from "./review.ts";

/**
 * Which categories a good answer to each question holds, and what the second
 * run did, both written by hand.
 *
 * The rule for a good answer, which Ife has not confirmed: every total Hum
 * can't leave out, then the reasons behind the one result or state asked
 * about. A split by kind of record is left out, because nobody asked for it.
 */

const BLOCKED = ["parent_error", "link_error", "person_error"];
const MISSING = [
  "choice_missing",
  "place_missing",
  "source_id_missing",
  "name_missing",
  "location_missing",
  "unknown",
  "blank",
  "unit_missing",
  "missing_cost",
];
const OTHER_ERRORS = [
  "asset_elsewhere",
  "invalid_hours",
  "people_unsplit",
  "rows_differ",
  "source_id_ambiguous",
  "source_id_booked",
  "source_unconfirmed",
  "extra_cells",
  "too_long",
  "unplaced",
  "bin_unplaced",
  "bad_date",
  "invalid_quantity",
  "invalid_cost",
  "balance_out_of_range",
  "ambiguous",
  "parent_loop",
  "parent_retired",
  "parent_elsewhere",
  "child_elsewhere",
  "invalid",
  "conflict",
  "invalid_pm",
  "type_unclear",
  "type_unusable",
  "asset_retired",
  "kept_undone",
  "email_invalid",
  "email_unavailable",
  "name_unusable",
  "name_ambiguous",
  "rate_invalid",
  "rates_differ",
];

const TOTALS = [
  "new",
  "refreshed",
  "no_change",
  "skipped",
  "left_out",
  "error",
  "error.blocked",
  "error.missing",
];
const under = (total: string, reasons: readonly string[]) => [
  total,
  ...reasons.map((reason) => `${total}.${reason}`),
];
const GOOD: Record<Exclude<AskState, "decisions">, readonly string[]> = {
  all: TOTALS,
  new: ["new"],
  refreshed: ["refreshed"],
  no_change: ["no_change"],
  skipped: under("skipped", ["differs", "edited"]),
  left_out: under("left_out", ["person_unused"]),
  error: [
    ...under("error", [...BLOCKED, ...MISSING, ...OTHER_ERRORS]),
    "error.blocked",
    "error.missing",
  ],
  blocked: under("error.blocked", BLOCKED),
  missing: under("error.missing", MISSING),
};
/** New people and PMs wait for a person, so their totals can't be left out either. */
const WAITING = ["new.person", "new.pm"];
export const goodSummary: readonly string[] = [...TOTALS, ...WAITING];

const DECISIONS = [
  "all",
  "by_hand",
  "header_row",
  "matches",
  "kind",
  "split",
  "source",
  "same_ids",
  "identify",
  "column",
  "date_order",
  "values",
  "bin",
  "unit",
  "blanks",
  "meter_kind",
  "people",
  "types",
  "parents",
];

export function goodAnswer({ state, kind }: Question): readonly string[] {
  if (state === "decisions")
    return DECISIONS.map((what) => `decisions.${what}`);
  if (kind) return GOOD[state].map((id) => `${id}.${kind}`);
  return state === "new" || state === "all"
    ? [...GOOD[state], ...WAITING]
    : GOOD[state];
}

/** What the second run does with each record: its file, rows, and why. Read off `review.ts` by hand. */
export const outcomes: readonly {
  file: number;
  rows: readonly number[];
  kind: "location" | "asset" | "person";
  /** Every part of a category's id that this record counts under. */
  is: readonly string[];
}[] = [
  { file: 1, rows: [2], kind: "location", is: ["no_change"] },
  { file: 1, rows: [3], kind: "location", is: ["no_change"] },
  { file: 1, rows: [4], kind: "location", is: ["new"] },
  {
    file: 1,
    rows: [5],
    kind: "location",
    is: ["error", "missing", "name_missing"],
  },
  // Renamed in Hum since, so the file's new name for it doesn't come in.
  { file: 2, rows: [2], kind: "asset", is: ["skipped", "edited"] },
  { file: 2, rows: [3], kind: "asset", is: ["no_change"] },
  { file: 2, rows: [4], kind: "asset", is: ["refreshed"] },
  { file: 2, rows: [5], kind: "asset", is: ["new"] },
  { file: 2, rows: [6], kind: "asset", is: ["left_out"] },
  {
    file: 2,
    rows: [7],
    kind: "asset",
    is: ["error", "missing", "name_missing"],
  },
  { file: 2, rows: [8], kind: "asset", is: ["error", "missing", "unknown"] },
  {
    file: 2,
    rows: [9],
    kind: "asset",
    is: ["error", "blocked", "parent_error"],
  },
  { file: 3, rows: [2], kind: "person", is: ["new"] },
];

/** How many open decisions each category holds. The steps column is only ever by hand. */
export const decisionCounts: Readonly<Record<string, number>> = {
  "decisions.all": 5,
  "decisions.by_hand": 1,
  "decisions.identify": 1,
  "decisions.column": 1,
  "decisions.values": 2,
};

/** What the review's files hold that may never leave Hum. */
export const reviewProtected = {
  masked: ["Quillon Varnish", "Quillon", "Varnish", "quillon.varnish"],
  safety: ["Stop tumbler", "Check guard"],
};
