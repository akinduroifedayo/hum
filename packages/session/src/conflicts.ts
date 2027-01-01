import { perLanguage } from "@hum/i18n";
import { t } from "@hum/i18n/session";
import { isObject } from "./parse.ts";
import { rejectReasonProblem } from "./review.ts";
import type { Action } from "./roles.ts";

/**
 * The Conflict Inbox (#76, DESIGN.md "Conflict Inbox (#57)", Foundation rule
 * 14). A conflict is one `sync_conflict` row; a choice on it is a command
 * sent through sync from the phone and the web alike.
 */

/** Which value a choice keeps: the device's, Hum's, or a corrected one. */
export type Keep = "device" | "server" | "corrected";

export type ConflictCommand =
  | {
      kind: "settle";
      keep: Keep;
      /** With `corrected`: the value that replaces both. */
      value?: unknown;
      /** The field version of the value in Hum the person saw. */
      seen: number;
    }
  /** Takes back the person's own choice (`change_id` carried it) within the undo time. */
  | { kind: "undo"; change_id: string }
  /**
   * Accepts a late entry (#77). `seen` is the record's version the reviewer
   * saw (0 for a record not in Hum yet). Applying fields requires that version.
   */
  | { kind: "accept"; seen: number }
  /** Rejects a late entry with a reason its author sees. */
  | { kind: "reject"; reason: string };

export type ConflictCommandKind = ConflictCommand["kind"];

/** Each command's role table row; settling anyone's conflict is checked on top. */
export const conflictCommandAction = {
  settle: "settleOwnConflict",
  undo: "settleOwnConflict",
  accept: "settleAnyConflict",
  reject: "settleAnyConflict",
} as const satisfies Record<ConflictCommandKind, Action>;

/** Undo shows for 10 seconds (Foundation rule 14). */
export const UNDO_MS = 10_000;

/** The server takes an undo a little longer, for the trip there. */
export const UNDO_GRACE_MS = 30_000;

/**
 * A browser's hold on its Undo time (`POST /api/conflicts/:id/undo-hold`)
 * lapses this long after it was last renewed; the browser renews it every
 * third of that while hover or focus stays.
 */
export const UNDO_HOLD_MS = 15_000;

const KEEPS: readonly Keep[] = ["device", "server", "corrected"];

export function parseConflictCommand(value: unknown): ConflictCommand | null {
  if (!isObject(value)) return null;
  const only = (...keys: string[]) =>
    Object.keys(value).every((k) => k === "kind" || keys.includes(k));
  if (value.kind === "accept")
    return only("seen") &&
      Number.isSafeInteger(value.seen) &&
      (value.seen as number) >= 0
      ? { kind: "accept", seen: value.seen as number }
      : null;
  if (value.kind === "reject")
    return only("reason") &&
      typeof value.reason === "string" &&
      rejectReasonProblem(value.reason) === null
      ? { kind: "reject", reason: value.reason.trim() }
      : null;
  if (value.kind === "undo") {
    const keys = Object.keys(value);
    if (keys.some((k) => k !== "kind" && k !== "change_id")) return null;
    return typeof value.change_id === "string" && value.change_id.length > 0
      ? { kind: "undo", change_id: value.change_id }
      : null;
  }
  if (value.kind !== "settle") return null;
  const { keep, seen } = value;
  if (
    Object.keys(value).some(
      (k) => !["kind", "keep", "value", "seen"].includes(k),
    )
  )
    return null;
  if (!KEEPS.includes(keep as Keep)) return null;
  if (!Number.isSafeInteger(seen) || (seen as number) < 0) return null;
  if ((keep === "corrected") !== "value" in value) return null;
  return keep === "corrected"
    ? { kind: "settle", keep, value: value.value, seen: seen as number }
    : { kind: "settle", keep: keep as Keep, seen: seen as number };
}

/** A step of the field in Hum between the device's base and the clash. */
export interface ServerStep {
  value: unknown;
  /** When Hum recorded it. */
  at: string;
  /** When its device says it was made, if it came from a device. */
  made_at: string | null;
  name: string | null;
  device: "web" | "phone" | null;
}

