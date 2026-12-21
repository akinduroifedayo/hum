import { t } from "@hum/i18n/mobile";
import {
  type AssetCostGroup,
  type AssetRollupSnapshot,
  type CostPeriod,
  dayLabel,
  groupLedger,
  projectAssetRollup,
} from "@hum/session";
import {
  type CostKindName,
  type CostLine,
  type CostReadoutModel,
  costLine,
} from "./model.ts";

// An asset's cost roll-up on the phone (#416, DESIGN.md "Labour and other
// cost", Asset roll-up; rule 6), as on the web: the readout for a period, a
// chip per asset in scope (the asset and each child) with its branch's
// total, and the ledger newest first, each work order's lines grouped by
// kind. Hum groups the lines; the phone reads every page and filters and
// pages them in memory through `@hum/session`'s roll-up projection.

/** Groups per page; `Show more` adds another page. */
export const ROLLUP_PAGE = 10;

/** `Fri 13 Nov to Sat 12 Dec · includes 1 child asset`. */
export function rollupScopeLine(period: CostPeriod, children: number): string {
  const days = { from: dayLabel(period.from), to: dayLabel(period.to) };
  return children > 0
    ? t("mobile.cost.rollup.scopeAndChildren", { ...days, count: children })
    : t("mobile.cost.rollup.scope", days);
}

export type RollupKind = CostKindName;

export interface RollupGroup {
  /** `<work order id>:<kind>`. */
  key: string;
  kind: RollupKind;
  /** The newest line's instant. */
  at: string;
  /** The chip it counts under. */
  scope: string;
  /** The work order's own asset, which may sit deeper than `scope`. */
  assetId: string;
  /** Null for charges booked directly or re-charged to the asset. */
  workOrder: { id: string; code: string } | null;
  amount: string;
  /** Total labour ms; null for the other kinds. */
  ms: number | null;
  /** The source lines, newest first. */
  lines: CostLine[];
}

/** A group Hum sent, as a ledger row shows it. */
export function rollupGroupOf(group: AssetCostGroup): RollupGroup {
  return {
    key: group.key,
    kind: group.kind,
    at: group.at,
    scope: group.scope,
    assetId: group.asset_id,
    workOrder: group.work_order,
    amount: group.amount,
    ms: group.hours_ms,
    lines: groupLedger(group).map(costLine).reverse(),
  };
}

export interface RollupFilter {
  /** A chip's asset, or null for all assets. */
  scope: string | null;
  kind: RollupKind | null;
}

export interface RollupView {
  groups: RollupGroup[];
  /** Groups left after this page: `Show more` while above 0. */
  more: number;
  /** Source lines under the filters, on every page. */
  lines: number;
  empty: "none" | "kind" | "asset" | null;
  /** Each chip's total, the asset first; null where it can't be shown. */
  totals: Map<string, string | null>;
}

/** The ledger under the readout: both filters together, the first `shown`. */
export function rollupView(
  snap: AssetRollupSnapshot,
  filter: RollupFilter,
  shown: number,
  timeZone: string,
): RollupView {
  const view = projectAssetRollup(snap, { ...filter, shown }, timeZone);
  return {
    groups: view.groups.map(rollupGroupOf),
    more: view.more,
    lines: view.lines,
    empty: view.empty,
    totals: new Map(view.scopes.map((s) => [s.asset_id, s.total])),
  };
}

/**
 * Whether a kind tile filters the roll-up ledger: labour or other, and only
 * while its money is visible. Parts, services and direct charges stay
 * static tiles.
 */
export function rollupKindFilters(
  readout: CostReadoutModel,
  kind: string,
): kind is RollupKind {
  const tile = readout.tiles.find((t) => t.kind === kind);
  return (
    (kind === "labour" || kind === "other") &&
    tile !== undefined &&
    tile.amount !== undefined
  );
}
