import {
  type DirectPurchaseCostLine,
  dayIn,
  hundredths,
  type LabourAccess,
  type LabourLine,
  money,
  roundTenThousandthsToCents,
  type StockPartCostLine,
  tenThousandths,
  type WorkOrderLabour,
} from "./labour-cost.ts";
import type { OtherCostLine } from "./other-cost.ts";

// An asset's cost lines over a period (#416, #568; rule 6): a total per
// asset in scope (the asset and each child, a child's branch under it) and
// the ledger newest first, each work order's lines grouped by kind, a page
// at a time. Labour lines and money only with rule 7's access.

export const COST_KINDS = ["labour", "parts", "services", "other"] as const;
export type CostKindId = (typeof COST_KINDS)[number];

/** Only compare positive contributions from the reader's visible breakdown. */
export function costShareText(
  shares: readonly { kind: CostKindId; share: number }[],
  kind: CostKindId,
): string | null {
  const share = shares.find((part) => part.kind === kind)?.share;
  if (
    !share ||
    share <= 0 ||
    share >= 1 ||
    shares.some((part) => part.share < 0) ||
    !shares.some((part) => part.kind !== kind && part.share > 0)
  )
    return null;
  if (share < 0.001) return "<0.1%";
  if (share > 0.999) return ">99.9%";
  return share.toLocaleString(undefined, {
    style: "percent",
    maximumFractionDigits: 1,
  });
}

/** Groups per page; `Show more` reads the next. */
export const ROLLUP_PAGE = 10;

/** An asset in scope and its branch's total over every kind in the period. */
export interface AssetCostScope {
  asset_id: string;
  total: string;
}

interface GroupBase {
  /** `<work order id>:<kind>`, `checkpoint:<wo>:<scope>:parts`, or `direct:<asset>:parts`. */
  key: string;
  /** The newest line's instant. */
  at: string;
  /** The asset in scope it counts under. */
  scope: string;
  /** The work order's own asset, which may sit deeper than `scope`. */
  asset_id: string;
  /** Null for charges booked directly or re-charged to the asset. */
  work_order: { id: string; code: string } | null;
  amount: string;
}

export type AssetPartsCostLine = DirectPurchaseCostLine | StockPartCostLine;

export type AssetCostGroup = GroupBase &
  (
    | { kind: "labour"; hours_ms: number; lines: LabourLine[] }
    | { kind: "other"; hours_ms: null; lines: OtherCostLine[] }
    | { kind: "parts"; hours_ms: null; lines: AssetPartsCostLine[] }
    | { kind: "services"; hours_ms: null; lines: DirectPurchaseCostLine[] }
  );

/** `GET /api/assets/:id/cost/lines`. */
export interface AssetCostLines {
  /** The asset first, then each direct child; the filters never move them. */
  scopes: AssetCostScope[];
  /** This page, newest first. */
  groups: AssetCostGroup[];
  /** Source lines under the filters, on every page. */
  lines: number;
  /** Groups under the filters after this page. */
  more: number;
  next_cursor: string | null;
}

