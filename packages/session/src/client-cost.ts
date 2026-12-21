import {
  type AssetCostGroup,
  type AssetCostLines,
  type AssetCostScope,
  type AssetPartsCostLine,
  COST_KINDS,
  type CostKindId,
} from "./asset-cost.ts";
import {
  type CategoryChange,
  type CategoryCorrection,
  type CostKind,
  type DirectPurchaseCostLine,
  dayIn,
  directPurchaseCostLineOf,
  hundredths,
  isMultiplier,
  type LabourLine,
  money,
  roundTenThousandthsToCents,
  type StockPartCostLine,
  stockPartCostLineOf,
  tenThousandths,
  type WorkOrderCost,
  type WorkOrderLabour,
} from "./labour-cost.ts";
import {
  type OtherCostCategory,
  type OtherCostChange,
  type OtherCostCorrection,
  type OtherCostInput,
  type OtherCostLine,
  type PeriodCost,
  parseOtherCostCategories,
} from "./other-cost.ts";
import { isObject } from "./parse.ts";
import { addDays } from "./schedule.ts";

// Cost as web and phone read it (#416, #568; Labour and other cost rules 5
// to 8): a work order's readout and ledger, an asset's roll-up over a
// period, and the three writes. Reads go through one request port; what a
// reader sees comes from pure projections that fail closed on labour money
// (rule 7). Words, currency and dates stay with each app.

// Periods

export const COST_PERIODS = ["30d", "year"] as const;
export type CostPeriodId = (typeof COST_PERIODS)[number];
/** Both apps open an asset's roll-up on this year (board 411-05). */
export const DEFAULT_COST_PERIOD: CostPeriodId = "year";

/** Days in the site's time zone, both included, a year at most. */
export interface CostPeriod {
  from: string;
  to: string;
}

/**
 * The period's days at the site, to today: the last 30 days, or 1 January
 * on. Hum reads a year at most, so there is no all-time period.
 */
export function resolveCostPeriod(
  id: CostPeriodId,
  timeZone: string,
  now: Date = new Date(),
): CostPeriod {
  const to = dayIn(timeZone, now);
  return id === "year"
    ? { from: `${to.slice(0, 4)}-01-01`, to }
    : { from: addDays(to, -29), to };
}

// Refusals and results

const READ_REFUSALS = [
  "not_found",
  "role_refused",
  "signed_out",
  "session_ended",
] as const;
const OTHER_COST_REFUSALS = [
  ...READ_REFUSALS,
  "bad_request",
  "invalid",
  "work_order_locked",
  "work_order_not_assigned",
  "other_cost_role_refused",
  "other_cost_changed",
  "other_cost_unchanged",
  "other_cost_invalid",
  "other_cost_category_invalid",
  "other_cost_receipt_invalid",
] as const;
// What `POST /api/work-order-time/:id/category` can refuse (rule 8).
const TIME_CATEGORY_REFUSALS = [
  ...READ_REFUSALS,
  "bad_request",
  "invalid",
  "time_category_changed",
  "time_category_unchanged",
  "time_category_not_correctable",
  "time_category_role_refused",
  "work_order_time_category_invalid",
] as const;

export type CostReadRefusal = (typeof READ_REFUSALS)[number];
export type OtherCostRefusal = (typeof OTHER_COST_REFUSALS)[number];
export type TimeCategoryRefusal = (typeof TIME_CATEGORY_REFUSALS)[number];

/** Hum's refusal, no answer at all, or an answer that doesn't read. */
export type CostFailure<E extends string = CostReadRefusal> =
  | { error: E }
  | { error: "no_connection" }
  | { error: "server_error"; status?: number };

export type CostResult<T, E extends string = CostReadRefusal> =
  | { ok: true; value: T }
  | { ok: false; error: CostFailure<E> };

// The request port

export interface CostRequest {
  method: "GET" | "POST";
  /** From `/api/`, query included. */
  path: string;
  body?: unknown;
  signal?: AbortSignal;
}

/** An answer as each app's HTTP caller hands it over; `status` where known. */
export type CostResponse =
  | { kind: "ok"; body: unknown; status?: number }
  | { kind: "refused"; body: unknown; status?: number }
  | { kind: "unreachable" };

export interface CostTransport {
  request(request: CostRequest): Promise<CostResponse>;
}

// Parsing: anything unexpected reads as null

const MONEY = /^-?\d+(\.\d+)?$/;
const isMoney = (v: unknown): v is string =>
  typeof v === "string" && MONEY.test(v);
