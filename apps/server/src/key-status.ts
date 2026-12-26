import type { WorkOrderStatus } from "@hum/session";

/**
 * Agent keys read the work order status Hum stores as `approved` as
 * `to_plan`, the name people see (#1453). People's sessions and phones keep
 * the stored value, so a phone on an earlier version still syncs. Only the
 * fields named here change: a request's or a purchase's own `approved`, ids
 * and anything typed are left alone. A new read that sends a work order's
 * status to a key needs its fields here.
 */
const STORED = "approved" satisfies WorkOrderStatus;
export const KEY_TO_PLAN = "to_plan";

type Answer = Record<string, unknown>;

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

/** A conflict or late entry about a work order, as `hum_conflict_view` shows it. */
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
    // `state` is the work order's own only on an entry that belongs to one.
    if (!isObject(record) || record.work_order_id === null) return;
    rename(record, "state");
    if (inField(row, "table_name") === "work_order")
      rename(record.current_fields, "status");
  });
  each(body.settled_first, ({ row }) => conflictRow(row));
}

const SYNCED: Readonly<Record<string, (row: unknown) => void>> = {
  work_order: (row) => rename(row, "status"),
  work_order_event: (row) => rename(row, "from_status", "to_status"),
  work_order_hold: (row) => rename(row, "from_status"),
  sync_conflict: conflictRow,
};

const proposal = (view: unknown): void => {
  const record = inField(view, "record");
  if (inField(record, "target") === "work_order") rename(record, "status");
};
const proposals = (body: Answer) => each(body.proposals, proposal);

const ANSWERS: Readonly<Record<string, (body: Answer) => void>> = {
  "/api/sites/:siteId/work-orders": (body) => statuses(body.work_orders),
  "/api/assets/:id/work-orders": (body) => statuses(body.work_orders),
  "/api/work-orders/:id": (body) => {
    rename(body.work_order, "status");
    each(body.events, (event) => rename(event, "from_status", "to_status"));
    each(body.holds, (hold) => rename(hold, "from_status"));
  },
  "/api/sites/:siteId/backlog": (body) => statuses(body.orders),
  "/api/sites/:siteId/backlog/change": (body) => {
    statuses(inField(body.before, "orders"));
    statuses(inField(body.after, "orders"));
  },
  "/api/sites/:siteId/pick-list": (body) => statuses(body.items),
  "/api/sites/:siteId/pms": (body) =>
    each(body.pms, (pm) => rename(pm.open_work_order, "status")),
  "/api/sites/:siteId/pms/:id": (body) =>
    rename(body.open_work_order, "status"),
  "/api/sites/:siteId/conflicts": conflicts,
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
  return new Response(JSON.stringify(body), answer);
}
