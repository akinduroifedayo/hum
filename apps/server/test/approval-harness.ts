import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach } from "node:test";
import {
  type ActorTx,
  createRecord,
  type RecordFields,
  removeRecord,
  updateRecord,
  withActor,
} from "@hum/db";
import {
  parseAgentWithKey,
  parseApprovalRules,
  parseIssuedLink,
  parseSiteGuest,
  parseWorkOrderDetail,
  type Role,
  type WaitingApproval,
  type WorkOrderDetail,
} from "@hum/session";
import type { Change, Receipt } from "@hum/sync";
import { REVIEW_UNDO_GRACE_MS } from "../src/undo-time.ts";
import {
  callHeaders,
  noCloseOutRequired,
  readyToSchedule,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

/**
 * One site with a person in each role, an agent and no approval rules, for the
 * approval tests (#1481). Importing it starts the server for the file, and
 * each test begins with rules on and none set up.
 */

export const NAMES = {
  Admin: "Ada Sample",
  Manager: "Grace Sample",
  Supervisor: "Sam Sample",
  Planner: "Priya Sample",
  Technician: "Dana Sample",
} as const;
export type Who = keyof typeof NAMES;

export let h: SyncHarness;
let ahead = 0;
/** The server's clock, moved past the time a person has to undo a decision. */
export const pastUndo = async () => {
  ahead += REVIEW_UNDO_GRACE_MS + 1;
  await h.agentProposals.finalizeDue();
};
export let site = "";
export let line = "";
export let store = "";
export let press = "";
export let shelf = "";
export let agent = "";
export let agentKey = "";
export const people = new Map<Who, string>();
export const tokens = new Map<Who, string>();
export function id(who: Who): string {
  const person = people.get(who);
  assert.ok(person, `${who} is not at the site yet`);
  return person;
}

type Sent = Record<string, unknown>;
const isSent = (value: unknown): value is Sent =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * What an answer holds at `path`, exactly as it was sent. A parser drops what
 * it doesn't know and reads an unclear approval as held, so a test of what is
 * sent, or left out, reads it here.
 */
export function at(body: unknown, ...path: (string | number)[]): unknown {
  let value = body;
  for (const key of path) {
    const held: unknown = Array.isArray(value)
      ? Object.fromEntries(value.entries())
      : value;
    assert.ok(
      isSent(held) && key in held,
      `no ${path.join(".")} in ${JSON.stringify(body)}`,
    );
    value = held[key];
  }
  return value;
}
export function objectAt(body: unknown, ...path: (string | number)[]): Sent {
  const value = at(body, ...path);
  assert.ok(
    isSent(value),
    `${path.join(".")} is no object in ${JSON.stringify(body)}`,
  );
  return value;
}
export function listAt(body: unknown, ...path: (string | number)[]): Sent[] {
  const value = at(body, ...path);
  assert.ok(
    Array.isArray(value) && value.every(isSent),
    `${path.join(".")} is no list of objects in ${JSON.stringify(body)}`,
  );
  return value;
}
export function textAt(body: unknown, ...path: (string | number)[]): string {
  const value = at(body, ...path);
  assert.ok(
    typeof value === "string",
    `${path.join(".")} is no text in ${JSON.stringify(body)}`,
  );
  return value;
}
export const errorOf = (body: unknown) => textAt(body, "error");
/** A record's row among those sent. */
export function rowOf(rows: Sent[], record: string): Sent {
  const row = rows.find((sent) => sent.id === record);
  assert.ok(row, `no ${record} in ${JSON.stringify(rows)}`);
  return row;
}

/** A work order as the apps read it. */
export function detailOf(body: unknown): WorkOrderDetail {
  const detail = parseWorkOrderDetail(body);
  assert.ok(detail, `no work order reads from ${JSON.stringify(body)}`);
  return detail;
}

function isReceipt(value: unknown): value is Receipt {
  if (!isSent(value) || typeof value.change_id !== "string") return false;
  if (value.outcome === "refused")
    return (
      typeof value.reason === "string" &&
      ["string", "undefined"].includes(typeof value.detail)
    );
  return (
    typeof value.record_version === "number" &&
    isSent(value.field_versions) &&
    Array.isArray(value.conflicts) &&
    value.conflicts.every((c) => isSent(c) && typeof c.id === "string") &&
    (value.outcome === "late"
      ? typeof value.review_id === "string"
      : ["applied", "merged", "conflict"].includes(String(value.outcome)))
  );
}
/** The receipt for the one change that was pushed. */
export function receiptOf(body: unknown): Receipt {
  const receipt = at(body, "receipts", 0);
  assert.ok(isReceipt(receipt), `no receipt in ${JSON.stringify(body)}`);
  return receipt;
}
/** How a change went, and why when it was refused. */
export const outcomeOf = (receipt: Receipt) => [
  receipt.outcome,
  receipt.outcome === "refused" ? receipt.detail : undefined,
];

export async function send(
  headers: Record<string, string>,
  method: string,
  path: string,
  body?: unknown,
): Promise<{ status: number; body: unknown }> {
  const res = await h.app.request(`http://hum.test${path}`, {
    method,
    headers: callHeaders(headers),
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: res.status, body: await res.json() };
}
export const as = (who: Who) => h.bearer(tokens.get(who) ?? "");
export const byKey = () => ({ authorization: `Bearer ${agentKey}` });
export const call = (who: Who, method: string, path: string, body?: unknown) =>
  send(as(who), method, path, body);
export async function ok(sent: ReturnType<typeof call>): Promise<unknown> {
  const { status, body } = await sent;
  assert.ok(status < 300, `${status} ${JSON.stringify(body)}`);
  return body;
}

export const rules = async (method: string, path = "", body?: unknown) =>
  parseApprovalRules(
    await ok(
      call("Admin", method, `/api/sites/${site}/approval-rules${path}`, body),
    ),
  );
export async function rule(name: string, over: object = {}): Promise<string> {
  const view = await rules("POST", "", {
    name,
    work_type: null,
    cost_over: null,
    location_id: null,
    asset_id: null,
    approver_person_id: id("Manager"),
    approver_role: null,
    backup_person_id: id("Supervisor"),
    forbid_own_request: false,
    ...over,
  });
  return view.rules.at(-1)?.id ?? "";
}

export const input = (over: object = {}) => ({
  asset_id: press,
  location_id: null,
  title: "Replace press seal",
  work_type: "corrective",
  sub_type_id: null,
  description: null,
  estimated_hours: null,
  urgency: "normal",
  ...over,
});
export async function make(over: object = {}): Promise<string> {
  const made = await ok(
    call("Planner", "POST", `/api/sites/${site}/work-orders`, input(over)),
  );
  return detailOf(made).work_order.id;
}
export const edit = (order: string, changes: object) =>
  ok(call("Planner", "PATCH", `/api/work-orders/${order}`, changes));
export const cost = (order: string, estimated_cost: number | null) =>
  edit(order, { estimated_cost });

/** The approval staff read while it waits: always said, and never only that it is held. */
export async function approvalOf(
  order: string,
  who: Who = "Technician",
): Promise<WaitingApproval | null> {
  const detail = await ok(call(who, "GET", `/api/work-orders/${order}`));
  const { approval } = detailOf(detail).work_order;
  assert.ok(approval !== undefined, "a staff answer says it");
  if (approval !== null && approval.state !== "waiting")
    assert.fail(`staff read all of it: ${JSON.stringify(approval)}`);
  return approval;
}
export const ruleOf = async (order: string) =>
  (await approvalOf(order))?.rule.name ?? null;

/** Every approval the work order has had, oldest first. */
export async function history(order: string) {
  const { rows } = await h.pool.query<{
    rule_name: string;
    state: string;
    end_cause: string | null;
    started: boolean;
  }>(
    `SELECT rule_name, state, end_cause, started_event_id IS NOT NULL AS started
     FROM work_order_approval WHERE work_order_id = $1 ORDER BY created_at, id`,
    [order],
  );
  return rows.map((r) =>
    [r.rule_name, r.state, r.end_cause, r.started && "started"]
      .filter(Boolean)
      .join(" "),
  );
}

export const move = (who: Who, order: string, kind: string, body: object) =>
  call(who, "POST", `/api/work-orders/${order}/${kind}`, body);
export async function schedule(order: string) {
  await edit(order, { lead_id: id("Technician") });
  await ok(move("Planner", order, "plan", { from: "approved" }));
  await readyToSchedule(h.pool, id("Planner"), order);
  await ok(move("Planner", order, "schedule", { from: "planned" }));
}
export const start = (order: string, who: Who = "Technician") =>
  move(who, order, "start", { from: "scheduled" });
export const WAITING = [409, "work_order_waiting_approval"];
export const answer = async (sent: ReturnType<typeof call>) => {
  const { status, body } = await sent;
  return [
    status,
    status < 300 ? detailOf(body).work_order.status : errorOf(body),
  ];
};

export const statusOf = async (order: string) =>
  (
    await h.pool.query<{ status: string }>(
      "SELECT status FROM work_order WHERE id = $1",
      [order],
    )
  ).rows[0]?.status;

export async function push(over: Partial<Change>, who: Who = "Technician") {
  const body = await ok(
    call(who, "POST", "/api/sync/push", {
      changes: [
        {
          change_id: randomUUID(),
          table: "work_order",
          site_id: site,
          op: "command",
          fields: {},
          base: {},
          made_at: new Date().toISOString(),
          ...over,
        },
      ],
    }),
  );
  return receiptOf(body);
}

export const writeAs = <T>(who: string, fn: (tx: ActorTx) => Promise<T>) =>
  withActor(h.appPool, who, fn);

before(async () => {
  h = await startSyncHarness({ now: () => Date.now() + ahead });
  people.set("Admin", h.admin);
  for (const who of ["Manager", "Supervisor", "Planner", "Technician"] as const)
    people.set(who, await h.person(NAMES[who]));
  site = (await h.createSite("Example Mill", [])).id;
  await noCloseOutRequired(h.pool, site);
  await writeAs(h.admin, async (tx) => {
    for (const [who, person] of people)
      if (who !== "Admin")
        await createRecord(tx, "site_member", {
          site_id: site,
          person_id: person,
          roles: [who satisfies Role],
        });
    const place = async (table: string, name: string, over: object = {}) =>
      (
        await createRecord<RecordFields>(tx, table, {
          site_id: site,
          name,
          ...over,
        })
      ).id;
    line = await place("location", "Example Line");
    store = await place("location", "Example Store");
    press = await place("asset", "Example Press", { location_id: line });
    shelf = await place("asset", "Example Shelf", { location_id: store });
  });
  for (const who of people.keys())
    tokens.set(who, (await h.signIn(id(who))).token);
  const added = parseAgentWithKey(
    await ok(
      call("Admin", "POST", "/api/agents", {
        name: "Example Agent",
        acts_for_id: null,
        sites: [{ site_id: site, roles: ["Planner"] }],
        company_role: null,
      }),
    ),
  );
  agent = added.agent.id;
  agentKey = added.key.key;
  await ok(
    call("Admin", "PUT", `/api/agents/${agent}/grants`, {
      site_id: site,
      action: "editWorkOrders",
      on: true,
    }),
  );
});
after(async () => {
  try {
    await eachToldOnce();
  } finally {
    await h?.close();
  }
});

/** Whatever way a test asked or decided, Hum raised one event for it, and none for an end. */
async function eachToldOnce() {
  const { rows } = await h.pool.query<{ approval: string; wrong: string }>(
    `SELECT a.id AS approval, e.kinds::text AS wrong
     FROM work_order_approval a
     LEFT JOIN work_order_approval_decision d ON d.approval_id = a.id
     CROSS JOIN LATERAL (
       SELECT coalesce(array_agg(kind ORDER BY kind)
                FILTER (WHERE kind IN ('approval_waiting', 'approval_approved', 'approval_rejected')), '{}') AS kinds
       FROM hum_event WHERE payload ->> 'approval_id' = a.id::text) e
     WHERE e.kinds <> CASE WHEN d.decision IS NULL THEN ARRAY['approval_waiting']
                           ELSE ARRAY['approval_' || d.decision, 'approval_waiting'] END`,
  );
  assert.deepEqual(rows, [], "each approval is told of once");
}

beforeEach(async () => {
  for (const { id: old } of (await rules("GET")).rules)
    await rules("DELETE", `/${old}`);
  await rules("PATCH", "", { on: true });
});

/** Another person at the site, with nothing else to their name. */
export async function member(name: string, ...roles: Role[]): Promise<string> {
  const person = await h.person(name);
  await writeAs(h.admin, (tx) =>
    createRecord(tx, "site_member", {
      site_id: site,
      person_id: person,
      roles,
    }),
  );
  return person;
}

/** What an Admin does on the People page: new roles, or none to leave the site. */
export async function setRoles(person: string, ...roles: Role[]) {
  const { rows } = await h.pool.query<{ id: string }>(
    `SELECT id FROM site_member
     WHERE site_id = $1 AND person_id = $2 AND deleted_at IS NULL`,
    [site, person],
  );
  const held = rows[0]?.id ?? "";
  await writeAs(h.admin, async (tx) => {
    if (roles.length > 0)
      await updateRecord(tx, "site_member", held, { roles });
    else await removeRecord(tx, "site_member", held);
  });
}

export const endAccess = (person: string) =>
  writeAs(h.admin, (tx) =>
    updateRecord(tx, "person", person, {
      access_ended_at: new Date(),
      access_ended_by: h.admin,
    }),
  );

let guests = 0;
/** A contractor guest on this work order, signed in through their link. */
export async function guestOn(order: string) {
  guests += 1;
  const invited = await ok(
    call("Planner", "POST", `/api/sites/${site}/guests`, {
      name: `Kai Sample ${guests}`,
      email: `kai.${guests}@contractor.example`,
      ends_on: "2099-12-31",
    }),
  );
  const link = parseIssuedLink(at(invited, "link"));
  const { body } = await send({}, "POST", `/api/links/${link.token}`, {
    password: "correct horse battery staple",
    client: "phone",
    device_id: randomUUID(),
  });
  const token = textAt(body, "token");
  const person = parseSiteGuest(at(invited, "guest")).id;
  await edit(order, { assignee_ids: [person] });
  const guest = h.bearer(token);
  return {
    person,
    call: (method: string, path: string, sent?: unknown) =>
      send(guest, method, path, sent),
  };
}
