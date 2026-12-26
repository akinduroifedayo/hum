/**
 * What the invented plant (#1507) and the small installs restored beside it
 * don't store, and why. The suite holds both
 * lists to the database exactly: add an entry only for a type or a value Hum
 * really can't have here, and take it off once the plant stores one.
 */

/** Exported record types still to come, each with who adds them. */
export const PENDING_TYPES: Record<string, string> = {};

/** Each is impossible: Hum refuses it, or nothing writes it. */
const GROUPS: [column: string, values: string[], why: string][] = [
  [
    "work_order.status",
    ["requested"],
    "hum_work_order_rules (0123) starts an order at approved, or in_progress on the spot, and refuses any move to requested",
  ],
  [
    "work_order_event.from_status",
    ["requested"],
    "the trigger hum_work_order_rules lets no order be requested",
  ],
  [
    "work_order_event.to_status",
    ["requested"],
    "the trigger hum_work_order_rules lets no order be requested",
  ],
  [
    "work_order_event.from_status",
    ["cancelled"],
    "hum_work_order_move_allowed (0030) has no move out of cancelled",
  ],
  [
    "agent_proposal.acting_role",
    ["Requester", "Viewer", "Technician", "Team lead"],
    "actingRole (agent-proposals.ts) takes a role that allows the change, and no change an agent may propose is allowed to these",
  ],
  [
    "audit_entry.source",
    ["sensor_feed", "automation_rule"],
    "no server code writes it",
  ],
  [
    "audit_entry.source_by_role",
    [
      "Requester",
      "Viewer",
      "Technician",
      "Team lead",
      "Planner",
      "Storekeeper",
      "Supervisor",
      "Manager",
    ],
    "only an import names who is behind a change, and importRecords is an Admin's alone",
  ],
  [
    "mail_delivery.event",
    ["purchase_request_needs_approval", "purchase_plan_changed"],
    "NOTIFICATION_SETTING_KINDS leaves it out, so nobody can choose email for it",
  ],
  [
    "person.company_role",
    ["Requester"],
    "COMPANY_ROLES leaves it out, so parseRoleChange and the add-person form refuse it",
  ],
  [
    "report_audience.role",
    ["Requester"],
    "audienceHere (report-sharing.ts) refuses a role that can't open reports; the reports seed proves it",
  ],
];

/** Each value Hum allows that the plant doesn't store, as `table.column=value`. */
export const UNSTORED: { state: string; why: string }[] = GROUPS.flatMap(
  ([column, values, why]) =>
    values.map((value) => ({ state: `${column}=${value}`, why })),
);
