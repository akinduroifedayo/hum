import {
  type AssetCostGroup,
  type AssetCostLines,
  type AssetCostLinesQuery,
  type AssetCostScope,
  type AssetPartsCostLine,
  type CategoryChange,
  type CategoryCorrection,
  type CostKind,
  directPurchaseCostLineOf,
  isMultiplier,
  type LabourLine,
  type OtherCostCategory,
  type OtherCostChange,
  type OtherCostCorrection,
  type OtherCostInput,
  type OtherCostLine,
  type PeriodCost,
  parseOtherCostCategories,
  SessionViewError,
  stockPartCostLineOf,
  type WorkOrderCost,
  type WorkOrderLabour,
} from "@hum/session";
import * as api from "./api-call.ts";

// A work order's cost (#416; Labour and other cost rules 5 to 7): its four
// kinds, its labour lines and its other cost lines, as one reader may see them.
// An asset's cost over a period rolls up its work orders and its children's
// (rule 6), with its lines a page at a time (#568).

export type CostError = { error: "not_found" } | { error: "role_refused" };
const OTHER_COST_ERRORS = [
  "bad_request",
  "work_order_locked",
  "work_order_not_assigned",
  "other_cost_role_refused",
  "other_cost_changed",
  "other_cost_unchanged",
  "other_cost_category_invalid",
  "other_cost_receipt_invalid",
] as const;

type OtherCostError = CostError | { error: (typeof OTHER_COST_ERRORS)[number] };
export type OtherCostFailure = api.Failure<OtherCostError>;
export type OtherCostResult = api.Result<WorkOrderOtherCosts, OtherCostError>;

// What `POST /api/work-order-time/:id/category` can refuse (rule 8).
const TIME_CATEGORY_ERRORS = [
  "bad_request",
  "invalid",
  "time_category_changed",
  "time_category_unchanged",
  "time_category_not_correctable",
  "time_category_role_refused",
  "work_order_time_category_invalid",
] as const;

type TimeCategoryError =
  | CostError
  | { error: (typeof TIME_CATEGORY_ERRORS)[number] };
export type TimeCategoryFailure = api.Failure<TimeCategoryError>;
export type TimeCategoryResult = api.Result<WorkOrderLabour, TimeCategoryError>;

export type CostFailure = api.Failure<CostError>;
export type CostResult<T> = api.Result<T, CostError>;

/** `GET /api/work-orders/:id/other-costs`: what the ledger and add flows read. */
export interface WorkOrderOtherCosts {
  currency: string;
  lines: OtherCostLine[];
  categories: OtherCostCategory[];
  may: { add: boolean; correct: boolean };
}

/** Everything the work order's Cost section shows. */
export interface WorkOrderCostView {
  cost: WorkOrderCost;
  labour: WorkOrderLabour;
  other: WorkOrderOtherCosts;
}

/** Days in the site's time zone, both included, a year at most. */
export interface CostPeriod {
  from: string;
  to: string;
}

export type OtherCostOperation =
  | { kind: "add"; id: string }
  | { kind: "correct"; line: OtherCostLine };

