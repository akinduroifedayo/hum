import {
  type LabelEntry,
  type LabelError,
  type LabelHandoff,
  type LabelOptions,
  type LabelRecord,
  labelCount,
  labelKey,
  labelLookupOutcome,
  MAX_LABEL_COPIES,
  MAX_LABEL_ENTRIES,
  MAX_LABELS,
  pageCount,
} from "@hum/session";
import type { Failure } from "./api-call.ts";

export type LabelFilter = "all" | "assets" | "locations";

/** Why the last print didn't reach the print dialog or a download. */
export type PrintProblem =
  | "no_connection"
  | "failed"
  | "role_refused"
  | "missing"
  | "signed_out";

export interface PrintState {
  /** Label key to copies, for every chosen record. */
  selected: ReadonlyMap<string, number>;
  filter: LabelFilter;
  query: string;
  includeChildren: boolean;
  options: LabelOptions;
  run:
    | { kind: "idle" }
    | { kind: "preparing"; handoff: Exclude<LabelHandoff, "share"> }
    | {
        kind: "failed";
        problem: PrintProblem;
        handoff: Exclude<LabelHandoff, "share">;
      };
}

export type PrintAction =
  | { type: "toggle"; records: readonly LabelRecord[]; on: boolean }
  | { type: "copies"; key: string; copies: number }
  | { type: "clear" }
  | { type: "filter"; filter: LabelFilter }
  | { type: "query"; query: string }
  | { type: "include_children"; on: boolean }
  | { type: "options"; options: Partial<LabelOptions> }
  | { type: "print_started"; handoff: Exclude<LabelHandoff, "share"> }
  | { type: "print_done" }
  | {
      type: "print_failed";
      problem: PrintProblem;
      handoff: Exclude<LabelHandoff, "share">;
    };

export function initialPrint(
  options: LabelOptions,
  chosen: readonly LabelRecord[],
): PrintState {
  return {
    selected: new Map(chosen.map((r) => [labelKey(r), 1])),
    filter: "all",
    query: "",
    includeChildren: false,
    options,
    run: { kind: "idle" },
  };
}

const clampCopies = (n: number) =>
  Math.max(1, Math.min(MAX_LABEL_COPIES, Math.round(n)));

export function printReducer(
  state: PrintState,
  action: PrintAction,
): PrintState {
  switch (action.type) {
    case "toggle": {
      const selected = new Map(state.selected);
      for (const r of action.records) {
        const key = labelKey(r);
        if (!action.on) selected.delete(key);
        else if (!selected.has(key) && selected.size < MAX_LABEL_ENTRIES)
          selected.set(key, 1);
      }
      return { ...state, selected, run: { kind: "idle" } };
    }
    case "copies": {
      if (!state.selected.has(action.key)) return state;
      const selected = new Map(state.selected);
      selected.set(action.key, clampCopies(action.copies));
      return { ...state, selected };
    }
    case "clear":
      return { ...state, selected: new Map(), run: { kind: "idle" } };
    case "filter":
      return { ...state, filter: action.filter };
    case "query":
      return { ...state, query: action.query };
    case "include_children":
      return { ...state, includeChildren: action.on };
    case "options":
      return { ...state, options: { ...state.options, ...action.options } };
    case "print_started":
      return { ...state, run: { kind: "preparing", handoff: action.handoff } };
    case "print_done":
      return { ...state, run: { kind: "idle" } };
    case "print_failed":
      return {
        ...state,
        run: {
          kind: "failed",
          problem: action.problem,
          handoff: action.handoff,
        },
      };
  }
}

export function pickerRows(
  records: readonly LabelRecord[],
  filter: LabelFilter,
  query: string,
): LabelRecord[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return records.filter(
    (r) =>
      (filter === "all" ||
        (filter === "assets" ? r.kind === "asset" : r.kind === "location")) &&
      words.every((w) => `${r.code ?? ""} ${r.name}`.toLowerCase().includes(w)),
  );
}

export function chosenLabels(
  records: readonly LabelRecord[],
  selected: ReadonlyMap<string, number>,
): Array<LabelRecord & { copies: number }> {
  return records.flatMap((r) => {
    const copies = selected.get(labelKey(r));
    return copies ? [{ ...r, copies }] : [];
  });
}

export function entriesOf(
  chosen: readonly (LabelRecord & { copies: number })[],
): LabelEntry[] {
  return chosen.map(({ kind, id, copies }) => ({ kind, id, copies }));
}

export interface BatchSummary {
  records: number;
  locations: number;
  assets: number;
  labels: number;
  pages: number;
  tooMany: boolean;
}

export function batchSummary(
  chosen: readonly (LabelRecord & { copies: number })[],
  options: LabelOptions,
): BatchSummary {
  const labels = labelCount(chosen);
  return {
    records: chosen.length,
    locations: chosen.filter((c) => c.kind === "location").length,
    assets: chosen.filter((c) => c.kind === "asset").length,
    labels,
    pages: pageCount(options.size, labels),
    tooMany: labels > MAX_LABELS || chosen.length > MAX_LABEL_ENTRIES,
  };
}

export function printProblem(error: Failure<LabelError>): PrintProblem {
  switch (error.error) {
    case "no_connection":
      return "no_connection";
    case "role_refused":
      return "role_refused";
    case "labels_missing":
    case "not_found":
      return "missing";
    case "signed_out":
    case "session_ended":
      return "signed_out";
    default:
      return "failed";
  }
}

/** What opening `/q/<token>` signed in comes to, from the server's lookup. */
export const webLabelOutcome = labelLookupOutcome;

export type QrRequests =
  | { kind: "loading" }
  | { kind: "failed" }
  | { kind: "loaded"; paused: boolean; signInRequired: boolean };