const isText = (v: unknown): v is string => typeof v === "string";
const isTextOrNull = (v: unknown): v is string | null =>
  v === null || typeof v === "string";
const isCount = (v: unknown): v is number =>
  typeof v === "number" && Number.isFinite(v) && v >= 0;
const isDay = (v: unknown): v is string =>
  typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);

function listOf<T>(value: unknown, read: (item: unknown) => T | null) {
  if (!Array.isArray(value)) return null;
  const out: T[] = [];
  for (const item of value) {
    const one = read(item);
    if (one === null) return null;
    out.push(one);
  }
  return out;
}

function refusalOf<E extends string>(codes: readonly E[]) {
  return (body: unknown): E | null =>
    isObject(body) ? (codes.find((code) => code === body.error) ?? null) : null;
}

function costKindOf(value: unknown): CostKind | null {
  if (!isObject(value) || !isMoney(value.amount) || !isCount(value.lines))
    return null;
  return { amount: value.amount, lines: value.lines };
}

/**
 * The answer of `GET /api/work-orders/:id/cost`. Labour money reads only when
 * the server sent it and didn't say it leaves labour out (rule 7): either
 * signal alone keeps it hidden.
 */
export function parseWorkOrderCost(body: unknown): WorkOrderCost | null {
  if (!isObject(body) || !isText(body.currency) || !isMoney(body.total))
    return null;
  const { labour } = body;
  const purchases =
    body.purchase_lines === undefined
      ? undefined
      : listOf(body.purchase_lines, directPurchaseCostLineOf);
  if (purchases === null) return null;
  const stockParts =
    body.part_lines === undefined
      ? undefined
      : listOf(body.part_lines, stockPartCostLineOf);
  if (stockParts === null) return null;
  const parts = costKindOf(body.parts);
  const services = costKindOf(body.services);
  const other = costKindOf(body.other);
  if (
    !isObject(labour) ||
    !isCount(labour.ms) ||
    !isCount(labour.lines) ||
    (labour.amount !== undefined && !isMoney(labour.amount)) ||
    typeof body.excludes_labour !== "boolean" ||
    !parts ||
    !services ||
    !other
  )
    return null;
  const amount = body.excludes_labour ? undefined : labour.amount;
  return {
    currency: body.currency,
    ...(purchases && { purchase_lines: purchases }),
    ...(stockParts && { part_lines: stockParts }),
    labour: {
      ms: labour.ms,
      lines: labour.lines,
      ...(isMoney(amount) ? { amount } : {}),
    },
    parts,
    services,
    other,
    total: body.total,
    excludes_labour: !isMoney(amount),
  };
}

/**
 * The answer of `GET /api/assets/:id/cost`: the work order cost's kinds and
 * labour rule, plus the period, direct charges and work order count.
 */
export function parsePeriodCost(body: unknown): PeriodCost | null {
  const cost = parseWorkOrderCost(body);
  if (
    !cost ||
    !isObject(body) ||
    !isDay(body.from) ||
    !isDay(body.to) ||
    !isCount(body.work_orders)
  )
    return null;
  const direct = costKindOf(body.direct);
  if (!direct) return null;
  return {
    ...cost,
    from: body.from,
    to: body.to,
    direct,
    work_orders: body.work_orders,
  };
}

function categoryChangeOf(value: unknown): CategoryChange | null {
  if (
    !isObject(value) ||
    !isText(value.id) ||
    !isTextOrNull(value.from_category) ||
    !isTextOrNull(value.to_category) ||
    !isText(value.reason) ||
    !isText(value.by_name) ||
    !isText(value.at)
  )
    return null;
  return {
    id: value.id,
    from_category: value.from_category,
    ...(isText(value.from_category_key)
      ? { from_category_key: value.from_category_key }
      : {}),
    to_category: value.to_category,
    reason: value.reason,
    by_name: value.by_name,
    at: value.at,
    // Rule 7: only a reader with labour access gets the original's money.
    ...(isMultiplier(value.from_multiplier) &&
    (isMoney(value.from_cost) || value.from_cost === null)
      ? { from_multiplier: value.from_multiplier, from_cost: value.from_cost }
      : {}),
  };
}

function labourCategoryOf(value: unknown): LabourLine["category"] | undefined {
  if (value === null) return null;
  if (
    !isObject(value) ||
    !isText(value.key) ||
    !isText(value.name) ||
    !isText(value.multiplier)
  )
    return undefined;
  return { key: value.key, name: value.name, multiplier: value.multiplier };
}

