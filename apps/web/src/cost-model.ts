import {
  type CategoryChange,
  type CostKindId,
  type CostLedgerEntry,
  type CostReadoutProjection,
  type DirectPurchaseCostLine,
  type StockPartCostLine,
  stockPartCostMeta,
  type WorkOrderCostProjection,
} from "@hum/session";
import { costCopy as words } from "./cost-copy.ts";
import { formatDuration } from "./work-order-hold-model.ts";

// The Cost section's readout and ledger (#416, DESIGN.md "Labour and other
// cost"), in words and formatted money. What a reader may see comes from
// `@hum/session`'s cost projections; the asset roll-up reuses this.

/**
 * `1284.5` → `1,284.50`, from the decimal text without floating point. A
 * third place rounds half up, away from zero: `12.345` → `12.35`.
 */
export function formatMoney(amount: string): string {
  const negative = amount.startsWith("-");
  const [whole = "0", part = ""] = (negative ? amount.slice(1) : amount).split(
    ".",
  );
  const cents =
    BigInt(whole || "0") * 100n +
    BigInt(part.padEnd(2, "0").slice(0, 2)) +
    ((part[2] ?? "0") >= "5" ? 1n : 0n);
  const grouped = (cents / 100n).toString().replace(/\B(?=(\d{3})+$)/g, ",");
  const sign = negative && cents > 0n ? "-" : "";
  return `${sign}${grouped}.${(cents % 100n).toString().padStart(2, "0")}`;
}

export interface CostTile {
  kind: CostKindId;
  name: string;
  /** Formatted, or null where rule 7 hides it (`Not shown`). */
  amount: string | null;
  /** Hours for labour, a line count for the others. */
  detail: string;
  /** Whether the tile filters the ledger; a hidden Labour tile doesn't. */
  filters: boolean;
}

export interface BarSegment {
  kind: CostKindId;
  /** Between 0 and 1; the visible segments add up to 1. */
  share: number;
}

export interface CostReadout {
  currency: string;
  total: string;
  excludesLabour: boolean;
  tiles: CostTile[];
  bar: BarSegment[];
}

/**
 * The readout: total first, a share bar of the visible kinds in order, and
 * one tile per kind. Hidden labour keeps its hours and shows `Not shown`.
 */
export function costReadout(readout: CostReadoutProjection): CostReadout {
  return {
    currency: readout.currency,
    total: formatMoney(readout.total),
    excludesLabour: readout.excludesLabour,
    tiles: readout.kinds.map(
      (kind): CostTile => ({
        kind: kind.kind,
        name: words.kinds[kind.kind],
        amount: kind.amount === null ? null : formatMoney(kind.amount),
        detail:
          kind.ms === null ? words.lines(kind.lines) : formatDuration(kind.ms),
        filters: kind.amount !== null,
      }),
    ),
    bar: readout.shares,
  };
}

export type LedgerLine =
  | {
      kind: "labour";
      key: string;
      at: string;
      person: string;
      /** `Overtime ×1.5`, `Normal`, or null before categories existed. */
      category: string | null;
      categoryKey: string | null;
      hours: string;
      running: boolean;
      /** Formatted; null while not costed (a running timer). */
      amount: string | null;
      /** Admin-only: no rate applied, so `No rate` shows in place of the amount. */
      noRate: boolean;
      /** Category corrections, oldest first (rule 8). */
      corrections: CategoryChange[];
    }
  | {
      kind: "other";
      key: string;
      at: string;
      description: string;
      category: string;
      receipt: boolean;
      amount: string;
    }
  | {
      kind: "parts" | "services";
      key: string;
      at: string;
      description: string;
      purchase: DirectPurchaseCostLine;
      amount: string;
    }
  | {
      kind: "parts";
      key: string;
      at: string;
      description: string;
      meta: string;
      stock: StockPartCostLine;
      amount: string;
    };

export interface LedgerDay {
  /** YYYY-MM-DD in the site's time zone. */
  day: string;
  /** `Mon 7 Dec`. */
  label: string;
  lines: LedgerLine[];
}

/**
 * A time category as Time writes it (DESIGN.md "Time"): the name, with its
 * multiplier when different from ×1, `Overtime × 1.5`.
 */
