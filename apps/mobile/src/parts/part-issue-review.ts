import { stockDifference, stockQuantity } from "@hum/session";
import type { Json } from "@hum/sync";
import type { DeviceStore, RefusedChange } from "@hum/sync/device";

type BalanceStore = Pick<DeviceStore, "record" | "records">;

export type MovementBalanceReview =
  | { kind: "issue"; onHand: number }
  | { kind: "return"; returned: number; remaining: number };

function numberOf(value: unknown): number | null {
  return (typeof value === "number" || typeof value === "string") &&
    String(value).trim() !== "" &&
    Number.isFinite(Number(value))
    ? Number(value)
    : null;
}

export function movementBalanceReview(
  store: BalanceStore,
  refusal: RefusedChange,
): MovementBalanceReview | null {
  const { change, detail } = refusal;
  if (
    change.table !== "part_movement" ||
    (detail !== "part_balance_changed" && detail !== "return_quantity")
  )
    return null;
  const site = change.site_id;
  if (typeof change.fields.issue_id === "string") {
    const issue = store.record("part_movement", change.fields.issue_id);
    const quantity = numberOf(issue?.data.quantity);
    if (!issue?.version || issue.site_id !== site || quantity === null)
      return null;
    const returned =
      store
        .records("part_movement")
        .filter(
          (row) =>
            row.version > 0 &&
            row.site_id === site &&
            row.data.issue_id === issue.id,
        )
        .reduce(
          (sum, row) =>
            sum + Math.round((numberOf(row.data.quantity) ?? 0) * 1000),
          0,
        ) / 1000;
    return {
      kind: "return",
      returned,
      remaining: stockDifference(quantity, returned),
    };
  }
  const bin = store.record("part_bin", String(change.fields.part_bin_id));
  const onHand = numberOf(bin?.data.on_hand);
  return bin?.site_id === site && onHand !== null
    ? { kind: "issue", onHand }
    : null;
}

export function reviewedMovementFields(
  review: MovementBalanceReview,
  text: string,
): Record<string, Json> | null {
  const quantity = stockQuantity(text);
  if (
    quantity === null ||
    (review.kind === "return" && quantity > review.remaining)
  )
    return null;
  return review.kind === "return"
    ? { quantity, seen_returned: review.returned }
    : { quantity, seen_on_hand: review.onHand };
}
