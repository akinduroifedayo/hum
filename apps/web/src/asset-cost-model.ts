import { dayIn, hundredths, money } from "@hum/session";
import type { AssetCostOrder, CostPeriod } from "./cost-api.ts";
import { costCopy as words } from "./cost-copy.ts";
import {
  COST_KINDS,
  type CostKindId,
  formatMoney,
  type LedgerLine,
  ledgerLines,
} from "./cost-model.ts";
import { formatDuration } from "./work-order-hold-model.ts";

// An asset's cost roll-up (#416, DESIGN.md "Labour and other cost", Asset
// roll-up; rule 6): the readout for a period, a selector per asset in scope,
// and the ledger newest first with each work order's lines grouped by kind.

export const COST_PERIODS = ["30d", "year"] as const;
export type CostPeriodId = (typeof COST_PERIODS)[number];
/** The roll-up opens on this year (board 411-05). */
export const DEFAULT_COST_PERIOD: CostPeriodId = "year";
/** Groups per page; `Show more` adds another page. Hum doesn't page them. */
export const ROLLUP_PAGE = 10;

/**
 * The period's days at the site, to today: the last 30 days, or 1 January
 * on. Hum reads a year at most, so there is no all-time period.
 */
export function costPeriod(
  id: CostPeriodId,
  timeZone: string,
  now: Date,
): CostPeriod {
  const to = dayIn(timeZone, now);
  if (id === "year") return { from: `${to.slice(0, 4)}-01-01`, to };
  const from = new Date(`${to}T00:00:00Z`);
  from.setUTCDate(from.getUTCDate() - 29);
  return { from: from.toISOString().slice(0, 10), to };
}

/**
 * The selector an asset's cost counts under: the asset itself, or the child
 * whose branch holds it. `ancestors` runs root first, without the asset; an
 * asset outside the branch (a move Hum hasn't sent yet) counts as the asset.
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

export interface RollupGroup {
  /** `<work order id>:<kind>`. */
  key: string;
  kind: Extract<CostKindId, "labour" | "other">;
  /** The newest line's instant. */
  at: string;
  /** The selector it counts under (see `branchOf`). */
  scope: string;
  /** The work order's own asset, which may sit deeper than `scope`. */
  assetId: string;
  workOrder: { id: string; code: string | null };
  cents: bigint;
  /** Formatted. */
  amount: string;
  /** The source lines, newest first. */
  lines: LedgerLine[];
  /** Labour hours added up, formatted; null for other cost. */
  hours: string | null;
}

/**
 * Each work order's lines in the period, grouped by kind, newest group
 * first. A line counts as the server counts it: finished labour by the day
 * it started, other cost by the day it was spent, at the site. Labour lines
 * are left out entirely while labour is hidden (rule 7).
 */
