import { perLanguage } from "@hum/i18n";
import { recordKeyAt, recordText, t } from "@hum/i18n/session";
import { viewerMay } from "./guests.ts";
import { isObject } from "./parse.ts";
import type { Role } from "./roles.ts";
import type { ReasonProblem } from "./work-order-lifecycle.ts";
import type { TimeSheet } from "./work-order-time.ts";

// Labour cost (#416; Labour and other cost rules 1 to 4, 7 and 8).

/** A site's time category (rule 2). The key stays when the name changes. */
export interface TimeCategory {
  key: string;
  name: string;
  /** Decimal text above 0 and at most 10, two places at most: "1.5". */
  multiplier: string;
  /** Retired: not offered for new time, kept on old entries. Never removed. */
  retired_at: string | null;
  retired_by: string | null;
}

export interface LabourSetting {
  /** The site's Admin opened labour cost to everyone who reads the site (rule 7). */
  labour_cost_open: boolean;
  categories: TimeCategory[];
  /** 0 while the site uses the defaults. */
  version: number;
}

export const NORMAL_CATEGORY = "normal";

export const DEFAULT_TIME_CATEGORIES: readonly TimeCategory[] = perLanguage(
  () =>
    [
      ["normal", t("session.labour-cost.DEFAULT_TIME_CATEGORIES.normal"), "1"],
      [
        "overtime",
        t("session.labour-cost.DEFAULT_TIME_CATEGORIES.overtime"),
        "1.5",
      ],
      ["travel", t("session.labour-cost.DEFAULT_TIME_CATEGORIES.travel"), "1"],
    ].map(([key, name, multiplier]) => ({
      key: key as string,
      name: name as string,
      multiplier: multiplier as string,
      retired_at: null,
      retired_by: null,
    })),
);

export const defaultLabourSetting: LabourSetting = perLanguage(() => ({
  labour_cost_open: false,
  categories: [...DEFAULT_TIME_CATEGORIES],
  version: 0,
}));

export const MAX_TIME_CATEGORY_LENGTH = 120;
export const MAX_CORRECTION_REASON_LENGTH = 500;
const MAX_TIME_CATEGORIES = 100;
const KEY = /^[a-z0-9][a-z0-9_-]{0,39}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MULTIPLIER = /^[0-9]{1,2}(\.[0-9]{1,2})?$/;
const RATE = /^[0-9]{1,10}(\.[0-9]{1,2})?$/;

export function liveTimeCategories(
  categories: readonly TimeCategory[],
): TimeCategory[] {
  return categories.filter((c) => c.retired_at === null);
}

export function isMultiplier(value: unknown): value is string {
  if (typeof value !== "string" || !MULTIPLIER.test(value)) return false;
  const n = Number(value);
  return n > 0 && n <= 10;
}

export function isRate(value: unknown): value is string {
  return typeof value === "string" && RATE.test(value);
}

const chars = (text: string) => [...text].length;

function nameProblem(name: string): ReasonProblem | null {
  const trimmed = name.trim();
  if (trimmed === "") return "blank";
  return chars(trimmed) > MAX_TIME_CATEGORY_LENGTH ? "too_long" : null;
}

export type LabourSettingError =
  | { error: "invalid"; field: "name"; problem: ReasonProblem }
  | { error: "time_category_name_taken" }
  | { error: "time_category_normal_kept" }
  | { error: "time_category_kept" };

/** What is wrong with a whole list, or null. */
export function timeCategoriesProblem(
  categories: readonly TimeCategory[],
): LabourSettingError | null {
  for (const c of categories) {
    const problem = nameProblem(c.name);
    if (problem) return { error: "invalid", field: "name", problem };
  }
  const live = liveTimeCategories(categories);
  if (!live.some((c) => c.key === NORMAL_CATEGORY))
    return { error: "time_category_normal_kept" };
  const names = new Set(live.map((c) => c.name.trim().toLowerCase()));
  if (names.size !== live.length) return { error: "time_category_name_taken" };
  return null;
}

