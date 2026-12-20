import {
  type CostKind,
  type DirectPurchaseCostLine,
  dayIn,
  directPurchaseCopy,
  directPurchaseCostLineOf,
  hundredths,
  money,
  type PeriodCost,
  roundTenThousandthsToCents,
  type StockPartCostLine,
  stockPartCostLineOf,
  stockPartCostMeta,
  tenThousandths,
  type WorkOrderCost,
} from "@hum/session";

// A work order's or an asset's cost on the phone (#416; Labour and other cost
// rules 6 and 7). Money is read online for one record, site and person and
// kept in memory only: never in the device store, never across a change of
// who or where.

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

export function scopeKey(scope: CostScope): string {
  const base = `${scope.record}:${scope.id}@${scope.siteId}/${scope.personId}`;
  return scope.record === "asset" ? `${base}:${scope.from}..${scope.to}` : base;
}

export type CostKindName = "labour" | "parts" | "services" | "other";
export const COST_KINDS: readonly CostKindName[] = [
  "labour",
  "parts",
  "services",
  "other",
];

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
      corrected: OtherWireChange | null;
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

/** Takes an answer only for the scope still on screen. */
export function settle(state: CostState, next: CostState): CostState {
  return next.key === state.key ? next : state;
}

const AMOUNT = /^-?[0-9]{1,12}\.[0-9]{2}$/;
const CURRENCY = /^[A-Z]{3}$/;
const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const isCount = (v: unknown): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= 0;

function kindOf(value: unknown): CostKind | null {
  if (!isObject(value)) return null;
  const { amount, lines } = value;
  return typeof amount === "string" && AMOUNT.test(amount) && isCount(lines)
    ? { amount, lines }
    : null;
}

function labourOf(value: unknown, excludes: boolean) {
  if (!isObject(value) || !isCount(value.ms) || !isCount(value.lines))
    return null;
  const { amount } = value;
  if (amount === undefined)
    return excludes ? { ms: value.ms, lines: value.lines } : null;
  if (excludes || typeof amount !== "string" || !AMOUNT.test(amount))
    return null;
  return { ms: value.ms, lines: value.lines, amount };
}

