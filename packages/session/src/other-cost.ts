import { perLanguage } from "@hum/i18n";
import { recordText, t } from "@hum/i18n/session";
import {
  type CostKind,
  type DirectPurchaseCostLine,
  dayIn,
  hundredths,
  type LabourAccess,
  money,
  type StockPartCostLine,
  sumDirectPurchaseCosts,
  sumPartsCost,
  sumStockPartCosts,
  type WorkOrderLabour,
} from "./labour-cost.ts";
import { isObject } from "./parse.ts";
import { can, type Role } from "./roles.ts";
import {
  hasAssignment,
  isAssignedTo,
  type SiteCrew,
  type WorkOrderPlan,
} from "./schedule.ts";
import type { ReasonProblem } from "./work-order-lifecycle.ts";
import {
  type HoldReason,
  type HoldReasonInput,
  parseHoldReasons,
  parseHoldReasonsInput,
  savedHoldReasons,
} from "./work-order-time.ts";

// Other cost (#416; Labour and other cost rules 5 and 6): one-off lines on a
// work order for money spent outside Hum, the site's list of their
// categories, and cost over a period rolled up an asset or location tree.

/** A site's other-cost category: the hold reasons' shape (key, name, retired). */
export type OtherCostCategory = Omit<HoldReason, "icon_key">;
export type OtherCostCategoryInput = Omit<HoldReasonInput, "icon_key">;

export interface OtherCostCategories {
  categories: OtherCostCategory[];
  /** 0 while the site uses the starters. */
  version: number;
}

export const DEFAULT_OTHER_COST_CATEGORIES: readonly OtherCostCategory[] =
  perLanguage(() =>
    [
      [
        "equipment_hire",
        t("session.other-cost.DEFAULT_OTHER_COST_CATEGORIES.equipment_hire"),
      ],
      ["travel", t("session.other-cost.DEFAULT_OTHER_COST_CATEGORIES.travel")],
      [
        "consumables",
        t("session.other-cost.DEFAULT_OTHER_COST_CATEGORIES.consumables"),
      ],
      ["other", t("session.other-cost.DEFAULT_OTHER_COST_CATEGORIES.other")],
    ].map(([key, name]) => ({
      key: key as string,
      name: name as string,
      retired_at: null,
      retired_by: null,
    })),
  );

export const defaultOtherCostCategories: OtherCostCategories = perLanguage(
  () => ({ categories: [...DEFAULT_OTHER_COST_CATEGORIES], version: 0 }),
);

/** A site's list from its row, or null when it doesn't read. */
export function parseOtherCostCategories(
  value: unknown,
): OtherCostCategories | null {
  if (!isObject(value)) return null;
  const read = parseHoldReasons({ ...value, reasons: value.categories });
  return (
    read && {
      categories: read.reasons.map(
        ({ icon_key: _icon, ...category }) => category,
      ),
      version: read.version,
    }
  );
}

export type OtherCostCategoriesError =
  | { error: "invalid"; field: "name"; problem: ReasonProblem }
  | { error: "other_cost_categories_none_live" }
  | { error: "other_cost_category_name_taken" }
  | { error: "other_cost_category_kept" };

export function parseOtherCostCategoriesInput(
  value: unknown,
): { version: number; categories: OtherCostCategoryInput[] } | null {
  if (!isObject(value) || !exactKeys(value, ["version", "categories"]))
    return null;
  if (
    !Array.isArray(value.categories) ||
    value.categories.some(
      (category) =>
        !isObject(category) || !exactKeys(category, ["key", "name", "retired"]),
    )
  )
    return null;
  const read = parseHoldReasonsInput({
    version: value.version,
    reasons: value.categories,
  });
  return (
    read && {
      version: read.version,
      categories: read.reasons.map(
        ({ icon_key: _icon, ...category }) => category,
      ),
    }
  );
}

