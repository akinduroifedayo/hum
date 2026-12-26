import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "node:test";
import type { Role, WorkOrder } from "@hum/session";
import { approvalsWaiting } from "../src/work-order-approvals.ts";
import {
  answer,
  approvalOf,
  call,
  edit,
  endAccess,
  h,
  history,
  input,
  make,
  member,
  ok,
  rule,
  schedule,
  send,
  setRoles,
  site,
  start,
  WAITING,
} from "./approval-harness.ts";

// Who a waiting approval waits for as people and roles change (#1481; Approval
// rules 2 and 11; DESIGN "Setting up the rules", "Where a person decides").

const NOBODY = { waits_for: { kind: "nobody" }, backup: null };

/** Who decides, read as a person on the work order's page would. */
async function decides(order: string) {
  const approval = await approvalOf(order);
  assert.ok(approval);
  const { waits_for, backup } = approval;
  return { waits_for, backup };
}
const named = (person: string, name: string) => ({ id: person, name });
const onlyOne = (person: string, name: string) => ({
  waits_for: { kind: "person", ...named(person, name) },
  backup: null,
});

const change: Record<string, (person: string) => Promise<unknown>> = {
  "holds only Viewer": (person) => setRoles(person, "Viewer"),
  "holds only Requester": (person) => setRoles(person, "Requester"),
  "left the site": (person) => setRoles(person),
  "lost all access": endAccess,
};

let made = 0;
/** An approver, a backup and a rule naming them, all new. */
async function asked(over: object = {}) {
  made += 1;
  const names = [`Approver ${made}`, `Backup ${made}`] as const;
  const approver = await member(names[0], "Manager");
  const backup = await member(names[1], "Team lead");
  await rule("Everything", {
    approver_person_id: approver,
    backup_person_id: backup,
    ...over,
  });
  return { approver, backup, names };
}

for (const [how, leave] of Object.entries(change))
  it(`falls to the backup, then to nobody, when each ${how}`, async () => {
    const { approver, backup, names } = await asked();
    const order = await make();
    assert.deepEqual(await decides(order), {
      waits_for: { kind: "person", ...named(approver, names[0]) },
      backup: named(backup, names[1]),
    });
    await leave(approver);
    assert.deepEqual(await decides(order), onlyOne(backup, names[1]));
    await leave(backup);
    assert.deepEqual(await decides(order), NOBODY);
    const { rows } = await h.pool.query(
      `SELECT approver_person_id, backup_person_id, version
       FROM work_order_approval WHERE work_order_id = $1`,
      [order],
    );
    assert.deepEqual(
      rows,
      [
        {
          approver_person_id: approver,
          backup_person_id: backup,
          version: 1,
        },
      ],
      "who was asked stays on the record",
    );
    await schedule(order);
    assert.deepEqual(await answer(start(order)), WAITING);
  });

it("names the approver alone when only the backup can't decide", async () => {
  const { approver, backup, names } = await asked();
  const order = await make();
  await setRoles(backup, "Viewer");
  assert.deepEqual(await decides(order), onlyOne(approver, names[0]));
});

it("asks a role while anyone holds it, then the backup, then nobody", async () => {
  const holder = await member("Only Storekeeper", "Storekeeper");
  const { backup, names } = await asked({
    approver_person_id: null,
    approver_role: "Storekeeper",
  });
  const order = await make();
  assert.deepEqual(await decides(order), {
    waits_for: { kind: "role", role: "Storekeeper" },
    backup: named(backup, names[1]),
  });
  await setRoles(holder, "Technician");
  assert.deepEqual(await decides(order), onlyOne(backup, names[1]));
  await endAccess(backup);
  assert.deepEqual(await decides(order), NOBODY);
});

/** A work order raised by this person, who can plan while they do. */
async function raisedBy(person: string, ...roles: Role[]): Promise<string> {
  await setRoles(person, "Planner", ...roles);
  const { token } = await h.signIn(person);
  const res = await h.app.request(
    `http://hum.test/api/sites/${site}/work-orders`,
    {
      method: "POST",
      headers: { ...h.bearer(token), "content-type": "application/json" },
      body: JSON.stringify(input({ title: "Paint the guard rail" })),
    },
  );
  const body = (await res.json()) as { work_order: WorkOrder };
  assert.equal(res.status, 201, JSON.stringify(body));
  await setRoles(person, ...roles);
  return body.work_order.id;
}
it("bars a person's own request on top of who has left", async () => {
  const { approver, backup, names } = await asked({ forbid_own_request: true });
  const byApprover = await raisedBy(approver, "Manager");
  const byBackup = await raisedBy(backup, "Team lead");
  assert.deepEqual(await decides(byApprover), onlyOne(backup, names[1]));
  assert.deepEqual(await decides(byBackup), onlyOne(approver, names[0]));
  await setRoles(backup, "Viewer");
  assert.deepEqual(await decides(byApprover), NOBODY);
  await setRoles(backup, "Team lead");
  await setRoles(approver, "Viewer");
  assert.deepEqual(await decides(byBackup), NOBODY);
  assert.deepEqual(await decides(byApprover), onlyOne(backup, names[1]));
});

