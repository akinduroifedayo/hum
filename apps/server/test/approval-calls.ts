import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRecord, type RecordFields } from "@hum/db";
import {
  type ApprovalItem,
  type ApprovalQueue,
  type AuditEntryView,
  approvalPaths,
  parseApprovalQueue,
  type Role,
  type WorkOrder,
} from "@hum/session";
import type { Change } from "@hum/sync";
import {
  auditIn,
  detailIn,
  errorIn,
  itemIn,
  read,
  receiptsIn,
} from "./approval-answers.ts";
import {
  as,
  h,
  id,
  line,
  make,
  member,
  press,
  rule,
  schedule,
  send,
  site,
  type Who,
  writeAs,
} from "./approval-harness.ts";

export type Caller = Who | Record<string, string>;
export interface Answer {
  what: string;
  status: number;
  body: unknown;
}

export async function ask(
  who: Caller,
  method: string,
  path: string,
  body?: unknown,
): Promise<Answer> {
  const headers = typeof who === "string" ? as(who) : who;
  const { status, body: answer } = await send(headers, method, path, body);
  return { what: `${method} ${path} (${status})`, status, body: answer };
}
export async function good(sent: Promise<Answer>): Promise<Answer> {
  const answer = await sent;
  assert.ok(
    answer.status < 300,
    `${answer.what}: ${JSON.stringify(answer.body)}`,
  );
  return answer;
}
/** `[status, error]`, the error null for a good answer. */
export async function said(sent: Promise<Answer>) {
  const { what, status, body } = await sent;
  return [status, status < 300 ? null : errorIn(what, body)] as const;
}
export const FINE = [200, null] as const;
export const REJECTED = [409, "work_order_approval_rejected"] as const;

export async function someone(name: string, ...roles: Role[]) {
  const person = await member(name, ...roles);
  return { person, by: h.bearer((await h.signIn(person)).token) };
}

export async function latest(order: string) {
  const { rows } = await h.pool.query<{
    id: string;
    state: string;
    end_cause: string | null;
    version: number;
    started: boolean;
    approver_person_id: string | null;
  }>(
    `SELECT id, state, end_cause, version, approver_person_id,
            started_event_id IS NOT NULL AS started
     FROM work_order_approval WHERE work_order_id = $1
     ORDER BY asked_order DESC LIMIT 1`,
    [order],
  );
  return rows[0] ?? assert.fail(`no approval on ${order}`);
}
export const approvalsOn = async (order: string) =>
  (
    await h.pool.query<{ state: string }>(
      "SELECT state FROM work_order_approval WHERE work_order_id = $1 ORDER BY asked_order",
      [order],
    )
  ).rows.map((row) => row.state);

export async function item(
  order: string,
  who: Caller = "Admin",
): Promise<ApprovalItem> {
  const path = approvalPaths.item((await latest(order)).id);
  const { what, body } = await good(ask(who, "GET", path));
  return itemIn(what, body);
}
export async function queue(
  who: Caller,
  scope: ApprovalQueue["scope"] = "me",
  at = site,
): Promise<ApprovalQueue> {
  const { what, body } = await good(
    ask(who, "GET", approvalPaths.queue(at, scope)),
  );
  return read(what, body, parseApprovalQueue);
}
export async function orderAs(who: Caller, order: string): Promise<WorkOrder> {
  const { what, body } = await good(
    ask(who, "GET", `/api/work-orders/${order}`),
  );
  return detailIn(what, body).work_order;
}

/** Decides on the facts as they are now, unless `body` says which were read. */
export async function decide(who: Caller, order: string, body: object) {
  const { facts_version, approval_id } = await item(order);
  return ask(who, "POST", approvalPaths.decision(approval_id), {
    facts_version,
    ...body,
  });
}
export const approve = (who: Caller, order: string) =>
  decide(who, order, { decision: "approved" });
export const reject = (
  who: Caller,
  order: string,
  reason = "Too dear this month",
) => decide(who, order, { decision: "rejected", reason });
export async function reassign(who: Caller, order: string, to: string) {
  const { id: approval, version } = await latest(order);
  return ask(who, "POST", approvalPaths.reassign(approval), {
    version,
    approver_person_id: to,
  });
}
export const submit = (
  order: string,
  rejected: string,
  who: Caller = "Planner",
) =>
  ask(who, "POST", approvalPaths.submitAgain(order), { approval_id: rejected });
export const cancel = (order: string, from = "approved") =>
  ask("Planner", "POST", `/api/work-orders/${order}/cancel`, {
    from,
    reason: "Not needed",
  });
/** Work from a request `sender` sent while signed in, which `planner` accepted. */
export async function fromRequestBy(
  sender: string,
  planner: Caller = "Planner",
): Promise<string> {
  const request = randomUUID();
  await writeAs(sender, (tx) =>
    createRecord(tx, "request", {
      id: request,
      site_id: site,
      asset_id: press,
      location_id: line,
      description: "Seal is leaking",
      token_hash: randomUUID().replaceAll("-", "").repeat(2),
      device_hash: "b".repeat(64),
      ip_hash: "b".repeat(64),
    }),
  );
  const order = randomUUID();
  await good(
    ask(planner, "POST", `/api/requests/${request}/decision`, {
      kind: "approve",
      work_order_id: order,
      title: "Replace press seal",
      work_type: "corrective",
      urgency: "normal",
    }),
  );
  return order;
}

