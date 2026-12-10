import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { test } from "node:test";
import {
  createRecord,
  type RecordFields,
  updateRecord,
  withActor,
} from "@hum/db";
import type { Role, SiteCrew, WorkOrder } from "@hum/session";
import type { Receipt } from "@hum/sync";
import type {
  NotificationPage,
  NotificationView,
} from "../src/notification-inbox.ts";
import { dispatchEvents } from "../src/notifications.ts";
import { wakeText } from "../src/push.ts";
import { startSyncHarness } from "./sync-harness.ts";

// Notifications rule 3 ("I'm mentioned, or someone comments on work I'm
// on") and Comments rule 3 ("A mention notifies") through the one event
// list and dispatcher (#413). Sample: Northfield Foods, Dallas Plant 02.

type Who =
  | "planner"
  | "supervisor"
  | "dana"
  | "marco"
  | "ahmed"
  | "lena"
  | "owen"
  | "rita";

const MEMBERS: Array<[Who, string, Role[]]> = [
  ["planner", "Priya Nair", ["Planner", "Technician"]],
  ["supervisor", "Sam Kim", ["Supervisor"]],
  ["dana", "Dana Reyes", ["Technician"]],
  ["marco", "Marco Velez", ["Technician"]],
  ["ahmed", "Ahmed Siddiqui", ["Technician"]],
  ["lena", "Lena Fischer", ["Technician"]],
  ["owen", "Owen Park", ["Technician"]],
  ["rita", "Rita Requester", ["Requester"]],
];

type Mention = {
  kind: "person" | "crew";
  id: string;
  label: string;
  at: number;
};

