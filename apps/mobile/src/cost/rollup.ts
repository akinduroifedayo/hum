import { t } from "@hum/i18n/mobile";
import {
  addDays,
  type DirectPurchaseCostLine,
  dayIn,
  dayLabel,
  hundredths,
  money,
  roundTenThousandthsToCents,
  type StockPartCostLine,
  tenThousandths,
  type WorkOrder,
} from "@hum/session";
import {
  COST_KINDS,
  type CostLine,
  type CostReadoutModel,
  costLines,
  type LabourWireLine,
  type OtherWireLine,
} from "./model.ts";

// An asset's cost roll-up on the phone (#416, DESIGN.md "Labour and other
// cost", Asset roll-up; rule 6), after the web `asset-cost-model.ts`: the
// readout for a period, a chip per asset in scope (the asset and each child)
// with its branch's total, and the ledger newest first, each work order's
// lines grouped by kind. Hum sends no asset ledger, so the lines come from
// each work order in scope, read with the same permission filters.

export const ROLLUP_PERIODS = ["30d", "year"] as const;
export type RollupPeriodId = (typeof ROLLUP_PERIODS)[number];
/** The phone opens on the last 30 days at the site (#416 phone brief). */
export const DEFAULT_ROLLUP_PERIOD: RollupPeriodId = "30d";
/** Groups per page; `Show more` adds another page. */
export const ROLLUP_PAGE = 10;

export interface RollupPeriod {
  from: string;
  to: string;
}

/** The period's site days, ending today: 30 days, or 1 January on. */
export function rollupPeriod(
  id: RollupPeriodId,
  timeZone: string,
  now = Date.now(),
): RollupPeriod {
  const to = dayIn(timeZone, new Date(now));
  return id === "year"
    ? { from: `${to.slice(0, 4)}-01-01`, to }
    : { from: addDays(to, -29), to };
}

/** `Fri 13 Nov to Sat 12 Dec · includes 1 child asset`. */
export function rollupScopeLine(
  period: RollupPeriod,
  children: number,
): string {
  const days = { from: dayLabel(period.from), to: dayLabel(period.to) };
  return children > 0
    ? t("mobile.cost.rollup.scopeAndChildren", { ...days, count: children })
    : t("mobile.cost.rollup.scope", days);
}

/**
 * The chip an asset's cost counts under: the asset itself, or the child
 * whose branch holds it. `ancestors` runs root first, without the asset; an
 * asset outside the branch (a move not yet synced) counts as the asset.
 */
export function branchOf(
  selfId: string,
  assetId: string,
  ancestors: readonly string[],
): string {
  const path = [...ancestors, assetId];
  const at = path.indexOf(selfId);
  return at === -1 ? selfId : (path[at + 1] ?? selfId);
}

/** One work order in scope, as read through its own cost endpoints. */
export interface RollupOrder {
  order: Pick<WorkOrder, "id" | "code" | "asset_id">;
  labour: { excludes_labour: boolean; lines: readonly LabourWireLine[] };
  other: readonly OtherWireLine[];
  purchases?: readonly DirectPurchaseCostLine[] | undefined;
  stockParts?: readonly StockPartCostLine[] | undefined;
}

export type RollupKind = (typeof COST_KINDS)[number];

export interface RollupGroup {
  /** `<work order id>:<kind>`. */
  key: string;
  kind: RollupKind;
  /** The newest line's instant. */
  at: string;
  /** The chip it counts under (see `branchOf`). */
  scope: string;
  /** The work order's own asset, which may sit deeper than `scope`. */
  assetId: string;
  /** Null for charges booked directly or re-charged to the asset. */
  workOrder: { id: string; code: string | null } | null;
  amount: string;
  /** Total labour ms; null for other cost. */
  ms: number | null;
  /** The source lines, newest first. */
  lines: CostLine[];
}

/**
 * Each work order's lines in the period, grouped by kind, newest group
 * first. A line counts as the server counts it: finished labour by the day
 * it started, other cost by the day it was spent, at the site. Labour lines
 * are left out entirely unless the asset read and that order's labour read
 * both allow labour money (rule 7).
 */