export function rollupGroups(input: {
  orders: readonly AssetCostOrder[];
  period: CostPeriod;
  timeZone: string;
  labourShown: boolean;
  scopeOf: (assetId: string) => string;
  selfId: string;
}): RollupGroup[] {
  const { period, timeZone } = input;
  const within = (at: string) => {
    const day = dayIn(timeZone, new Date(at));
    return day >= period.from && day <= period.to;
  };
  const groups: RollupGroup[] = [];
  for (const { order, labour, other } of input.orders) {
    const assetId = order.asset_id ?? input.selfId;
    const shown = input.labourShown && !labour.excludes_labour;
    const timed = shown
      ? labour.lines.filter((l) => l.ended_at !== null && within(l.started_at))
      : [];
    const spent = other.filter((l) => within(l.recorded_at));
    const lines = ledgerLines({
      labour: { ...labour, lines: timed },
      other: spent,
    }).reverse();
    const parts = [
      {
        kind: "labour" as const,
        cents: timed.reduce(
          (sum, l) => sum + (l.cost ? hundredths(l.cost) : 0n),
          0n,
        ),
        hours: formatDuration(timed.reduce((sum, l) => sum + l.ms, 0)),
      },
      {
        kind: "other" as const,
        cents: spent.reduce((sum, l) => sum + hundredths(l.amount), 0n),
        hours: null,
      },
    ];
    for (const part of parts) {
      const mine = lines.filter((l) => l.kind === part.kind);
      const newest = mine[0];
      if (!newest) continue;
      groups.push({
        key: `${order.id}:${part.kind}`,
        kind: part.kind,
        at: newest.at,
        scope: input.scopeOf(assetId),
        assetId,
        workOrder: { id: order.id, code: order.code },
        cents: part.cents,
        amount: formatMoney(money(part.cents)),
        lines: mine,
        hours: part.hours,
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

/** Each selector's total over every kind, formatted; the filters never move it. */
export function scopeTotals(
  groups: readonly RollupGroup[],
  scopes: readonly string[],
): Map<string, string> {
  const cents = new Map(scopes.map((id) => [id, 0n]));
  for (const group of groups)
    cents.set(group.scope, (cents.get(group.scope) ?? 0n) + group.cents);
  return new Map(
    scopes.map((id) => [id, formatMoney(money(cents.get(id) ?? 0n))]),
  );
}

export interface RollupFilter {
  /** A selector's asset, or null for all assets. */
  scope: string | null;
  kind: CostKindId | null;
}

export interface RollupMonth {
  /** YYYY-MM at the site. */
  month: string;
  /** `December`, with the year when it isn't the period's last. */
  label: string;
  groups: RollupGroup[];
}

export interface RollupView {
  months: RollupMonth[];
  /** Groups left after this page: `Show more` while above 0. */
  more: number;
  /** Source lines under the filters, on every page. */
  lines: number;
  /** `Labour · 7 lines` while a kind is selected. */
  chip: string | null;
  /** What shows in place of an empty ledger. */
  empty: string | null;
}

/** `December` at the site, or `December 2025` outside the period's last year. */
export function rollupMonthLabel(
  instant: string,
  timeZone: string,
  year: string,
): string {
  const at = new Date(instant);
  const same = dayIn(timeZone, at).startsWith(`${year}-`);
  return new Intl.DateTimeFormat("en-GB", {
    timeZone,
    month: "long",
    ...(same ? {} : { year: "numeric" }),
  }).format(at);
}

/**
 * The ledger under the readout: the asset and kind filters together, the
 * first `shown` groups under month headers. The readout never changes.
 */
export function rollupView(input: {
  groups: readonly RollupGroup[];
  filter: RollupFilter;
  shown: number;
  timeZone: string;
  period: CostPeriod;
  /** The selected asset's name, for its empty line. */
  scopeName: string | null;
}): RollupView {
  const { filter, timeZone } = input;
  const matching = input.groups.filter(
    (g) =>
      (filter.scope === null || g.scope === filter.scope) &&
      (filter.kind === null || g.kind === filter.kind),
  );
  const page = matching.slice(0, Math.max(0, input.shown));
  const months: RollupMonth[] = [];
  const year = input.period.to.slice(0, 4);
  for (const group of page) {
    const month = dayIn(timeZone, new Date(group.at)).slice(0, 7);
    const last = months.at(-1);
    if (last?.month === month) last.groups.push(group);
    else
      months.push({
        month,
        label: rollupMonthLabel(group.at, timeZone, year),
        groups: [group],
      });
  }
  const lines = matching.reduce((sum, g) => sum + g.lines.length, 0);
  return {
    months,
    more: matching.length - page.length,
    lines,
    chip:
      filter.kind === null
        ? null
        : words.kindLines(words.kinds[filter.kind], lines),
    empty:
      matching.length > 0
        ? null
        : filter.kind !== null
          ? words.noKindLines[filter.kind]
          : filter.scope !== null && input.groups.length > 0
            ? words.noAssetLines(input.scopeName ?? "")
            : words.noCost,
  };
}

/** `Labour on WO-1039 · 7 lines` for a group of more than one line. */
export function groupTitle(group: RollupGroup, code: string): string {
  return words.groupTitle(words.kinds[group.kind], code, group.lines.length);
}

/** A group's second line: its hours, or the first description and how many more. */
export function groupDetail(group: RollupGroup): string {
  if (group.hours !== null) return group.hours;
  const [first] = group.lines;
  const description = first?.kind === "other" ? first.description : "";
  return group.lines.length > 1
    ? words.andMore(description, group.lines.length - 1)
    : description;
}
