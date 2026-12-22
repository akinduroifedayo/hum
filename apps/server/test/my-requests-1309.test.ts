import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  type LabelRef,
  labelToken,
  type MyRequest,
  parseMyRequests,
  parseRequestCodes,
  type Role,
} from "@hum/session";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

type Who = "requester" | "coworker" | "planner" | "viewer" | "outsider";

const roles: Record<Exclude<Who, "outsider">, Role> = {
  requester: "Requester",
  coworker: "Requester",
  planner: "Planner",
  viewer: "Viewer",
};

let h: SyncHarness;
let site: string;
let packer: LabelRef;
let hall: LabelRef;
let pausedBay: LabelRef;
let retired: LabelRef;
let addresses = 0;
const people = {} as Record<Who, string>;
const tokens = {} as Record<Who, string>;
const members = {} as Record<Exclude<Who, "outsider">, string>;

async function call(
  who: Who | null,
  method: string,
  path: string,
  body?: unknown,
) {
  const res = await h.app.request(
    `http://hum.test${path}`,
    {
      method,
      headers: {
        ...(who ? h.bearer(tokens[who]) : {}),
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    },
    { incoming: { socket: { remoteAddress: `192.0.2.${++addresses}` } } },
  );
  const text = await res.text();
  return {
    status: res.status,
    cache: res.headers.get("cache-control"),
    text,
    body: JSON.parse(text) as unknown,
  };
}

const path = () => `/api/sites/${site}/my-requests`;

async function mine(who: Who = "requester") {
  const res = await call(who, "GET", path());
  assert.equal(res.status, 200, res.text);
  return parseMyRequests(res.body, site);
}

async function one(id: string): Promise<MyRequest> {
  const found = (await mine()).requests.find((r) => r.id === id);
  assert.ok(found, `request ${id} is listed`);
  return found;
}

async function sent(description: string, who: Who = "requester") {
  const id = randomUUID();
  const res = await call(who, "POST", "/api/requester/requests", {
    id,
    label: labelToken(packer),
    description,
    photos: [],
  });
  assert.equal(res.status, 201, res.text);
  return id;
}

async function decide(id: string, decision: object) {
  const res = await call(
    "planner",
    "POST",
    `/api/requests/${id}/decision`,
    decision,
  );
  assert.equal(res.status, 200, res.text);
}

async function approved(description: string) {
  const id = await sent(description);
  const order = randomUUID();
  await decide(id, {
    kind: "approve",
    work_order_id: order,
    title: "Replace infeed belt",
    work_type: "corrective",
    urgency: "high",
  });
  return { id, order };
}

async function simulateMissingLinkedOrderWithoutTriggers(order: string) {
  await withActor(h.pool, h.admin, async (tx) => {
    await tx.client.query("SET LOCAL session_replication_role = replica");
    await tx.client.query(
      "UPDATE work_order SET deleted_at = now() WHERE id = $1",
      [order],
    );
  });
}

async function comment(request: string, body: string, toRequester: boolean) {
  const id = randomUUID();
  const res = await call("planner", "POST", "/api/comments", {
    table: "request",
    record: request,
    id,
    body,
    to_requester: toRequester,
  });
  assert.equal(res.status, 201, res.text);
  return id;
}

async function version(commentId: string, fields: object) {
  const res = await call(
    "planner",
    "POST",
    `/api/comments/${commentId}/versions`,
    { id: randomUUID(), ...fields },
  );
  assert.equal(res.status, 201, res.text);
}

before(async () => {
  h = await startSyncHarness();
  for (const [who, name] of [
    ["requester", "Rosa Example"],
    ["coworker", "Ari Example"],
    ["planner", "Parker Planner"],
    ["viewer", "Vic Viewer"],
    ["outsider", "Olu Outsider"],
  ] as const) {
    people[who] = await h.person(name);
    tokens[who] = (await h.signIn(people[who])).token;
  }
  site = (await h.createSite("Packing Plant", [])).id;
  await withActor(h.pool, h.admin, async (tx) => {
    await updateRecord(tx, "site", site, {
      request_sign_in_required: true,
      request_limit_per_code: 1000,
      request_limit_per_device: 1000,
    });
    for (const who of ["requester", "coworker", "planner", "viewer"] as const)
      members[who] = (
        await createRecord(tx, "site_member", {
          site_id: site,
          person_id: people[who],
          roles: [roles[who]],
        })
      ).id;
    const place = async (name: string, paused = false): Promise<LabelRef> => ({
      kind: "location",
      id: (
        await createRecord(tx, "location", {
          site_id: site,
          name,
          requests_paused: paused,
        })
      ).id,
    });
    hall = await place("Packing Hall");
    pausedBay = await place("Loading Bay", true);
    const asset = async (name: string): Promise<LabelRef> => ({
      kind: "asset",
      id: (
        await createRecord(tx, "asset", {
          site_id: site,
          name,
          location_id: hall.id,
        })
      ).id,
    });
    packer = await asset("Case Packer");
    retired = await asset("Old Packer");
    await updateRecord(tx, "asset", retired.id, { state: "retired" });
  });
});

after(() => h?.close());

describe("GET /api/sites/:siteId/my-requests (#1309)", () => {
  it("lists only the sender's own requests, newest first, by the place they named", async () => {
    const first = await sent("Belt slipping");
    await sent("Someone else's report", "coworker");
    const second = await sent("Guard is loose");
    const answer = await mine();
    assert.deepEqual(
      answer.requests.slice(0, 2).map((r) => r.id),
      [second, first],
    );
    assert.equal(answer.may_report, true);
    const { place, decision, updates, label } = await one(first);
    assert.equal(place.name, "Case Packer");
    assert.equal(label, labelToken(packer));
    assert.deepEqual(decision, { state: "sent" });
    assert.deepEqual(updates, []);
    assert.doesNotMatch(JSON.stringify(answer), /Someone else/);
    assert.equal((await call("requester", "GET", path())).cache, "no-store");
  });

  it("shows the linked status, never the work order or who decided", async () => {
    const { id, order } = await approved("Belt has snapped");
    const { decision } = await one(id);
    assert.equal(decision.state, "approved");
    assert.ok("work_order_status" in decision);
    assert.equal(decision.work_order_status, "approved");

    const merged = await sent("Belt is on the floor");
    await decide(merged, { kind: "merge", work_order_id: order });
    const joined = (await one(merged)).decision;
    assert.equal(joined.state, "merged");
    assert.ok("work_order_status" in joined);
    assert.equal(joined.work_order_status, "approved");

    for (const own of [path(), `/api/sites/${site}/requests`]) {
      const { status, text } = await call("requester", "GET", own);
      assert.equal(status, 200, text);
      for (const hidden of [
        order,
        "Replace infeed belt",
        "Parker Planner",
        people.planner,
      ])
        assert.ok(!text.includes(hidden), `${own} hides ${hidden}`);
    }
  });

  it("shows no status once the linked work order is gone", async () => {
    const { id, order } = await approved("Belt frayed again");
    await simulateMissingLinkedOrderWithoutTriggers(order);
    const { decision } = await one(id);
    assert.equal(decision.state, "approved");
    assert.ok("work_order_status" in decision);
    assert.equal(decision.work_order_status, null);
  });

  it("gives a rejection's public reason as one update", async () => {
    const id = await sent("Light flickers");
    await decide(id, { kind: "reject", reason: "The light is on a dimmer." });
    const { decision, updates } = await one(id);
    assert.ok(decision.state === "rejected");
    assert.equal(decision.reason, "The light is on a dimmer.");
    assert.equal(updates.length, 1);
  });

  it("keeps private notes out, and marks each new, edited or withdrawn message", async () => {
    const id = await sent("Squeal from the infeed");
    await comment(id, "Private: check the budget first", false);
    assert.deepEqual((await one(id)).updates, []);

    const message = await comment(id, "We look at it today", true);
    const posted = await one(id);
    assert.deepEqual(
      posted.messages.map((m) => [m.body, m.edited]),
      [["We look at it today", false]],
    );
    assert.equal(posted.updates.length, 1);

    await version(message, { kind: "edit", body: "We look at it tomorrow" });
    const edited = await one(id);
    assert.deepEqual(
      edited.messages.map((m) => [m.body, m.edited]),
      [["We look at it tomorrow", true]],
    );
    assert.equal(edited.updates.length, 1);
    assert.notDeepEqual(edited.updates, posted.updates);

    await version(message, { kind: "withdraw" });
    const withdrawn = await one(id);
    assert.deepEqual([withdrawn.messages, withdrawn.updates], [[], []]);
    assert.doesNotMatch(
      (await call("requester", "GET", path())).text,
      /budget|Parker Planner/,
    );
  });

  it("answers nobody else, and checks the site and session on each read", async () => {
    assert.equal((await call(null, "GET", path())).status, 401);
    for (const who of ["planner", "viewer", "outsider"] as const)
      for (const at of [path(), `${path()}/labels`]) {
        const res = await call(who, "GET", at);
        assert.equal(res.status, 404, `${who} ${at}`);
        assert.deepEqual(res.body, { error: "not_found" });
      }
    for (const at of ["not-a-site", randomUUID()])
      assert.equal(
        (await call("requester", "GET", `/api/sites/${at}/my-requests`)).status,
        404,
      );
  });
});

describe("the places a Requester may report from", () => {
  it("lists the site's open labels, not a paused or retired one", async () => {
    const res = await call("requester", "GET", `${path()}/labels`);
    assert.equal(res.status, 200, res.text);
    const ids = parseRequestCodes(res.body).map((code) => code.id);
    assert.ok(ids.includes(packer.id) && ids.includes(hall.id));
    assert.ok(!ids.includes(pausedBay.id) && !ids.includes(retired.id));
  });
});

it("offers no report where the site stopped requiring sign-in, and nothing once the role ends", async () => {
  await withActor(h.pool, h.admin, (tx) =>
    updateRecord(tx, "site", site, { request_sign_in_required: false }),
  );
  assert.equal((await mine("coworker")).may_report, false);
  assert.equal((await call("coworker", "GET", `${path()}/labels`)).status, 403);

  await withActor(h.pool, h.admin, (tx) =>
    updateRecord(tx, "site_member", members.coworker, { roles: ["Viewer"] }),
  );
  const ended = await call("coworker", "GET", path());
  assert.equal(ended.status, 404);
  assert.deepEqual(ended.body, { error: "not_found" });
});
