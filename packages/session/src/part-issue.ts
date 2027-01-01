import { t } from "@hum/i18n/session";
import type { PartUsed } from "./close-out.ts";
import { bool, isObject, str } from "./parse.ts";
import type { PartBinView } from "./parts.ts";

export type PartCharge =
  | { work_order_id: string; checkpoint_id?: string }
  | { asset_id: string; reason: string }
  | { cost_centre: string; reason: string };

export type PartIssueInput = PartCharge & {
  id: string;
  part_bin_id: string;
  quantity: number;
  seen_on_hand?: number;
  serial_number?: string;
};

export interface PartReturnInput {
  id: string;
  quantity: number;
  seen_returned?: number;
}

export type PartRecharge = { asset_id: string } | { cost_centre: string };
export type MovementReviewDecision =
  | { kind: "accept" }
  | { kind: "reject"; reason: string; recharge?: PartRecharge };

export function partRecharge(
  target: "asset" | "centre",
  text: string,
): PartRecharge | null {
  const value = text.trim();
  if (!value || value.includes("\0")) return null;
  if (target === "asset") return { asset_id: value };
  return value.length <= 120 ? { cost_centre: value } : null;
}

export interface PartIssueScope {
  work_order_id?: string;
  part_id?: string;
}

export type PartCostScope =
  | { work_order_id: string }
  | { asset_id: string }
  | { location_id: string };

export interface PartIssueView {
  id: string;
  serial_number?: string;
  site_id: string;
  part_id: string;
  part_bin_id: string;
  quantity: number;
  work_order_id: string | null;
  checkpoint_id: string | null;
  asset_id: string | null;
  location_id: string | null;
  cost_centre: string | null;
  reason: string | null;
  unit_cost: string;
  amount: string;
  currency: string;
  no_cost: boolean;
  awaiting_first_receipt?: boolean;
  made_at: string;
  created_at: string;
  created_by: string;
  returned_quantity: number;
  remaining_quantity: number;
  pending: boolean;
  recharged_asset_id?: string | null;
  recharged_cost_centre?: string | null;
  variance?: string;
  counted_in_id?: string | null;
  receipt_unit_cost?: string | null;
}

export type PartMovement = Omit<
  PartIssueView,
  "returned_quantity" | "remaining_quantity"
> & { issue_id: string | null };

export interface PartCostView {
  currency: string;
  parts_cost: string;
}

export function stockQuantity(text: string): number | null {
  const value = text.trim();
  if (!/^\d+(?:\.\d{1,3})?$/.test(value)) return null;
  const number = Number(value);
  return number > 0 &&
    Number.isSafeInteger(Math.round(number * 1000)) &&
    number < 1e11
    ? number
    : null;
}

export function stockDifference(before: number, quantity: number) {
  return (Math.round(before * 1000) - Math.round(quantity * 1000)) / 1000;
}

export function stepStockQuantity(text: string, delta: -1 | 1) {
  return String(Math.max(0, stockDifference(stockQuantity(text) ?? 0, -delta)));
}

export function partIssueInput(
  id: string,
  bin: PartBinView,
  text: string,
  charge: PartCharge,
): PartIssueInput | null {
  const quantity = stockQuantity(text);
  if (quantity === null) return null;
  if ("reason" in charge) {
    const reason = charge.reason.trim();
    if (!reason || ("asset_id" in charge && !charge.asset_id.trim()))
      return null;
    if ("cost_centre" in charge) {
      const cost_centre = charge.cost_centre.trim();
      if (!cost_centre) return null;
      return {
        id,
        part_bin_id: bin.id,
        quantity,
        cost_centre,
        reason,
        seen_on_hand: bin.on_hand,
      };
    }
    return {
      id,
      part_bin_id: bin.id,
      quantity,
      asset_id: charge.asset_id,
      reason,
      seen_on_hand: bin.on_hand,
    };
  }
  return {
    id,
    part_bin_id: bin.id,
    quantity,
    ...charge,
    seen_on_hand: bin.on_hand,
  };
}

export function partReturnInput(
  id: string,
  issue: Pick<PartIssueView, "remaining_quantity" | "returned_quantity">,
  text: string,
  remaining = issue.remaining_quantity,
): PartReturnInput | null {
  const quantity = stockQuantity(text);
  return quantity === null || quantity > remaining
    ? null
    : { id, quantity, seen_returned: issue.returned_quantity };
}

export function partIssuePath(site: string, scope?: PartIssueScope) {
  const path = `/api/sites/${encodeURIComponent(site)}/part-issues`;
  const query = new URLSearchParams();
  if (scope?.work_order_id) query.set("work_order_id", scope.work_order_id);
  if (scope?.part_id) query.set("part_id", scope.part_id);
  const encoded = query.toString();
  return encoded ? `${path}?${encoded}` : path;
}

export function partReturnPath(site: string, issue: string) {
  return `${partIssuePath(site)}/${encodeURIComponent(issue)}/returns`;
}

export function partCostPath(site: string, scope: PartCostScope) {
  const query = new URLSearchParams(scope);
  return `/api/sites/${encodeURIComponent(site)}/part-costs?${query}`;
}