/** Only that the field needs review: what someone without the details sees. */
export interface ConflictMarker {
  id: string;
  site_id: string;
  table_name: string;
  record_id: string;
  field: string;
  status: "open" | "resolved";
  version: number;
}

export interface ConflictDetail extends ConflictMarker {
  base_value: unknown;
  server_value: unknown;
  client_value: unknown;
  base_field_version: number;
  server_field_version: number;
  server_updated_by: string;
  client_person_id: string;
  client_device_id: string;
  client_name: string | null;
  client_device: "web" | "phone" | null;
  /** The device's clock when the change was made: shown as device time. */
  client_made_at: string | null;
  client_made_offline: boolean;
  /** When Hum received the device's change. */
  client_received_at: string;
  /** When Hum opened the conflict. */
  created_at: string;
  server_steps: ServerStep[];
  resolution: Keep | null;
  resolved_value: unknown;
  resolved_by: string | null;
  resolved_name: string | null;
  resolved_device: "web" | "phone" | null;
  resolved_at: string | null;
  resolved_change_id: string | null;
}

export type ConflictRow =
  | ({ detail: false } & ConflictMarker)
  | ({ detail: true } & ConflictDetail);

const text = (v: unknown): string | null => (typeof v === "string" ? v : null);
const device = (v: unknown): "web" | "phone" | null =>
  v === "web" || v === "phone" ? v : null;

function step(value: unknown): ServerStep | null {
  if (!isObject(value) || typeof value.at !== "string") return null;
  return {
    value: value.value ?? null,
    at: value.at,
    made_at: text(value.made_at),
    name: text(value.name),
    device: device(value.device),
  };
}

/** Compare short printed identifiers without splitting a glyph or changing the saved value. */
export function codeDifference(value: string, other: string) {
  if (
    value === other ||
    !value ||
    !other ||
    !(/^[ -~]+$/.test(value) && /^[ -~]+$/.test(other))
  )
    return null;
  let start = 0;
  while (start < value.length && value[start] === other[start]) start++;
  let end = value.length;
  let last = other.length;
  while (end > start && last > start && value[end - 1] === other[last - 1]) {
    end--;
    last--;
  }
  if (start === end || (start === 0 && end === value.length)) return null;
  return {
    before: value.slice(0, start),
    changed: value.slice(start, end),
    after: value.slice(end),
  };
}

/** A clash's `sync_conflict` row from a pull or `GET /api/sites/:id/conflicts`; null for a late entry (`parseReviewRow`). */
export function parseConflictRow(row: unknown): ConflictRow | null {
  if (!isObject(row) || row.route === "review_queue") return null;
  const { id, site_id, table_name, record_id, field, status, version } = row;
  if (
    typeof id !== "string" ||
    typeof site_id !== "string" ||
    typeof table_name !== "string" ||
    typeof record_id !== "string" ||
    typeof field !== "string" ||
    (status !== "open" && status !== "resolved") ||
    typeof version !== "number"
  )
    return null;
  const marker: ConflictMarker = {
    id,
    site_id,
    table_name,
    record_id,
    field,
    status,
    version,
  };
  if (row.detail !== true) return { detail: false, ...marker };
  const steps = Array.isArray(row.server_steps)
    ? row.server_steps.map(step).filter((s): s is ServerStep => s !== null)
    : [];
  return {
    detail: true,
    ...marker,
    base_value: row.base_value ?? null,
    server_value: row.server_value ?? null,
    client_value: row.client_value ?? null,
    base_field_version: Number(row.base_field_version ?? 0),
    server_field_version: Number(row.server_field_version ?? 0),
    server_updated_by: text(row.server_updated_by) ?? "",
    client_person_id: text(row.client_person_id) ?? "",
    client_device_id: text(row.client_device_id) ?? "",
    client_name: text(row.client_name),
    client_device: device(row.client_device),
    client_made_at: text(row.client_made_at),
    client_made_offline: row.client_made_offline === true,
    client_received_at:
      text(row.client_received_at) ?? text(row.created_at) ?? "",
    created_at: text(row.created_at) ?? "",
    server_steps: steps,
    resolution: KEEPS.includes(row.resolution as Keep)
      ? (row.resolution as Keep)
      : null,
    resolved_value: row.resolved_value ?? null,
    resolved_by: text(row.resolved_by),
    resolved_name: text(row.resolved_name),
    resolved_device: device(row.resolved_device),
    resolved_at: text(row.resolved_at),
    resolved_change_id: text(row.resolved_change_id),
  };
}