/** The list as it will be saved, by the hold reasons' rules (WO rule 9). */
export function savedOtherCostCategories(
  before: readonly OtherCostCategory[],
  input: readonly OtherCostCategoryInput[],
  stamp: { by: string; at: string; newKey: () => string },
): OtherCostCategory[] | OtherCostCategoriesError {
  const saved = savedHoldReasons(
    before.map((category) => ({ ...category, icon_key: null })),
    input.map((category) => ({ ...category, icon_key: null })),
    stamp,
  );
  if (!("error" in saved))
    return saved.map(({ icon_key: _icon, ...category }) => category);
  switch (saved.error) {
    case "invalid":
      return saved;
    case "hold_reason_kept":
      return { error: "other_cost_category_kept" };
    case "hold_reason_name_taken":
      return { error: "other_cost_category_name_taken" };
    case "hold_reasons_none_live":
      return { error: "other_cost_categories_none_live" };
  }
}

// A line (rule 5).

export const MAX_OTHER_COST_DESCRIPTION = 500;
export const MAX_OTHER_COST_REASON = 500;
/** Up to ten whole digits and two places, as the database keeps it. */
const AMOUNT = /^[0-9]{1,10}(\.[0-9]{1,2})?$/;
const KEY = /^[a-z0-9][a-z0-9_-]{0,39}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const chars = (text: string) => [...text].length;

function exactKeys(value: Record<string, unknown>, keys: readonly string[]) {
  const have = Object.keys(value);
  return have.length === keys.length && have.every((k) => keys.includes(k));
}

function textProblem(text: string, max: number): ReasonProblem | null {
  const trimmed = text.trim();
  if (trimmed === "") return "blank";
  return chars(trimmed) > max ? "too_long" : null;
}

function isTime(v: unknown): v is string {
  if (typeof v !== "string") return false;
  const at = new Date(v);
  return !Number.isNaN(at.getTime()) && at.getUTCFullYear() >= 2000;
}

/** What a person adds: the API's body and a sync create's fields alike. */
export interface OtherCostInput {
  description: string;
  /** Decimal text in the site's currency. */
  amount: string;
  category_key: string;
  receipt_media_id: string | null;
  /** When the money was spent, by the device's clock. */
  recorded_at?: string;
}

export type OtherCostInputError = {
  error: "invalid";
  field: "description" | "reason";
  problem: ReasonProblem;
};

function lineFields(value: Record<string, unknown>) {
  const { description, amount, category_key, receipt_media_id } = value;
  if (
    typeof description !== "string" ||
    description.length > 4 * MAX_OTHER_COST_DESCRIPTION ||
    description.includes("\0") ||
    typeof amount !== "string" ||
    !AMOUNT.test(amount) ||
    typeof category_key !== "string" ||
    !KEY.test(category_key) ||
    (receipt_media_id != null &&
      (typeof receipt_media_id !== "string" || !UUID.test(receipt_media_id)))
  )
    return null;
  return {
    description: description.trim(),
    amount,
    category_key,
    receipt_media_id:
      typeof receipt_media_id === "string"
        ? receipt_media_id.toLowerCase()
        : null,
  };
}

export function parseOtherCostInput(
  value: unknown,
): OtherCostInput | OtherCostInputError | null {
  if (!isObject(value)) return null;
  const allowed = [
    "description",
    "amount",
    "category_key",
    "receipt_media_id",
    "recorded_at",
  ];
  if (Object.keys(value).some((k) => !allowed.includes(k))) return null;
  const line = lineFields(value);
  if (!line) return null;
  if (value.recorded_at !== undefined && !isTime(value.recorded_at))
    return null;
  const problem = textProblem(line.description, MAX_OTHER_COST_DESCRIPTION);
  if (problem) return { error: "invalid", field: "description", problem };
  return {
    ...line,
    ...(value.recorded_at !== undefined
      ? { recorded_at: new Date(value.recorded_at).toISOString() }
      : {}),
  };
}

/** A Supervisor's correction: the whole line as it should read, and why. */
export interface OtherCostCorrection {
  /** The row the Supervisor saw as current: a newer one refuses it. */
  replaces: string;
  description: string;
  amount: string;
  category_key: string;
  receipt_media_id: string | null;
  reason: string;
}

