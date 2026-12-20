import {
  type CategoryChange,
  COST_KINDS,
  type CostKind,
  type CostKindId,
  type DirectPurchaseCostLine,
  dayIn,
  hundredths,
  type OtherCostLine,
  type StockPartCostLine,
  stockPartCostMeta,
  type WorkOrderLabour,
} from "@hum/session";
import { costCopy as words } from "./cost-copy.ts";
import { formatDuration } from "./work-order-hold-model.ts";

// The Cost section's readout and ledger (#416, DESIGN.md "Labour and other
// cost"). Nothing here is work-order-only: the asset roll-up reuses it.

/** What a readout reads: a work order's cost and an asset's period cost alike. */
export interface CostSummary {
  currency: string;
  /** Hours for every reader; the amount only with labour access (rule 7). */
  labour: { ms: number; lines: number; amount?: string };
  parts: CostKind;
  services: CostKind;
  other: CostKind;
  total: string;
  excludes_labour: boolean;
}

/** Rule 7: labour money is hidden unless the server sent it and said so. */
export function labourHidden(
  summary: Pick<CostSummary, "labour" | "excludes_labour">,
): boolean {
  return summary.excludes_labour || summary.labour.amount === undefined;
}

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

/** A negative amount takes no share of the bar. */
const cents = (amount: string): bigint =>
  amount.startsWith("-") ? 0n : hundredths(amount);

/**
 * The readout: total first, a share bar of the visible kinds in order, and
 * one tile per kind. Without labour access the labour segment is left out,
 * the Labour tile keeps its hours and shows `Not shown`, and shares come
 * from the eligible kinds only.
 */
export function costReadout(summary: CostSummary): CostReadout {
  const hidden = labourHidden(summary);
  const amountOf = (kind: CostKindId): string | null =>
    kind === "labour"
      ? hidden
        ? null
        : (summary.labour.amount ?? null)
      : summary[kind].amount;
  const tiles = COST_KINDS.map((kind): CostTile => {
    const amount = amountOf(kind);
    return {
      kind,
      name: words.kinds[kind],
      amount: amount === null ? null : formatMoney(amount),
      detail:
        kind === "labour"
          ? formatDuration(summary.labour.ms)
          : words.lines(summary[kind].lines),
      filters: amount !== null,
    };
  });
  const visible = COST_KINDS.flatMap((kind) => {
    const amount = amountOf(kind);
    return amount === null ? [] : [{ kind, cents: cents(amount) }];
  });
  const sum = visible.reduce((total, v) => total + v.cents, 0n);
  const bar =
    sum <= 0n
      ? []
      : visible
          .filter((v) => v.cents > 0n)
          .map((v) => ({
            kind: v.kind,
            share: Number((v.cents * 1_000_000n) / sum) / 1_000_000,
          }));
  return {
    currency: summary.currency,
    total: formatMoney(summary.total),
    excludesLabour: hidden,
    tiles,
    bar,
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

/**
 * Every cost line the reader may see, oldest first. Labour lines are left out
 * entirely when the reader may not see labour cost (rule 7); their hours stay
 * on the Labour tile.
 */
export function ledgerLines(input: {
  labour: WorkOrderLabour | null;
  other: readonly OtherCostLine[];
  purchases?: readonly DirectPurchaseCostLine[] | undefined;
  stockParts?: readonly StockPartCostLine[] | undefined;
}): LedgerLine[] {
  const labour =
    input.labour && !input.labour.excludes_labour
      ? input.labour.lines.map((line): LedgerLine => {
          const running = line.ended_at === null;
          return {
            kind: "labour",
            key: line.time_id ?? `${line.person_id}@${line.started_at}`,
            at: line.started_at,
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
        })
      : [];
  const other = input.other.map(
    (line): LedgerLine => ({
      kind: "other",
      key: line.id,
      at: line.recorded_at,
      description: line.description,
      category: line.category.name,
      receipt: line.receipt_media_id !== null,
      amount: formatMoney(line.amount),
    }),
  );
  const purchases = (input.purchases ?? []).map(
    (line): LedgerLine => ({
      kind: line.kind,
      key: line.id,
      at: line.recorded_at,
      description: line.name,
      purchase: line,
      amount: formatMoney(line.amount),
    }),
  );
  const stock = (input.stockParts ?? []).map(
    (line): LedgerLine => ({
      kind: "parts",
      key: line.id,
      at: line.recorded_at,
      description: line.name,
      meta: stockPartCostMeta(line),
      stock: line,
      amount: formatMoney(line.amount),
    }),
  );
  return [...labour, ...other, ...purchases, ...stock].sort(
    (a, b) =>
      Date.parse(a.at) - Date.parse(b.at) ||
      COST_KINDS.indexOf(a.kind) - COST_KINDS.indexOf(b.kind) ||
      a.key.localeCompare(b.key),
  );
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

/** The lines under day headers, in the site's time zone, oldest day first. */
export function ledgerDays(
  lines: readonly LedgerLine[],
  timeZone: string,
): LedgerDay[] {
  const days: LedgerDay[] = [];
  for (const line of lines) {
    const day = dayIn(timeZone, new Date(line.at));
    const last = days.at(-1);
    if (last?.day === day) last.lines.push(line);
    else
      days.push({
        day,
        label: ledgerDayLabel(line.at, timeZone),
        lines: [line],
      });
  }
  return days;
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

/**
 * The filter that applies now: a kind whose tile no longer filters (labour
 * after access was taken away) clears, so no hidden line can show.
 */
export function activeKind(
  selected: CostKindId | null,
  readout: Pick<CostReadout, "tiles">,
): CostKindId | null {
  if (selected === null) return null;
  return readout.tiles.find((tile) => tile.kind === selected)?.filters
    ? selected
    : null;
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
  lines: readonly LedgerLine[],
  kind: CostKindId | null,
  timeZone: string,
): LedgerView {
  const shown = kind === null ? lines : lines.filter((l) => l.kind === kind);
  return {
    days: ledgerDays(shown, timeZone),
    chip:
      kind === null ? null : words.kindLines(words.kinds[kind], shown.length),
    empty:
      shown.length > 0
        ? null
        : kind === null
          ? words.noCost
          : words.noKindLines[kind],
  };
}