function labourLineOf(value: unknown, shown: boolean): LabourLine | null {
  if (
    !isObject(value) ||
    !isText(value.person_id) ||
    !isText(value.person_name) ||
    !isText(value.started_at) ||
    !isTextOrNull(value.ended_at) ||
    typeof value.manual !== "boolean" ||
    !isCount(value.ms) ||
    !isTextOrNull(value.time_id) ||
    !isTextOrNull(value.cost_id)
  )
    return null;
  const category = labourCategoryOf(value.category);
  const corrections = listOf(value.corrections ?? [], categoryChangeOf);
  if (category === undefined || !corrections) return null;
  const line: LabourLine = {
    person_id: value.person_id,
    person_name: value.person_name,
    started_at: value.started_at,
    ended_at: value.ended_at,
    manual: value.manual,
    ms: value.ms,
    time_id: value.time_id,
    cost_id: value.cost_id,
    category,
    corrections,
  };
  if (shown) {
    if (isMoney(value.rate)) line.rate = value.rate;
    if (isMoney(value.cost) || value.cost === null) line.cost = value.cost;
    if (value.no_rate === true) line.no_rate = true;
  }
  return line;
}

/** The answer of `GET /api/work-orders/:id/labour`, money only where shown. */
export function parseWorkOrderLabour(body: unknown): WorkOrderLabour | null {
  if (
    !isObject(body) ||
    !isText(body.currency) ||
    !isCount(body.total_ms) ||
    typeof body.excludes_labour !== "boolean" ||
    (body.total_cost !== undefined && !isMoney(body.total_cost))
  )
    return null;
  const total = body.excludes_labour ? undefined : body.total_cost;
  const shown = isMoney(total);
  const lines = listOf(body.lines, (item) => labourLineOf(item, shown));
  if (!lines) return null;
  return {
    currency: body.currency,
    lines,
    total_ms: body.total_ms,
    ...(shown ? { total_cost: total } : {}),
    excludes_labour: !shown,
  };
}

function otherCostChangeOf(value: unknown): OtherCostChange | null {
  if (
    !isObject(value) ||
    !isText(value.id) ||
    !isText(value.reason) ||
    !isText(value.by_name) ||
    !isText(value.at)
  )
    return null;
  const { was } = value;
  if (
    !isObject(was) ||
    !isText(was.description) ||
    !isMoney(was.amount) ||
    !isText(was.category_key) ||
    !isText(was.category_name) ||
    !isTextOrNull(was.receipt_media_id)
  )
    return null;
  return {
    id: value.id,
    reason: value.reason,
    by_name: value.by_name,
    at: value.at,
    was: {
      description: was.description,
      amount: was.amount,
      category_key: was.category_key,
      category_name: was.category_name,
      receipt_media_id: was.receipt_media_id,
    },
  };
}

function otherCostLineOf(value: unknown): OtherCostLine | null {
  if (
    !isObject(value) ||
    !isText(value.id) ||
    !isText(value.cost_id) ||
    !isText(value.work_order_id) ||
    !isText(value.description) ||
    !isMoney(value.amount) ||
    !isTextOrNull(value.receipt_media_id) ||
    !isText(value.recorded_at) ||
    typeof value.made_offline !== "boolean" ||
    !isText(value.added_by) ||
    !isText(value.added_by_name)
  )
    return null;
  const { category } = value;
  if (!isObject(category) || !isText(category.key) || !isText(category.name))
    return null;
  const corrections = listOf(value.corrections ?? [], otherCostChangeOf);
  if (!corrections) return null;
  return {
    id: value.id,
    cost_id: value.cost_id,
    work_order_id: value.work_order_id,
    description: value.description,
    amount: value.amount,
    category: { key: category.key, name: category.name },
    receipt_media_id: value.receipt_media_id,
    recorded_at: value.recorded_at,
    made_offline: value.made_offline,
    added_by: value.added_by,
    added_by_name: value.added_by_name,
    corrections,
  };
}

/** `GET /api/work-orders/:id/other-costs`: what the ledger and add flows read. */
export interface WorkOrderOtherCosts {
  currency: string;
  lines: OtherCostLine[];
  /** The site's categories, retired ones included for old lines. */
  categories: OtherCostCategory[];
  may: { add: boolean; correct: boolean };
}

