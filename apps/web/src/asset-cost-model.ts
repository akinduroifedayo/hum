import {
  type AssetCostGroup,
  type CostKindId,
  type DirectPurchaseCostLine,
  dayIn,
  type StockPartCostLine,
} from "@hum/session";
import type { CostPeriod } from "./cost-api.ts";
import { costCopy as words } from "./cost-copy.ts";
import {
  type CostSummary,
  formatMoney,
  type LedgerLine,
  labourHidden,
  ledgerLines,
} from "./cost-model.ts";
import { formatDuration } from "./work-order-hold-model.ts";

// An asset's cost roll-up (#416, DESIGN.md "Labour and other cost", Asset
// roll-up; rule 6): the readout for a period, a selector per asset in scope,
// and the ledger newest first with each work order's lines grouped by kind.
// Hum groups, filters and pages the lines (#568); this shapes them to show.

export const COST_PERIODS = ["30d", "year"] as const;
export type CostPeriodId = (typeof COST_PERIODS)[number];
/** The roll-up opens on this year (board 411-05). */
export const DEFAULT_COST_PERIOD: CostPeriodId = "year";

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

export interface RollupGroup {
  /** `<work order id>:<kind>`. */
  key: string;
  kind: AssetCostGroup["kind"];
  /** The newest line's instant. */
  at: string;
  /** The work order's own asset, which may sit deeper than its selector. */
  assetId: string;
  workOrder: { id: string; code: string } | null;
  /** Formatted. */
  amount: string;
  /** The source lines, newest first. */
  lines: LedgerLine[];
  /** Labour hours added up, formatted; null for other cost. */
  hours: string | null;
}

/** A group Hum sent, as a ledger row shows it. */
export function rollupGroupOf(group: AssetCostGroup): RollupGroup {
  const lines = ledgerLines(
    group.kind === "labour"
      ? {
          labour: {
            currency: "",
            lines: group.lines,
            total_ms: group.hours_ms,
            excludes_labour: false,
          },
          other: [],
        }
      : group.kind === "other"
        ? { labour: null, other: group.lines }
        : group.kind === "parts"
          ? {
              labour: null,
              other: [],
              purchases: group.lines.filter(
                (line): line is DirectPurchaseCostLine => "order_id" in line,
              ),
              stockParts: group.lines.filter(
                (line): line is StockPartCostLine => "returned" in line,
              ),
            }
          : { labour: null, other: [], purchases: group.lines },
  ).reverse();
  return {
    key: group.key,
    kind: group.kind,
    at: group.at,
    assetId: group.asset_id,
    workOrder: group.work_order,
    amount: formatMoney(group.amount),
    lines,
    hours: group.hours_ms === null ? null : formatDuration(group.hours_ms),
  };
}

/**
 * Whether the period's readout counts a line the reader may see: the ledger
 * then says the selected asset has none, rather than the period.
 */
export function anyCostLines(cost: CostSummary): boolean {
  return (
    cost.parts.lines > 0 ||
    cost.services.lines > 0 ||
    cost.other.lines > 0 ||
    (!labourHidden(cost) && cost.labour.lines > 0)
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
 * The ledger under the readout: the pages Hum sent for the asset and kind
 * filters, under month headers. The readout never changes.
 */
export function rollupView(input: {
  /** Every page read so far, newest first. */
  groups: readonly RollupGroup[];
  /** Groups after the last page read. */
  more: number;
  /** Source lines under the filters, on every page. */
  lines: number;
  /** Whether the period has any line the reader may see, under any filter. */
  anyLines: boolean;
  filter: RollupFilter;
  timeZone: string;
  period: CostPeriod;
  /** The selected asset's name, for its empty line. */
  scopeName: string | null;
}): RollupView {
  const { filter, timeZone, lines } = input;
  const months: RollupMonth[] = [];
  const year = input.period.to.slice(0, 4);
  for (const group of input.groups) {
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
  return {
    months,
    more: input.more,
    lines,
    chip:
      filter.kind === null
        ? null
        : words.kindLines(words.kinds[filter.kind], lines),
    empty:
      input.groups.length > 0
        ? null
        : filter.kind !== null
          ? words.noKindLines[filter.kind]
          : filter.scope !== null && input.anyLines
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
  const description = first && first.kind !== "labour" ? first.description : "";
  return group.lines.length > 1
    ? words.andMore(description, group.lines.length - 1)
    : description;
}