/** A work order's cost from `/api/work-orders/:id/cost`, or null. */
export function parseWorkOrderCost(value: unknown): WorkOrderCost | null {
  if (!isObject(value) || typeof value.excludes_labour !== "boolean")
    return null;
  const labour = labourOf(value.labour, value.excludes_labour);
  const parts = kindOf(value.parts);
  const services = kindOf(value.services);
  const other = kindOf(value.other);
  const { currency, total } = value;
  const raw = value.purchase_lines;
  const purchases = Array.isArray(raw)
    ? raw.map(directPurchaseCostLineOf)
    : undefined;
  const purchaseLines = purchases?.filter((line) => line !== null);
  if (
    raw !== undefined &&
    (!purchases || purchaseLines?.length !== purchases.length)
  )
    return null;
  const rawParts = value.part_lines;
  const stockParts = Array.isArray(rawParts)
    ? rawParts.map(stockPartCostLineOf)
    : undefined;
  const partLines = stockParts?.filter((line) => line !== null);
  if (
    rawParts !== undefined &&
    (!stockParts || partLines?.length !== stockParts.length)
  )
    return null;
  if (
    !labour ||
    !parts ||
    !services ||
    !other ||
    typeof currency !== "string" ||
    !CURRENCY.test(currency) ||
    typeof total !== "string" ||
    !AMOUNT.test(total)
  )
    return null;
  return {
    currency,
    ...(purchaseLines && { purchase_lines: purchaseLines }),
    ...(partLines && { part_lines: partLines }),
    labour,
    parts,
    services,
    other,
    total,
    excludes_labour: value.excludes_labour,
  };
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** An asset's cost over a period from `/api/assets/:id/cost`, or null. */
export function parsePeriodCost(value: unknown): PeriodCost | null {
  const base = parseWorkOrderCost(value);
  if (!base || !isObject(value)) return null;
  const direct = kindOf(value.direct);
  const { from, to, work_orders } = value;
  if (
    !direct ||
    typeof from !== "string" ||
    !DAY.test(from) ||
    typeof to !== "string" ||
    !DAY.test(to) ||
    !isCount(work_orders)
  )
    return null;
  return { ...base, direct, from, to, work_orders };
}

const isText = (v: unknown): v is string => typeof v === "string";
const isInstant = (v: unknown): v is string =>
  isText(v) && !Number.isNaN(Date.parse(v));

function listOf<T>(value: unknown, item: (v: unknown) => T | null) {
  if (!Array.isArray(value)) return null;
  const out: T[] = [];
  for (const v of value) {
    const parsed = item(v);
    if (!parsed) return null;
    out.push(parsed);
  }
  return out;
}

export interface LabourWireLine {
  person_name: string;
  started_at: string;
  category: string | null;
  ms: number;
  /** Null while the timer runs; absent from an older server. */
  ended_at?: string | null;
  /** Absent without labour access; null while not costed. */
  cost?: string | null;
  no_rate: boolean;
}

function labourLineOf(value: unknown): LabourWireLine | null {
  if (
    !isObject(value) ||
    !isText(value.person_name) ||
    !isInstant(value.started_at) ||
    !isCount(value.ms)
  )
    return null;
  const { category, cost, ended_at } = value;
  if (ended_at !== undefined && ended_at !== null && !isInstant(ended_at))
    return null;
  const name =
    category === null
      ? null
      : isObject(category) && isText(category.name)
        ? category.name
        : undefined;
  const money =
    cost === undefined || cost === null
      ? cost
      : isText(cost) && AMOUNT.test(cost)
        ? cost
        : false;
  if (name === undefined || money === false) return null;
  return {
    person_name: value.person_name,
    started_at: value.started_at,
    category: name,
    ms: value.ms,
    ...(ended_at === undefined ? {} : { ended_at }),
    ...(money === undefined ? {} : { cost: money }),
    no_rate: value.no_rate === true,
  };
}

/** `/api/work-orders/:id/labour`: whether it hides money, and its lines. */
export function parseLabourLines(
  value: unknown,
): { excludes_labour: boolean; lines: LabourWireLine[] } | null {
  const excludes = labourHidesMoney(value);
  if (excludes === null || !isObject(value)) return null;
  const lines = listOf(value.lines, labourLineOf);
  return lines ? { excludes_labour: excludes, lines } : null;
}

export interface AssetCostLinesWireGroup {
  key: string;
  kind: CostKindName;
  at: string;
  scope: string;
  assetId: string;
  workOrder: { id: string; code: string } | null;
  amount: string;
  ms: number | null;
  lines: CostLine[];
}

export interface AssetCostLinesPage {
  scopes: { asset_id: string; total: string }[];
  groups: AssetCostLinesWireGroup[];
  next_cursor: string | null;
}

function assetCostScopeOf(
  value: unknown,
): { asset_id: string; total: string } | null {
  if (
    !isObject(value) ||
    !isText(value.asset_id) ||
    !isText(value.total) ||
    !AMOUNT.test(value.total)
  )
    return null;
  return { asset_id: value.asset_id, total: value.total };
}

function assetCostGroupOf(value: unknown): AssetCostLinesWireGroup | null {
  if (
    !isObject(value) ||
    !isText(value.key) ||
    !isInstant(value.at) ||
    !isText(value.scope) ||
    !isText(value.asset_id) ||
    !isText(value.amount) ||
    !AMOUNT.test(value.amount)
  )
    return null;
  const order = value.work_order;
  const workOrder =
    order === null
      ? null
      : isObject(order) && isText(order.id) && isText(order.code)
        ? { id: order.id, code: order.code }
        : undefined;
  if (workOrder === undefined) return null;
  const base = {
    key: value.key,
    at: value.at,
    scope: value.scope,
    assetId: value.asset_id,
    workOrder,
    amount: value.amount,
  };
  if (value.kind === "labour" && isCount(value.hours_ms)) {
    const raw = listOf(value.lines, labourLineOf);
    if (!raw) return null;
    return {
      ...base,
      kind: "labour",
      ms: value.hours_ms,
      lines: costLines({
        labour: raw,
        other: [],
        labourAllowed: true,
      }).reverse(),
    };
  }
  if (value.kind === "other" && value.hours_ms === null) {
    const raw = listOf(value.lines, otherLineOf);
    if (!raw) return null;
    return {
      ...base,
      kind: "other",
      ms: null,
      lines: costLines({
        labour: [],
        other: raw,
        labourAllowed: false,
      }).reverse(),
    };
  }
  if (value.kind === "parts" && value.hours_ms === null) {
    const raw = listOf(
      value.lines,
      (item) => directPurchaseCostLineOf(item) ?? stockPartCostLineOf(item),
    );
    if (!raw) return null;
    return {
      ...base,
      kind: "parts",
      ms: null,
      lines: costLines({
        labour: [],
        other: [],
        labourAllowed: false,
        purchases: raw.filter(
          (line): line is DirectPurchaseCostLine => "order_id" in line,
        ),
        stockParts: raw.filter(
          (line): line is StockPartCostLine => "returned" in line,
        ),
      }).reverse(),
    };
  }
  if (value.kind === "services" && value.hours_ms === null) {
    const raw = listOf(value.lines, directPurchaseCostLineOf);
    if (!raw) return null;
    return {
      ...base,
      kind: "services",
      ms: null,
      lines: costLines({
        labour: [],
        other: [],
        labourAllowed: false,
        purchases: raw,
      }).reverse(),
    };
  }
  return null;
}

/** `/api/assets/:id/cost/lines`: server-grouped asset ledger page. */
export function parseAssetCostLinesPage(
  value: unknown,
): AssetCostLinesPage | null {
  if (!isObject(value)) return null;
  const scopes = listOf(value.scopes, assetCostScopeOf);
  const groups = listOf(value.groups, assetCostGroupOf);
  const next = value.next_cursor;
  if (!scopes || !groups || (next !== null && !isText(next))) return null;
  return { scopes, groups, next_cursor: next };
}

export interface OtherWireChange {
  reason: string;
  by_name: string;
  at: string;
  was: { description: string; amount: string; category: string };
}

export interface OtherWireLine {
  id: string;
  description: string;
  amount: string;
  recorded_at: string;
  category: string;
  /** Absent from an older server: the line then can't be corrected here. */
  cost_id?: string;
  category_key?: string;
  /** Undefined when not sent, so a correction can't drop a receipt by accident. */
  receipt_media_id?: string | null;
  corrections: OtherWireChange[];
}

export interface OtherCategory {
  key: string;
  name: string;
}

function otherChangeOf(value: unknown): OtherWireChange | null {
  if (!isObject(value) || !isObject(value.was)) return null;
  const { was } = value;
  if (
    !isText(value.reason) ||
    !isText(value.by_name) ||
    !isInstant(value.at) ||
    !isText(was.description) ||
    !isText(was.amount) ||
    !AMOUNT.test(was.amount) ||
    !isText(was.category_name)
  )
    return null;
  return {
    reason: value.reason,
    by_name: value.by_name,
    at: value.at,
    was: {
      description: was.description,
      amount: was.amount,
      category: was.category_name,
    },
  };
}

function otherLineOf(value: unknown): OtherWireLine | null {
  if (!isObject(value)) return null;
  const { category, cost_id, receipt_media_id } = value;
  if (
    !isObject(category) ||
    !isText(category.name) ||
    !isText(value.id) ||
    !isText(value.description) ||
    !isText(value.amount) ||
    !AMOUNT.test(value.amount) ||
    !isInstant(value.recorded_at) ||
    (cost_id !== undefined && !isText(cost_id)) ||
    (category.key !== undefined && !isText(category.key)) ||
    (receipt_media_id != null && !isText(receipt_media_id))
  )
    return null;
  const corrections = listOf(value.corrections ?? [], otherChangeOf);
  if (!corrections) return null;
  return {
    id: value.id,
    description: value.description,
    amount: value.amount,
    recorded_at: value.recorded_at,
    category: category.name,
    ...(cost_id === undefined ? {} : { cost_id }),
    ...(category.key === undefined ? {} : { category_key: category.key }),
    ...(receipt_media_id === undefined ? {} : { receipt_media_id }),
    corrections,
  };
}

/** `/api/work-orders/:id/other-costs`: its lines. */
export function parseOtherCostLines(value: unknown): OtherWireLine[] | null {
  return isObject(value) ? listOf(value.lines, otherLineOf) : null;
}

function categoryOf(value: unknown): OtherCategory | null {
  return isObject(value) && isText(value.key) && isText(value.name)
    ? { key: value.key, name: value.name }
    : null;
}

/**
 * `/api/work-orders/:id/other-costs` with what correcting needs: the live
 * categories, and the server's `may.correct` (role and open order). Anything
 * unexpected in those two leaves correction off rather than failing the read.
 */
export function parseOtherCosts(value: unknown): {
  lines: OtherWireLine[];
  correct: { categories: OtherCategory[] } | null;
} | null {
  const lines = parseOtherCostLines(value);
  if (!lines || !isObject(value)) return null;
  const may = isObject(value.may) && value.may.correct === true;
  const live = Array.isArray(value.categories)
    ? value.categories.filter(
        (c) =>
          isObject(c) && (c.retired_at === null || c.retired_at === undefined),
      )
    : null;
  const categories = live && listOf(live, categoryOf);
  return {
    lines,
    correct: may && categories?.length ? { categories } : null,
  };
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
    AMOUNT.test(draft.amount.trim()) &&
    categories.some((c) => c.key === draft.categoryKey) &&
    draft.reason.trim() !== ""
  );
}