async function setUp() {
  const h = await startSyncHarness();
  const site = await h.createSite("Dallas Plant 02", [], ["Viewer"]);
  const ids = new Map<Who, string>();
  const memberIds = new Map<Who, string>();
  for (const [who, name] of MEMBERS) ids.set(who, await h.person(name));
  const { line, motor } = await withActor(h.pool, h.admin, async (tx) => {
    for (const [who, , roles] of MEMBERS) {
      const member = await createRecord(tx, "site_member", {
        site_id: site.id,
        person_id: ids.get(who),
        roles,
      });
      memberIds.set(who, member.id);
    }
    const line = await createRecord(tx, "location", {
      site_id: site.id,
      name: "Line 3",
    });
    const motor = await createRecord<RecordFields & { code: string }>(
      tx,
      "asset",
      {
        site_id: site.id,
        name: "Drive Motor M-304",
        location_id: line.id,
      },
    );
    return { line, motor };
  });
  const tokens = new Map<Who, string>();
  for (const [who] of MEMBERS)
    tokens.set(who, (await h.signIn(ids.get(who) as string)).token);
  const id = (who: Who) => ids.get(who) as string;

  const call = async (
    who: Who,
    method: string,
    path: string,
    body?: unknown,
  ) => {
    const res = await h.app.request(`http://hum.test${path}`, {
      method,
      headers: {
        ...h.bearer(tokens.get(who) ?? ""),
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    // biome-ignore lint/suspicious/noExplicitAny: test answers vary by route
    return { status: res.status, body: (await res.json()) as any };
  };

  const createOrder = async (title: string): Promise<WorkOrder> => {
    const made = await call(
      "planner",
      "POST",
      `/api/sites/${site.id}/work-orders`,
      {
        asset_id: motor.id,
        location_id: null,
        title,
        work_type: "corrective",
        sub_type_id: null,
        description: null,
        estimated_hours: 2,
        urgency: "normal",
      },
    );
    assert.equal(made.status, 201, JSON.stringify(made.body));
    return made.body.work_order;
  };
  const plan = async (order: string, body: Record<string, unknown>) => {
    const res = await call(
      "planner",
      "PATCH",
      `/api/work-orders/${order}`,
      body,
    );
    assert.equal(res.status, 200, JSON.stringify(res.body));
  };
  const crew = async (name: string, members: Who[]): Promise<SiteCrew> => {
    const res = await call("planner", "POST", `/api/sites/${site.id}/crews`, {
      name,
      member_ids: members.map(id),
    });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    return res.body;
  };
  /** A mention of `label` where it sits in `body`, as the composer sends it. */
  const mention = (
    body: string,
    kind: Mention["kind"],
    target: string,
    label: string,
  ): Mention => {
    const at = body.indexOf(`@${label}`);
    assert.ok(at >= 0, label);
    return { kind, id: target, label, at };
  };
  const post = async (
    who: Who,
    table: "work_order" | "request" | "asset",
    record: string,
    body: string,
    mentions: Mention[],
  ) => {
    const comment = randomUUID();
    const res = await call(who, "POST", "/api/comments", {
      id: comment,
      table,
      record,
      body,
      mentions,
    });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    return comment;
  };
  /** Each person's notification rows begun in the last few minutes, oldest kinds first. */
  const fresh = async (who: Who) =>
    (
      await h.pool.query<{
        kind: string;
        record_table: string;
        record_id: string;
        update_count: number;
      }>(
        `SELECT kind, record_table, record_id, update_count FROM notification
         WHERE person_id = $1 AND first_event_at > now() - interval '5 minutes'
         ORDER BY kind`,
        [id(who)],
      )
    ).rows;
  /** Moves every notification back in time, so the next event starts a new row. */
  const later = () =>
    h.pool.query(
      `UPDATE notification SET first_event_at = first_event_at - interval '10 minutes',
                               last_event_at = last_event_at - interval '10 minutes',
                               pushed_at = pushed_at - interval '10 minutes'`,
    );
  const events = async (kind: string) =>
    (
      await h.pool.query<{
        record_table: string;
        record_id: string;
        payload: Record<string, unknown>;
      }>(
        `SELECT record_table, record_id, payload FROM hum_event
         WHERE kind = $1 ORDER BY created_at, id`,
        [kind],
      )
    ).rows;
  const inbox = async (who: Who, query = ""): Promise<NotificationPage> => {
    const res = await call(who, "GET", `/api/notifications${query}`);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    return res.body;
  };
  const dispatch = async () =>
    (await dispatchEvents(h.appPool))
      .map((p) => `${p.person_id}:${p.kind}`)
      .sort();

  return {
    h,
    site,
    line,
    motor,
    id,
    memberIds,
    call,
    createOrder,
    plan,
    crew,
    mention,
    post,
    fresh,
    later,
    events,
    inbox,
    dispatch,
  };
}

type Setup = Awaited<ReturnType<typeof setUp>>;

/** A work order led by Dana, with Owen and Lena on it and Crew B (Ahmed) as its crew. */
async function workWithPeople(s: Setup) {
  const crewA = await s.crew("Crew A", ["planner", "marco", "ahmed"]);
  const crewB = await s.crew("Crew B", ["ahmed"]);
  const order = await s.createOrder("Replace bearing on M-304");
  await s.plan(order.id, {
    lead_id: s.id("dana"),
    assignee_ids: [s.id("owen"), s.id("lena")],
    crew_id: crewB.id,
  });
  await s.dispatch();
  await s.later();
  return { order, crewA, crewB };
}

test("a comment's mentions reach each person and crew member once, never its author; the rest of the work's people hear it was commented; the event carries ids only", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const { order, crewA } = await workWithPeople(s);

  const body =
    "@Dana Reyes @Owen Park @Crew A @Sam Kim seal on the drive end is weeping again";
  const comment = await s.post("dana", "work_order", order.id, body, [
    s.mention(body, "person", s.id("dana"), "Dana Reyes"),
    s.mention(body, "person", s.id("owen"), "Owen Park"),
    s.mention(body, "crew", crewA.id, "Crew A"),
    s.mention(body, "person", s.id("supervisor"), "Sam Kim"),
  ]);
  const pushed = await s.dispatch();

  // Owen is on the work and named; Ahmed is on it through Crew B and named
  // through Crew A: each gets one row, the mention.
  const mentioned: Who[] = ["owen", "planner", "marco", "ahmed", "supervisor"];
  for (const who of mentioned)
    assert.deepEqual(
      (await s.fresh(who)).map((r) => [r.kind, r.record_table, r.update_count]),
      [["mentioned", "work_order", 1]],
      who,
    );
  assert.deepEqual(
    (await s.fresh("lena")).map((r) => r.kind),
    ["work_commented"],
    "on the work, not named",
  );
  assert.deepEqual(
    await s.fresh("dana"),
    [],
    "the author, though named and on the work",
  );
  assert.deepEqual(await s.fresh("rita"), []);
  assert.deepEqual(
    pushed,
    [
      ...mentioned.map((who) => `${s.id(who)}:mentioned`),
      `${s.id("lena")}:work_commented`,
    ].sort(),
    "each new row may push",
  );

  // The inbox shows the work order, and Mentions shows only a mention.
  const owens = await s.inbox("owen", "?filter=mentions");
  assert.equal(owens.notifications.length, 1);
  assert.equal(owens.notifications[0]?.kind, "mentioned");
  assert.equal(owens.notifications[0]?.title, order.title);
  assert.equal(owens.notifications[0]?.code, order.code);
  assert.equal(owens.notifications[0]?.actor?.name, "Dana Reyes");
  assert.equal(
    wakeText(owens.notifications[0] as NotificationView).body,
    "Dana Reyes mentioned you",
  );
  assert.deepEqual(
    (await s.inbox("lena", "?filter=mentions")).notifications,
    [],
  );
  assert.equal(
    (await s.inbox("lena")).notifications[0]?.kind,
    "work_commented",
  );
  // A mention row names its comment for a link to land on (#706); a
  // comment on work someone is on doesn't mention them, so names none.
  assert.equal(owens.notifications[0]?.comment_id, comment);
  assert.equal((await s.inbox("lena")).notifications[0]?.comment_id, null);

  // Ids only: never the comment's words (rule 8).
  const [mention] = await s.events("mentioned");
  const [commented] = await s.events("work_commented");
  assert.deepEqual(mention, {
    record_table: "work_order",
    record_id: order.id,
    payload: {
      comment_id: comment,
      person_ids: [s.id("dana"), s.id("owen"), s.id("supervisor")],
      crew_ids: [crewA.id],
    },
  });
  assert.equal(commented?.record_table, "work_order");
  assert.equal(commented?.payload.comment_id, comment);
  assert.deepEqual(
    [...((commented?.payload.skip_person_ids ?? []) as string[])].sort(),
    [
      s.id("dana"),
      s.id("owen"),
      s.id("supervisor"),
      s.id("planner"),
      s.id("marco"),
      s.id("ahmed"),
    ].sort(),
  );
  const stored = JSON.stringify(
    (
      await s.h.pool.query(
        "SELECT payload FROM hum_event WHERE kind IN ('mentioned', 'work_commented')",
      )
    ).rows,
  );
  assert.doesNotMatch(stored, /weeping|seal|drive end|Owen Park|Crew A/);
});

test("a mentioned person who can't read the record when Hum sends gets nothing", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const { order } = await workWithPeople(s);
  const body = "@Marco Velez can you bring the puller";
  await s.post("dana", "work_order", order.id, body, [
    s.mention(body, "person", s.id("marco"), "Marco Velez"),
  ]);
  // Marco becomes a Requester before the dispatcher runs.
  await withActor(s.h.pool, s.h.admin, (tx) =>
    updateRecord(tx, "site_member", s.memberIds.get("marco") as string, {
      roles: ["Requester"],
    }),
  );
  const pushed = await s.dispatch();
  assert.deepEqual(await s.fresh("marco"), []);
  assert.ok(!pushed.some((p) => p.startsWith(s.id("marco"))));
  // The work's people still hear of it.
  assert.deepEqual(
    (await s.fresh("owen")).map((r) => r.kind),
    ["work_commented"],
  );
});

test("mentions on an asset's comments and a request's comments reach who they name, and tell no work people", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());

  const onAsset = "@Owen Park the guard bolts are loose";
  await s.post("dana", "asset", s.motor.id, onAsset, [
    s.mention(onAsset, "person", s.id("owen"), "Owen Park"),
  ]);
  const request = await withActor(s.h.pool, s.id("rita"), (tx) =>
    createRecord(tx, "request", {
      site_id: s.site.id,
      location_id: s.line.id,
      asset_id: s.motor.id,
      description: "Drive motor is loud",
      state: "sent",
      id: randomUUID(),
      device_hash: "1".repeat(64),
      ip_hash: "2".repeat(64),
      token_hash: createHash("sha256").update("b".repeat(22)).digest("hex"),
    }),
  );
  const onRequest = "@Lena Fischer is this the one from last week";
  await s.post("planner", "request", request.id, onRequest, [
    s.mention(onRequest, "person", s.id("lena"), "Lena Fischer"),
  ]);
  const pushed = await s.dispatch();

  assert.deepEqual(
    (await s.fresh("owen")).map((r) => [r.kind, r.record_table, r.record_id]),
    [["mentioned", "asset", s.motor.id]],
  );
  assert.deepEqual(
    (await s.fresh("lena")).map((r) => [r.kind, r.record_table, r.record_id]),
    [["mentioned", "request", request.id]],
  );
  assert.deepEqual(pushed, [
    ...[`${s.id("owen")}:mentioned`, `${s.id("lena")}:mentioned`].sort(),
  ]);
  assert.deepEqual(await s.events("work_commented"), []);

  // An asset row reads as the asset, with its code.
  const [row] = (await s.inbox("owen")).notifications;
  assert.equal(row?.record_table, "asset");
  assert.equal(row?.title, "Drive Motor M-304");
  assert.equal(row?.code, s.motor.code);
  assert.equal(
    (await s.inbox("lena")).notifications[0]?.title,
    "Drive Motor M-304",
  );
});