function object(value: unknown) {
  if (!isObject(value)) throw Error("part_movement");
  return value;
}

function nullable(value: unknown, field: string) {
  return value === null ? null : str(value, field);
}

function number(value: unknown) {
  if (typeof value !== "number" || !Number.isFinite(value))
    throw Error("part_quantity");
  return value;
}

function money(value: unknown, field: string) {
  const amount = str(value, field);
  if (!/^-?\d+\.\d{4}$/.test(amount)) throw Error("part_money");
  return amount;
}

export function parsePartMovement(value: unknown, site: string): PartMovement {
  const row = object(value);
  if (row.site_id !== site) throw Error("part_site");
  return {
    id: str(row.id, "id"),
    site_id: site,
    part_id: str(row.part_id, "part_id"),
    part_bin_id: str(row.part_bin_id, "part_bin_id"),
    issue_id: nullable(row.issue_id, "issue_id"),
    ...(row.serial_number == null
      ? {}
      : { serial_number: str(row.serial_number, "serial_number") }),
    quantity: number(row.quantity),
    work_order_id: nullable(row.work_order_id, "work_order_id"),
    checkpoint_id: nullable(row.checkpoint_id, "checkpoint_id"),
    asset_id: nullable(row.asset_id, "asset_id"),
    location_id: nullable(row.location_id, "location_id"),
    cost_centre: nullable(row.cost_centre, "cost_centre"),
    reason: nullable(row.reason, "reason"),
    unit_cost: money(row.unit_cost, "unit_cost"),
    amount: money(row.amount, "amount"),
    currency: str(row.currency, "currency"),
    no_cost: bool(row.no_cost, "no_cost"),
    made_at: str(row.made_at, "made_at"),
    created_at: str(row.created_at, "created_at"),
    created_by: str(row.created_by, "created_by"),
    pending: bool(row.pending, "pending"),
    ...(row.counted_in_id === undefined
      ? {}
      : { counted_in_id: nullable(row.counted_in_id, "counted_in_id") }),
    ...(row.variance === undefined
      ? {}
      : { variance: money(row.variance, "variance") }),
    ...(row.receipt_unit_cost === undefined
      ? {}
      : {
          receipt_unit_cost:
            row.receipt_unit_cost === null
              ? null
              : money(row.receipt_unit_cost, "receipt_unit_cost"),
        }),
    ...(row.recharged_asset_id === undefined
      ? {}
      : {
          recharged_asset_id: nullable(
            row.recharged_asset_id,
            "recharged_asset_id",
          ),
        }),
    ...(row.recharged_cost_centre === undefined
      ? {}
      : {
          recharged_cost_centre: nullable(
            row.recharged_cost_centre,
            "recharged_cost_centre",
          ),
        }),
  };
}

function parsePartIssue(value: unknown, site: string): PartIssueView {
  const row = object(value);
  const { issue_id: _issueId, ...issue } = parsePartMovement(
    { ...row, issue_id: null },
    site,
  );
  return {
    ...issue,
    ...(row.awaiting_first_receipt === undefined
      ? {}
      : {
          awaiting_first_receipt: bool(
            row.awaiting_first_receipt,
            "awaiting_first_receipt",
          ),
        }),
    returned_quantity: number(row.returned_quantity),
    remaining_quantity: number(row.remaining_quantity),
  };
}

export function showsPartIssueNoCost(issue: PartIssueView) {
  return issue.awaiting_first_receipt ?? issue.no_cost;
}

export function parsePartIssues(
  value: unknown,
  site: string,
  scope: PartIssueScope,
) {
  const { issues } = object(value);
  if (!Array.isArray(issues)) throw Error("part_issues");
  return issues.map((value) => {
    const issue = parsePartIssue(value, site);
    if (
      (scope.work_order_id && scope.work_order_id !== issue.work_order_id) ||
      (scope.part_id && scope.part_id !== issue.part_id)
    )
      throw Error("part_scope");
    return issue;
  });
}

export function parsePartIssueList(
  value: unknown,
  site: string,
  scope: PartIssueScope,
) {
  const issues = parsePartIssues(value, site, scope);
  const projection = object(value).closeout_parts;
  if (projection == null || !scope.work_order_id)
    return { issues, closeout: null };
  const { catalogue_parts, typed_unmatched } = object(projection);
  if (!Array.isArray(catalogue_parts) || !Array.isArray(typed_unmatched))
    throw Error("part_closeout");
  const catalogue = catalogue_parts.map((value: unknown) => {
    const row = object(value);
    return {
      part_id: str(row.part_id, "part_id"),
      name: str(row.name, "name"),
      code: str(row.code, "code"),
      asset_id: nullable(row.asset_id, "asset_id"),
      issued: number(row.issued),
      returned: number(row.returned),
      quantity: number(row.quantity),
    };
  });
  const typed: PartUsed[] = typed_unmatched.map((value: unknown) => {
    const row = object(value);
    return {
      name: str(row.name, "name"),
      quantity: number(row.quantity),
      ...(row.asset_id == null
        ? {}
        : { asset_id: str(row.asset_id, "asset_id") }),
    };
  });
  return { issues, closeout: { catalogue, typed } };
}