export function timeCategoryText(category: {
  name: string;
  multiplier: string;
}): string {
  const multiplier = Number(category.multiplier);
  return multiplier === 1
    ? category.name
    : words.timeCategory(category.name, String(multiplier));
}

/**
 * What a correction replaced, as History strikes it through (rule 8): the
 * category with its multiplier, and its cost only where rule 7 sent it.
 */
export function correctedFrom(change: CategoryChange): {
  category: string | null;
  amount: string | null;
} {
  const { from_category: name, from_multiplier, from_cost } = change;
  return {
    category:
      name === null
        ? null
        : from_multiplier === undefined
          ? name
          : timeCategoryText({ name, multiplier: from_multiplier }),
    amount: from_cost ? formatMoney(from_cost) : null,
  };
}

/** A cost line as the ledger shows it. */
export function ledgerLine(entry: CostLedgerEntry): LedgerLine {
  if ("labour" in entry) {
    const line = entry.labour;
    const running = line.ended_at === null;
    return {
      kind: "labour",
      key: entry.key,
      at: entry.at,
      person: line.person_name,
      category: line.category ? timeCategoryText(line.category) : null,
      categoryKey: line.category?.key ?? null,
      hours: running ? words.timerRunning : formatDuration(line.ms),
      running,
      amount:
        line.cost === undefined || line.cost === null
          ? null
          : formatMoney(line.cost),
      noRate: line.no_rate === true,
      corrections: line.corrections,
    };
  }
  if ("other" in entry)
    return {
      kind: "other",
      key: entry.key,
      at: entry.at,
      description: entry.other.description,
      category: entry.other.category.name,
      receipt: entry.other.receipt_media_id !== null,
      amount: formatMoney(entry.other.amount),
    };
  if ("purchase" in entry)
    return {
      kind: entry.kind,
      key: entry.key,
      at: entry.at,
      description: entry.purchase.name,
      purchase: entry.purchase,
      amount: formatMoney(entry.purchase.amount),
    };
  return {
    kind: "parts",
    key: entry.key,
    at: entry.at,
    description: entry.stock.name,
    meta: stockPartCostMeta(entry.stock),
    stock: entry.stock,
    amount: formatMoney(entry.stock.amount),
  };
}

/** `Mon 7 Dec` at the site. */
export function ledgerDayLabel(instant: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone,
    weekday: "short",
    day: "numeric",
    month: "short",
  })
    .format(new Date(instant))
    .replace(",", "");
}

/**
 * The key a cost read follows: a new key reads again, while null (still
 * loading) or the same key keeps the last one, so a reload that changes
 * nothing never reads twice.
 */
export function heldRefreshKey(
  held: string | null,
  next: string | null,
): string | null {
  return next ?? held;
}

/**
 * Whether Cost may sit busy (#767). With a key it reads the cost itself.
 * With none, the work order's own read is what it waits on: busy while
 * that read loads or Cost has asked for it again, but a failed read Cost
 * hasn't asked about needs Try again. `attempt` is the failed detail state
 * itself, a new object per failure: `tried` repeats within a clock tick.
 */
export function costWaitsOnDetail({
  key,
  attempt,
  online,
  asked,
}: {
  key: string | null;
  attempt: object | null;
  online: boolean;
  asked: object | null;
}): boolean {
  if (key !== null || attempt === null) return true;
  return online && attempt === asked;
}

/** One kind at a time: the same tile again clears it. */
export function toggledKind(
  current: CostKindId | null,
  kind: CostKindId,
): CostKindId | null {
  return current === kind ? null : kind;
}

export interface LedgerView {
  days: LedgerDay[];
  /** `Labour · 7 lines` while a kind is selected. */
  chip: string | null;
  /** What shows in place of an empty ledger. */
  empty: string | null;
}

/** The ledger under the readout, filtered by kind; the readout never changes. */
export function ledgerView(
  cost: Pick<WorkOrderCostProjection, "days" | "kind" | "shown">,
  timeZone: string,
): LedgerView {
  const { kind, shown } = cost;
  return {
    days: cost.days.map(({ day, items }) => ({
      day,
      label: ledgerDayLabel(items[0].at, timeZone),
      lines: items.map(ledgerLine),
    })),
    chip: kind === null ? null : words.kindLines(words.kinds[kind], shown),
    empty:
      shown > 0 ? null : kind === null ? words.noCost : words.noKindLines[kind],
  };
}
