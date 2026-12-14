import assert from "node:assert/strict";
import { test } from "node:test";
import { createRecord, withActor } from "@hum/db";
import { parseAgentWithKey } from "@hum/session";
import type { Json } from "@hum/sync";
import {
  noCloseOutRequired,
  readyToSchedule,
  startSyncHarness,
} from "./sync-harness.ts";

// A granted write meets phones that changed the same work order offline
// (#573): it is a server write like a person's, so the sync rules treat it
// the same. The agent's key stays in memory and is never printed.

async function setUp() {
  const h = await startSyncHarness();
  const planner = await h.person("Priya Nair");
  const second = await h.person("Lena Okafor");
  const supervisor = await h.person("Sam Kim");
  const tech = await h.person("Dana Reyes");
  const site = await h.createSite("Dallas Plant 02", [], ["Viewer"]);
  await noCloseOutRequired(h.pool, site.id);
  const made = await withActor(h.pool, h.admin, async (tx) => {
    const member = (person: string, roles: string[]) =>
      createRecord(tx, "site_member", {
        site_id: site.id,
        person_id: person,
        roles,
      });
    await member(planner, ["Planner"]);
    await member(second, ["Planner"]);
    await member(supervisor, ["Supervisor"]);
    await member(tech, ["Technician"]);
    const line = await createRecord(tx, "location", {
      site_id: site.id,
      name: "Line 3",
    });
    const motor = await createRecord(tx, "asset", {
      site_id: site.id,
      name: "Drive Motor M-304",
      location_id: line.id,
    });
    return { line, motor };
  });
  const tokens = {
    admin: (await h.signIn(h.admin)).token,
    planner: (await h.signIn(planner)).token,
    supervisor: (await h.signIn(supervisor)).token,
  };
  const request = async (
    headers: Record<string, string>,
    method: string,
    path: string,
    body?: unknown,
  ) => {
    const res = await h.app.request(`http://hum.test${path}`, {
      method,
      headers: { ...headers, "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    // biome-ignore lint/suspicious/noExplicitAny: test answers vary by route
    return { status: res.status, body: (await res.json()) as any };
  };
  const web = (
    who: keyof typeof tokens,
    method: string,
    path: string,
    body?: unknown,
  ) => request(h.bearer(tokens[who]), method, path, body);
  const added = await web("admin", "POST", "/api/agents", {
    name: "Plant Copilot",
    acts_for_id: null,
    sites: [{ site_id: site.id, roles: ["Planner"] }],
    company_role: null,
  });
  assert.equal(added.status, 201, JSON.stringify(added.body));
  const agent = parseAgentWithKey(added.body);
  const key = { authorization: `Bearer ${agent.key.key}` };
  for (const action of ["planWorkOrders", "editWorkOrders"]) {
    const given = await web(
      "admin",
      "PUT",
      `/api/agents/${agent.agent.id}/grants`,
      { site_id: site.id, action, on: true },
    );
    assert.equal(given.status, 200, JSON.stringify(given.body));
  }
  const write = async (id: string, changes: Record<string, unknown>) => {
    const res = await request(key, "PATCH", `/api/work-orders/${id}`, {
      reason: "The overhaul kit arrives on Monday",
      ...changes,
    });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.ok(res.body.written, "written under grant, not proposed");
  };
  const fields = (over: Record<string, Json> = {}): Record<string, Json> => ({
    asset_id: made.motor.id,
    location_id: made.line.id,
    status: "approved",
    title: "Replace drive belt",
    work_type: "corrective",
    sub_type_id: null,
    description: null,
    estimated_hours: 2.5,
    urgency: "normal",
    ...over,
  });
  return {
    h,
    site,
    planner,
    second,
    supervisor,
    tech,
    agentId: agent.agent.id,
    web,
    write,
    fields,
  };
}

const inbox = (
  store: { records(t: string): { data: Record<string, unknown> }[] },
  id: string,
  route: string,
) =>
  store
    .records("sync_conflict")
    .filter((c) => c.data.record_id === id && c.data.route === route);

test("a two-device offline clash against a granted write: a different value goes to the Conflict Inbox and the same value is no conflict", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const first = await s.h.device(s.planner, "priya-phone");
  const { record_id: id } = first.store.create(
    "work_order",
    s.site.id,
    s.fields(),
  );
  await first.engine.syncUntilDrained();
  const second = await s.h.device(s.second, "lena-phone");
  await second.engine.syncUntilDrained();

  first.store.update("work_order", id, { estimated_hours: 4 });
  second.store.update("work_order", id, { estimated_hours: 6 });
  await s.write(id, { estimated_hours: 6 });
  await first.engine.syncUntilDrained();
  await second.engine.syncUntilDrained();

  assert.deepEqual(
    inbox(first.store, id, "conflict_inbox").map((c) => [
      c.data.field,
      c.data.status,
    ]),
    [["estimated_hours", "open"]],
    "a different value clashes with the agent's",
  );
  // Conflicts sync to the whole site, so who raised each is read on the server.
  const raised = await s.h.pool.query<{
    client_person_id: string;
    server_updated_by: string;
    client_value: unknown;
    server_value: unknown;
  }>(
    `SELECT client_person_id, server_updated_by, client_value, server_value
     FROM sync_conflict WHERE record_id = $1`,
    [id],
  );
  assert.deepEqual(
    raised.rows,
    [
      {
        client_person_id: s.planner,
        server_updated_by: s.agentId,
        client_value: 4,
        server_value: 6,
      },
    ],
    "one conflict, from the different value only",
  );
  const now = await s.h.pool.query<{ estimated_hours: string }>(
    "SELECT estimated_hours FROM work_order WHERE id = $1",
    [id],
  );
  assert.equal(now.rows[0]?.estimated_hours, "6.00");
});

test("a late entry after a granted write goes to review only, and a refused change is kept on the phone", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const phone = await s.h.device(s.planner, "priya-phone");
  const { record_id: id } = phone.store.create(
    "work_order",
    s.site.id,
    s.fields(),
  );
  await phone.engine.syncUntilDrained();
  const techPhone = await s.h.device(s.tech, "dana-phone");
  await techPhone.engine.syncUntilDrained();
  await readyToSchedule(s.h.pool, s.h.admin, id);

  phone.store.update("work_order", id, { estimated_hours: 4 });
  techPhone.store.update("work_order", id, { estimated_hours: 9 });
  await s.write(id, { estimated_hours: 6 });
  for (const [kind, from] of [
    ["plan", "approved"],
    ["schedule", "planned"],
    ["start", "scheduled"],
    ["complete", "in_progress"],
  ] as const) {
    const moved = await s.web(
      "planner",
      "POST",
      `/api/work-orders/${id}/${kind}`,
      { from },
    );
    assert.equal(moved.status, 200, JSON.stringify(moved.body));
  }
  const closed = await s.web(
    "supervisor",
    "POST",
    `/api/work-orders/${id}/close`,
    { from: "complete" },
  );
  assert.equal(closed.status, 200, JSON.stringify(closed.body));

  await phone.engine.syncUntilDrained();
  assert.equal(inbox(phone.store, id, "conflict_inbox").length, 0);
  const late = inbox(phone.store, id, "review_queue");
  assert.equal(late.length, 1, "a late entry, kept for review only");
  assert.equal(late[0]?.data.late_reason, "closed");

  await techPhone.engine.syncUntilDrained();
  const refused = techPhone.store
    .notApplied()
    .filter((r) => r.change.record_id === id);
  assert.deepEqual(
    refused.map((r) => [r.reason, r.change.op, r.change.fields]),
    [["not_allowed", "update", { estimated_hours: 9 }]],
    "the refused change stays on the phone with its reason",
  );
  const kept = await s.h.pool.query<{ estimated_hours: string }>(
    "SELECT estimated_hours FROM work_order WHERE id = $1",
    [id],
  );
  assert.equal(kept.rows[0]?.estimated_hours, "6.00", "the agent's value");
});