/** The answer of `GET /api/work-orders/:id/other-costs`. */
export function parseOtherCosts(body: unknown): WorkOrderOtherCosts | null {
  if (!isObject(body) || !isText(body.currency)) return null;
  const lines = listOf(body.lines, otherCostLineOf);
  const categories = parseOtherCostCategories(body);
  if (!lines || (body.categories !== undefined && !categories)) return null;
  const may = isObject(body.may) ? body.may : {};
  return {
    currency: body.currency,
    lines,
    categories: categories?.categories ?? [],
    may: { add: may.add === true, correct: may.correct === true },
  };
}

function costScopeOf(value: unknown): AssetCostScope | null {
  if (!isObject(value) || !isText(value.asset_id) || !isMoney(value.total))
    return null;
  return { asset_id: value.asset_id, total: value.total };
}

function costGroupOf(value: unknown): AssetCostGroup | null {
  if (
    !isObject(value) ||
    !isText(value.key) ||
    !isText(value.at) ||
    !isText(value.scope) ||
    !isText(value.asset_id) ||
    !isMoney(value.amount)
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
    asset_id: value.asset_id,
    work_order: workOrder,
    amount: value.amount,
  };
  // Hum sends labour lines only to readers who may see their money (rule 7).
  if (value.kind === "labour" && isCount(value.hours_ms)) {
    const lines = listOf(value.lines, (item) => labourLineOf(item, true));
    return (
      lines && { ...base, kind: "labour", hours_ms: value.hours_ms, lines }
    );
  }
  if (value.kind === "other" && value.hours_ms === null) {
    const lines = listOf(value.lines, otherCostLineOf);
    return lines && { ...base, kind: "other", hours_ms: null, lines };
  }
  if (value.kind === "parts" && value.hours_ms === null) {
    const lines = listOf<AssetPartsCostLine>(
      value.lines,
      (item) => directPurchaseCostLineOf(item) ?? stockPartCostLineOf(item),
    );
    return lines && { ...base, kind: "parts", hours_ms: null, lines };
  }
  if (value.kind === "services" && value.hours_ms === null) {
    const lines = listOf(value.lines, directPurchaseCostLineOf);
    return lines && { ...base, kind: "services", hours_ms: null, lines };
  }
  return null;
}

/** The answer of `GET /api/assets/:id/cost/lines`. */
export function parseAssetCostLines(body: unknown): AssetCostLines | null {
  if (
    !isObject(body) ||
    !isCount(body.lines) ||
    !isCount(body.more) ||
    !isTextOrNull(body.next_cursor)
  )
    return null;
  const scopes = listOf(body.scopes, costScopeOf);
  const groups = listOf(body.groups, costGroupOf);
  if (!scopes || !groups) return null;
  return {
    scopes,
    groups,
    lines: body.lines,
    more: body.more,
    next_cursor: body.next_cursor,
  };
}

// The client

/** Everything a work order's Cost section shows, read together. */
export interface WorkOrderCostSnapshot {
  cost: WorkOrderCost;
  labour: WorkOrderLabour;
  other: WorkOrderOtherCosts;
}

/** An asset's period readout and the ledger pages read with it. */
export interface AssetRollupSnapshot {
  assetId: string;
  period: CostPeriod;
  cost: PeriodCost;
  lines: AssetCostLines;
  /** Every group under no filter: scope totals can be worked out from them. */
  complete: boolean;
}

export interface AssetRollupOptions {
  /** Hum filters and pages; null or absent for all. */
  scope?: string | null;
  kind?: CostKindId | null;
  /** The last page's `next_cursor`, for `Show more`. */
  cursor?: string | null;
  /** Read every page: the phone filters and pages in memory. */
  drain?: boolean;
  signal?: AbortSignal;
}

export type OtherCostWrite = CostResult<WorkOrderOtherCosts, OtherCostRefusal>;
export type TimeCategoryWrite = CostResult<
  WorkOrderLabour,
  TimeCategoryRefusal
>;

export interface CostClient {
  /** Cost, labour and other cost at once; any failure fails the whole read. */
  loadWorkOrder(
    id: string,
    signal?: AbortSignal,
  ): Promise<CostResult<WorkOrderCostSnapshot>>;
  /** Time's own read: the labour lines as this reader may see them. */
  loadWorkOrderLabour(
    id: string,
    signal?: AbortSignal,
  ): Promise<CostResult<WorkOrderLabour>>;
  loadAssetRollup(
    id: string,
    period: CostPeriod,
    options?: AssetRollupOptions,
  ): Promise<CostResult<AssetRollupSnapshot>>;
  /** `input.id` is the client's own: the same id after a lost answer adds once. */
  addOtherCost(
    workOrderId: string,
    input: OtherCostInput & { id: string },
  ): Promise<OtherCostWrite>;
  correctOtherCost(
    lineId: string,
    input: OtherCostCorrection,
  ): Promise<OtherCostWrite>;
  /** Answers the work order's labour as this reader may see it. */
  correctTimeCategory(
    timeId: string,
    input: CategoryCorrection,
  ): Promise<TimeCategoryWrite>;
}

