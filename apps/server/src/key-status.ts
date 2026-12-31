import {
  isWorkOrderStatus,
  type WorkOrderStatus,
  workOrderStatuses,
} from "@hum/session";
import { isApprovalKind } from "./approval-notices.ts";

/**
 * Agent keys read the work order status Hum stores as `approved` as
 * `to_plan`, the name people see (#1453). People's sessions and phones keep
 * the stored value, because phones on earlier versions send and check it. A
 * new read that sends a work order's status to a key needs its fields here.
 */
const STORED = "approved" satisfies WorkOrderStatus;
const KEY_TO_PLAN = "to_plan";

/** The work order statuses by the names a key sends and reads. */
export const keyWorkOrderStatuses = workOrderStatuses.map((status) =>
  status === STORED ? KEY_TO_PLAN : status,
);

export function storedStatus(name: string): WorkOrderStatus | null {
  if (name === KEY_TO_PLAN) return STORED;
  return isWorkOrderStatus(name) && name !== STORED ? name : null;
}

/** The stored statuses a key asked for, or null when any name isn't one a key uses. */
export function askedStatuses(
  names: readonly string[],
): WorkOrderStatus[] | null {
  const asked = names.map(storedStatus);
  return asked.every((status) => status !== null) ? asked : null;
}

type Answer = Record<string, unknown>;

const renamed = (value: unknown): unknown =>
  value === STORED ? KEY_TO_PLAN : value;

/** Approvals and their decisions are people's to read: a key reads neither (#1481, #1488). */
const withoutApproval = (order: unknown): void => {
  if (isObject(order)) delete order.approval;
};

const rename = (record: unknown, ...fields: string[]): void => {
  if (!isObject(record)) return;
  for (const field of fields)
    if (record[field] === STORED) record[field] = KEY_TO_PLAN;
};

const each = (list: unknown, change: (item: Answer) => void): void => {
  if (Array.isArray(list)) for (const item of list) change(item);
};