export function parseOtherCostCorrection(
  value: unknown,
): OtherCostCorrection | OtherCostInputError | null {
  if (
    !isObject(value) ||
    !exactKeys(value, [
      "replaces",
      "description",
      "amount",
      "category_key",
      "receipt_media_id",
      "reason",
    ])
  )
    return null;
  const line = lineFields(value);
  const { replaces, reason } = value;
  if (
    !line ||
    typeof replaces !== "string" ||
    !UUID.test(replaces) ||
    typeof reason !== "string" ||
    reason.includes("\0")
  )
    return null;
  const problem = textProblem(line.description, MAX_OTHER_COST_DESCRIPTION);
  if (problem) return { error: "invalid", field: "description", problem };
  const why = textProblem(reason, MAX_OTHER_COST_REASON);
  if (why) return { error: "invalid", field: "reason", problem: why };
  return { ...line, replaces: replaces.toLowerCase(), reason: reason.trim() };
}

/** Adding to assigned work also requires being on its plan (role table, #416). */
export function mayAddOtherCostOn(
  plan: Pick<WorkOrderPlan, "lead_id" | "assignee_ids" | "crew_id">,
  personId: string,
  crews: readonly Pick<SiteCrew, "id" | "member_ids">[],
  roles: readonly Role[],
): boolean {
  return (
    roles.some((role) => can(role, "addOtherCost")) &&
    (!hasAssignment(plan) || isAssignedTo(plan, personId, crews))
  );
}

/** One row of `work_order_other_cost`, as the server reads it. */
export interface OtherCostRow {
  id: string;
  work_order_id: string;
  kind: "added" | "corrected";
  description: string;
  amount: string;
  category_key: string;
  category_name: string;
  category_message_key: string | null;
  receipt_media_id: string | null;
  replaces_id: string | null;
  reason: string | null;
  recorded_at: string;
  made_offline: boolean;
  actor_name: string;
  created_by: string;
  created_at: string;
}

/** A correction as the ledger and History show it: what the line was. */
export interface OtherCostChange {
  id: string;
  reason: string;
  by_name: string;
  at: string;
  was: Pick<
    OtherCostRow,
    "description" | "amount" | "category_key" | "category_name"
  > & { receipt_media_id: string | null };
}

/** A line as it reads now, with its history oldest first. */
export interface OtherCostLine {
  /** The line's first row. */
  id: string;
  /** Its newest row: the one a correction replaces. */
  cost_id: string;
  work_order_id: string;
  description: string;
  amount: string;
  category: { key: string; name: string };
  receipt_media_id: string | null;
  recorded_at: string;
  made_offline: boolean;
  added_by: string;
  added_by_name: string;
  corrections: OtherCostChange[];
}

/** Each line's newest row, the original kept in its history (rule 5). */
export function otherCostLines(rows: readonly OtherCostRow[]): OtherCostLine[] {
  const next = new Map<string, OtherCostRow>();
  for (const r of rows) if (r.replaces_id) next.set(r.replaces_id, r);
  const lines: OtherCostLine[] = [];
  for (const first of rows) {
    if (first.kind !== "added") continue;
    let current = first;
    const corrections: OtherCostChange[] = [];
    for (let row = next.get(first.id); row; row = next.get(row.id)) {
      corrections.push({
        id: row.id,
        reason: row.reason ?? "",
        by_name: row.actor_name,
        at: row.created_at,
        was: {
          description: current.description,
          amount: current.amount,
          category_key: current.category_key,
          category_name: recordText(
            current.category_message_key,
            current.category_name,
          ),
          receipt_media_id: current.receipt_media_id,
        },
      });
      current = row;
    }
    lines.push({
      id: first.id,
      cost_id: current.id,
      work_order_id: first.work_order_id,
      description: current.description,
      amount: current.amount,
      category: {
        key: current.category_key,
        name: recordText(current.category_message_key, current.category_name),
      },
      receipt_media_id: current.receipt_media_id,
      recorded_at: first.recorded_at,
      made_offline: first.made_offline,
      added_by: first.created_by,
      added_by_name: first.actor_name,
      corrections,
    });
  }
  return lines.sort(
    (a, b) =>
      Date.parse(a.recorded_at) - Date.parse(b.recorded_at) ||
      a.id.localeCompare(b.id),
  );
}