export const begin = (who: Caller, order: string) =>
  ask(who, "POST", `/api/work-orders/${order}/start`, { from: "scheduled" });

/** Scheduled work with the Technician on it, rejected before anyone else hears. */
export async function rejectedWork(over: object = {}) {
  await rule("Big jobs");
  const order = await make(over);
  await schedule(order);
  assert.deepEqual(await said(reject("Manager", order)), FINE);
  return { order, approval: (await latest(order)).id };
}

/** Real sync push; `[outcome, detail]` of its one change. */
export async function pushed(who: Caller, over: Partial<Change>) {
  const change = {
    change_id: randomUUID(),
    table: "work_order",
    site_id: site,
    op: "command",
    fields: {},
    base: {},
    made_at: new Date().toISOString(),
    ...over,
  };
  const { what, body } = await good(
    ask(who, "POST", "/api/sync/push", { changes: [change] }),
  );
  const [receipt] = receiptsIn(what, body);
  if (!receipt) assert.fail(`${what}: no receipt`);
  return [receipt.outcome, receipt.detail] as const;
}
export const startByPhone = (
  who: Caller,
  order: string,
  over: Partial<Change> = { made_offline: true },
) =>
  pushed(who, {
    record_id: order,
    fields: { kind: "start", from: "scheduled" },
    ...over,
  });

export const peopleTold = async (approval: string) =>
  (
    await h.pool.query<{ person_id: string }>(
      "SELECT person_id FROM work_order_approval_told WHERE approval_id = $1 ORDER BY told_at",
      [approval],
    )
  ).rows.map((row) => row.person_id);

/** A work order's Activity, newest first, about its approvals. */
export async function activity(order: string): Promise<AuditEntryView[]> {
  const path = `/api/sites/${site}/audit?${new URLSearchParams({ table: "work_order", record: order })}`;
  const { what, body } = await good(ask("Admin", "GET", path));
  return auditIn(what, body).entries.filter((entry) =>
    /approv|reject|(submitted|asked) again/i.test(entry.action),
  );
}

export async function stocked(name: string, price: string | null = "12.50") {
  return writeAs(h.admin, async (tx) => {
    const { rows } = await tx.client.query<{
      organisation_id: string;
      currency: string;
    }>("SELECT organisation_id, currency FROM site WHERE id = $1", [site]);
    const at = rows[0] ?? assert.fail("no site");
    const add = async (table: string, fields: Record<string, unknown>) =>
      (await createRecord<RecordFields>(tx, table, fields)).id;
    const storeroom_id = await add("storeroom", {
      site_id: site,
      name: `${name} room`,
    });
    const part = await add("part", {
      organisation_id: at.organisation_id,
      name,
      stock_unit: "each",
    });
    const bin = await add("part_bin", {
      site_id: site,
      storeroom_id,
      bin_id: await add("storeroom_bin", {
        site_id: site,
        storeroom_id,
        name: "A-1",
      }),
      part_id: part,
    });
    const cost = price
      ? await add("part_site_cost", {
          site_id: site,
          part_id: part,
          currency: at.currency,
          on_hand: "10.000",
          stock_value: String(Number(price) * 10),
          average_cost: price,
          has_cost_basis: true,
        })
      : null;
    return { part, bin, cost };
  });
}
export const reserve = (order: string, bin: string, quantity: number) =>
  writeAs(id("Planner"), async (tx) => {
    const made = await createRecord<RecordFields>(
      tx,
      "work_order_part_reservation",
      {
        id: randomUUID(),
        site_id: site,
        work_order_id: order,
        part_bin_id: bin,
        requested: quantity,
        reserved: quantity,
      },
    );
    return made.id;
  });

export async function lockWaited(count = 1) {
  const until = Date.now() + 10_000;
  while (Date.now() < until) {
    const { rows } = await h.pool.query(
      `SELECT 1 FROM pg_stat_activity
       WHERE datname = current_database() AND wait_event_type = 'Lock'`,
    );
    if (rows.length >= count) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  assert.fail(`fewer than ${count} waited for a lock within 10 seconds`);
}
/** Starts all of `sent` while the work order's row is held, so they meet. */
export async function atOnce<T>(
  order: string,
  sent: readonly (() => Promise<T>)[],
): Promise<T[]> {
  let meeting: Promise<T[]> | undefined;
  await writeAs(h.admin, async (tx) => {
    await tx.client.query("SELECT 1 FROM work_order WHERE id = $1 FOR UPDATE", [
      order,
    ]);
    meeting = Promise.all(sent.map((one) => one()));
    meeting.catch(() => {});
    await lockWaited(sent.length);
  });
  return meeting ?? assert.fail("nothing was sent");
}