/**
 * Every cost line the reader may see, oldest first. Labour lines are left out
 * entirely unless every source allows labour money (rule 7); their hours stay
 * on the Labour tile.
 */
export function costLines(input: {
  labour: readonly LabourWireLine[];
  other: readonly OtherWireLine[];
  labourAllowed: boolean;
  purchases?: readonly DirectPurchaseCostLine[] | undefined;
  stockParts?: readonly StockPartCostLine[] | undefined;
}): CostLine[] {
  const labour = input.labourAllowed
    ? input.labour.map(
        (line, i): CostLine => ({
          kind: "labour",
          key: `labour:${line.started_at}:${i}`,
          at: line.started_at,
          title: line.person_name,
          category: line.category,
          ms: line.ms,
          amount: line.cost ?? null,
          noRate: line.no_rate,
        }),
      )
    : [];
  const other = input.other.map(
    (line): CostLine => ({
      kind: "other",
      key: `other:${line.id}`,
      at: line.recorded_at,
      title: line.description,
      category: line.category,
      amount: line.amount,
      fix:
        line.cost_id && line.category_key && line.receipt_media_id !== undefined
          ? {
              id: line.id,
              costId: line.cost_id,
              categoryKey: line.category_key,
              receiptId: line.receipt_media_id,
            }
          : null,
      corrected: line.corrections.at(-1) ?? null,
    }),
  );
  const purchases = (input.purchases ?? []).map(
    (line): CostLine => ({
      kind: line.kind,
      key: line.id,
      at: line.recorded_at,
      title: line.name,
      category: directPurchaseCopy.label(
        line.kind === "parts" ? "item" : "service",
      ),
      amount: line.amount,
      purchase: line,
    }),
  );
  const stock = (input.stockParts ?? []).map(
    (line): CostLine => ({
      kind: "parts",
      key: line.id,
      at: line.recorded_at,
      title: line.name,
      category: stockPartCostMeta(line),
      amount: money(roundTenThousandthsToCents(tenThousandths(line.amount))),
      stock: line,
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
  const days: { day: string; label: string; lines: CostLine[] }[] = [];
  for (const line of lines) {
    const day = dayIn(timeZone, new Date(line.at));
    const last = days.at(-1);
    if (last?.day === day) last.lines.push(line);
    else days.push({ day, label: dayLabel(line.at, timeZone), lines: [line] });
  }
  return days;
}

/** Whether `/api/work-orders/:id/labour` hides money from this reader. */
export function labourHidesMoney(value: unknown): boolean | null {
  return isObject(value) && typeof value.excludes_labour === "boolean"
    ? value.excludes_labour
    : null;
}

/**
 * The readout one reader may see. Labour money is shown only when every
 * source allows it (`labourAllowed`); otherwise it is dropped, and the total
 * and shares are the server's visible kinds added up, so labour can't be
 * worked out from them (rule 7).
 */
export function costReadout(
  cost: Pick<
    WorkOrderCost,
    | "currency"
    | "labour"
    | "parts"
    | "services"
    | "other"
    | "total"
    | "excludes_labour"
  >,
  labourAllowed = true,
): CostReadoutModel {
  const showLabour =
    labourAllowed && !cost.excludes_labour && cost.labour.amount !== undefined;
  const kinds = {
    parts: cost.parts,
    services: cost.services,
    other: cost.other,
  };
  const visibleCents = (["parts", "services", "other"] as const).reduce(
    (sum, k) => sum + hundredths(kinds[k].amount),
    showLabour ? hundredths(cost.labour.amount as string) : 0n,
  );
  const total = showLabour ? cost.total : money(visibleCents);
  const tiles: CostTile[] = [
    {
      kind: "labour",
      ms: cost.labour.ms,
      lines: cost.labour.lines,
      ...(showLabour ? { amount: cost.labour.amount } : {}),
    },
    { kind: "parts", ...cost.parts },
    { kind: "services", ...cost.services },
    { kind: "other", ...cost.other },
  ];
  const totalCents = hundredths(total);
  const shares = tiles
    .filter((tile) => tile.amount !== undefined)
    .map((tile) => ({
      kind: tile.kind,
      share:
        totalCents > 0n
          ? Number(hundredths(tile.amount as string)) / Number(totalCents)
          : 0,
    }));
  return {
    currency: cost.currency,
    total,
    excludes_labour: !showLabour,
    tiles,
    shares,
  };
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