/** One row of the list an Admin saves: a key for an existing category, none for a new one. */
export interface TimeCategoryInput {
  key: string | null;
  name: string;
  multiplier: string;
  retired: boolean;
}

export interface LabourSettingInput {
  version: number;
  labour_cost_open: boolean;
  categories: TimeCategoryInput[];
}

function exactKeys(value: Record<string, unknown>, keys: readonly string[]) {
  const have = Object.keys(value);
  return have.length === keys.length && have.every((k) => keys.includes(k));
}

export function parseLabourSettingInput(
  value: unknown,
): LabourSettingInput | null {
  if (
    !isObject(value) ||
    !exactKeys(value, ["version", "labour_cost_open", "categories"])
  )
    return null;
  const { version, labour_cost_open, categories } = value;
  if (
    typeof version !== "number" ||
    !Number.isInteger(version) ||
    version < 0 ||
    typeof labour_cost_open !== "boolean" ||
    !Array.isArray(categories) ||
    categories.length === 0 ||
    categories.length > MAX_TIME_CATEGORIES
  )
    return null;
  const out: TimeCategoryInput[] = [];
  for (const c of categories) {
    if (!isObject(c) || !exactKeys(c, ["key", "name", "multiplier", "retired"]))
      return null;
    if (c.key !== null && (typeof c.key !== "string" || !KEY.test(c.key)))
      return null;
    if (
      typeof c.name !== "string" ||
      c.name.length > 4 * MAX_TIME_CATEGORY_LENGTH ||
      c.name.includes("\0") ||
      !isMultiplier(c.multiplier) ||
      typeof c.retired !== "boolean"
    )
      return null;
    out.push({
      key: c.key,
      name: c.name,
      multiplier: c.multiplier,
      retired: c.retired,
    });
  }
  return { version, labour_cost_open, categories: out };
}

/**
 * The list as it will be saved: names trimmed, newly retired ones stamped,
 * restored ones cleared, new ones given a key. Every category the list had
 * stays on it (`time_category_kept`), and Normal stays live.
 */
export function savedTimeCategories(
  before: readonly TimeCategory[],
  input: readonly TimeCategoryInput[],
  stamp: { by: string; at: string; newKey: () => string },
): TimeCategory[] | LabourSettingError {
  const was = new Map(before.map((c) => [c.key, c]));
  const keys = input.map((c) => c.key).filter((k): k is string => k !== null);
  if (
    new Set(keys).size !== keys.length ||
    keys.some((k) => !was.has(k)) ||
    before.some((c) => !keys.includes(c.key))
  )
    return { error: "time_category_kept" };
  for (const c of input) {
    const problem = nameProblem(c.name);
    if (problem) return { error: "invalid", field: "name", problem };
  }
  const saved = input.map((c): TimeCategory => {
    const old = c.key === null ? undefined : was.get(c.key);
    const retired = c.retired
      ? old?.retired_at
        ? { retired_at: old.retired_at, retired_by: old.retired_by }
        : { retired_at: stamp.at, retired_by: stamp.by }
      : { retired_at: null, retired_by: null };
    return {
      key: c.key ?? stamp.newKey(),
      name: c.name.trim(),
      multiplier: String(Number(c.multiplier)),
      ...retired,
    };
  });
  return timeCategoriesProblem(saved) ?? saved;
}

function timeCategoryOf(value: unknown): TimeCategory | null {
  if (!isObject(value)) return null;
  const { key, name, multiplier, retired_at, retired_by } = value;
  if (
    typeof key !== "string" ||
    typeof name !== "string" ||
    !isMultiplier(multiplier)
  )
    return null;
  return {
    key,
    name,
    multiplier,
    retired_at: typeof retired_at === "string" ? retired_at : null,
    retired_by: typeof retired_by === "string" ? retired_by : null,
  };
}