export function rollupGroups(input: {
  orders: readonly RollupOrder[];
  period: RollupPeriod;
  timeZone: string;
  labourShown: boolean;
  selfId: string;
  scopeOf: (assetId: string) => string;
}): RollupGroup[] {
  const { period, timeZone } = input;
  const within = (at: string) => {
    const day = dayIn(timeZone, new Date(at));
    return day >= period.from && day <= period.to;
  };
  const groups: RollupGroup[] = [];
  for (const { order, labour, other, purchases, stockParts } of input.orders) {
    const assetId = order.asset_id ?? input.selfId;
    const shown = input.labourShown && !labour.excludes_labour;
    // A running timer (ended_at null, or no cost yet) isn't counted.
    const timed = shown
      ? labour.lines.filter(
          (l) =>
            l.ended_at !== null &&
            typeof l.cost === "string" &&
            within(l.started_at),
        )
      : [];
    const spent = other.filter((l) => within(l.recorded_at));
    const lines = costLines({
      labour: timed,
      other: spent,
      purchases: purchases?.filter((line) => within(line.recorded_at)),
      stockParts: stockParts?.filter((line) => within(line.recorded_at)),
      labourAllowed: shown,
    }).reverse();
    for (const kind of COST_KINDS) {
      const mine = lines.filter((l) => l.kind === kind);
      const newest = mine[0];
      if (!newest) continue;
      const units = mine.reduce(
        (sum, l) =>
          sum +
          ("stock" in l
            ? tenThousandths(l.stock.amount)
            : l.amount
              ? tenThousandths(l.amount)
              : 0n),
        0n,
      );
      groups.push({
        key: `${order.id}:${kind}`,
        kind,
        at: newest.at,
        scope: input.scopeOf(assetId),
        assetId,
        workOrder: { id: order.id, code: order.code },
        amount: money(roundTenThousandthsToCents(units)),
        ms:
          kind === "labour"
            ? mine.reduce((sum, l) => sum + (l.kind === "labour" ? l.ms : 0), 0)
            : null,
        lines: mine,
      });
    }
  }
  return groups.sort(
    (a, b) =>
      Date.parse(b.at) - Date.parse(a.at) ||
      COST_KINDS.indexOf(a.kind) - COST_KINDS.indexOf(b.kind) ||
      a.key.localeCompare(b.key),
  );
}

/** Each chip's total over every visible group; the filters never move it. */
export function scopeTotals(
  groups: readonly RollupGroup[],
  scopes: readonly string[],
): Map<string, string> {
  const cents = new Map(scopes.map((id) => [id, 0n]));
  const partsUnits = new Map(scopes.map((id) => [id, 0n]));
  for (const group of groups) {
    if (group.kind === "parts") {
      const units = group.lines.reduce(
        (sum, line) =>
          sum +
          ("stock" in line
            ? tenThousandths(line.stock.amount)
            : line.amount
              ? tenThousandths(line.amount)
              : 0n),
        0n,
      );
      partsUnits.set(group.scope, (partsUnits.get(group.scope) ?? 0n) + units);
    } else {
      cents.set(
        group.scope,
        (cents.get(group.scope) ?? 0n) + hundredths(group.amount),
      );
    }
  }
  return new Map(
    scopes.map((id) => [
      id,
      money(
        (cents.get(id) ?? 0n) +
          roundTenThousandthsToCents(partsUnits.get(id) ?? 0n),
      ),
    ]),
  );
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
}

/** The ledger under the readout: both filters together, the first `shown`. */
export function rollupView(
  groups: readonly RollupGroup[],
  filter: RollupFilter,
  shown: number,
): RollupView {
  const matching = groups.filter(
    (g) =>
      (filter.scope === null || g.scope === filter.scope) &&
      (filter.kind === null || g.kind === filter.kind),
  );
  const page = matching.slice(0, Math.max(0, shown));
  return {
    groups: page,
    more: matching.length - page.length,
    lines: matching.reduce((sum, g) => sum + g.lines.length, 0),
    empty:
      matching.length > 0
        ? null
        : filter.kind !== null
          ? "kind"
          : filter.scope !== null && groups.length > 0
            ? "asset"
            : "none",
  };
}

/**
 * Whether a kind tile filters the roll-up ledger: labour or other, and only
 * while its money is visible. Parts, services and direct charges have no
 * line source yet (milestone 4), so they stay static tiles.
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
