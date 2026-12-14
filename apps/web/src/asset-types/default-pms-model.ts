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

export type DefaultPmFormAfter =
  | { kind: "close" }
  | {
      kind: "invalid";
      field: DefaultPmFormField | null;
      problem: AssetTypeProblem;
    }
  | { kind: "conflict"; current: DefaultPm | null; gone: boolean }
  | { kind: "failed" }
  | { kind: "refused" }
  | { kind: "stale" };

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

export function defaultPmMoves(
  pms: readonly Pick<DefaultPm, "id">[],
  id: string,
): { up: boolean; down: boolean } {
  const at = pms.findIndex((p) => p.id === id);
  return { up: at > 0, down: at >= 0 && at < pms.length - 1 };
}

export function focusAfterRemoval(
  pms: readonly Pick<DefaultPm, "id">[],
  removed: string,
): { kind: "row"; id: string } | { kind: "add" } {
  const at = pms.findIndex((p) => p.id === removed);
  const next = pms[at + 1] ?? (at > 0 ? pms[at - 1] : undefined);
  return at >= 0 && next ? { kind: "row", id: next.id } : { kind: "add" };
}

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

export function defaultPmsLook(
  detail: DetailState | undefined,
  reachable: boolean,
): "loading" | "failed" | "list" {
  if (!reachable || detail?.kind === "loaded" || detail?.saved) return "list";
  return detail?.kind === "failed" ? "failed" : "loading";
}

export function nextDueDay(iso: string, today: string): string {
  return iso.slice(0, 4) === today.slice(0, 4)
    ? dayLabel(iso)
    : dayWithYear(iso);
}

export type TypeSubPage = "fields" | "criticality" | "details";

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