test("an edit that adds a mention tells only the person it adds", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const { order } = await workWithPeople(s);
  const first = "@Owen Park check the coupling";
  const comment = await s.post("dana", "work_order", order.id, first, [
    s.mention(first, "person", s.id("owen"), "Owen Park"),
  ]);
  await s.dispatch();
  await s.later();

  const edited = "@Owen Park @Marco Velez check the coupling";
  const res = await s.call(
    "dana",
    "POST",
    `/api/comments/${comment}/versions`,
    {
      id: randomUUID(),
      kind: "edit",
      body: edited,
      mentions: [
        s.mention(edited, "person", s.id("owen"), "Owen Park"),
        s.mention(edited, "person", s.id("marco"), "Marco Velez"),
      ],
    },
  );
  assert.equal(res.status, 201, JSON.stringify(res.body));
  const pushed = await s.dispatch();

  assert.deepEqual(pushed, [`${s.id("marco")}:mentioned`]);
  assert.deepEqual(
    (await s.fresh("marco")).map((r) => r.kind),
    ["mentioned"],
  );
  for (const who of ["owen", "lena", "ahmed"] as const)
    assert.deepEqual(await s.fresh(who), [], who);
  const mentions = await s.events("mentioned");
  assert.equal(mentions.length, 2);
  assert.deepEqual(mentions[1]?.payload, {
    comment_id: comment,
    person_ids: [s.id("marco")],
    crew_ids: [],
  });
  assert.equal((await s.events("work_commented")).length, 1, "the post only");

  // A withdraw tells nobody.
  const withdraw = await s.call(
    "dana",
    "POST",
    `/api/comments/${comment}/versions`,
    { id: randomUUID(), kind: "withdraw" },
  );
  assert.equal(withdraw.status, 201, JSON.stringify(withdraw.body));
  assert.deepEqual(await s.dispatch(), []);
});

