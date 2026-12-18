import { quantityMillis } from "./stock-quantity.ts";

const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

export function partMovementId(value: unknown): string | null {
  return typeof value === "string" && UUID.test(value)
    ? value.toLowerCase()
    : null;
}

function quantityOf(value: unknown) {
  if (typeof value !== "number") return null;
  const millis = quantityMillis(value);
  return Number.isSafeInteger(millis) &&
    Math.abs(millis) < 1e14 &&
    millis / 1000 === value
    ? millis
    : null;
}

function textOf(value: unknown, max: number) {
  return typeof value === "string" &&
    value.trim().length > 0 &&
    value.trim().length <= max &&
    !value.includes("\0")
    ? value.trim()
    : null;
}

export const partIssueFields = [
  "part_bin_id",
  "quantity",
  "work_order_id",
  "checkpoint_id",
  "asset_id",
  "cost_centre",
  "reason",
  "seen_on_hand",
  "serial_number",
] as const;
export const partReturnFields = [
  "issue_id",
  "quantity",
  "seen_returned",
] as const;

export function parsePartMovement(id: unknown, value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const fields = value as Record<string, unknown>;
  const movementId = partMovementId(id);
  const quantity = quantityOf(fields.quantity);
  if (!movementId || quantity === null || quantity <= 0) return null;
  if ("issue_id" in fields) {
    const issue = partMovementId(fields.issue_id);
    const seen = quantityOf(fields.seen_returned);
    if (
      !issue ||
      (fields.seen_returned != null && (seen === null || seen < 0)) ||
      Object.keys(fields).some(
        (field) => !partReturnFields.some((name) => name === field),
      )
    )
      return null;
    return { kind: "return" as const, id: movementId, issue, quantity, seen };
  }
  if (
    Object.keys(fields).some(
      (field) => !partIssueFields.some((name) => name === field),
    )
  )
    return null;
  const bin = partMovementId(fields.part_bin_id);
  const order = partMovementId(fields.work_order_id);
  const checkpoint = partMovementId(fields.checkpoint_id);
  const asset = partMovementId(fields.asset_id);
  const centre = textOf(fields.cost_centre, 120);
  const reason = textOf(fields.reason, 500);
  const serialNumber = textOf(fields.serial_number, 120);
  const seen = quantityOf(fields.seen_on_hand);
  if (
    !bin ||
    [order, asset, centre].filter(Boolean).length !== 1 ||
    (!order && !reason) ||
    (checkpoint && !order) ||
    (fields.work_order_id != null && !order) ||
    (fields.checkpoint_id != null && !checkpoint) ||
    (fields.asset_id != null && !asset) ||
    (fields.cost_centre != null && !centre) ||
    (fields.reason != null && !reason) ||
    (fields.serial_number !== undefined &&
      (!serialNumber || quantity !== 1000)) ||
    (fields.seen_on_hand != null && seen === null)
  )
    return null;
  return {
    kind: "issue" as const,
    id: movementId,
    bin,
    order,
    checkpoint,
    asset,
    centre,
    reason,
    ...(serialNumber && { serialNumber }),
    quantity,
    seen,
  };
}

export type PartMovementInput = NonNullable<
  ReturnType<typeof parsePartMovement>
>;

export function parsePartRecharge(value: unknown) {
  if (typeof value !== "object" || !value || Array.isArray(value)) return null;
  const fields = value as Record<string, unknown>;
  const asset = partMovementId(fields.asset_id);
  const centre = textOf(fields.cost_centre, 120);
  if (Object.keys(fields).length !== 1 || Boolean(asset) === Boolean(centre))
    return null;
  return { asset, centre };
}
