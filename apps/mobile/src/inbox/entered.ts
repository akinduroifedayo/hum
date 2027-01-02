import { t } from "@hum/i18n/mobile";
import {
  conflictFieldLabel,
  hoursText,
  isUrgency,
  isWorkType,
  recheckWords,
  urgencyLabels,
  type WasNow,
  workTypeLabels,
} from "@hum/session";
import type { DeviceStore, RefusedChange } from "@hum/sync/device";
import { workOrderCopy } from "../work-orders/copy.ts";

type Held = Pick<DeviceStore, "record">;

/** A record's code and name as this phone holds them, or null: never its id. */
function heldName(store: Held, table: string, id: unknown): string | null {
  const record = typeof id === "string" ? store.record(table, id) : undefined;
  if (!record || record.data.deleted_at) return null;
  const { code, name, title } = record.data;
  const words = [name, title].find((w) => typeof w === "string" && w !== "");
  if (typeof code === "string" && typeof words === "string")
    return t("mobile.inbox.entered.named", { code, name: words });
  return typeof words === "string"
    ? words
    : typeof code === "string"
      ? code
      : null;
}

const row = (field: string, now: unknown): WasNow[] =>
  now === null || now === undefined || now === ""
    ? []
    : [{ field, was: null, now }];

/** A refused follow-up as its form showed it (#1701). */
function followUpLines(
  store: Held,
  fields: RefusedChange["change"]["fields"],
): WasNow[] {
  const label = (field: string) => conflictFieldLabel("work_order", field);
  const plain = (field: string) => row(label(field), fields[field]);
  const hours = (field: string) => {
    const value = fields[field];
    return row(
      label(field),
      typeof value === "number" ? hoursText(value) : value,
    );
  };
  const asset = heldName(store, "asset", fields.asset_id);
  return [
    ...plain("title"),
    ...plain("description"),
    ...row(workOrderCopy.asset, asset),
    ...(asset
      ? []
      : row(
          workOrderCopy.location,
          heldName(store, "location", fields.location_id),
        )),
    ...row(
      workOrderCopy.urgency,
      isUrgency(fields.urgency) ? urgencyLabels[fields.urgency] : null,
    ),
    ...row(
      label("work_type"),
      isWorkType(fields.work_type) ? workTypeLabels[fields.work_type] : null,
    ),
    ...row(
      label("sub_type_id"),
      heldName(store, "work_sub_type", fields.sub_type_id),
    ),
    ...hours("estimated_hours"),
    ...plain("planned_headcount"),
    ...hours("labour_hours_override"),
  ];
}

/**
 * A refused answer to a finding: its step and the job it chose, each only
 * while this phone holds it, and the reason its author typed.
 */
function answerLines(
  store: Held,
  fields: RefusedChange["change"]["fields"],
): WasNow[] {
  const inspection = heldName(store, "work_order", fields.work_order_id);
  const result =
    typeof fields.result_id === "string"
      ? store.record("checklist_result", fields.result_id)
      : undefined;
  return [
    ...row(
      t("mobile.inbox.entered.step"),
      inspection && heldName(store, "checklist_step", result?.data.step_id),
    ),
    ...row(
      conflictFieldLabel("checklist_finding_response", "reason"),
      fields.reason,
    ),
    ...row(
      t("mobile.inbox.entered.workOrder"),
      heldName(store, "work_order", fields.linked_work_order_id),
    ),
  ];
}

/**
 * What the person entered, in the words of the form it was entered on, for
 * the refusals people are sent to from a step (#1701). Undefined for the
 * rest, which list their fields.
 */
export function enteredLines(
  store: Held,
  { table, op, fields }: RefusedChange["change"],
): WasNow[] | undefined {
  if (table === "checklist_finding_recheck")
    return [
      ...row(recheckWords.reading, fields.reading),
      ...row(recheckWords.why, fields.reason),
    ];
  if (table === "checklist_finding_response") return answerLines(store, fields);
  return table === "work_order" &&
    op === "create" &&
    typeof fields.follow_up_step_id === "string"
    ? followUpLines(store, fields)
    : undefined;
}