export function createCostClient(transport: CostTransport): CostClient {
  async function call<T, E extends string>(
    request: CostRequest,
    parse: (body: unknown) => T | null,
    refusal: (body: unknown) => E | null,
  ): Promise<CostResult<T, E>> {
    const answer = await transport.request(request);
    if (answer.kind === "unreachable")
      return { ok: false, error: { error: "no_connection" } };
    const status = answer.status === undefined ? {} : { status: answer.status };
    if (answer.kind === "refused") {
      const error = refusal(answer.body);
      return {
        ok: false,
        error: error ? { error } : { error: "server_error", ...status },
      };
    }
    const value = parse(answer.body);
    return value === null
      ? { ok: false, error: { error: "server_error", ...status } }
      : { ok: true, value };
  }
  const read = <T>(
    path: string,
    parse: (body: unknown) => T | null,
    signal?: AbortSignal,
  ) =>
    call(
      { method: "GET", path, ...(signal ? { signal } : {}) },
      parse,
      refusalOf(READ_REFUSALS),
    );
  const orderPath = (id: string) =>
    `/api/work-orders/${encodeURIComponent(id)}`;
  const linesPath = (
    id: string,
    period: CostPeriod,
    filter: Pick<AssetRollupOptions, "scope" | "kind" | "cursor">,
  ) => {
    const params = new URLSearchParams({ from: period.from, to: period.to });
    for (const name of ["scope", "kind", "cursor"] as const) {
      const value = filter[name];
      if (value) params.set(name, value);
    }
    return `/api/assets/${encodeURIComponent(id)}/cost/lines?${params}`;
  };

  return {
    async loadWorkOrder(id, signal) {
      const [cost, labour, other] = await Promise.all([
        read(`${orderPath(id)}/cost`, parseWorkOrderCost, signal),
        read(`${orderPath(id)}/labour`, parseWorkOrderLabour, signal),
        read(`${orderPath(id)}/other-costs`, parseOtherCosts, signal),
      ]);
      if (!cost.ok) return cost;
      if (!labour.ok) return labour;
      if (!other.ok) return other;
      return {
        ok: true,
        value: { cost: cost.value, labour: labour.value, other: other.value },
      };
    },

    loadWorkOrderLabour: (id, signal) =>
      read(`${orderPath(id)}/labour`, parseWorkOrderLabour, signal),

    async loadAssetRollup(id, period, options = {}) {
      const { signal, drain = false } = options;
      const filter = {
        scope: options.scope ?? null,
        kind: options.kind ?? null,
        cursor: options.cursor ?? null,
      };
      const [cost, first] = await Promise.all([
        read(
          `/api/assets/${encodeURIComponent(id)}/cost?${new URLSearchParams({ from: period.from, to: period.to })}`,
          parsePeriodCost,
          signal,
        ),
        read(linesPath(id, period, filter), parseAssetCostLines, signal),
      ]);
      if (!cost.ok) return cost;
      if (!first.ok) return first;
      const lines = { ...first.value, groups: [...first.value.groups] };
      while (drain && lines.next_cursor !== null) {
        const next = await read(
          linesPath(id, period, { ...filter, cursor: lines.next_cursor }),
          parseAssetCostLines,
          signal,
        );
        if (!next.ok) return next;
        lines.groups.push(...next.value.groups);
        lines.more = next.value.more;
        lines.next_cursor = next.value.next_cursor;
      }
      return {
        ok: true,
        value: {
          assetId: id,
          period,
          cost: cost.value,
          lines,
          complete:
            filter.scope === null &&
            filter.kind === null &&
            filter.cursor === null &&
            lines.next_cursor === null,
        },
      };
    },

    addOtherCost: (workOrderId, body) =>
      call(
        { method: "POST", path: `${orderPath(workOrderId)}/other-costs`, body },
        parseOtherCosts,
        refusalOf(OTHER_COST_REFUSALS),
      ),

    correctOtherCost: (lineId, body) =>
      call(
        {
          method: "POST",
          path: `/api/other-costs/${encodeURIComponent(lineId)}/correct`,
          body,
        },
        parseOtherCosts,
        refusalOf(OTHER_COST_REFUSALS),
      ),

    correctTimeCategory: (timeId, body) =>
      call(
        {
          method: "POST",
          path: `/api/work-order-time/${encodeURIComponent(timeId)}/category`,
          body,
        },
        parseWorkOrderLabour,
        refusalOf(TIME_CATEGORY_REFUSALS),
      ),
  };
}

