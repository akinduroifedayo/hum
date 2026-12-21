import {
  COST_KINDS,
  type CostKindId,
  type CostLedgerEntry,
  type CostReadoutProjection,
  type CostSummary,
  type DirectPurchaseCostLine,
  directPurchaseCopy,
  money,
  type OtherCostChange,
  projectCostReadout,
  roundTenThousandthsToCents,
  type StockPartCostLine,
  siteDays,
  stockPartCostMeta,
  tenThousandths,
  type WorkOrderOtherCosts,
} from "@hum/session";

// A work order's or an asset's cost on the phone (#416; Labour and other cost
// rules 6 and 7). Money is read online for one record, site and person and
// kept in memory only: never in the device store, never across a change of
// who or where. `@hum/session` reads it and decides what this reader may
// see; this shapes it for the phone.

export type CostScope =
  | { record: "work_order"; id: string; siteId: string; personId: string }
  | {
      record: "asset";
      id: string;
      siteId: string;
      personId: string;
      from: string;
      to: string;
    };

export type WorkOrderCostScope = Extract<CostScope, { record: "work_order" }>;

export function scopeKey(scope: CostScope): string {
  const base = `${scope.record}:${scope.id}@${scope.siteId}/${scope.personId}`;
  return scope.record === "asset" ? `${base}:${scope.from}..${scope.to}` : base;
}

export type CostKindName = CostKindId;
export { COST_KINDS };

export interface CostTile {
  kind: CostKindName;
  /** Absent when rule 7 hides labour money from this reader. */
  amount?: string;
  /** Hours for labour, lines for the rest. */
  ms?: number;
  lines: number;
}

export interface CostReadoutModel {
  currency: string;
  total: string;
  excludes_labour: boolean;
  tiles: CostTile[];
  /** Share of the total per visible kind, 0 to 1, for the decorative bar. */
  shares: { kind: CostKindName; share: number }[];
}

export type CostProblem = "offline" | "denied" | "invalid";

/** One work order cost line, as this reader may see it. */
export type CostLine =
  | {
      kind: "labour";
      key: string;
      at: string;
      /** The person who worked. */
      title: string;
      category: string | null;
      ms: number;
      /** Null while not costed (a running timer). */
      amount: string | null;
      /** Admin-only: no rate applied, so `No rate` shows in place of the amount. */
      noRate: boolean;
    }
  | {
      kind: "other";
      key: string;
      at: string;
      title: string;
      category: string;
      amount: string;
      /** What a Supervisor's correction needs; null when it can't be sent. */
      fix: OtherFix | null;
      /** The newest correction, what the line was before it (rule 5). */
      corrected: OtherCostChange | null;
    }
  | {
      kind: "parts" | "services";
      key: string;
      at: string;
      title: string;
      category: string;
      amount: string;
      purchase: DirectPurchaseCostLine;
    }
  | {
      kind: "parts";
      key: string;
      at: string;
      title: string;
      category: string;
      amount: string;
      stock: StockPartCostLine;
    };

/** A line's current row, as `POST /api/other-costs/:id/correct` replaces it. */
export interface OtherFix {
  id: string;
  costId: string;
  categoryKey: string;
  receiptId: string | null;
}

export type CostState =
  | { status: "loading"; key: string }
  | {
      status: "ready";
      key: string;
      readout: CostReadoutModel;
      /** The work order ledger; null where there is none yet (assets). */
      lines: CostLine[] | null;
      /** Live categories when the server says this reader may correct. */
      correct?: { categories: OtherCategory[] } | null;
    }
  | { status: "failed"; key: string; problem: CostProblem };

export interface OtherCategory {
  key: string;
  name: string;
}

/**
 * What correcting needs: the live categories, while the server's
 * `may.correct` (role and open order) allows it.
 */
export function otherCorrection(
  other: WorkOrderOtherCosts,
): { categories: OtherCategory[] } | null {
  const categories = other.categories
    .filter((c) => c.retired_at === null)
    .map(({ key, name }) => ({ key, name }));
  return other.may.correct && categories.length ? { categories } : null;
}

/** A line's correction body: the whole line as it should read, and why. */
export function correctionBody(
  fix: OtherFix,
  draft: {
    description: string;
    amount: string;
    categoryKey: string;
    reason: string;
  },
) {
  return {
    replaces: fix.costId,
    description: draft.description.trim(),
    amount: draft.amount.trim(),
    category_key: draft.categoryKey,
    receipt_media_id: fix.receiptId,
    reason: draft.reason.trim(),
  };
}

export type CorrectionDraft = Parameters<typeof correctionBody>[1];

/**
 * An open correction: pinned to the row it was started from, for one scope.
 * A newer row (the stale guard) never takes the draft over on its own.
 */
export interface Correction {
  key: string;
  fix: OtherFix;
  draft: CorrectionDraft;
}

