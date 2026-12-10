import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { createRecord, type RecordFields, withActor } from "@hum/db";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

// Ways into a request (#764, DESIGN.md › Ways into a request from a work
// order or an asset): a decided request shows on its own asset's Activity,
// under `Work`, titled with the work order it went into. A waiting request
// doesn't, a request about a place shows on no asset, and the work order's
// own Activity keeps its titles.

let h: SyncHarness;
const tokens: Record<string, string> = {};
let site = "";
let line = "";
let motor = "";
let pump = "";

const HEX = "c".repeat(64);

// biome-ignore lint/suspicious/noExplicitAny: test answers are read loosely
type Body = any;

async function call(
  who: string,
  method: string,
  path: string,
  body?: unknown,
): Promise<{ status: number; body: Body }> {
  const res = await h.app.request(`http://hum.test${path}`, {
    method,
    headers: {
      ...h.bearer(tokens[who] as string),
      "content-type": "application/json",
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: res.status, body: await res.json() };
}

async function sent(asset: string | null, text: string) {
  const id = randomUUID();
  await withActor(h.pool, `request:${id}`, (tx) =>
    createRecord(tx, "request", {
      id,
      site_id: site,
      asset_id: asset,
      location_id: line,
      description: text,
      token_hash: createHash("sha256").update(randomUUID()).digest("hex"),
      device_hash: HEX,
      ip_hash: HEX,
    }),
  );
  return id;
}

async function decide(id: string, body: unknown) {
  const res = await call(
    "planner",
    "POST",
    `/api/requests/${id}/decision`,
    body,
  );
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body;
}

async function codeOf(order: string): Promise<string> {
  const res = await call("planner", "GET", `/api/work-orders/${order}`);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body.work_order.code as string;
}

const activity = (who: string, table: string, record: string, kind = "") =>
  call(
    who,
    "GET",
    `/api/sites/${site}/audit?table=${table}&record=${record}${kind ? `&activity=${kind}` : ""}`,
  );

const decisions = (body: Body) =>
  (body.entries as Body[]).filter((e) => e.request !== undefined);

let approved = "";
let merged = "";
let rejected = "";
let waiting = "";
let placeOnly = "";
let newOrder = "";
let openOrder = "";

before(async () => {
  h = await startSyncHarness();
  site = (await h.createSite("Dallas Plant 03", [])).id;
  for (const [key, name, roles] of [
    ["planner", "Priya Nair", ["Planner"]],
    ["viewer", "Vic Viewer", ["Viewer"]],
  ] as const) {
    const person = await h.person(name);
    tokens[key] = (await h.signIn(person)).token;
    await withActor(h.pool, h.admin, (tx) =>
      createRecord(tx, "site_member", {
        site_id: site,
        person_id: person,
        roles,
      }),
    );
  }
  ({ line, motor, pump } = await withActor(h.pool, h.admin, async (tx) => {
    const org = (
      await tx.client.query("SELECT organisation_id FROM site WHERE id = $1", [
        site,
      ])
    ).rows[0].organisation_id;
    const type = await createRecord<RecordFields>(tx, "asset_type", {
      organisation_id: org,
      name: "Drive motor",
    });
    const place = await createRecord<RecordFields>(tx, "location", {
      site_id: site,
      name: "Line 3",
    });
    const one = await createRecord<RecordFields>(tx, "asset", {
      site_id: site,
      location_id: place.id,
      asset_type_id: type.id,
      name: "Drive Motor M-304",
    });
    const two = await createRecord<RecordFields>(tx, "asset", {
      site_id: site,
      location_id: place.id,
      asset_type_id: type.id,
      name: "Feed Pump P-12",
    });
    return { line: place.id, motor: one.id, pump: two.id };
  }));

  const made = await call("planner", "POST", `/api/sites/${site}/work-orders`, {
    asset_id: pump,
    location_id: null,
    title: "Pump check",
    work_type: "inspection",
    urgency: "normal",
  });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  openOrder = made.body.work_order.id;

  approved = await sent(motor, "Squealing from the drive end.");
  newOrder = randomUUID();
  await decide(approved, {
    kind: "approve",
    work_order_id: newOrder,
    title: "Replace drive-end bearing",
    work_type: "corrective",
    urgency: "high",
  });
  // Merged into the pump's work order: it still shows on the motor.
  merged = await sent(motor, "Housing is hot.");
  await decide(merged, { kind: "merge", work_order_id: openOrder });
  rejected = await sent(motor, "Paint is chipped.");
  await decide(rejected, {
    kind: "reject",
    reason: "Cosmetic, logged for the shutdown",
  });
  waiting = await sent(motor, "Still waiting.");
  // About a place, merged into the pump's work order: on no asset.
  placeOnly = await sent(null, "Puddle under the line.");
  await decide(placeOnly, { kind: "merge", work_order_id: openOrder });
});

after(() => h.close());

describe("request decisions on the asset's Activity (#764)", () => {
  it("shows each decided request on its own asset, titled with the work order, under Work", async () => {
    const res = await activity("planner", "asset", motor);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const shown = decisions(res.body);
    const byId = new Map(shown.map((e) => [e.request.id, e]));
    assert.deepEqual(
      [...byId.keys()].sort(),
      [approved, merged, rejected].sort(),
      "a waiting request isn't there",
    );
    assert.ok(!byId.has(waiting));

    const a = byId.get(approved);
    assert.equal(a.action, `Request approved into ${await codeOf(newOrder)}`);
    assert.equal(a.request.state, "approved");
    assert.equal(a.activityKind, "Work");
    assert.deepEqual(a.fields, []);
    assert.equal(a.reason, null);
    assert.equal(a.actorRole, "Planner");
    assert.ok(!Number.isNaN(Date.parse(a.request.sentAt)));

    const m = byId.get(merged);
    assert.equal(m.action, `Request merged into ${await codeOf(openOrder)}`);
    assert.equal(m.request.state, "merged");

    const r = byId.get(rejected);
    assert.equal(r.action, "Request rejected");
    assert.equal(r.reason, "Cosmetic, logged for the shutdown");
    assert.equal(r.request.state, "rejected");
  });

  it("counts them in All and Work, and the Work filter holds them", async () => {
    const all = await activity("planner", "asset", motor);
    const work = await activity("planner", "asset", motor, "Work");
    assert.equal(work.status, 200, JSON.stringify(work.body));
    assert.equal(decisions(work.body).length, 3);
    assert.equal(all.body.activityCounts.Work, work.body.total);
    assert.ok(all.body.total >= 3);
  });

  it("puts a request about a place on no asset, even merged into a work order about one", async () => {
    const res = await activity("planner", "asset", pump);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.deepEqual(
      decisions(res.body).map((e) => e.request.id),
      [],
      "neither the motor's merged request nor the place request",
    );
  });

  it("gives Location Activity no request decisions", async () => {
    const res = await activity("planner", "location", line);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.deepEqual(decisions(res.body), []);
  });

  it("leaves the work order's own Activity as it was", async () => {
    const res = await activity("planner", "work_order", newOrder);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const entry = (res.body.entries as Body[]).find(
      (e) => e.action === "Request approved into this work order",
    );
    assert.ok(
      entry,
      JSON.stringify(res.body.entries.map((e: Body) => e.action)),
    );
    assert.equal(entry.request, undefined);
  });

  it("shows a Viewer, who may open the request, the same entries", async () => {
    const res = await activity("viewer", "asset", motor);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(decisions(res.body).length, 3);
  });
});

// #827 (DESIGN.md › Read-only request view (#706) › Decided requests): the
// request's own Activity shows its decision as #410's change entry,
// `{name} merged it into {code}`, under Work, with no Was/Now. "This work
// order" stays on the work order's own Activity.
describe("a decided request's own Activity (#827)", () => {
  const own = async (id: string) => {
    const res = await activity("planner", "request", id);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const shown = decisions(res.body);
    assert.equal(
      shown.length,
      1,
      JSON.stringify(res.body.entries.map((e: Body) => e.action)),
    );
    return shown[0];
  };

  it("says who merged it and into which work order, with no diff", async () => {
    const m = await own(merged);
    assert.equal(
      m.action,
      `Priya Nair merged it into ${await codeOf(openOrder)}`,
    );
    assert.equal(m.request.id, merged);
    assert.equal(m.request.state, "merged");
    assert.equal(m.activityKind, "Work");
    assert.deepEqual(m.fields, []);
    assert.equal(m.reason, null);
  });

  it("says the same for an approval and a rejection", async () => {
    const a = await own(approved);
    assert.equal(
      a.action,
      `Priya Nair approved it into ${await codeOf(newOrder)}`,
    );
    assert.equal(a.request.state, "approved");
    const r = await own(rejected);
    assert.equal(r.action, "Priya Nair rejected the request");
    assert.equal(r.request.state, "rejected");
    assert.equal(r.reason, null, "the reason shows in its own card");
    assert.deepEqual(r.fields, []);
  });

  it("gives a waiting request no decision entry", async () => {
    const res = await activity("planner", "request", waiting);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.deepEqual(decisions(res.body), []);
  });

  it("keeps `Request merged into this work order` on the work order", async () => {
    const res = await activity("planner", "work_order", openOrder);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const titles = (res.body.entries as Body[]).map((e) => e.action);
    assert.ok(
      titles.includes("Request merged into this work order"),
      JSON.stringify(titles),
    );
  });
});