export interface AssetCostLinesQuery {
  scope: string | null;
  kind: CostKindId | null;
  cursor: string | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CURSOR =
  /^(\d{1,15})~((?:direct:|checkpoint:)?[0-9a-f-]{36}(?::[0-9a-f-]{36})?:(?:labour|parts|services|other))$/;

interface Place {
  ms: number;
  kind: number;
  key: string;
}

const placeOf = (group: AssetCostGroup): Place => ({
  ms: Date.parse(group.at),
  kind: COST_KINDS.indexOf(group.kind),
  key: group.key,
});

/** Newest first, then kind order, then key. */
function order(a: Place, b: Place): number {
  return (
    b.ms - a.ms ||
    a.kind - b.kind ||
    (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)
  );
}

/** The query from the URL, or null when it doesn't read. */
export function parseCostLinesQuery(query: {
  scope?: string;
  kind?: string;
  cursor?: string;
}): AssetCostLinesQuery | null {
  const { scope, kind, cursor } = query;
  if (scope !== undefined && !UUID.test(scope)) return null;
  const known = COST_KINDS.find((k) => k === kind);
  if (kind !== undefined && !known) return null;
  if (cursor !== undefined && !CURSOR.test(cursor.toLowerCase())) return null;
  return {
    scope: scope?.toLowerCase() ?? null,
    kind: known ?? null,
    cursor: cursor?.toLowerCase() ?? null,
  };
}

function cursorPlace(cursor: string): Place | null {
  const [, ms, key] = CURSOR.exec(cursor) ?? [];
  if (!ms || !key) return null;
  const kind = COST_KINDS.find((value) => key.endsWith(`:${value}`));
  if (!kind) return null;
  return { ms: Number(ms), kind: COST_KINDS.indexOf(kind), key };
}

const newestFirst = (a: string, b: string) => Date.parse(b) - Date.parse(a);

/**
 * The lines a period counts, as `costInPeriod` counts them: finished labour
 * by the day it started, other cost by the day it was spent, at the site.
 * Each work order's lines group by kind; the filters and the cursor pick the
 * page, while the scope totals cover every group.
 */
export function assetCostLines(input: {
  timeZone: string;
  from: string;
  to: string;
  access: Pick<LabourAccess, "cost">;
  /** The asset first, then each direct child. */
  scopes: readonly string[];
  workOrders: readonly {
    id: string;
    code: string;
    asset_id: string;
    scope: string;
    checkpoint?: boolean;
    labour: WorkOrderLabour;
    other: readonly OtherCostLine[];
    purchases?: readonly DirectPurchaseCostLine[];
    stockParts?: readonly StockPartCostLine[];
  }[];
  directParts?: readonly {
    asset_id: string;
    scope: string;
    lines: readonly StockPartCostLine[];
  }[];
  query: AssetCostLinesQuery;
  /** Groups in a page. */
  size?: number;
}): AssetCostLines {
  const { timeZone, from, to, query } = input;
  const within = (at: string) => {
    const day = dayIn(timeZone, new Date(at));
    return day >= from && day <= to;
  };
  const groups: AssetCostGroup[] = [];
  const scopeCents = new Map(input.scopes.map((id) => [id, 0n]));
  const scopePartsUnits = new Map(input.scopes.map((id) => [id, 0n]));
  const addScopeCents = (scope: string, cents: bigint) => {
    scopeCents.set(scope, (scopeCents.get(scope) ?? 0n) + cents);
  };
  const addScopeParts = (scope: string, units: bigint) => {
    scopePartsUnits.set(scope, (scopePartsUnits.get(scope) ?? 0n) + units);
  };
  for (const wo of input.workOrders) {
    const base = {
      scope: wo.scope,
      asset_id: wo.asset_id,
      work_order: { id: wo.id, code: wo.code },
    };
    const timed =
      input.access.cost && !wo.labour.excludes_labour
        ? wo.labour.lines
            .filter((l) => l.ended_at !== null && within(l.started_at))
            .sort((a, b) => newestFirst(a.started_at, b.started_at))
        : [];
    const [newestTimed] = timed;
    if (newestTimed) {
      const cents = timed.reduce(
        (sum, l) => sum + (l.cost ? hundredths(l.cost) : 0n),
        0n,
      );
      addScopeCents(wo.scope, cents);
      groups.push({
        ...base,
        key: `${wo.id}:labour`,
        kind: "labour",
        at: newestTimed.started_at,
        amount: money(cents),
        hours_ms: timed.reduce((sum, l) => sum + l.ms, 0),
        lines: timed,
      });
    }
    const spent = wo.other
      .filter((l) => within(l.recorded_at))
      .sort((a, b) => newestFirst(a.recorded_at, b.recorded_at));
    const [newestSpent] = spent;
    if (newestSpent) {
      const cents = spent.reduce((sum, l) => sum + hundredths(l.amount), 0n);
      addScopeCents(wo.scope, cents);
      groups.push({
        ...base,
        key: `${wo.id}:other`,
        kind: "other",
        at: newestSpent.recorded_at,
        amount: money(cents),
        hours_ms: null,
        lines: spent,
      });
    }
    const partLines: AssetPartsCostLine[] = [
      ...(wo.purchases ?? []).filter(
        (line) => line.kind === "parts" && within(line.recorded_at),
      ),
      ...(wo.stockParts ?? []).filter((line) => within(line.recorded_at)),
    ].sort((a, b) => newestFirst(a.recorded_at, b.recorded_at));
    const [newestPart] = partLines;
    if (newestPart) {
      const units = partLines.reduce(
        (sum, line) => sum + tenThousandths(line.amount),
        0n,
      );
      addScopeParts(wo.scope, units);
      groups.push({
        ...base,
        kind: "parts",
        key: wo.checkpoint
          ? `checkpoint:${wo.id}:${wo.scope}:parts`
          : `${wo.id}:parts`,
        at: newestPart.recorded_at,
        amount: money(roundTenThousandthsToCents(units)),
        hours_ms: null,
        lines: partLines,
      });
    }
    const services = (wo.purchases ?? [])
      .filter((line) => line.kind === "services" && within(line.recorded_at))
      .sort((a, b) => newestFirst(a.recorded_at, b.recorded_at));
    const [newestService] = services;
    if (newestService) {
      const cents = services.reduce(
        (sum, line) => sum + hundredths(line.amount),
        0n,
      );
      addScopeCents(wo.scope, cents);
      groups.push({
        ...base,
        kind: "services",
        key: `${wo.id}:services`,
        at: newestService.recorded_at,
        amount: money(cents),
        hours_ms: null,
        lines: services,
      });
    }
  }
  for (const entry of input.directParts ?? []) {
    const lines = entry.lines
      .filter((line) => within(line.recorded_at))
      .sort((a, b) => newestFirst(a.recorded_at, b.recorded_at));
    const [newest] = lines;
    if (!newest) continue;
    const units = lines.reduce(
      (sum, line) => sum + tenThousandths(line.amount),
      0n,
    );
    addScopeParts(entry.scope, units);
    groups.push({
      key: `direct:${entry.asset_id}:parts`,
      kind: "parts",
      at: newest.recorded_at,
      scope: entry.scope,
      asset_id: entry.asset_id,
      work_order: null,
      amount: money(roundTenThousandthsToCents(units)),
      hours_ms: null,
      lines,
    });
  }
  groups.sort((a, b) => order(placeOf(a), placeOf(b)));
  const matching = groups.filter(
    (g) =>
      (query.scope === null || g.scope === query.scope) &&
      (query.kind === null || g.kind === query.kind),
  );
  const start = query.cursor === null ? null : cursorPlace(query.cursor);
  const rest =
    start === null
      ? matching
      : matching.filter((g) => order(placeOf(g), start) > 0);
  const page = rest.slice(0, input.size ?? ROLLUP_PAGE);
  const last = page.at(-1);
  const more = rest.length - page.length;
  return {
    scopes: input.scopes.map((id) => ({
      asset_id: id,
      total: money(
        (scopeCents.get(id) ?? 0n) +
          roundTenThousandthsToCents(scopePartsUnits.get(id) ?? 0n),
      ),
    })),
    groups: page,
    lines: matching.reduce((sum, g) => sum + g.lines.length, 0),
    more,
    next_cursor: more > 0 && last ? `${Date.parse(last.at)}~${last.key}` : null,
  };
}