test("a comment made offline notifies once, however often the phone sends it", async (t) => {
  const s = await setUp();
  t.after(() => s.h.close());
  const { order } = await workWithPeople(s);
  const comment = randomUUID();
  const body = "@Owen Park bearing swapped, no signal in the pit";
  const change = {
    op: "create",
    change_id: randomUUID(),
    site_id: s.site.id,
    base: {},
    made_at: new Date().toISOString(),
    made_offline: true,
    table: "comment",
    record_id: comment,
    fields: {
      work_order_id: order.id,
      body,
      mentions: [s.mention(body, "person", s.id("owen"), "Owen Park")],
    },
  };
  const push = async (c: typeof change) => {
    const res = await s.call("dana", "POST", "/api/sync/push", {
      changes: [c],
    });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    return (res.body as { receipts: Receipt[] }).receipts[0];
  };
  assert.equal((await push(change))?.outcome, "applied");
  // The same change again, and the same comment under a new change id.
  assert.equal((await push(change))?.outcome, "applied");
  await push({ ...change, change_id: randomUUID() });
  const pushed = await s.dispatch();

  assert.equal((await s.events("mentioned")).length, 1);
  assert.equal((await s.events("work_commented")).length, 1);
  assert.deepEqual(pushed, [
    ...[
      `${s.id("owen")}:mentioned`,
      `${s.id("lena")}:work_commented`,
      `${s.id("ahmed")}:work_commented`,
    ].sort(),
  ]);
  assert.deepEqual(
    (await s.fresh("owen")).map((r) => [r.kind, r.update_count]),
    [["mentioned", 1]],
  );
});