export type PartIssueList = ReturnType<typeof parsePartIssueList>;

export function partsCountForCloseOut(issue: PartIssueView) {
  return (
    !issue.pending && !issue.recharged_asset_id && !issue.recharged_cost_centre
  );
}

export function parsePartIssueDetail(value: unknown, site: string, id: string) {
  const body = object(value);
  const issue = parsePartIssue(body.issue, site);
  if (issue.id !== id || !Array.isArray(body.returns))
    throw Error("part_issue_detail");
  const returns = body.returns.map((value: unknown) => {
    const row = parsePartMovement(value, site);
    if (row.issue_id !== issue.id) throw Error("part_issue_return");
    return row;
  });
  return { issue, returns };
}

export function parsePartMovementAnswer(
  value: unknown,
  site: string,
  id: string,
) {
  const body = object(value);
  const issue = parsePartIssue(body.issue, site);
  const movement = parsePartMovement(body.movement, site);
  if (movement.id !== id || (movement.issue_id ?? movement.id) !== issue.id)
    throw Error("part_movement_id");
  return {
    issue,
    movement,
    on_hand: number(body.on_hand),
    needs_count: bool(body.needs_count, "needs_count"),
  };
}

export function parsePartCost(value: unknown): PartCostView {
  const body = object(value);
  return {
    currency: str(body.currency, "currency"),
    parts_cost: money(body.parts_cost, "parts_cost"),
  };
}

export function parsePartIssueError(value: unknown) {
  if (!isObject(value)) return null;
  switch (value.error) {
    case "not_found":
    case "role_refused":
    case "signed_out":
    case "session_ended":
    case "guest_access_ended":
    case "paused":
    case "bad_request":
    case "work_order_locked":
    case "asset_retired":
    case "id_taken":
    case "return_quantity":
    case "part_balance_changed":
      return { error: value.error };
    default:
      return null;
  }
}

export function issuesFromMovements(
  moves: readonly PartMovement[],
  scope: PartIssueScope,
): PartIssueView[] {
  const credits = new Map<string, number>();
  for (const row of moves) {
    if (row.issue_id)
      credits.set(
        row.issue_id,
        (credits.get(row.issue_id) ?? 0) + Math.round(row.quantity * 1000),
      );
  }
  return moves
    .filter(
      (row) =>
        row.issue_id === null &&
        (!scope.work_order_id || row.work_order_id === scope.work_order_id) &&
        (!scope.part_id || row.part_id === scope.part_id),
    )
    .map(({ issue_id: _issueId, ...row }) => {
      const returned_quantity = (credits.get(row.id) ?? 0) / 1000;
      return {
        ...row,
        returned_quantity,
        remaining_quantity: stockDifference(row.quantity, returned_quantity),
      };
    })
    .sort((left, right) => right.made_at.localeCompare(left.made_at));
}

export function chargedAfterReturn(issue: PartIssueView, remaining: number) {
  if (issue.no_cost || remaining <= 0) return 0;
  const unit = BigInt(issue.unit_cost.replace(".", ""));
  const total = BigInt(issue.amount.replace(".", ""));
  const credited =
    (unit * BigInt(Math.round((issue.quantity - remaining) * 1000)) + 500n) /
    1000n;
  return Number(total - credited) / 10000;
}

export function movementMoney(
  currency: string,
  value: number | string,
  locale?: string,
) {
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    maximumFractionDigits: 4,
  }).format(Number(value));
}

export function pendingStockReview(
  fields: Record<string, unknown> | undefined,
) {
  if (!fields) return null;
  const { issue_id, quantity, pending, currency, amount, part_name } = fields;
  if (
    (issue_id !== null && typeof issue_id !== "string") ||
    (typeof quantity !== "string" && typeof quantity !== "number")
  )
    return null;
  const isReturn = typeof issue_id === "string";
  return {
    movement: t(
      isReturn
        ? "session.part-issue.returnedMovement"
        : "session.part-issue.issued",
    ),
    quantity,
    part: typeof part_name === "string" ? part_name : null,
    targetLabel: t(
      isReturn
        ? "session.part-issue.creditTo"
        : "session.part-issue.rechargeTo",
    ),
    chargeLabel: t(
      isReturn
        ? "session.part-issue.pendingCredit"
        : "session.part-issue.pendingCharge",
    ),
    charge:
      pending === true &&
      typeof currency === "string" &&
      /^[A-Z]{3}$/.test(currency) &&
      (typeof amount === "number" || typeof amount === "string") &&
      Number.isFinite(Number(amount))
        ? movementMoney(currency, amount)
        : null,
  };
}

export function movementAmount(quantity: number, unit: string) {
  return t("session.part-issue.quantityUnit", { quantity, unit });
}

export function partMovementRefusal(
  detail: string | null | undefined,
): string | null {
  if (detail === "part_balance_changed")
    return t("session.part-issue.balanceChanged");
  if (detail === "return_quantity") return t("session.part-issue.returnLimit");
  if (detail === "part_recharge_required")
    return t("session.part-issue.rechargeRequired");
  return null;
}