/** The lines as one kind of a work order's cost (rule 6). */
export function otherCostKind(lines: readonly OtherCostLine[]): CostKind {
  return {
    amount: money(lines.reduce((sum, l) => sum + hundredths(l.amount), 0n)),
    lines: lines.length,
  };
}

// Cost over a period (rule 6): an asset's or a location's tree.

export interface PeriodCost {
  currency: string;
  /** Days in the site's time zone, both included. */
  from: string;
  to: string;
  /** Hours for every reader; the amount only with labour access (rule 7). */
  labour: { ms: number; lines: number; amount?: string };
  parts: CostKind;
  services: CostKind;
  other: CostKind;
  /** Charged to an asset directly (parts rule 3, WO rule 18). */
  direct: CostKind;
  /** The kinds this reader may see, added up. */
  total: string;
  /** Rule 7: the total leaves labour out, so labour can't be worked out from it. */
  excludes_labour: boolean;
  work_orders: number;
}

/**
 * The cost of some work orders in a period: finished labour by the day it
 * started and other cost by the day it was spent, in the site's time zone.
 * Parts, services and direct charges have no records yet (milestone 4), so
 * they are zero, never estimated.
 */
export function costInPeriod(input: {
  currency: string;
  timeZone: string;
  from: string;
  to: string;
  access: Pick<LabourAccess, "cost">;
  workOrders: readonly {
    labour: WorkOrderLabour;
    other: readonly OtherCostLine[];
    purchases?: readonly DirectPurchaseCostLine[];
    stockParts?: readonly StockPartCostLine[];
  }[];
  directParts?: readonly StockPartCostLine[];
}): PeriodCost {
  const { timeZone, from, to, access } = input;
  const within = (at: string) => {
    const day = dayIn(timeZone, new Date(at));
    return day >= from && day <= to;
  };
  let ms = 0;
  let labourLines = 0;
  let labourCents = 0n;
  const other: OtherCostLine[] = [];
  const purchases: DirectPurchaseCostLine[] = [];
  const stock: StockPartCostLine[] = [];
  let counted = 0;
  for (const order of input.workOrders) {
    let touched = false;
    for (const line of order.labour.lines) {
      if (line.ended_at === null || !within(line.started_at)) continue;
      touched = true;
      ms += line.ms;
      labourLines += 1;
      if (access.cost && line.cost) labourCents += hundredths(line.cost);
    }
    for (const line of order.other) {
      if (!within(line.recorded_at)) continue;
      touched = true;
      other.push(line);
    }
    for (const line of order.purchases ?? []) {
      if (!within(line.recorded_at)) continue;
      touched = true;
      purchases.push(line);
    }
    for (const line of order.stockParts ?? []) {
      if (!within(line.recorded_at)) continue;
      touched = true;
      stock.push(line);
    }
    if (touched) counted += 1;
  }
  const directStock = (input.directParts ?? []).filter((line) =>
    within(line.recorded_at),
  );
  const otherKind = otherCostKind(other);
  const parts = sumPartsCost(purchases, [...stock, ...directStock]);
  const services = sumDirectPurchaseCosts(purchases, "services");
  const direct = sumStockPartCosts(directStock);
  const total =
    hundredths(parts.amount) +
    hundredths(services.amount) +
    hundredths(otherKind.amount) +
    (access.cost ? labourCents : 0n);
  return {
    currency: input.currency,
    from,
    to,
    labour: {
      ms,
      lines: labourLines,
      ...(access.cost ? { amount: money(labourCents) } : {}),
    },
    parts,
    services,
    other: otherKind,
    direct,
    total: money(total),
    excludes_labour: !access.cost,
    work_orders: counted,
  };
}