function isObject(value: unknown): value is Answer {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

const inField = (record: unknown, field: string): unknown =>
  isObject(record) ? record[field] : undefined;

const statuses = (list: unknown) =>
  each(list, (item) => rename(item, "status"));

function conflictRow(row: unknown): void {
  if (!isObject(row) || row.table_name !== "work_order") return;
  rename(row.late_was, "status");
  rename(row.entry_fields, "status", "from");
  if (row.field !== "status") return;
  rename(row, "base_value", "server_value", "client_value", "resolved_value");
  each(row.server_steps, (step) => rename(step, "value"));
}

function conflicts(body: Answer): void {
  each(body.open, ({ row, record }) => {
    conflictRow(row);
    if (
      inField(row, "table_name") === "work_order" &&
      inField(row, "field") === "status"
    )
      rename(record, "value");
  });
  each(body.review, ({ row, record }) => {
    conflictRow(row);
    const workOrderId = inField(record, "work_order_id");
    if (typeof workOrderId === "string") rename(record, "state");
    if (inField(row, "table_name") === "work_order")
      rename(inField(record, "current_fields"), "status");
  });
  each(body.settled_first, ({ row }) => conflictRow(row));
}

const SYNCED: Readonly<Record<string, (row: unknown) => void>> = {
  work_order: (row) => rename(row, "status"),
  work_order_event: (row) => rename(row, "from_status", "to_status"),
  work_order_hold: (row) => rename(row, "from_status"),
  sync_conflict: conflictRow,
};

/** A Backlog chart grouped by status names each group by it: as `key`, or in a pivot row's `path`. */
function groupKeys(value: unknown): void {
  if (Array.isArray(value)) for (const item of value) groupKeys(item);
  if (!isObject(value)) return;
  rename(value, "key");
  if (Array.isArray(value.path)) value.path = value.path.map(renamed);
  for (const inner of Object.values(value)) groupKeys(inner);
}

/** A combined record's status filter names stored statuses; any other field's values are its own. */
function reportSettings(report: unknown): void {
  each(inField(inField(report, "definition"), "combined"), (combined) =>
    each(inField(combined.report, "filters"), (filter) => {
      if (filter.field === "work_order.status" && Array.isArray(filter.is))
        filter.is = filter.is.map(renamed);
    }),
  );
}

const proposal = (view: unknown): void => {
  if (inField(view, "kind") === "status_move") {
    each(inField(view, "rows"), (row) => {
      if (row.field === "status")
        for (const side of ["base", "now", "proposed", "saved"])
          rename(row[side], "value");
    });
    const move = inField(view, "move");
    if (isObject(move) && Array.isArray(move.targets))
      move.targets = move.targets.map((s) => (s === STORED ? KEY_TO_PLAN : s));
  }
  const record = inField(view, "record");
  if (inField(record, "target") === "work_order") rename(record, "status");
};
const proposals = (body: Answer) => each(body.proposals, proposal);

const ANSWERS: Readonly<Record<string, (body: Answer) => void>> = {
  "/api/sites/:siteId/work-orders": (body) => {
    statuses(body.work_orders);
    each(body.work_orders, withoutApproval);
  },
  "/api/assets/:id/work-orders": (body) => {
    statuses(body.work_orders);
    each(body.work_orders, withoutApproval);
  },
  "/api/work-orders/:id": (body) => {
    withoutApproval(body.work_order);
    delete body.approval_asks_on;
    rename(body.work_order, "status");
    each(body.events, (event) => rename(event, "from_status", "to_status"));
    each(body.holds, (hold) => rename(hold, "from_status"));
  },
  "/api/sites/:siteId/approval-rules": (body) => {
    delete body.waiting;
  },
  "/api/sites/:siteId/notification-defaults": (body) => {
    if (Array.isArray(body.events))
      body.events = body.events.filter(
        (event) => !isApprovalKind(String(inField(event, "kind"))),
      );
  },
  "/api/sites/:siteId/backlog": (body) => statuses(body.orders),
  "/api/sites/:siteId/backlog/change": (body) => {
    statuses(inField(body.before, "orders"));
    statuses(inField(body.after, "orders"));
  },
  "/api/sites/:siteId/work-movement/jobs": (body) => statuses(body.jobs),
  "/api/sites/:siteId/work-movement/moves": (body) => statuses(body.moves),
  "/api/sites/:siteId/pick-list": (body) => statuses(body.items),
  "/api/sites/:siteId/pms": (body) =>
    each(body.pms, (pm) => rename(pm.open_work_order, "status")),
  "/api/sites/:siteId/pms/:id": (body) =>
    rename(body.open_work_order, "status"),
  "/api/sites/:siteId/routes": (body) =>
    each(body.routes, (route) => rename(route.open_work_order, "status")),
  "/api/sites/:siteId/routes/:id": (body) =>
    rename(body.open_work_order, "status"),
  "/api/sites/:siteId/conflicts": conflicts,
  "/api/sites/:siteId/reports": (body) => each(body.reports, reportSettings),
  "/api/sites/:siteId/reports/:id": reportSettings,
  "/api/sites/:siteId/reports/:id/numbers": (body) =>
    each(body.results, ({ measure, figures, previous }) => {
      if (measure === "backlog_count" || measure === "backlog_hours")
        groupKeys([figures, previous]);
    }),
  "/api/agent-proposals/:id": (body) => proposal(body.proposal),
  "/api/work-orders/:id/agent-proposals": proposals,
  "/api/assets/:id/agent-proposals": proposals,
  "/api/locations/:id/agent-proposals": proposals,
  "/api/requests/:id/agent-proposals": proposals,
  "/api/public/requests/:token": (body) =>
    rename(body.decision, "work_order_status"),
  "/api/sync/pull": (body) =>
    each(body.pages, (page) =>
      each(page.rows, ({ table, row }) => SYNCED[String(table)]?.(row)),
    ),
};

/** The answer of the route Hono matched, as an agent's key reads it. */
export async function keyAnswer(
  route: string | undefined,
  answer: Response,
): Promise<Response> {
  const change = route === undefined ? undefined : ANSWERS[route];
  if (!change || !answer.ok) return answer;
  const body: unknown = await answer.json();
  if (isObject(body)) change(body);
  const forKey = new Response(JSON.stringify(body), answer);
  forKey.headers.delete("content-length");
  return forKey;
}
