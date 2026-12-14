import {
  type AssetType,
  type AssetTypeProblem,
  type DefaultPm,
  type DefaultPmFormField,
  dayLabel,
  dayWithYear,
  defaultPmFieldOf,
  defaultPmText,
} from "@hum/session";
import { assetTypesCopy as words } from "../asset-types-copy.ts";
import { type DetailState, levelSummary } from "../asset-types-model.ts";
import type { WriteOutcome } from "./useAssetTypes.ts";

/** What the add and edit form shows after a save, besides closing. */
export type DefaultPmFormAfter =
  | { kind: "close" }
  | {
      kind: "invalid";
      field: DefaultPmFormField | null;
      problem: AssetTypeProblem;
    }
  /** Someone saved first; `current` is null when they removed it. */
  | { kind: "conflict"; current: DefaultPm | null; gone: boolean }
  | { kind: "failed" }
  | { kind: "refused" }
  | { kind: "stale" };

/** `editing` is the default PM the form edits, null when adding. */
export function defaultPmFormAfter(
  outcome: WriteOutcome,
  editing: string | null,
): DefaultPmFormAfter {
  switch (outcome.kind) {
    case "saved":
    case "left":
      return { kind: "close" };
    case "invalid":
      return {
        kind: "invalid",
        field: defaultPmFieldOf(outcome.field),
        problem: outcome.problem,
      };
    case "conflict": {
      const current =
        editing === null
          ? null
          : (outcome.detail.type.defaultPms.find((p) => p.id === editing) ??
            null);
      return { kind: "conflict", current, gone: editing !== null && !current };
    }
    case "refused":
      return { kind: "refused" };
    case "stale":
      return { kind: "stale" };
    case "failed":
    case "in_use":
      return { kind: "failed" };
  }
}

/** A row menu's moves: `Move up` is off on the first row, `Move down` on the last. */
export function defaultPmMoves(
  pms: readonly Pick<DefaultPm, "id">[],
  id: string,
): { up: boolean; down: boolean } {
  const at = pms.findIndex((p) => p.id === id);
  return { up: at > 0, down: at >= 0 && at < pms.length - 1 };
}

/** Where focus goes after a removal: the next row, else the one before, else `+ Add default PM`. */
export function focusAfterRemoval(
  pms: readonly Pick<DefaultPm, "id">[],
  removed: string,
): { kind: "row"; id: string } | { kind: "add" } {
  const at = pms.findIndex((p) => p.id === removed);
  const next = pms[at + 1] ?? (at > 0 ? pms[at - 1] : undefined);
  return at >= 0 && next ? { kind: "row", id: next.id } : { kind: "add" };
}

/** `Changing this list changes no existing asset’s PMs · Last changed 2 Dec 2026 by Sam Whitaker`. */
export function defaultPmsFoot(
  changed: { at: string; by: string } | null,
  day: (iso: string) => string,
): string {
  return [
    defaultPmText.foot(),
    ...(changed
      ? [defaultPmText.lastChanged(day(changed.at), changed.by)]
      : []),
  ].join(" · ");
}

/**
 * What the section shows while the type's own read is out: its skeleton
 * rows, its load-failed state, or the list. Offline keeps the list read-only.
 */
export function defaultPmsLook(
  detail: DetailState | undefined,
  reachable: boolean,
): "loading" | "failed" | "list" {
  if (!reachable || detail?.kind === "loaded" || detail?.saved) return "list";
  return detail?.kind === "failed" ? "failed" : "loading";
}

/** `Next due Mon 11 Jan 2027`: the year shows when it isn't this year. */
export function nextDueDay(iso: string, today: string): string {
  return iso.slice(0, 4) === today.slice(0, 4)
    ? dayLabel(iso)
    : dayWithYear(iso);
}

export type TypeSubPage = "fields" | "criticality" | "details";

/** The rows under `Default PMs` below 768px, each opening a page of its own. */
export function typeSubPageRows(
  type: Pick<AssetType, "fields" | "defaults">,
): { id: TypeSubPage; label: string; value: string | null }[] {
  const summary = levelSummary(type.defaults);
  return [
    {
      id: "fields",
      label: words.extraFields,
      value: words.number(type.fields.length),
    },
    {
      id: "criticality",
      label: words.defaultsTitle,
      value: summary ? summary.level : words.notScored,
    },
    { id: "details", label: words.details, value: null },
  ];
}
