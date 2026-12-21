import {
  type AssetCostGroup,
  type AssetRollupProjection,
  type CostPeriod,
  dayIn,
  groupLedger,
} from "@hum/session";
import { costCopy as words } from "./cost-copy.ts";
import { formatMoney, type LedgerLine, ledgerLine } from "./cost-model.ts";
import { formatDuration } from "./work-order-hold-model.ts";

// An asset's cost roll-up (#416, DESIGN.md "Labour and other cost", Asset
// roll-up; rule 6): the readout for a period, a selector per asset in scope,
// and the ledger newest first with each work order's lines grouped by kind.
// Hum groups, filters and pages the lines (#568) and `@hum/session` decides
// what the reader may see; this shapes them to show.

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
  return {
    key: group.key,
    kind: group.kind,
    at: group.at,
    assetId: group.asset_id,
    workOrder: group.work_order,
    amount: formatMoney(group.amount),
    lines: groupLedger(group).map(ledgerLine).reverse(),
    hours: group.hours_ms === null ? null : formatDuration(group.hours_ms),
  };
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
 * The ledger under the readout: the groups the reader may see under month
 * headers, with why it is empty. The readout never changes.
 */
export function rollupView(
  rollup: Pick<
    AssetRollupProjection,
    "kind" | "months" | "more" | "lines" | "empty"
  >,
  input: {
    timeZone: string;
    period: CostPeriod;
    /** The selected asset's name, for its empty line. */
    scopeName: string | null;
  },
): RollupView {
  const { kind } = rollup;
  const { timeZone } = input;
  const year = input.period.to.slice(0, 4);
  return {
    months: rollup.months.map(({ month, groups }) => ({
      month,
      label: rollupMonthLabel(groups[0].at, timeZone, year),
      groups: groups.map(rollupGroupOf),
    })),
    more: rollup.more,
    lines: rollup.lines,
    chip:
      kind === null ? null : words.kindLines(words.kinds[kind], rollup.lines),
    empty:
      rollup.empty === null
        ? null
        : rollup.empty === "kind" && kind !== null
          ? words.noKindLines[kind]
          : rollup.empty === "asset"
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