it("falls to the backup when a role's only holder raised the work", async () => {
  const holder = await member("Lone Storekeeper", "Storekeeper");
  const { backup, names } = await asked({
    approver_person_id: null,
    approver_role: "Storekeeper",
    forbid_own_request: true,
  });
  const order = await raisedBy(holder, "Storekeeper");
  assert.deepEqual(await decides(order), onlyOne(backup, names[1]));
  const second = await member("Second Storekeeper", "Storekeeper");
  assert.deepEqual((await decides(order)).waits_for, {
    kind: "role",
    role: "Storekeeper",
  });
  await setRoles(second);
  await endAccess(backup);
  assert.deepEqual(await decides(order), NOBODY);
});

it("looks up who can decide once for a whole list", async () => {
  await asked();
  const orders = [await make(), await make(), await make()];
  let queries = 0;
  const counted = new Proxy(h.pool, {
    get(pool, key) {
      if (key === "query") queries += 1;
      const value = Reflect.get(pool, key);
      return typeof value === "function" ? value.bind(pool) : value;
    },
  });
  assert.equal((await approvalsWaiting(counted, orders)).size, 3);
  assert.equal(queries, 2, "the approvals, then the site's deciders");
});

/** A contractor guest on this work order, signed in through their link. */
async function guestOn(order: string) {
  made += 1;
  const invited = await ok(
    call("Planner", "POST", `/api/sites/${site}/guests`, {
      name: `Kai Sample ${made}`,
      email: `kai.${made}@contractor.example`,
      ends_on: "2099-12-31",
    }),
  );
  const { body } = await send({}, "POST", `/api/links/${invited.link.token}`, {
    password: "correct horse battery staple",
    client: "phone",
    device_id: randomUUID(),
  });
  assert.ok(body.token, JSON.stringify(body));
  await edit(order, { assignee_ids: [invited.guest.id] });
  const guest = h.bearer(body.token);
  return (method: string, path: string, sent?: unknown) =>
    send(guest, method, path, sent);
}

it("tells a guest nothing of who an approval waits for, in any answer", async () => {
  const { approver, backup, names } = await asked();
  const order = await make();
  await schedule(order);
  const guest = await guestOn(order);
  const path = `/api/work-orders/${order}`;
  const private_ = [approver, backup, ...names, "Everything", '"approval"'];
  const answers = async (
    method: string,
    to: string,
    body?: unknown,
    status = 200,
  ) => {
    const sent = await guest(method, to, body);
    const text = JSON.stringify(sent.body);
    assert.equal(sent.status, status, `${method} ${to} ${text}`);
    for (const word of private_)
      assert.ok(!text.includes(word), `${method} ${to} says ${word}`);
    return sent.body;
  };
  await answers("GET", path);
  await answers("GET", "/api/guest/work-orders");
  await answers("POST", "/api/sync/pull", { cursors: {} });
  const refused = await answers(
    "POST",
    `${path}/start`,
    { from: "scheduled" },
    409,
  );
  assert.deepEqual(refused, { error: "work_order_waiting_approval" });

  const start = (made_offline: boolean) =>
    answers("POST", "/api/sync/push", {
      changes: [
        {
          change_id: randomUUID(),
          table: "work_order",
          record_id: order,
          site_id: site,
          op: "command",
          fields: { kind: "start", from: "scheduled" },
          base: {},
          made_at: new Date().toISOString(),
          made_offline,
        },
      ],
    });
  assert.equal((await start(false)).receipts[0].outcome, "refused");
  assert.equal((await start(true)).receipts[0].outcome, "applied");
  assert.deepEqual(await history(order), ["Everything waiting started"]);

  const timed = await answers("POST", `${path}/time`, { kind: "start" }, 201);
  const read = await answers("GET", path);
  assert.deepEqual(timed.detail ?? timed, read, "as the guest reads it");
  await answers("PATCH", `${path}/close-out`, { note: "Seal replaced" });
  await answers("POST", `${path}/complete`, { from: "in_progress" });
});