/** How a field's corrected value is entered; null: keep one of the two, or edit the field as normal. */
export type Correction = "text" | "date" | "location";

const CORRECTIONS: Record<string, Record<string, Correction>> = {
  location: { name: "text", parent_id: "location" },
  asset: {
    name: "text",
    make: "text",
    model: "text",
    serial_number: "text",
    installed_on: "date",
  },
  work_order: { title: "text", description: "text" },
};

export function correctionFor(table: string, field: string): Correction | null {
  return CORRECTIONS[table]?.[field] ?? null;
}

/** Field names in the words the record uses (GLOSSARY.md). */
const FIELD_LABELS: Record<string, Record<string, string>> = perLanguage(
  () => ({
    checklist_finding_response: { reason: t("session.findings.reason") },
    checklist_finding_recheck: {
      reading: t("session.findings.recheck"),
      reason: t("session.findings.waiverReason"),
    },
    location: {
      name: t("session.conflicts.FIELD_LABELS.location.name"),
      code: t("session.conflicts.FIELD_LABELS.location.code"),
      parent_id: t("session.conflicts.FIELD_LABELS.location.parent_id"),
    },
    asset: {
      name: t("session.conflicts.FIELD_LABELS.asset.name"),
      code: t("session.conflicts.FIELD_LABELS.asset.code"),
      make: t("session.conflicts.FIELD_LABELS.asset.make"),
      model: t("session.conflicts.FIELD_LABELS.asset.model"),
      serial_number: t("session.conflicts.FIELD_LABELS.asset.serial_number"),
      installed_on: t("session.conflicts.FIELD_LABELS.asset.installed_on"),
      asset_type_id: t("session.conflicts.FIELD_LABELS.asset.asset_type_id"),
      field_values: t("session.conflicts.FIELD_LABELS.asset.field_values"),
    },
    work_order: {
      title: t("session.conflicts.FIELD_LABELS.work_order.title"),
      work_type: t("session.conflicts.FIELD_LABELS.work_order.work_type"),
      sub_type_id: t("session.conflicts.FIELD_LABELS.work_order.sub_type_id"),
      description: t("session.conflicts.FIELD_LABELS.work_order.description"),
      estimated_hours: t(
        "session.conflicts.FIELD_LABELS.work_order.estimated_hours",
      ),
      estimated_cost: t(
        "session.conflicts.FIELD_LABELS.work_order.estimated_cost",
      ),
      planned_headcount: t("session.labour.crewSize"),
      labour_hours_override: t("session.labour.override"),
      status: t("session.conflicts.FIELD_LABELS.work_order.status"),
      lead_id: t("session.conflicts.FIELD_LABELS.work_order.lead_id"),
      assignee_ids: t("session.conflicts.FIELD_LABELS.work_order.assignee_ids"),
      crew_id: t("session.conflicts.FIELD_LABELS.work_order.crew_id"),
      scheduled_day: t(
        "session.conflicts.FIELD_LABELS.work_order.scheduled_day",
      ),
      scheduled_shift_id: t(
        "session.conflicts.FIELD_LABELS.work_order.scheduled_shift_id",
      ),
      scheduled_start_time: t(
        "session.conflicts.FIELD_LABELS.work_order.scheduled_start_time",
      ),
    },
    part_bin_count: {
      proposed_adjustment: t(
        "session.conflicts.FIELD_LABELS.part_bin_count.proposed_adjustment",
      ),
      cost_variance: t("session.partUsage.costVariance"),
      reason: t("session.conflicts.FIELD_LABELS.part_bin_count.reason"),
      counted_quantity: t(
        "session.conflicts.FIELD_LABELS.part_bin_count.counted_quantity",
      ),
      counted_at: t("session.conflicts.FIELD_LABELS.part_bin_count.counted_at"),
      movement_quantity: t(
        "session.conflicts.FIELD_LABELS.part_bin_count.movement_quantity",
      ),
    },
    work_order_closeout: {
      problem: t("session.conflicts.FIELD_LABELS.work_order_closeout.problem"),
      cause: t("session.conflicts.FIELD_LABELS.work_order_closeout.cause"),
      remedy: t("session.conflicts.FIELD_LABELS.work_order_closeout.remedy"),
      parts_used: t(
        "session.conflicts.FIELD_LABELS.work_order_closeout.parts_used",
      ),
      note: t("session.conflicts.FIELD_LABELS.work_order_closeout.note"),
      component: t("session.failedComponent.label"),
    },
  }),
);