/** Takes an answer only for the record, site and person still on screen. */
export function settleByScope<T extends { key: string }>(
  current: T,
  incoming: T,
): T {
  return incoming.key === current.key ? incoming : current;
}

// Projections: what one reader may see

/** What a readout reads: a work order's cost and an asset's period cost alike. */
export type CostSummary = Pick<
  WorkOrderCost,
  | "currency"
  | "labour"
  | "parts"
  | "services"
  | "other"
  | "total"
  | "excludes_labour"
>;

export interface CostReadoutKind {
  kind: CostKindId;
  /** Money text, or null where rule 7 hides it. */
  amount: string | null;
  lines: number;
  /** Labour's hours; null for the other kinds. */
  ms: number | null;
}

export interface CostReadoutProjection {
  currency: string;
  /** Money text: what the reader may see, added up. */
  total: string;
  excludesLabour: boolean;
  /** One per kind, in `COST_KINDS` order. */
  kinds: CostReadoutKind[];
  /** The visible kinds with money, in order; the shares add up to 1. */
  shares: { kind: CostKindId; share: number }[];
}

/** A negative amount takes no share of the bar. */
const shareCents = (amount: string): bigint =>
  amount.startsWith("-") ? 0n : hundredths(amount);

/**
 * The readout one reader may see. Labour money shows only when the cost read
 * sent it and every other source allows it (`labourShown`); otherwise the
 * Labour kind keeps its hours, its money is dropped, and a total that
 * counted it is the visible kinds added up, so labour can't be worked out
 * from it (rule 7).
 */
export function projectCostReadout(
  cost: CostSummary,
  labourShown = true,
): CostReadoutProjection {
  const sent = !cost.excludes_labour && cost.labour.amount !== undefined;
  const shown = sent && labourShown;
  const kinds = COST_KINDS.map(
    (kind): CostReadoutKind =>
      kind === "labour"
        ? {
            kind,
            amount: shown ? (cost.labour.amount ?? null) : null,
            lines: cost.labour.lines,
            ms: cost.labour.ms,
          }
        : { kind, ...cost[kind], ms: null },
  );
  const total = shown
    ? cost.total
    : money(
        kinds.reduce(
          (sum, k) => sum + (k.amount === null ? 0n : hundredths(k.amount)),
          0n,
        ),
      );
  const visible = kinds.flatMap((k) =>
    k.amount === null ? [] : [{ kind: k.kind, cents: shareCents(k.amount) }],
  );
  const sum = visible.reduce((all, v) => all + v.cents, 0n);
  const shares =
    sum <= 0n
      ? []
      : visible
          .filter((v) => v.cents > 0n)
          .map((v) => ({
            kind: v.kind,
            share: Number((v.cents * 1_000_000n) / sum) / 1_000_000,
          }));
  return {
    currency: cost.currency,
    total,
    excludesLabour: !shown,
    kinds,
    shares,
  };
}

/**
 * Whether the readout counts a line the reader may see: an empty ledger
 * then says the selected asset has none, rather than the period.
 */
function anyCostLines(readout: CostReadoutProjection): boolean {
  return readout.kinds.some((k) => k.amount !== null && k.lines > 0);
}

/** The filter that applies: a kind whose money is hidden never filters. */
function activeKind(
  readout: CostReadoutProjection,
  kind: CostKindId | null,
): CostKindId | null {
  return readout.kinds.some((k) => k.kind === kind && k.amount !== null)
    ? kind
    : null;
}

/** One cost line as the ledger lists it. */
export type CostLedgerEntry =
  | { kind: "labour"; key: string; at: string; labour: LabourLine }
  | { kind: "other"; key: string; at: string; other: OtherCostLine }
  | {
      kind: "parts" | "services";
      key: string;
      at: string;
      purchase: DirectPurchaseCostLine;
    }
  | { kind: "parts"; key: string; at: string; stock: StockPartCostLine };

/**
 * Every cost line the reader may see, oldest first, then by kind and key.
 * Null labour leaves its lines out entirely (rule 7); their hours stay on
 * the Labour kind.
 */