export interface CostApi {
  workOrderCost(id: string): Promise<CostResult<WorkOrderCost>>;
  workOrderLabour(id: string): Promise<CostResult<WorkOrderLabour>>;
  otherCosts(id: string): Promise<CostResult<WorkOrderOtherCosts>>;
  addOtherCost(
    workOrderId: string,
    input: OtherCostInput & { id: string },
  ): Promise<OtherCostResult>;
  correctOtherCost(
    lineId: string,
    input: OtherCostCorrection,
  ): Promise<OtherCostResult>;
  /** Answers the work order's labour as this reader may see it. */
  correctTimeCategory(
    timeId: string,
    input: CategoryCorrection,
  ): Promise<TimeCategoryResult>;
  assetCost(id: string, period: CostPeriod): Promise<CostResult<PeriodCost>>;
  /** One page of the asset's ledger; `cursor` is the last page's `next_cursor`. */
  assetCostLines(
    id: string,
    period: CostPeriod,
    query: AssetCostLinesQuery,
    signal: AbortSignal,
  ): Promise<CostResult<AssetCostLines>>;
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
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

export function parseCostError(body: unknown): CostError | null {
  if (!isObject(body)) return null;
  return body.error === "not_found" || body.error === "role_refused"
    ? { error: body.error }
    : null;
}

function parseOtherCostError(body: unknown): OtherCostError | null {
  const readError = parseCostError(body);
  if (readError || !isObject(body)) return readError;
  const error = OTHER_COST_ERRORS.find((code) => code === body.error);
  return error ? { error } : null;
}

function parseTimeCategoryError(body: unknown): TimeCategoryError | null {
  const readError = parseCostError(body);
  if (readError || !isObject(body)) return readError;
  const error = TIME_CATEGORY_ERRORS.find((code) => code === body.error);
  return error ? { error } : null;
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
export function parseAssetCost(body: unknown): PeriodCost | null {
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

function parsed<T>(read: (body: unknown) => T | null) {
  return (body: unknown): T => {
    const value = read(body);
    if (!value) throw new SessionViewError("answer is not a cost view");
    return value;
  };
}

export function createCostApi(fetchImpl: api.Fetch = api.humFetch): CostApi {
  const call = api.createCaller(fetchImpl, parseCostError);
  const write = api.createCaller(fetchImpl, parseOtherCostError);
  const correct = api.createCaller(fetchImpl, parseTimeCategoryError);
  const orderPath = (id: string) =>
    `/api/work-orders/${encodeURIComponent(id)}`;
  return {
    workOrderCost: (id) =>
      call(
        `${orderPath(id)}/cost`,
        { method: "GET" },
        parsed(parseWorkOrderCost),
      ),
    workOrderLabour: (id) =>
      call(
        `${orderPath(id)}/labour`,
        { method: "GET" },
        parsed(parseWorkOrderLabour),
      ),
    otherCosts: (id) =>
      call(
        `${orderPath(id)}/other-costs`,
        { method: "GET" },
        parsed(parseOtherCosts),
      ),
    addOtherCost: (id, body) =>
      write(
        `${orderPath(id)}/other-costs`,
        { method: "POST", body },
        parsed(parseOtherCosts),
      ),
    correctOtherCost: (id, body) =>
      write(
        `/api/other-costs/${encodeURIComponent(id)}/correct`,
        { method: "POST", body },
        parsed(parseOtherCosts),
      ),
    correctTimeCategory: (id, body) =>
      correct(
        `/api/work-order-time/${encodeURIComponent(id)}/category`,
        { method: "POST", body },
        parsed(parseWorkOrderLabour),
      ),
    assetCost: (id, period) =>
      call(
        `/api/assets/${encodeURIComponent(id)}/cost?${new URLSearchParams({
          from: period.from,
          to: period.to,
        })}`,
        { method: "GET" },
        parsed(parseAssetCost),
      ),
    assetCostLines: (id, period, query, signal) => {
      const params = new URLSearchParams({ from: period.from, to: period.to });
      for (const [name, value] of Object.entries(query))
        if (value !== null) params.set(name, value);
      return call(
        `/api/assets/${encodeURIComponent(id)}/cost/lines?${params}`,
        { method: "GET", signal },
        parsed(parseAssetCostLines),
      );
    },
  };
}

/** The three reads the Cost section needs, or the first that failed. */
export async function loadWorkOrderCost(
  costApi: CostApi,
  id: string,
): Promise<CostResult<WorkOrderCostView>> {
  const [cost, labour, other] = await Promise.all([
    costApi.workOrderCost(id),
    costApi.workOrderLabour(id),
    costApi.otherCosts(id),
  ]);
  if (!cost.ok) return cost;
  if (!labour.ok) return labour;
  if (!other.ok) return other;
  return {
    ok: true,
    value: { cost: cost.value, labour: labour.value, other: other.value },
  };
}
