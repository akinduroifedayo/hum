import { createTranslator } from "./index.ts";
import { partUsage } from "./messages/en/part-usage.ts";
import { session } from "./messages/en/session.ts";

export const t = createTranslator({ ...session, ...partUsage });

let toPlanKey: Extract<
  keyof typeof session,
  `session.work-order-lifecycle.workOrderStatusLabels.${"approved" | "to_plan"}`
> = "session.work-order-lifecycle.workOrderStatusLabels.to_plan";

/** Phones keep `Approved` until #1514 renames the status there and removes this. */
export function keepPhoneStatusWord(): void {
  toPlanKey = "session.work-order-lifecycle.workOrderStatusLabels.approved";
}

export function toPlanWord(): string {
  return t(toPlanKey);
}

// These plain catalog messages can be attached to records. Unknown keys from
// a newer server keep their saved wording on an older phone.
type RecordKey = Extract<
  keyof typeof session,
  | "session.records.nameplatePhoto"
  | "session.records.unplacedAssets"
  | "session.records.automaticClose"
  | "session.records.assetRetired"
  | "session.records.routePaused"
  | "session.review.LATE_ENTRY_REOPEN_REASON"
  | `session.work-order-time.DEFAULT_HOLD_REASONS${string}`
  | `session.labour-cost.DEFAULT_TIME_CATEGORIES.${string}`
  | `session.other-cost.DEFAULT_OTHER_COST_CATEGORIES.${string}`
  | `session.close-out.FAILURE.${string}`
  | `session.close-out.ROUTINE.${string}`
  | `session.close-out.DEFAULT_PICK_LISTS.improvement.${string}`
>;

function isRecordKey(key: unknown): key is RecordKey {
  return (
    typeof key === "string" &&
    Object.hasOwn(session, key) &&
    /^(?:session\.records\.(?:automaticClose|assetRetired|routePaused|unplacedAssets|nameplatePhoto)$|session\.review\.LATE_ENTRY_REOPEN_REASON$|session\.work-order-time\.DEFAULT_HOLD_REASONS(?:\.|$)|session\.labour-cost\.DEFAULT_TIME_CATEGORIES\.|session\.other-cost\.DEFAULT_OTHER_COST_CATEGORIES\.|session\.close-out\.(?:FAILURE|ROUTINE|DEFAULT_PICK_LISTS\.improvement)\.)/.test(
      key,
    )
  );
}

export function recordText<T extends string | null>(
  key: unknown,
  fallback: T,
): T | string {
  return isRecordKey(key) ? t(key) : fallback;
}

export function englishRecordText(key: RecordKey): string {
  return session[key];
}

export function recordKeyAt(map: unknown, path: string): unknown {
  return map && typeof map === "object" && Object.hasOwn(map, path)
    ? (map as Record<string, unknown>)[path]
    : undefined;
}