export function costLedger(input: {
  labour: readonly LabourLine[] | null;
  other: readonly OtherCostLine[];
  purchases?: readonly DirectPurchaseCostLine[] | undefined;
  stockParts?: readonly StockPartCostLine[] | undefined;
}): CostLedgerEntry[] {
  const entries: CostLedgerEntry[] = [
    ...(input.labour ?? []).map(
      (line): CostLedgerEntry => ({
        kind: "labour",
        key: line.time_id ?? `${line.person_id}@${line.started_at}`,
        at: line.started_at,
        labour: line,
      }),
    ),
    ...input.other.map(
      (line): CostLedgerEntry => ({
        kind: "other",
        key: line.id,
        at: line.recorded_at,
        other: line,
      }),
    ),
    ...(input.purchases ?? []).map(
      (line): CostLedgerEntry => ({
        kind: line.kind,
        key: line.id,
        at: line.recorded_at,
        purchase: line,
      }),
    ),
    ...(input.stockParts ?? []).map(
      (line): CostLedgerEntry => ({
        kind: "parts",
        key: line.id,
        at: line.recorded_at,
        stock: line,
      }),
    ),
  ];
  return entries.sort(
    (a, b) =>
      Date.parse(a.at) - Date.parse(b.at) ||
      COST_KINDS.indexOf(a.kind) - COST_KINDS.indexOf(b.kind) ||
      (a.key < b.key ? -1 : a.key > b.key ? 1 : 0),
  );
}

/** A group's lines as the ledger lists them, oldest first. */
export function groupLedger(group: AssetCostGroup): CostLedgerEntry[] {
  switch (group.kind) {
    case "labour":
      return costLedger({ labour: group.lines, other: [] });
    case "other":
      return costLedger({ labour: null, other: group.lines });
    case "services":
      return costLedger({ labour: null, other: [], purchases: group.lines });
    case "parts":
      return costLedger({
        labour: null,
        other: [],
        purchases: group.lines.filter(
          (line): line is DirectPurchaseCostLine => "order_id" in line,
        ),
        stockParts: group.lines.filter(
          (line): line is StockPartCostLine => "returned" in line,
        ),
      });
  }
}

/** Items under the site day they happened on, in the order given. */
export function siteDays<T extends { at: string }>(
  items: readonly T[],
  timeZone: string,
): { day: string; items: [T, ...T[]] }[] {
  const days: { day: string; items: [T, ...T[]] }[] = [];
  for (const item of items) {
    const day = dayIn(timeZone, new Date(item.at));
    const last = days.at(-1);
    if (last?.day === day) last.items.push(item);
    else days.push({ day, items: [item] });
  }
  return days;
}

export interface WorkOrderCostProjection {
  readout: CostReadoutProjection;
  /** Every visible line, oldest first. */
  ledger: CostLedgerEntry[];
  /** The kind filter that applies; a hidden kind clears. */
  kind: CostKindId | null;
  /** The lines under the filter, by site day, oldest day first. */
  days: { day: string; items: [CostLedgerEntry, ...CostLedgerEntry[]] }[];
  /** How many lines the filter keeps. */
  shown: number;
  may: { add: boolean; correct: boolean };
}

/**
 * A work order's Cost section as one reader may see it. Either the cost or
 * the labour read hiding labour money hides it everywhere: the Labour
 * kind's money, the total that counted it, its share and its lines (rule 7).
 */
export function projectWorkOrderCost(
  snap: WorkOrderCostSnapshot,
  filter: { kind: CostKindId | null },
  timeZone: string,
): WorkOrderCostProjection {
  const readout = projectCostReadout(snap.cost, !snap.labour.excludes_labour);
  const ledger = costLedger({
    labour: readout.excludesLabour ? null : snap.labour.lines,
    other: snap.other.lines,
    purchases: snap.cost.purchase_lines,
    stockParts: snap.cost.part_lines,
  });
  const kind = activeKind(readout, filter.kind);
  const shown = kind === null ? ledger : ledger.filter((l) => l.kind === kind);
  return {
    readout,
    ledger,
    kind,
    days: siteDays(shown, timeZone),
    shown: shown.length,
    may: snap.other.may,
  };
}

/** The next `Show more` page added under the pages read so far. */
export function appendRollupPage(
  current: AssetRollupSnapshot,
  next: AssetRollupSnapshot,
): AssetRollupSnapshot {
  return {
    ...next,
    lines: {
      ...next.lines,
      groups: [...current.lines.groups, ...next.lines.groups],
    },
  };
}