export function conflictFieldLabel(table: string, field: string): string {
  return FIELD_LABELS[table]?.[field] ?? field;
}

/**
 * One open two-value clash on a record's field (DESIGN.md, On a record,
 * `57-07`): the field's `Needs review · 2 values` mark and its pinned `Two
 * values clashed` row in Activity. Never the values themselves.
 */
export interface FieldReview {
  conflictId: string;
  field: string;
  /** When Hum opened it, only where this person sees the details. */
  createdAt: string | null;
  /** The Inbox item this person may settle it with; null for everyone else. */
  inboxItemId: string | null;
}

/**
 * A record's open clashes in field order, newest first within each field.
 * `settleable` contains the permission-filtered queue's clash IDs.
 */
export function fieldReviewsOf(
  rows: Iterable<ConflictMarker | ConflictDetail>,
  table: string,
  recordId: string,
  settleable: ReadonlySet<string>,
): FieldReview[] {
  const reviews: FieldReview[] = [];
  for (const row of rows) {
    if (
      row.status !== "open" ||
      row.table_name !== table ||
      row.record_id !== recordId
    )
      continue;
    reviews.push({
      conflictId: row.id,
      field: row.field,
      createdAt: "created_at" in row && row.created_at ? row.created_at : null,
      inboxItemId: settleable.has(row.id) ? row.id : null,
    });
  }
  const fields = Object.keys(FIELD_LABELS[table] ?? {});
  const order = (field: string) => {
    const index = fields.indexOf(field);
    return index < 0 ? fields.length : index;
  };
  return reviews.sort(
    (a, b) =>
      order(a.field) - order(b.field) ||
      a.field.localeCompare(b.field) ||
      (b.createdAt ?? "").localeCompare(a.createdAt ?? "") ||
      a.conflictId.localeCompare(b.conflictId),
  );
}

/** The clash a field's mark opens: the newest open one on that field. */
export function fieldReviewFor(
  reviews: readonly FieldReview[],
  field: string,
): FieldReview | undefined {
  return reviews.find((r) => r.field === field);
}

/**
 * A corrected value as the server writes it: text trimmed, blank text as
 * none where the field allows it. Null when it can't be one.
 */
export function correctedValue(
  table: string,
  field: string,
  input: string | null,
): { value: string | null } | null {
  const kind = correctionFor(table, field);
  if (kind === "location") return { value: input };
  const trimmed = (input ?? "").trim();
  if (kind === "date")
    return trimmed === "" || /^\d{4}-\d{2}-\d{2}$/.test(trimmed)
      ? { value: trimmed === "" ? null : trimmed }
      : null;
  if (kind !== "text") return null;
  if (field === "name" || field === "title")
    return trimmed === "" ? null : { value: trimmed };
  return { value: trimmed === "" ? null : trimmed };
}