/** The draft's key: the scope (record, site, person) and the line. */
export const correctionKey = (scope: string, fix: OtherFix) =>
  `${scope}#${fix.id}`;

/** A draft prefilled from the line; a retired category must be chosen again. */
export function correctionOf(
  scope: string,
  line: Extract<CostLine, { kind: "other" }> & { fix: OtherFix },
  categories: readonly OtherCategory[],
): Correction {
  const { fix } = line;
  return {
    key: correctionKey(scope, fix),
    fix,
    draft: {
      description: line.title,
      amount: line.amount,
      categoryKey: categories.some((c) => c.key === fix.categoryKey)
        ? fix.categoryKey
        : "",
      reason: "",
    },
  };
}

/** Whether the draft can be sent: every field set, the amount in money form. */
export function draftReady(
  draft: CorrectionDraft,
  categories: readonly OtherCategory[],
): boolean {
  return (
    draft.description.trim() !== "" &&
    /^-?[0-9]{1,12}\.[0-9]{2}$/.test(draft.amount.trim()) &&
    categories.some((c) => c.key === draft.categoryKey) &&
    draft.reason.trim() !== ""
  );
}

/** A ledger line as the phone shows it. */
export function costLine(entry: CostLedgerEntry): CostLine {
  if ("labour" in entry)
    return {
      kind: "labour",
      key: entry.key,
      at: entry.at,
      title: entry.labour.person_name,
      category: entry.labour.category?.name ?? null,
      ms: entry.labour.ms,
      amount: entry.labour.cost ?? null,
      noRate: entry.labour.no_rate === true,
    };
  if ("other" in entry) {
    const line = entry.other;
    return {
      kind: "other",
      key: entry.key,
      at: entry.at,
      title: line.description,
      category: line.category.name,
      amount: line.amount,
      fix: {
        id: line.id,
        costId: line.cost_id,
        categoryKey: line.category.key,
        receiptId: line.receipt_media_id,
      },
      corrected: line.corrections.at(-1) ?? null,
    };
  }
  if ("purchase" in entry)
    return {
      kind: entry.kind,
      key: entry.key,
      at: entry.at,
      title: entry.purchase.name,
      category: directPurchaseCopy.label(
        entry.kind === "parts" ? "item" : "service",
      ),
      amount: entry.purchase.amount,
      purchase: entry.purchase,
    };
  return {
    kind: "parts",
    key: entry.key,
    at: entry.at,
    title: entry.stock.name,
    category: stockPartCostMeta(entry.stock),
    amount: money(
      roundTenThousandthsToCents(tenThousandths(entry.stock.amount)),
    ),
    stock: entry.stock,
  };
}

/** `Mon 7 Dec` at the site. */
function dayLabel(instant: string, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat("en-GB", {
      timeZone,
      weekday: "short",
      day: "numeric",
      month: "short",
    })
      .format(new Date(instant))
      .replace(",", "");
  } catch {
    return instant.slice(0, 10);
  }
}

/** The lines under site day headers, oldest day first. */
export function costDays(
  lines: readonly CostLine[],
  timeZone: string,
): { day: string; label: string; lines: CostLine[] }[] {
  return siteDays(lines, timeZone).map(({ day, items }) => ({
    day,
    label: dayLabel(items[0].at, timeZone),
    lines: items,
  }));
}

/** The readout as the phone's strip shows it. */
export function readoutModel(readout: CostReadoutProjection): CostReadoutModel {
  return {
    currency: readout.currency,
    total: readout.total,
    excludes_labour: readout.excludesLabour,
    tiles: readout.kinds.map(({ kind, amount, lines, ms }) => ({
      kind,
      lines,
      ...(ms === null ? {} : { ms }),
      ...(amount === null ? {} : { amount }),
    })),
    shares: readout.shares,
  };
}

/**
 * The readout one reader may see. Labour money is shown only when every
 * source allows it (`labourAllowed`); see `projectCostReadout` (rule 7).
 */
export function costReadout(
  cost: CostSummary,
  labourAllowed = true,
): CostReadoutModel {
  return readoutModel(projectCostReadout(cost, labourAllowed));
}

/** Whether a tile filters: a visible kind, and only where a ledger exists. */
export function tileFilters(tile: CostTile, hasLedger: boolean): boolean {
  return (
    hasLedger &&
    (tile.kind === "labour" || tile.kind === "other") &&
    tile.amount !== undefined
  );
}

/** The kind filter: one at a time, tap again to clear (DESIGN.md #411). */
export function toggleKind(
  selected: CostKindName | null,
  kind: CostKindName,
  readout: CostReadoutModel,
): CostKindName | null {
  if (selected === kind) return null;
  const tile = readout.tiles.find((t) => t.kind === kind);
  // Hidden labour is a non-interactive tile, never a filter.
  return tile && (kind !== "labour" || tile.amount !== undefined)
    ? kind
    : selected;
}