/** Each scope's total over the groups given; parts round once on the sum. */
function scopeTotalsOf(
  groups: readonly AssetCostGroup[],
  scopes: readonly string[],
): Map<string, string> {
  const cents = new Map(scopes.map((id) => [id, 0n]));
  const partsUnits = new Map(scopes.map((id) => [id, 0n]));
  for (const group of groups) {
    if (group.kind === "parts") {
      const units = group.lines.reduce(
        (sum, line) => sum + tenThousandths(line.amount),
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

function siteMonths(
  groups: readonly AssetCostGroup[],
  timeZone: string,
): { month: string; groups: [AssetCostGroup, ...AssetCostGroup[]] }[] {
  const months: {
    month: string;
    groups: [AssetCostGroup, ...AssetCostGroup[]];
  }[] = [];
  for (const group of groups) {
    const month = dayIn(timeZone, new Date(group.at)).slice(0, 7);
    const last = months.at(-1);
    if (last?.month === month) last.groups.push(group);
    else months.push({ month, groups: [group] });
  }
  return months;
}

export interface AssetRollupFilter {
  /** An asset in scope, or null for all. */
  scope: string | null;
  kind: CostKindId | null;
  /** Groups to show when the phone pages in memory; absent shows all read. */
  shown?: number;
}

export interface AssetRollupProjection {
  readout: CostReadoutProjection;
  /** The asset first, then each child; null where a total can't be trusted. */
  scopes: { asset_id: string; total: string | null }[];
  kind: CostKindId | null;
  /** The groups to show, newest first. */
  groups: AssetCostGroup[];
  /** The same groups under the site month of their newest line. */
  months: { month: string; groups: [AssetCostGroup, ...AssetCostGroup[]] }[];
  /** Groups after these: `Show more` while above 0. */
  more: number;
  /** Source lines under the filters, on every page. */
  lines: number;
  anyLines: boolean;
  /** Why the ledger is empty, or null while it has groups. */
  empty: "none" | "kind" | "asset" | null;
}

/**
 * An asset's roll-up as one reader may see it. While the period readout
 * hides labour money no labour group shows, whatever the lines read sent
 * (the two may race across a change of access). Scope totals that counted
 * those groups are worked out again from what shows when every group was
 * read, and withheld otherwise (rule 7).
 */
export function projectAssetRollup(
  snap: AssetRollupSnapshot,
  filter: AssetRollupFilter,
  timeZone: string,
): AssetRollupProjection {
  const readout = projectCostReadout(snap.cost);
  const kind = activeKind(readout, filter.kind);
  const sent = snap.lines.groups;
  const leaked =
    readout.excludesLabour && sent.some((g) => g.kind === "labour");
  const visible = readout.excludesLabour
    ? sent.filter((g) => g.kind !== "labour")
    : sent;
  const ids = [
    snap.assetId,
    ...snap.lines.scopes
      .map((s) => s.asset_id)
      .filter((id) => id !== snap.assetId),
  ];
  const sentTotals = new Map(
    snap.lines.scopes.map((s): [string, string | null] => [
      s.asset_id,
      s.total,
    ]),
  );
  // Fail closed when labour is hidden: recompute from visible non-labour groups
  // if every unfiltered page was read, otherwise withhold whenever any labour
  // lines exist in the period or leaked onto the page (a non-labour filter or
  // partial page can hide labour groups while server scopes still included them).
  const totals = !readout.excludesLabour
    ? sentTotals
    : snap.complete
      ? scopeTotalsOf(visible, ids)
      : leaked || snap.cost.labour.lines > 0
        ? new Map<string, string | null>()
        : sentTotals;
  const matching = visible.filter(
    (g) =>
      (filter.scope === null || g.scope === filter.scope) &&
      (kind === null || g.kind === kind),
  );
  const groups =
    filter.shown === undefined
      ? matching
      : matching.slice(0, Math.max(0, filter.shown));
  const lineCount = (list: readonly AssetCostGroup[]) =>
    list.reduce((sum, g) => sum + g.lines.length, 0);
  const anyLines = anyCostLines(readout);
  return {
    readout,
    scopes: ids.map((id) => ({ asset_id: id, total: totals.get(id) ?? null })),
    kind,
    groups,
    months: siteMonths(groups, timeZone),
    more:
      filter.shown === undefined
        ? snap.lines.more
        : matching.length - groups.length,
    lines:
      filter.shown === undefined
        ? snap.lines.lines - (lineCount(sent) - lineCount(visible))
        : lineCount(matching),
    anyLines,
    empty:
      groups.length > 0
        ? null
        : kind !== null
          ? "kind"
          : filter.scope !== null && anyLines
            ? "asset"
            : "none",
  };
}