/** A site's setting from its row (or the API), or null when it doesn't read. */
export function parseLabourSetting(value: unknown): LabourSetting | null {
  if (!isObject(value) || !Array.isArray(value.categories)) return null;
  const categories = value.categories.map((item) => {
    const category = timeCategoryOf(item);
    if (category)
      category.name = recordText(
        recordKeyAt(value.name_keys, category.key),
        category.name,
      );
    return category;
  });
  if (categories.some((c) => c === null)) return null;
  return {
    labour_cost_open: value.labour_cost_open === true,
    categories: categories as TimeCategory[],
    version: typeof value.version === "number" ? value.version : 0,
  };
}

// Rates (rules 1 and 4).

export type LabourRateTarget =
  | { kind: "person"; person_id: string }
  | { kind: "site_default" }
  | { kind: "guest_default" };

export interface LabourRateInput {
  target: LabourRateTarget;
  /** Hourly, in the site's currency; null ends the earlier rate from that day. */
  rate: string | null;
  /** YYYY-MM-DD in the site's time zone, today or later. */
  from: string;
}

function isDay(value: unknown): value is string {
  if (typeof value !== "string" || !DAY.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(value);
}

export function parseLabourRateInput(value: unknown): LabourRateInput | null {
  if (!isObject(value) || !exactKeys(value, ["target", "rate", "from"]))
    return null;
  const { target, rate, from } = value;
  if (!isObject(target) || !isDay(from)) return null;
  if (rate !== null && !isRate(rate)) return null;
  if (target.kind === "person") {
    if (
      !exactKeys(target, ["kind", "person_id"]) ||
      typeof target.person_id !== "string" ||
      !UUID.test(target.person_id)
    )
      return null;
    return {
      target: { kind: "person", person_id: target.person_id.toLowerCase() },
      rate,
      from,
    };
  }
  if (
    (target.kind === "site_default" || target.kind === "guest_default") &&
    exactKeys(target, ["kind"])
  )
    return { target: { kind: target.kind }, rate, from };
  return null;
}

/** Today in a time zone, as YYYY-MM-DD. */
export function dayIn(timeZone: string, at: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(at);
  const get = (type: string) => parts.find((p) => p.type === type)?.value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}

// Correcting a category (rule 8).

export interface CategoryCorrection {
  category: string;
  reason: string;
  /** The cost row the Supervisor saw as current: a newer one refuses it. */
  replaces: string;
}

export type CorrectionError = {
  error: "invalid";
  field: "reason";
  problem: ReasonProblem;
};

export function parseCategoryCorrection(
  value: unknown,
): CategoryCorrection | CorrectionError | null {
  if (!isObject(value) || !exactKeys(value, ["category", "reason", "replaces"]))
    return null;
  const { category, reason, replaces } = value;
  if (
    typeof category !== "string" ||
    !KEY.test(category) ||
    typeof replaces !== "string" ||
    !UUID.test(replaces) ||
    typeof reason !== "string"
  )
    return null;
  const trimmed = reason.trim();
  if (trimmed === "")
    return { error: "invalid", field: "reason", problem: "blank" };
  if (chars(trimmed) > MAX_CORRECTION_REASON_LENGTH)
    return { error: "invalid", field: "reason", problem: "too_long" };
  return { category, reason: trimmed, replaces: replaces.toLowerCase() };
}

// Who sees labour money (rule 7).

export interface LabourAccess {
  /** Labour cost and every total that includes it. */
  cost: boolean;
  /** Rates themselves: Managers and Admins only, even on an opened site. */
  rates: boolean;
  /** The "No rate" flag: Admins only (DESIGN.md, #411). */
  no_rate: boolean;
}

/**
 * Rule 7's one test, for every read that carries labour money: Managers and
 * Admins, or anyone who reads the site once its Admin opened labour cost.
 * A guest never does.
 */
export function labourAccess(
  viewer: { roles: readonly Role[]; guest?: boolean },
  siteOpen: boolean,
): LabourAccess {
  const rates = !viewer.guest && viewerMay(viewer, "seeLabourCost");
  return {
    rates,
    cost:
      rates ||
      (siteOpen && !viewer.guest && viewerMay(viewer, "readSiteRecords")),
    no_rate: !viewer.guest && viewerMay(viewer, "setLabourRates"),
  };
}

const LABOUR_VIEWS = ["none", "cost", "missing_rates"] as const;

/** How much of a site's labour cost someone sees, least first. */
export type LabourView = (typeof LABOUR_VIEWS)[number];

export const labourViewOf = ({
  cost,
  no_rate,
}: Pick<LabourAccess, "cost" | "no_rate">): LabourView =>
  cost ? (no_rate ? "missing_rates" : "cost") : "none";

/** Whether `a` shows more of labour than `b`. */
export const seesMoreLabour = (a: LabourView, b: LabourView): boolean =>
  LABOUR_VIEWS.indexOf(a) > LABOUR_VIEWS.indexOf(b);

export const readLabourView = (value: string | null): LabourView | null =>
  LABOUR_VIEWS.find((view) => view === value) ?? null;

/**
 * What lets someone keep a Cost answer: that Hum gave it, how much labour it
 * shows, and the access it was given under. `stamp` is the server's own mark
 * of that access and means nothing by itself; null when Hum didn't say.
 */
export type CostAccess =
  | "refused"
  | { labour: LabourView; stamp: string | null };

/** Whether `a` lets its reader see more than `b` does. */
export const givesMoreCost = (a: CostAccess, b: CostAccess): boolean =>
  a !== "refused" && (b === "refused" || seesMoreLabour(a.labour, b.labour));

// Cost math, in whole cents with half up, so lines add up to the total.

export type RateSource =
  | "person"
  | "guest"
  | "site_default"
  | "guest_default"
  | "none";

/** One row of `work_order_time_cost`, as the server reads it. */
export interface TimeCostRow {
  id: string;
  time_id: string;
  kind: "recorded" | "corrected";
  worked_at: string;
  rate: string | null;
  rate_source: RateSource | null;
  category_key: string | null;
  multiplier: string | null;
  replaces_id: string | null;
  reason: string | null;
  actor_name: string;
  created_by: string;
  created_at: string;
}

/** A decimal money text in whole cents. */
export function hundredths(value: string): bigint {
  const negative = value.startsWith("-");
  const [whole = "0", part = ""] = (negative ? value.slice(1) : value).split(
    ".",
  );
  const abs =
    BigInt(whole || "0") * 100n + BigInt(part.padEnd(2, "0").slice(0, 2));
  return negative ? -abs : abs;
}

/** Decimal text to ten-thousandths (four places), preserving sign. */
export function tenThousandths(value: string): bigint {
  const negative = value.startsWith("-");
  const [whole = "0", part = ""] = (negative ? value.slice(1) : value).split(
    ".",
  );
  const abs =
    BigInt(whole || "0") * 10_000n + BigInt(part.padEnd(4, "0").slice(0, 4));
  return negative ? -abs : abs;
}

/** Round ten-thousandths half up (away from zero) to whole cents, once. */
export function roundTenThousandthsToCents(units: bigint): bigint {
  const sign = units < 0n ? -1n : 1n;
  const abs = units < 0n ? -units : units;
  return sign * ((abs + 50n) / 100n);
}

/** Whole cents as a decimal money text with two places. */
export function money(cents: bigint): string {
  const sign = cents < 0n ? "-" : "";
  const abs = cents < 0n ? -cents : cents;
  return `${sign}${abs / 100n}.${(abs % 100n).toString().padStart(2, "0")}`;
}

const HOUR_MS = 3_600_000n;

/** Hours × rate × multiplier, in cents, half up. */
export function labourCents(ms: number, rate: string, multiplier: string) {
  const num =
    BigInt(Math.round(ms)) * hundredths(rate) * hundredths(multiplier);
  const den = HOUR_MS * 100n;
  return (num * 2n + den) / (2n * den);
}

export function labourMoney(ms: number, rate: string, multiplier: string) {
  return money(labourCents(ms, rate, multiplier));
}

/** The newest row of each entry's chain: what its cost reads now. */
export function currentCosts(
  rows: readonly TimeCostRow[],
): Map<string, TimeCostRow> {
  const replaced = new Set(rows.map((r) => r.replaces_id).filter(Boolean));
  const out = new Map<string, TimeCostRow>();
  for (const r of rows) if (!replaced.has(r.id)) out.set(r.time_id, r);
  return out;
}

/** A correction as the ledger and History show it. */
export interface CategoryChange {
  id: string;
  from_category: string | null;
  from_category_key?: string;
  to_category: string | null;
  reason: string;
  by_name: string;
  at: string;
  /** Only with labour access: the replaced row's multiplier and what it cost. */
  from_multiplier?: string;
  from_cost?: string | null;
}

export interface LabourLine {
  person_id: string;
  person_name: string;
  started_at: string;
  /** Null while the timer runs. */
  ended_at: string | null;
  manual: boolean;
  ms: number;
  /** The entry whose category a Supervisor corrects; null while running. */
  time_id: string | null;
  /** The cost row a correction replaces; null while running. */
  cost_id: string | null;
  category: { key: string; name: string; multiplier: string } | null;
  /** Oldest first; the original stays in history (rule 8). */
  corrections: CategoryChange[];
  /** Only with labour access. */
  rate?: string;
  cost?: string | null;
  /** Only for Admins: no rate applied, so it costs zero. */
  no_rate?: boolean;
}

export interface WorkOrderLabour {
  currency: string;
  lines: LabourLine[];
  total_ms: number;
  /** Only with labour access; running timers aren't costed yet. */
  total_cost?: string;
  /** Rule 7: this reader's totals leave labour out. */
  excludes_labour: boolean;
}

/**
 * A work order's labour as one reader may see it: each person's stretches
 * from the time sheet, with the category of the stop (or the stretch added
 * by hand) and the rate of the start, both as recorded. Without labour
 * access the lines keep hours, categories and corrections, and no money.
 */
export function workOrderLabour(input: {
  sheet: TimeSheet;
  costs: readonly TimeCostRow[];
  names: ReadonlyMap<string, string>;
  categories: readonly TimeCategory[];
  currency: string;
  access: LabourAccess;
}): WorkOrderLabour {
  const { sheet, costs, names, categories, currency, access } = input;
  const current = currentCosts(costs);
  const nameOf = (key: string | null) =>
    key === null ? null : (categories.find((c) => c.key === key)?.name ?? key);
  const byId = new Map(costs.map((c) => [c.id, c]));
  let totalCents = 0n;
  let totalMs = 0;
  const lines: LabourLine[] = [];
  for (const person of sheet.people) {
    for (const interval of person.intervals) {
      const ms =
        interval.ended_at === null
          ? 0
          : Date.parse(interval.ended_at) - Date.parse(interval.started_at);
      totalMs += ms;
      const rateRow = interval.start_id ? current.get(interval.start_id) : null;
      const categoryRow =
        interval.ended_at !== null && interval.stop_id
          ? current.get(interval.stop_id)
          : null;
      const rate = rateRow?.rate ?? null;
      const corrections: CategoryChange[] = [];
      for (
        let row = categoryRow ?? undefined;
        row?.replaces_id;
        row = byId.get(row.replaces_id)
      ) {
        const previous = byId.get(row.replaces_id);
        const previousKey = previous?.category_key;
        const fromMultiplier = previous?.multiplier ?? null;
        corrections.unshift({
          id: row.id,
          from_category: nameOf(previousKey ?? null),
          ...(previousKey ? { from_category_key: previousKey } : {}),
          to_category: nameOf(row.category_key),
          reason: row.reason ?? "",
          by_name: row.actor_name,
          at: row.created_at,
          ...(access.cost && fromMultiplier !== null
            ? {
                from_multiplier: fromMultiplier,
                from_cost:
                  rate === null
                    ? null
                    : money(labourCents(ms, rate, fromMultiplier)),
              }
            : {}),
        });
      }
      const line: LabourLine = {
        person_id: person.person_id,
        person_name: names.get(person.person_id) ?? "",
        started_at: interval.started_at,
        ended_at: interval.ended_at,
        manual: interval.manual,
        ms,
        time_id: categoryRow?.time_id ?? null,
        cost_id: categoryRow?.id ?? null,
        category:
          categoryRow?.category_key && categoryRow.multiplier
            ? {
                key: categoryRow.category_key,
                name: nameOf(categoryRow.category_key) ?? "",
                multiplier: categoryRow.multiplier,
              }
            : null,
        corrections,
      };
      if (access.cost) {
        const multiplier = categoryRow?.multiplier ?? null;
        const cents =
          rate !== null && multiplier !== null
            ? labourCents(ms, rate, multiplier)
            : null;
        if (cents !== null) totalCents += cents;
        line.cost = cents === null ? null : money(cents);
        if (access.rates && rate !== null) line.rate = rate;
        if (access.no_rate) line.no_rate = rateRow?.rate_source === "none";
      }
      lines.push(line);
    }
  }
  lines.sort((a, b) => Date.parse(a.started_at) - Date.parse(b.started_at));
  return {
    currency,
    lines,
    total_ms: totalMs,
    ...(access.cost ? { total_cost: money(totalCents) } : {}),
    excludes_labour: !access.cost,
  };
}

// A work order's cost (rule 6): labour, parts, services and other cost.

/** One kind of cost on a work order: its amount and how many lines make it. */
export interface CostKind {
  amount: string;
  lines: number;
}

export type DirectPurchaseCostLine = {
  id: string;
  kind: "parts" | "services";
  order_id: string;
  order_code?: string;
  allocated: boolean;
  name: string;
  amount: string;
  units: number;
  recorded_at: string;
};

export function directPurchaseCostLineOf(
  value: unknown,
): DirectPurchaseCostLine | null {
  if (typeof value !== "object" || value === null) return null;
  const {
    id,
    kind,
    order_id,
    order_code,
    allocated,
    name,
    amount,
    units,
    recorded_at,
  } = value as Record<string, unknown>;
  if (
    typeof id !== "string" ||
    (kind !== "parts" && kind !== "services") ||
    typeof order_id !== "string" ||
    typeof allocated !== "boolean" ||
    typeof name !== "string" ||
    typeof amount !== "string" ||
    !/^-?\d+\.\d{2}$/.test(amount) ||
    typeof units !== "number" ||
    !Number.isSafeInteger(units) ||
    units <= 0 ||
    typeof recorded_at !== "string" ||
    !Number.isFinite(Date.parse(recorded_at))
  )
    return null;
  return {
    id,
    kind,
    order_id,
    ...(typeof order_code === "string" && { order_code }),
    allocated,
    name,
    amount,
    units,
    recorded_at,
  };
}

export type StockPartCostLine = {
  id: string;
  kind: "parts";
  returned: boolean;
  name: string;
  quantity: number;
  unit: string;
  issuer: string;
  /** Signed decimal text, up to four decimal places (negative for returns). */
  amount: string;
  recorded_at: string;
};

export function stockPartCostLineOf(value: unknown): StockPartCostLine | null {
  if (typeof value !== "object" || value === null) return null;
  const {
    id,
    kind,
    returned,
    name,
    quantity,
    unit,
    issuer,
    amount,
    recorded_at,
  } = value as Record<string, unknown>;
  if (
    typeof id !== "string" ||
    kind !== "parts" ||
    typeof returned !== "boolean" ||
    typeof name !== "string" ||
    typeof quantity !== "number" ||
    !Number.isFinite(quantity) ||
    quantity <= 0 ||
    typeof unit !== "string" ||
    typeof issuer !== "string" ||
    typeof amount !== "string" ||
    !/^-?\d+\.\d{2,4}$/.test(amount) ||
    typeof recorded_at !== "string" ||
    !Number.isFinite(Date.parse(recorded_at))
  )
    return null;
  return {
    id,
    kind,
    returned,
    name,
    quantity,
    unit,
    issuer,
    amount,
    recorded_at,
  };
}

export function stockPartCostMeta(
  line: Pick<StockPartCostLine, "returned" | "quantity" | "unit" | "issuer">,
): string {
  const quantity = String(line.quantity);
  if (line.issuer)
    return t(
      line.returned
        ? "session.part-issue.costReturned"
        : "session.part-issue.costIssued",
      { quantity, unit: line.unit, issuer: line.issuer },
    );
  return t(
    line.returned
      ? "session.part-issue.costReturnedNoIssuer"
      : "session.part-issue.costIssuedNoIssuer",
    { quantity, unit: line.unit },
  );
}

export function sumDirectPurchaseCosts(
  lines: readonly DirectPurchaseCostLine[],
  kind: DirectPurchaseCostLine["kind"],
) {
  const selected = lines.filter((line) => line.kind === kind);
  return {
    amount: money(
      selected.reduce((sum, line) => sum + hundredths(line.amount), 0n),
    ),
    lines: selected.length,
  };
}

export function sumPartsCost(
  purchases: readonly DirectPurchaseCostLine[],
  stock: readonly StockPartCostLine[],
): CostKind {
  const bought = purchases.filter((line) => line.kind === "parts");
  const totalUnits =
    bought.reduce((sum, line) => sum + tenThousandths(line.amount), 0n) +
    stock.reduce((sum, line) => sum + tenThousandths(line.amount), 0n);
  return {
    amount: money(roundTenThousandthsToCents(totalUnits)),
    lines: bought.length + stock.length,
  };
}

export function sumStockPartCosts(
  stock: readonly StockPartCostLine[],
): CostKind {
  const totalUnits = stock.reduce(
    (sum, line) => sum + tenThousandths(line.amount),
    0n,
  );
  return {
    amount: money(roundTenThousandthsToCents(totalUnits)),
    lines: stock.length,
  };
}

export interface WorkOrderCost {
  purchase_lines?: DirectPurchaseCostLine[];
  part_lines?: StockPartCostLine[];
  currency: string;
  /** Hours for every reader; the amount only with labour access (rule 7). */
  labour: { ms: number; lines: number; amount?: string };
  parts: CostKind;
  services: CostKind;
  other: CostKind;
  /** The kinds this reader may see, added up. */
  total: string;
  /** Rule 7: the total leaves labour out, so labour can't be worked out from it. */
  excludes_labour: boolean;
}

/**
 * A work order's cost from its labour as the reader sees it and its other
 * kinds. Parts and services come from purchasing and stock (milestone 4) and
 * other cost from rule 5; until they exist they are empty, never estimated.
 */
export function workOrderCost(
  labour: WorkOrderLabour,
  kinds: { parts?: CostKind; services?: CostKind; other?: CostKind } = {},
): WorkOrderCost {
  const none: CostKind = { amount: money(0n), lines: 0 };
  const parts = kinds.parts ?? none;
  const services = kinds.services ?? none;
  const other = kinds.other ?? none;
  const labourAmount = labour.excludes_labour ? undefined : labour.total_cost;
  const total = [parts, services, other].reduce(
    (sum, kind) => sum + hundredths(kind.amount),
    labourAmount === undefined ? 0n : hundredths(labourAmount),
  );
  return {
    currency: labour.currency,
    labour: {
      ms: labour.total_ms,
      lines: labour.lines.length,
      ...(labourAmount === undefined ? {} : { amount: labourAmount }),
    },
    parts,
    services,
    other,
    total: money(total),
    excludes_labour: labourAmount === undefined,
  };
}
