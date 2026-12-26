import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import {
  type ActorTx,
  createRecord,
  setAuditContext,
  updateRecord,
  withActor,
} from "@hum/db";
import {
  backlogViewSettings,
  isNotificationKind,
  NOTIFICATION_EVENTS,
  type NotificationKind,
  openingBacklogView,
  parseAgentWithKey,
  type Role,
} from "@hum/session";
import { rolesAt } from "../src/access.ts";
import type { ReadEvent } from "../src/event-readers.ts";
import { emitEvent } from "../src/events.ts";
import {
  createPurchasingService,
  signedInPurchasing,
} from "../src/purchasing.ts";
import { sweepStockAlerts } from "../src/stock-replenishment.ts";
import {
  WEBHOOK_EVENTS,
  type WebhookEnvelope,
  webhookPayload,
} from "../src/webhook-payload.ts";
import {
  callHeaders,
  noCloseOutRequired,
  readyToSchedule,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

interface Account {
  id: string;
  key: string;
}

let h: SyncHarness;
let site: string;
let line: string;
let motor: string;
const people = new Map<Role, { id: string; token: string }>();

const as = <T>(actor: string, fn: (tx: ActorTx) => Promise<T>) =>
  withActor(h.appPool, actor, fn);
const id = (role: Role) => people.get(role)?.id as string;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Reads `a.b.c` out of an answer, so a wrong shape fails here and not later. */
function at(value: unknown, path: string): unknown {
  return path.split(".").reduce((inner, key) => {
    assert.ok(
      (isObject(inner) || Array.isArray(inner)) && key in inner,
      `no ${key} of ${path} in ${JSON.stringify(value)}`,
    );
    return (inner as Record<string, unknown>)[key];
  }, value);
}
const text = (value: unknown, path: string) => {
  const found = at(value, path);
  assert.equal(typeof found, "string", path);
  return found as string;
};

async function call(
  token: string,
  method: string,
  path: string,
  body?: object,
): Promise<unknown> {
  const res = await h.app.request(
    `http://hum.test${path}`,
    {
      method,
      headers: callHeaders(h.bearer(token)),
      ...(body && { body: JSON.stringify(body) }),
    },
    { incoming: { socket: { remoteAddress: "192.0.2.10" } } },
  );
  const answer: unknown = await res.json();
  assert.ok(res.ok, `${method} ${path}: ${JSON.stringify(answer)}`);
  return answer;
}
const api = (role: Role, method: string, path: string, body?: object) =>
  call(people.get(role)?.token as string, method, path, body);

async function person(roles: Role[], name: string, at = site) {
  const made = await h.person(name);
  await as(h.admin, (tx) =>
    createRecord(tx, "site_member", { site_id: at, person_id: made, roles }),
  );
  return { id: made, token: (await h.signIn(made)).token };
}

/** An account a webhook can send as, with a key so a test can read what the API answers it. */
async function account(
  roles: Role[],
  name = `${roles.join(" and ")} feed`,
  at = site,
): Promise<Account> {
  const admin = (await h.signIn(h.admin)).token;
  const { agent, key } = parseAgentWithKey(
    await call(admin, "POST", "/api/agents", {
      kind: "integration",
      name,
      acts_for_id: null,
      sites: [{ site_id: at, roles }],
      company_role: null,
    }),
  );
  return { id: agent.id, key: key.key };
}

/** What the API answers the account's key: the whole record, less the page marker keys get. */
async function apiReads(who: Account, path: string): Promise<unknown> {
  const { next_cursor, ...answer } = (await call(
    who.key,
    "GET",
    path,
  )) as Record<string, unknown>;
  assert.equal(next_cursor ?? null, null, "one page holds it all");
  return answer;
}

const setRoles = (who: string, roles: Role[], at = site) =>
  as(h.admin, async (tx) => {
    const { rows } = await tx.client.query<{ id: string }>(
      "SELECT id FROM site_member WHERE person_id = $1 AND site_id = $2 AND deleted_at IS NULL",
      [who, at],
    );
    await updateRecord(tx, "site_member", rows[0]?.id as string, { roles });
  });

async function eventsOf(
  record: string,
  kind?: NotificationKind,
): Promise<ReadEvent[]> {
  const { rows } = await h.pool.query<ReadEvent>(
    `SELECT * FROM hum_event WHERE record_id = $1 AND ($2::text IS NULL OR kind = $2)
     ORDER BY created_at, id`,
    [record, kind ?? null],
  );
  return rows;
}
async function last(record: string, kind: NotificationKind) {
  const event = (await eventsOf(record, kind)).at(-1);
  assert.ok(event, `no ${kind} event`);
  return event;
}

/** One try, with the account's roles read as the delivery reads them. */
async function attempt(
  event: ReadEvent,
  who: { id: string },
  { deliveryId = randomUUID() as string, siteId = site } = {},
): Promise<WebhookEnvelope | null> {
  const envelope = await webhookPayload(h.appPool, {
    deliveryId,
    event,
    target: {
      siteId,
      accountId: who.id,
      held: await rolesAt(h.appPool, who.id, siteId),
    },
  });
  assert.deepEqual(
    envelope && JSON.parse(JSON.stringify(envelope)),
    envelope,
    "the envelope is plain JSON",
  );
  return envelope;
}
async function sent(...tried: Parameters<typeof attempt>) {
  const envelope = await attempt(...tried);
  assert.ok(envelope, `nothing to send for ${tried[0].kind}`);
  return envelope;
}
const fieldsOf = (envelope: WebhookEnvelope, type: string) =>
  envelope.data.event.changes?.find((c) => c.record.type === type)?.fields;

async function createOrder(title: string) {
  return text(
    await api("Planner", "POST", `/api/sites/${site}/work-orders`, {
      asset_id: motor,
      location_id: null,
      work_type: "corrective",
      sub_type_id: null,
      title,
      description: null,
      estimated_hours: 2,
      urgency: "normal",
    }),
    "work_order.id",
  );
}
const move = (order: string, kind: string, from: string, role: Role) =>
  api(role, "POST", `/api/work-orders/${order}/${kind}`, { from });

before(async () => {
  h = await startSyncHarness({ purchasing: { policy: signedInPurchasing } });
  site = (await h.createSite("Example Plant 12", [])).id;
  await noCloseOutRequired(h.pool, site);
  for (const role of [
    "Planner",
    "Technician",
    "Supervisor",
    "Storekeeper",
    "Manager",
  ] as const)
    people.set(role, await person([role], `Sample ${role}`));
  await as(h.admin, async (tx) => {
    line = (await createRecord(tx, "location", { site_id: site, name: "Hall" }))
      .id;
    motor = (
      await createRecord(tx, "asset", {
        site_id: site,
        name: "Drive Motor M-312",
        location_id: line,
      })
    ).id;
  });
});
after(() => h?.close());

test("a work order's status move sends both statuses and the record the account's own key reads", async () => {
  const viewer = await account(["Viewer"]);
  const order = await createOrder("Inspect the drive motor");
  await move(order, "plan", "approved", "Planner");
  const event = await last(order, "work_order_status_moved");
  const deliveryId = randomUUID();
  const envelope = await sent(event, viewer, { deliveryId });
  const { changes, ...about } = envelope.data.event;
  assert.deepEqual(
    { ...envelope, data: { ...envelope.data, event: about } },
    {
      id: deliveryId,
      type: "work_order_status_moved",
      version: "1",
      timestamp: event.created_at.toISOString(),
      data: {
        event: {
          id: event.id,
          site_id: site,
          actor: {
            type: "person",
            id: id("Planner"),
            name: "Sample Planner",
            role: "Planner",
          },
          source: "person",
          made_offline: false,
          made_at: null,
        },
        record: {
          type: "work_order",
          id: order,
          detail: await apiReads(viewer, `/api/work-orders/${order}`),
        },
      },
    },
  );
  assert.equal(changes?.length, 1);
  assert.deepEqual(changes?.[0]?.record, { type: "work_order", id: order });
  assert.deepEqual(
    changes?.[0]?.fields.status,
    { before: "to_plan", after: "planned" },
    "statuses go by the names a key reads",
  );

  const [change] = event.changes ?? [];
  assert.ok(change);
  const hidden = { inner_note: { before: null, after: "Not in the answer" } };
  const odd = await sent(
    {
      ...event,
      changes: [
        { ...change, fields: { ...change.fields, ...hidden } },
        { ...change, table: "work_order_note", record_id: randomUUID() },
      ],
    },
    viewer,
  );
  assert.deepEqual(
    odd.data.event.changes,
    changes,
    "a field or table the answer doesn't show is left out",
  );
});

test("an asset, a location and a PM each send what changed and the record as the API answers it", async () => {
  const viewer = await account(["Viewer"]);
  const location = text(
    await api("Manager", "POST", `/api/sites/${site}/locations`, {
      id: randomUUID(),
      name: "Line 4",
      parent_id: line,
    }),
    "location.id",
  );
  await api("Manager", "PATCH", `/api/locations/${location}`, {
    name: "Line 5",
  });
  const asset = randomUUID();
  await api("Manager", "POST", `/api/sites/${site}/assets`, {
    id: asset,
    name: "Feed pump",
    location_id: line,
    parent_id: null,
    asset_type_id: null,
    field_values: {},
  });
  await api("Manager", "POST", `/api/assets/${asset}/move`, {
    from: { location_id: line, parent_id: null },
    to: { location_id: location, parent_id: null },
  });
  const plan = {
    asset_id: asset,
    interval_days: 10,
    start_on: new Date().toISOString().slice(0, 10),
    lead_days: 4,
  };
  const added = await api("Planner", "POST", `/api/sites/${site}/pms`, {
    ...plan,
    title: "Inspect seals",
  });
  const pm = text(added, "pm.id");
  await api("Planner", "PATCH", `/api/sites/${site}/pms/${pm}`, {
    ...plan,
    title: "Inspect seals and guards",
    version: at(added, "pm.version"),
  });
  for (const [record, type, path, changed] of [
    [
      location,
      "location",
      `/api/sites/${site}/locations/${location}`,
      { name: { before: "Line 4", after: "Line 5" } },
    ],
    [
      asset,
      "asset",
      `/api/assets/${asset}`,
      { location_id: { before: line, after: location } },
    ],
    [
      pm,
      "pm",
      `/api/sites/${site}/pms/${pm}`,
      {
        title: { before: "Inspect seals", after: "Inspect seals and guards" },
      },
    ],
  ] as const) {
    const detail = await apiReads(viewer, path);
    const made = await sent(await last(record, `${type}_created`), viewer);
    const name = type === "pm" ? "title" : "name";
    assert.equal(fieldsOf(made, type)?.[name]?.before, null, type);
    const envelope = await sent(await last(record, `${type}_changed`), viewer);
    assert.deepEqual(fieldsOf(envelope, type), changed);
    assert.deepEqual(envelope.data.record, { type, id: record, detail });
  }
});

test("every kind on the event list is placed, and one not sent, unknown or about another table sends nothing", async () => {
  const viewer = await account(["Viewer"]);
  const order = await createOrder("Check the guard");
  const event = await last(order, "work_order_created");
  assert.deepEqual(
    Object.keys(WEBHOOK_EVENTS).sort(),
    Object.keys(NOTIFICATION_EVENTS).sort(),
  );
  const held = Object.entries(WEBHOOK_EVENTS)
    .filter(([, placed]) => placed !== "sent")
    .map(([kind]) => kind);
  for (const kind of [...held, "work_order_painted", "toString"])
    for (const record_table of [
      event.record_table,
      isNotificationKind(kind)
        ? [NOTIFICATION_EVENTS[kind].record].flat().join()
        : "person",
    ])
      assert.equal(
        await attempt({ ...event, kind, record_table }, viewer),
        null,
        `${kind} about ${record_table}`,
      );
  assert.equal(
    await attempt({ ...event, kind: "asset_changed" }, viewer),
    null,
    "a kind about another table",
  );
  assert.equal(
    await attempt({ ...event, source: "import" }, viewer),
    null,
    "an import is quiet",
  );
  assert.ok(await attempt(event, viewer));
});

test("each try reads the roles and the record again: its ID and time stay, its content doesn't", async () => {
  const feed = await account(["Planner"]);
  const order = await createOrder("Align the coupling");
  await move(order, "plan", "approved", "Planner");
  const event = await last(order, "work_order_status_moved");
  const deliveryId = randomUUID();
  const first = await sent(event, feed, { deliveryId });
  await api("Planner", "PATCH", `/api/work-orders/${order}`, {
    title: "Align both couplings",
  });
  const second = await sent(event, feed, { deliveryId });
  assert.deepEqual(
    [second.id, second.timestamp, second.data.event],
    [first.id, first.timestamp, first.data.event],
  );
  assert.equal(
    at(second.data.record.detail, "work_order.title"),
    "Align both couplings",
  );

  // The roles the delivery read a moment ago don't outlive the ones held now.
  const target = {
    siteId: site,
    accountId: feed.id,
    held: await rolesAt(h.appPool, feed.id, site),
  };
  await setRoles(feed.id, ["Requester"]);
  assert.equal(await attempt(event, feed, { deliveryId }), null);
  assert.equal(
    await webhookPayload(h.appPool, { deliveryId, event, target }),
    null,
  );
  await setRoles(feed.id, ["Viewer"]);
  assert.ok(await attempt(event, feed, { deliveryId }));
  await as(h.admin, (tx) =>
    tx.client.query(
      "UPDATE site_member SET deleted_at = now() WHERE person_id = $1",
      [feed.id],
    ),
  );
  assert.equal(await attempt(event, feed, { deliveryId }), null);
  assert.equal(
    await webhookPayload(h.appPool, { deliveryId, event, target }),
    null,
  );
});

test("a removed record sends nothing", async () => {
  const viewer = await account(["Viewer"]);
  for (const table of ["location", "asset"] as const) {
    const { id: record } = await as(h.admin, (tx) =>
      createRecord(tx, table, {
        site_id: site,
        name: "Spare fan",
        ...(table === "asset" && { location_id: line }),
      }),
    );
    const event = await last(record, `${table}_created`);
    assert.ok(await attempt(event, viewer), table);
    await as(h.admin, (tx) =>
      tx.client.query(`UPDATE ${table} SET deleted_at = now() WHERE id = $1`, [
        record,
      ]),
    );
    assert.equal(await attempt(event, viewer), null, table);
  }
});

test("a webhook hears of its own site only, even from an account that reads both", async () => {
  const other = (await h.createSite("Example Plant 13", [])).id;
  const both = await account(["Planner"], "Two plant feed");
  await as(h.admin, (tx) =>
    createRecord(tx, "site_member", {
      site_id: other,
      person_id: both.id,
      roles: ["Planner"],
    }),
  );
  const elsewhere = await account(["Planner"], "Other plant feed", other);
  const place = await as(h.admin, (tx) =>
    createRecord(tx, "location", { site_id: other, name: "Other hall" }),
  );
  const event = await last(place.id, "location_created");
  assert.equal(await attempt(event, both), null);
  assert.ok(await attempt(event, both, { siteId: other }));
  assert.ok(await attempt(event, elsewhere, { siteId: other }));
  assert.equal(
    await attempt({ ...event, site_id: site }, both),
    null,
    "an event that names the wrong site for its record",
  );
  const asset = await as(h.admin, (tx) =>
    createRecord(tx, "asset", {
      site_id: other,
      name: "Other pump",
      location_id: place.id,
    }),
  );
  const made = await last(asset.id, "asset_created");
  assert.equal(await attempt({ ...made, site_id: site }, both), null);
  assert.equal(await attempt({ ...made, site_id: null }, both), null);

  const own = await last(await createOrder("Grease"), "work_order_created");
  assert.equal(await attempt(own, elsewhere), null, "no role at this site");
  assert.equal(
    await attempt({ ...own, organisation_id: randomUUID() }, both),
    null,
    "another organisation",
  );
});

test("a Requester account hears of its own requests, without the work order or who decided", async () => {
  // An account made in Hum can't be a Requester, so a person stands in for one that became so.
  const requester = await person(["Requester"], "Sample Requester");
  const planner = await account(["Planner"]);
  const report = (by?: string) => {
    const requestId = randomUUID();
    return as(by ?? `request:${requestId}`, async (tx) => {
      const request = await createRecord(tx, "request", {
        id: requestId,
        site_id: site,
        asset_id: motor,
        location_id: line,
        description: "Seal is leaking",
        state: "sent",
        device_hash: "1".repeat(64),
        ip_hash: "2".repeat(64),
        token_hash: createHash("sha256").update(randomUUID()).digest("hex"),
      });
      await emitEvent(tx, {
        kind: "request_waiting",
        siteId: site,
        recordId: request.id,
      });
      return request.id;
    });
  };
  const approve = (request: string) =>
    api("Planner", "POST", `/api/requests/${request}/decision`, {
      kind: "approve",
      work_order_id: randomUUID(),
      title: "Replace the seal",
      work_type: "corrective",
      urgency: "normal",
    });
  const own = await report(requester.id);
  const others = await report();
  for (const request of [own, others]) await approve(request);

  const event = await last(own, "request_decided");
  const seen = await sent(event, requester);
  assert.deepEqual(
    seen.data.record.detail,
    await call(requester.token, "GET", `/api/sites/${site}/requests/${own}`),
  );
  assert.deepEqual(seen.data.event.actor, {
    type: "person",
    id: null,
    name: null,
    role: null,
  });
  assert.equal(fieldsOf(seen, "request")?.state?.after, "approved");
  const full = await sent(event, planner);
  const order = fieldsOf(full, "request")?.work_order_id?.after;
  assert.equal(typeof order, "string");
  assert.equal(full.data.event.actor.id, id("Planner"));
  const told = JSON.stringify(seen);
  for (const hidden of [order as string, id("Planner"), "Sample Planner"])
    assert.ok(!told.includes(hidden), hidden);

  assert.equal(
    await attempt({ ...event, kind: "mentioned" }, requester),
    null,
    "staff's own words about their request",
  );
  // The roles the delivery began with were wider than the ones held now.
  const narrowed = await webhookPayload(h.appPool, {
    deliveryId: seen.id,
    event,
    target: {
      siteId: site,
      accountId: requester.id,
      held: { company: null, site: ["Planner"] },
    },
  });
  assert.deepEqual(narrowed, seen);

  const waiting = await sent(await last(own, "request_waiting"), requester);
  assert.equal(waiting.data.event.actor.id, requester.id, "its own report");
  for (const kind of ["request_waiting", "request_decided"] as const) {
    const about = await last(others, kind);
    assert.equal(await attempt(about, requester), null, `another's ${kind}`);
    assert.ok(await attempt(about, planner), kind);
  }
  assert.deepEqual(
    (await sent(await last(others, "request_waiting"), planner)).data.event
      .actor,
    { type: "requester", id: null, name: null, role: null },
  );
  assert.ok(!JSON.stringify(full).includes("_hash"), "no hash of a link");
  const work = await last(order as string, "work_order_created");
  assert.equal(await attempt(work, requester), null);
});

test("a hold sends both rows it changed, and a comment's older words go only to a reader of its history", async () => {
  const [viewer, admin] = [await account(["Viewer"]), await account(["Admin"])];
  const order = await createOrder("Tighten the belt");
  await move(order, "plan", "approved", "Planner");
  await readyToSchedule(h.appPool, id("Planner"), order);
  await move(order, "schedule", "planned", "Planner");
  await move(order, "start", "scheduled", "Technician");
  await api("Technician", "POST", `/api/work-orders/${order}/hold`, {
    from: "in_progress",
    reason_key: "parts",
  });
  const held = await sent(await last(order, "work_on_hold"), viewer);
  assert.deepEqual(fieldsOf(held, "work_order")?.status, {
    before: "in_progress",
    after: "on_hold",
  });
  assert.equal(
    fieldsOf(held, "work_order_hold")?.from_status?.after,
    "in_progress",
  );

  await api("Planner", "PATCH", `/api/work-orders/${order}`, {
    lead_id: id("Technician"),
  });
  const comment = randomUUID();
  await api("Planner", "POST", "/api/comments", {
    id: comment,
    table: "work_order",
    record: order,
    body: "Use the old belt",
    mentions: [],
  });
  const event = await last(order, "work_commented");
  const posted = await sent(event, viewer);
  assert.deepEqual(
    fieldsOf(posted, "comment_version")?.body,
    { before: null, after: "Use the old belt" },
    "a first version hides nothing: there was none before it",
  );
  await api("Planner", "POST", `/api/comments/${comment}/versions`, {
    id: randomUUID(),
    kind: "edit",
    body: "Use the new belt",
  });
  const later = await sent(event, viewer);
  assert.equal(fieldsOf(later, "comment_version"), undefined);
  assert.ok(!JSON.stringify(later).includes("Use the old belt"));
  assert.ok(JSON.stringify(await sent(event, admin)).includes("old belt"));

  const label = "Sample Technician";
  await api("Planner", "POST", `/api/comments/${comment}/versions`, {
    id: randomUUID(),
    kind: "edit",
    body: `@${label} fit the new belt`,
    mentions: [{ kind: "person", id: id("Technician"), label, at: 0 }],
  });
  const edited = await last(order, "mentioned");
  const newest = `@${label} fit the new belt`;
  assert.deepEqual(
    fieldsOf(await sent(edited, admin), "comment_version")?.body,
    { before: "Use the new belt", after: newest },
  );
  const cut = await sent(edited, viewer);
  const words = fieldsOf(cut, "comment_version");
  assert.deepEqual(words?.body, { after: newest }, "the newest words go");
  for (const [field, change] of Object.entries(words ?? {}))
    assert.ok(!("before" in change), `${field} says nothing of what it hides`);
  assert.ok(!JSON.stringify(cut).includes("Use the new belt"));

  await api("Planner", "POST", `/api/comments/${comment}/versions`, {
    id: randomUUID(),
    kind: "edit",
    body: "Fit any belt",
  });
  const replaced = await sent(edited, viewer);
  assert.equal(fieldsOf(replaced, "comment_version"), undefined);
  assert.ok(!JSON.stringify(replaced).includes(newest));
  assert.equal(
    fieldsOf(await sent(edited, admin), "comment_version")?.body?.after,
    newest,
  );
});

test("the actor and source say who made it: a person, an agent, an integration or Hum, and never an address", async () => {
  const viewer = await account(["Viewer"]);
  const integration = await account(["Manager"], "Example line sensor");
  const { agent } = parseAgentWithKey(
    await call((await h.signIn(h.admin)).token, "POST", "/api/agents", {
      kind: "agent",
      name: "Example planner agent",
      acts_for_id: null,
      sites: [{ site_id: site, roles: ["Manager"] }],
      company_role: null,
    }),
  );
  const made = async (by: string) => {
    const place = await as(by, (tx) =>
      createRecord(tx, "location", { site_id: site, name: "Bay" }),
    );
    const event = await last(place.id, "location_created");
    const { actor, source } = (await sent(event, viewer)).data.event;
    return [actor.type, actor.id, actor.name, source];
  };
  assert.deepEqual(await made(id("Manager")), [
    "person",
    id("Manager"),
    "Sample Manager",
    "person",
  ]);
  assert.deepEqual(await made(agent.id), [
    "agent",
    agent.id,
    "Example planner agent",
    "agent",
  ]);
  assert.deepEqual(await made(integration.id), [
    "integration",
    integration.id,
    "Example line sensor",
    "integration",
  ]);
  const swept = await as("system:pm", async (tx) => {
    await setAuditContext(tx, {});
    return createRecord(tx, "location", { site_id: site, name: "Bay" });
  });
  const envelope = await sent(await last(swept.id, "location_created"), viewer);
  assert.deepEqual(envelope.data.event.actor, {
    type: "hum",
    id: null,
    name: null,
    role: null,
  });
  assert.ok(!JSON.stringify(envelope).includes("@"));
});

test("a phone's queued change carries both times, and a quiet one leaves nothing to send", async () => {
  const viewer = await account(["Viewer"]);
  const record = randomUUID();
  const madeAt = new Date(Date.now() - 3_600_000).toISOString();
  await api("Manager", "POST", "/api/sync/push", {
    changes: [
      {
        change_id: randomUUID(),
        site_id: site,
        table: "location",
        record_id: record,
        op: "create",
        fields: { name: "Line 6", parent_id: null },
        base: {},
        made_at: madeAt,
        made_offline: true,
      },
    ],
  });
  const event = await last(record, "location_created");
  const envelope = await sent(event, viewer);
  assert.equal(envelope.data.event.made_offline, true);
  assert.equal(envelope.data.event.made_at, madeAt);
  assert.equal(envelope.timestamp, event.created_at.toISOString());
  assert.notEqual(envelope.timestamp, madeAt);
  const unrecorded = await sent({ ...event, changes: null }, viewer);
  assert.equal(unrecorded.data.event.changes, null);

  for (const context of [{ source: "import" }, { quiet: true }] as const) {
    const quiet = await as(h.admin, async (tx) => {
      await setAuditContext(tx, context);
      return createRecord(tx, "location", { site_id: site, name: "Old hall" });
    });
    assert.deepEqual(await eventsOf(quiet.id), []);
  }
});

test("readings, PM cycles, flags, mentions and document notes send the row they are about", async () => {
  const viewer = await account(["Viewer"]);
  const planner = await account(["Planner"]);
  const meter = text(
    await api("Planner", "POST", `/api/sites/${site}/assets/${motor}/meters`, {
      name: "Feed dial",
      kind: "hours",
      unit: "hr",
    }),
    "meter.id",
  );
  const readings = `/api/sites/${site}/meters/${meter}`;
  const reading = randomUUID();
  for (const [readingId, value] of [
    [reading, -1],
    [randomUUID(), 5],
  ])
    await api("Technician", "POST", `${readings}/readings`, {
      id: readingId,
      value,
      recorded_at: new Date(Date.now() - 60_000).toISOString(),
      source: "typed",
    });
  await api("Supervisor", "POST", `${readings}/decisions`, {
    kind: "confirm",
    reading_id: reading,
  });
  const confirmed = await sent(
    await last(reading, "meter_reading_confirmed"),
    viewer,
  );
  const { detail } = confirmed.data.record;
  assert.equal(at(detail, "reading.id"), reading);
  assert.equal(at(detail, "meter.id"), meter);
  assert.equal(at(detail, "decisions.length"), 1);
  assert.equal(fieldsOf(confirmed, "meter_decision")?.kind?.after, "confirm");

  const pm = await api("Planner", "POST", `/api/sites/${site}/pms`, {
    asset_id: motor,
    title: "Grease bearings",
    interval_days: 10,
    start_on: new Date().toISOString().slice(0, 10),
    lead_days: 4,
  });
  const pmPath = `/api/sites/${site}/pms/${text(pm, "pm.id")}`;
  await api("Supervisor", "POST", `${pmPath}/skip`, {
    version: at(await api("Supervisor", "GET", pmPath), "pm.version"),
    cycle_index: at(pm, "pm.cycle_index"),
    reason: "Line is down",
  });
  const skipped = await sent(
    await last(text(pm, "pm.id"), "pm_cycle_outcome_recorded"),
    viewer,
  );
  assert.equal(
    fieldsOf(skipped, "pm_cycle_outcome")?.outcome?.after,
    "skipped",
  );

  const flag = text(
    await api("Technician", "POST", `/api/sites/${site}/flags`, {
      name: "Unlisted fan",
      location_id: line,
    }),
    "flag.id",
  );
  const flagged = await last(flag, "equipment_flagged");
  assert.equal(
    at((await sent(flagged, planner)).data.record.detail, "flag.id"),
    flag,
  );
  assert.equal(
    await attempt(flagged, viewer),
    null,
    "only those who handle it",
  );

  const label = "Sample Technician";
  await api("Planner", "POST", "/api/comments", {
    id: randomUUID(),
    table: "asset",
    record: motor,
    body: `@${label} listen to this`,
    mentions: [{ kind: "person", id: id("Technician"), label, at: 0 }],
  });
  const mentioned = await sent(await last(motor, "mentioned"), viewer);
  assert.equal(
    fieldsOf(mentioned, "comment_version")?.body?.after,
    `@${label} listen to this`,
  );

  const document = await as(h.admin, async (tx) => {
    const made = await createRecord(tx, "document", {
      id: randomUUID(),
      organisation_id: (
        await tx.client.query(
          "SELECT organisation_id FROM site WHERE id = $1",
          [site],
        )
      ).rows[0].organisation_id,
      site_id: site,
      asset_id: motor,
      title: "Motor manual",
    });
    await emitEvent(tx, {
      kind: "document_needs_update",
      siteId: site,
      recordId: made.id,
    });
    return made.id;
  });
  const noted = await last(document, "document_needs_update");
  assert.deepEqual(
    (await sent(noted, planner)).data.record.detail,
    await apiReads(planner, `/api/documents/${document}`),
  );
  assert.equal(await attempt(noted, viewer), null, "only those who can act");
});

test("stores and buying send what the account's role may see, without costs the API doesn't show it", async () => {
  const [viewer, technician, storekeeper, manager] = [
    await account(["Viewer"]),
    await account(["Technician"]),
    await account(["Storekeeper"]),
    await account(["Manager"]),
  ];
  const other = await h.createSite("Example Plant 14", [id("Storekeeper")]);
  const far = await account(["Manager"], "Far manager feed", other.id);
  const stores = await as(h.admin, async (tx) => {
    const place = async (at: string, part: string) => {
      const room = await createRecord(tx, "storeroom", {
        site_id: at,
        name: "Seal Store",
      });
      const bin = await createRecord(tx, "storeroom_bin", {
        site_id: at,
        storeroom_id: room.id,
        name: "Seal Rack",
      });
      const placement = await createRecord(tx, "part_bin", {
        site_id: at,
        storeroom_id: room.id,
        bin_id: bin.id,
        part_id: part,
      });
      return { room: room.id, bin: bin.id, placement: placement.id };
    };
    const part = await createRecord(tx, "part", {
      organisation_id: other.organisation_id,
      site_id: null,
      name: "Return Seal",
      stock_unit: "each",
    });
    return {
      part: part.id,
      near: await place(site, part.id),
      far: await place(other.id, part.id),
    };
  });
  const admin = (await h.signIn(h.admin)).token;
  const vendor = text(
    await call(admin, "POST", `/api/sites/${site}/vendors`, {
      scope: "shared",
      name: "Example Seal Trade",
    }),
    "vendor.id",
  );
  const shared = await sent(await last(vendor, "vendor_created"), viewer);
  assert.equal(shared.data.event.site_id, null, "every site shares it");
  assert.deepEqual(
    shared.data.record.detail,
    await apiReads(viewer, `/api/sites/${site}/vendors/${vendor}`),
  );

  await api("Manager", "POST", `/api/sites/${site}/parts/opening-balances`, {
    source: "person",
    rows: [
      {
        part_id: stores.part,
        bin_id: stores.near.bin,
        quantity: 20,
        unit_cost: 731,
      },
    ],
  });
  const balance = await last(stores.part, "part_opening_balance_posted");
  assert.deepEqual(
    balance.changes?.map((c) => [c.table, c.fields.unit_cost?.after]),
    [["part_opening_balance", 731]],
  );
  const posted = await sent(balance, viewer);
  assert.deepEqual(
    posted.data.record.detail,
    await apiReads(viewer, `/api/sites/${site}/parts/${stores.part}`),
  );
  assert.deepEqual(posted.data.event.changes, []);
  assert.equal(
    await attempt(balance, far, { siteId: other.id }),
    null,
    "another site's stock of a part both share",
  );

  await api(
    "Manager",
    "PUT",
    `/api/sites/${site}/parts/${stores.part}/storerooms/${stores.near.room}/stock-targets`,
    { minimum: 30, maximum: 60, version: 0 },
  );
  await sweepStockAlerts(h.appPool);
  const { rows: alerts } = await h.pool.query<ReadEvent>(
    "SELECT * FROM hum_event WHERE kind = 'stock_below_minimum' AND site_id = $1",
    [site],
  );
  const low = alerts[0] as ReadEvent;
  assert.deepEqual(
    (await sent(low, storekeeper)).data.record.detail,
    await apiReads(
      storekeeper,
      `/api/sites/${site}/stock-alerts/${low.record_id}`,
    ),
  );
  assert.equal(await attempt(low, viewer), null, "only those who buy");

  const link = await as(h.admin, (tx) =>
    createRecord(tx, "part_vendor", {
      site_id: site,
      part_id: stores.part,
      vendor_id: vendor,
      pack_size: 4,
      whole_pack_only: true,
      last_price: "60.00",
      lead_time_days: 2,
    }),
  );
  const buying = createPurchasingService({
    pool: h.appPool,
    policy: signedInPurchasing,
  });
  const asked = await buying.submit(id("Storekeeper"), site, {
    part_bin_id: stores.near.placement,
    part_vendor_id: link.id,
    units: 8,
    jobs: [],
  });
  assert.ok("request" in asked, JSON.stringify(asked));
  const request = asked.request.id;
  const waiting = await last(request, "purchase_request_needs_approval");
  assert.deepEqual(
    (await sent(waiting, manager)).data.record.detail,
    await apiReads(manager, `/api/sites/${site}/purchase-requests/${request}`),
  );
  assert.equal(await attempt(waiting, technician), null);
  await setRoles(storekeeper.id, ["Technician"]);
  assert.equal(
    await attempt(waiting, storekeeper),
    null,
    "after a role change",
  );
  const approved = await buying.decideRequest(
    id("Manager"),
    site,
    request,
    asked.request.version,
    { decision: "approve", reason: null },
  );
  assert.ok("request" in approved, JSON.stringify(approved));
  const ordered = await buying.createOrder(
    id("Storekeeper"),
    site,
    request,
    approved.request.version,
  );
  assert.ok("request" in ordered, JSON.stringify(ordered));
  const order = ordered.request.order?.id as string;
  const changed = await last(order, "purchase_order_changed");
  const bought = await sent(changed, manager);
  assert.equal(fieldsOf(bought, "purchase_order")?.status?.after, "approved");
  assert.deepEqual(
    bought.data.record.detail,
    await apiReads(manager, `/api/sites/${site}/purchase-orders/${order}`),
  );
  assert.equal(await attempt(changed, technician), null);

  // Raising the order sends its new terms against the old, to its buyers and approvers.
  const raised = await buying.editOrder(
    id("Storekeeper"),
    site,
    request,
    ordered.request.order?.version as number,
    { units: 12 },
  );
  assert.ok("request" in raised, JSON.stringify(raised));
  for (const event of [
    await last(order, "purchase_order_changed"),
    await last(request, "purchase_request_needs_approval"),
  ]) {
    const edited = await sent(event, manager);
    assert.deepEqual(fieldsOf(edited, "purchase_terms")?.stock_units, {
      before: 8,
      after: 12,
    });
    assert.equal(await attempt(event, technician), null);
  }

  // Two requests combined into one order over the first Manager's limit.
  const second = await person(["Manager"], "Sample Second Manager");
  const chief = await person(["Admin"], "Sample Site Admin");
  const limit = (units: string) => ({ request: units, order: units });
  const settings = await buying.approvalSettings(chief.id, site);
  assert.ok("version" in settings, JSON.stringify(settings));
  const limited = await buying.configureApproval(
    chief.id,
    site,
    settings.version,
    settings.currency,
    {
      escalation_person_id: second.id,
      limits: { [id("Manager")]: limit("15000"), [second.id]: limit("90000") },
    },
  );
  assert.ok("version" in limited, JSON.stringify(limited));
  const lines = [];
  for (const units of [8, 8]) {
    const next = await buying.submit(id("Storekeeper"), site, {
      part_bin_id: stores.near.placement,
      part_vendor_id: link.id,
      units,
      jobs: [],
    });
    assert.ok("request" in next, JSON.stringify(next));
    const allowed = await buying.decideRequest(
      id("Manager"),
      site,
      next.request.id,
      next.request.version,
      { decision: "approve", reason: null },
    );
    assert.ok("request" in allowed, JSON.stringify(allowed));
    lines.push({
      request_id: next.request.id,
      version: allowed.request.version,
      part_vendor_id: link.id,
      units,
      jobs: [],
    });
  }
  const combined = await buying.createAllocatedOrders(id("Storekeeper"), site, [
    lines,
  ]);
  assert.ok("orders" in combined, JSON.stringify(combined));
  const { rows: asks } = await h.pool.query<ReadEvent>(
    `SELECT * FROM hum_event WHERE kind = 'purchase_request_needs_approval'
       AND payload ->> 'allocated_order_id' = $1`,
    [combined.orders[0]?.id],
  );
  const ask = asks[0] as ReadEvent;
  const pending = await sent(ask, manager);
  assert.deepEqual(fieldsOf(pending, "purchase_allocated_order")?.status, {
    before: null,
    after: "pending",
  });
  assert.equal(await attempt(ask, technician), null);

  const transfer = randomUUID();
  await api("Storekeeper", "POST", `/api/sites/${site}/part-transfers`, {
    id: transfer,
    source_part_bin_id: stores.near.placement,
    destination_site_id: other.id,
    destination_bin_id: stores.far.bin,
    quantity: 1,
    source_on_hand: 20,
    made_at: new Date().toISOString(),
  });
  const { rows } = await h.pool.query<ReadEvent>(
    `SELECT * FROM hum_event WHERE kind = 'part_transfer_dispatched' AND site_id = $1`,
    [other.id],
  );
  const dispatched = rows[0] as ReadEvent;
  assert.equal(await attempt(dispatched, manager), null, "the sending site");
  const farPath = `/api/sites/${other.id}/part-transfers/${transfer}`;
  const costed = await sent(dispatched, far, { siteId: other.id });
  assert.deepEqual(costed.data.record.detail, await apiReads(far, farPath));
  assert.ok(at(costed.data.record.detail, "cost"));
  await setRoles(far.id, ["Viewer"], other.id);
  const plain = await sent(dispatched, far, { siteId: other.id });
  assert.equal(at(plain.data.record.detail, "cost"), null);
});

test("a Home default goes to who it is published to and the site's Admins, until it is withdrawn", async () => {
  const [planner, viewer, admin] = [
    await account(["Planner"]),
    await account(["Viewer"]),
    await account(["Admin"]),
  ];
  const token = (await h.signIn(h.admin)).token;
  const home = randomUUID();
  const path = `/api/sites/${site}/home-defaults/${home}`;
  const publish = (revision: number, name: string) =>
    call(token, "PUT", path, {
      revision,
      name,
      summary: "Backlog first",
      audience: { level: "role", role: "Planner" },
      widgets: [
        {
          kind: "backlog",
          name: "Backlog",
          size: "small",
          settings: backlogViewSettings(openingBacklogView),
        },
      ],
    });
  await publish(0, "Planning start");
  const made = fieldsOf(
    await sent(await last(home, "home_default_changed"), planner),
    "home_default",
  );
  assert.deepEqual(made?.role, { before: null, after: "Planner" });
  await publish(1, "Morning start");
  const event = await last(home, "home_default_changed");
  for (const reader of [planner, admin]) {
    const envelope = await sent(event, reader);
    assert.deepEqual(envelope.data.record.detail, await apiReads(reader, path));
    assert.deepEqual(fieldsOf(envelope, "home_default"), {
      name: { before: "Planning start", after: "Morning start" },
    });
  }
  assert.equal(await attempt(event, viewer), null, "published to Planners");
  const other = (await h.createSite("Example Plant 15", [])).id;
  const far = await account(["Admin"], "Far admin feed", other);
  assert.equal(await attempt(event, far, { siteId: other }), null);

  const withdrawn = await h.app.request(
    `http://hum.test${path}?revision=2`,
    { method: "DELETE", headers: callHeaders(h.bearer(token)) },
    { incoming: { socket: { remoteAddress: "192.0.2.10" } } },
  );
  assert.equal(withdrawn.status, 204);
  assert.equal(
    await attempt(await last(home, "home_default_changed"), admin),
    null,
  );
});

test("an agent's events go to Admins of a site where it works, with that site's part and nothing of a key", async () => {
  const other = (await h.createSite("Example Plant 16", [])).id;
  const [admin, manager, elsewhere, both] = [
    await account(["Admin"]),
    await account(["Manager"]),
    await account(["Admin"], "Other plant admin feed", other),
    await account(["Admin"], "Mixed feed", other),
  ];
  // Admin at the other site, Viewer here: the API shows it the agent.
  await as(h.admin, (tx) =>
    createRecord(tx, "site_member", {
      site_id: site,
      person_id: both.id,
      roles: ["Viewer"],
    }),
  );
  const token = (await h.signIn(h.admin)).token;
  const add = async (
    name: string,
    sites: { site_id: string; roles: Role[] }[],
  ) =>
    parseAgentWithKey(
      await call(token, "POST", "/api/agents", {
        kind: "agent",
        name,
        acts_for_id: null,
        sites,
        company_role: null,
      }),
    );
  const added = await add("Example copilot", [
    { site_id: site, roles: ["Planner"] },
    { site_id: other, roles: ["Technician"] },
  ]);
  const bot = added.agent.id;
  const path = `/api/agents/${bot}`;
  const issued = parseAgentWithKey(await call(token, "POST", `${path}/keys`));
  await call(token, "POST", `${path}/keys/${added.key.id}/revoke`);
  await call(token, "PUT", `${path}/read-only`, { on: true });

  const secrets = [added, issued].flatMap(({ key }) => [
    key.key,
    createHash("sha256").update(key.key).digest("hex"),
  ]);
  const kinds = [
    "agent_added",
    "agent_key_issued",
    "agent_key_revoked",
    "agent_read_only_on",
  ] as const;
  const envelopes = new Map<string, WebhookEnvelope>();
  for (const kind of kinds) {
    const event = await last(bot, kind);
    assert.equal(event.site_id, null, "the organisation's own event");
    const envelope = await sent(event, admin);
    envelopes.set(kind, envelope);
    const far = await sent(event, elsewhere, { siteId: other });
    for (const [told, own, hidden] of [
      [envelope, site, other],
      [far, other, site],
    ] as const) {
      const body = JSON.stringify(told);
      assert.equal(at(told.data.record.detail, "sites.0.id"), own);
      assert.equal(at(told.data.record.detail, "sites.length"), 1);
      assert.ok(!body.includes(hidden), `${kind} names its other site`);
      assert.ok(!/last_four|key_hash/.test(body), kind);
      for (const secret of secrets) assert.ok(!body.includes(secret), kind);
    }
    assert.equal(await attempt(event, manager), null, `${kind} to a Manager`);
    assert.equal(
      await attempt(event, both),
      null,
      `${kind} to an account that is Admin at the other site only`,
    );
    assert.ok(await attempt(event, both, { siteId: other }));
  }
  assert.equal(at(await apiReads(both, path), "id"), bot);

  const change = (kind: (typeof kinds)[number], table: string) =>
    fieldsOf(envelopes.get(kind) as WebhookEnvelope, table);
  assert.deepEqual(change("agent_added", "person")?.name, {
    before: null,
    after: "Example copilot",
  });
  assert.deepEqual(change("agent_added", "agent")?.kind?.after, "agent");
  assert.deepEqual(
    envelopes.get("agent_key_issued")?.data.event.changes,
    [
      {
        record: { type: "agent_key", id: issued.key.id },
        fields: { agent_id: { before: null, after: bot } },
      },
    ],
    "which key, and nothing of it",
  );
  const now = envelopes.get("agent_key_revoked")?.data.record.detail;
  const answer = (await apiReads(admin, path)) as Record<string, unknown>;
  assert.equal(at(now, "revoked_keys"), true);
  assert.equal(at(now, "keys.length"), 1);
  for (const field of ["name", "acts_for", "sites", "read_only", "added_at"])
    assert.deepEqual(at(now, field), answer[field], field);
  assert.equal(
    change("agent_read_only_on", "agent")?.read_only_at?.before,
    null,
  );
  await call(token, "PUT", `${path}/read-only`, { on: false });
  const off = await last(bot, "agent_read_only_off");
  assert.equal(
    at((await sent(off, admin)).data.record.detail, "read_only"),
    null,
  );
  assert.equal(await attempt(off, manager), null);

  const away = await add("Other plant copilot", [
    { site_id: other, roles: ["Planner"] },
  ]);
  const farOnly = await last(away.agent.id, "agent_added");
  assert.equal(await attempt(farOnly, admin), null, "it doesn't work here");
  assert.ok(await attempt(farOnly, elsewhere, { siteId: other }));
});

test("a grant's events go to that site's Admins only, given or removed", async () => {
  const other = (await h.createSite("Example Plant 17", [])).id;
  const [admin, manager, elsewhere] = [
    await account(["Admin"]),
    await account(["Manager"]),
    await account(["Admin"], "Far admin", other),
  ];
  // Admin at both, so what it reads names both sites' grants.
  await as(h.admin, (tx) =>
    createRecord(tx, "site_member", {
      site_id: other,
      person_id: admin.id,
      roles: ["Admin"],
    }),
  );
  const token = (await h.signIn(h.admin)).token;
  const { agent } = parseAgentWithKey(
    await call(token, "POST", "/api/agents", {
      kind: "agent",
      name: "Example granted agent",
      acts_for_id: null,
      sites: [
        { site_id: site, roles: ["Planner"] },
        { site_id: other, roles: ["Planner"] },
      ],
      company_role: null,
    }),
  );
  const told = async (on: boolean) => {
    await call(token, "PUT", `/api/agents/${agent.id}/grants`, {
      site_id: site,
      action: "planWorkOrders",
      on,
    });
    const { rows } = await h.pool.query<ReadEvent>(
      `SELECT * FROM hum_event WHERE kind = $1 AND site_id = $2
       ORDER BY created_at DESC LIMIT 1`,
      [on ? "agent_grant_given" : "agent_grant_removed", site],
    );
    const event = rows[0] as ReadEvent;
    assert.equal(await attempt(event, manager), null);
    assert.equal(await attempt(event, elsewhere, { siteId: other }), null);
    assert.equal(
      await attempt({ ...event, site_id: other }, elsewhere, { siteId: other }),
      null,
      "another site's grant",
    );
    const envelope = await sent(event, admin);
    assert.deepEqual(at(envelope.data.record.detail, "grant"), {
      id: event.record_id,
      site_id: site,
      agent_id: agent.id,
      action: "planWorkOrders",
    });
    assert.equal(at(envelope.data.record.detail, "agent.id"), agent.id);
    assert.ok(!JSON.stringify(envelope).includes(other));
    return envelope;
  };
  const given = await told(true);
  assert.equal(fieldsOf(given, "agent_grant")?.action?.after, "planWorkOrders");
  assert.equal(
    at(given.data.record.detail, "agent.grants.0.grants.0.action"),
    "planWorkOrders",
  );
  const removed = await told(false);
  assert.equal(
    at(removed.data.record.detail, "agent.grants.0.grants.length"),
    0,
  );
});

test("a conflict and a late entry send their values to who settles them, and a marker to other readers", async () => {
  const [supervisor, viewer] = [
    await account(["Supervisor"]),
    await account(["Viewer"]),
  ];
  const requester = await person(["Requester"], "Sample Requester Two");
  const other = (await h.createSite("Example Plant 18", [])).id;
  const far = await account(["Supervisor"], "Far supervisor feed", other);
  const push = (change: object) =>
    api("Planner", "POST", "/api/sync/push", {
      changes: [
        {
          change_id: randomUUID(),
          site_id: site,
          base: {},
          made_at: new Date().toISOString(),
          made_offline: true,
          ...change,
        },
      ],
    });
  const inbox = `/api/sites/${site}/conflicts`;
  const listed = async (who: Account, list: string, entry: string) => {
    const found = at(await apiReads(who, inbox), list) as unknown[];
    return found.filter((one) => at(one, "row.id") === entry);
  };

  const place = await as(h.admin, (tx) =>
    createRecord(tx, "location", { site_id: site, name: "Pump room" }),
  );
  await api("Manager", "PATCH", `/api/locations/${place.id}`, {
    name: "Pump hall",
  });
  const clash = await push({
    table: "location",
    record_id: place.id,
    op: "update",
    fields: { name: "Pump bay" },
    base: { name: 0 },
  });
  const conflict = text(clash, "receipts.0.conflicts.0.id");
  const waiting = await last(conflict, "conflict_waiting");
  const whole = await sent(waiting, supervisor);
  assert.deepEqual(whole.data.record.detail, {
    open: await listed(supervisor, "open", conflict),
  });
  assert.deepEqual(fieldsOf(whole, "sync_conflict")?.client_value, {
    before: null,
    after: "Pump bay",
  });
  const marker = await sent(waiting, viewer);
  assert.deepEqual(marker.data.record.detail, {
    open: await listed(viewer, "open", conflict),
  });
  assert.equal(at(marker.data.record.detail, "open.0.row.detail"), false);
  assert.ok(!JSON.stringify(marker).includes("Pump bay"));
  assert.equal(fieldsOf(marker, "sync_conflict")?.client_person_id, undefined);
  assert.equal(await attempt(waiting, requester), null);
  assert.equal(await attempt(waiting, far), null);
  assert.equal(await attempt(waiting, far, { siteId: other }), null);

  const order = await createOrder("Balance the fan");
  const late = await push({
    table: "work_order",
    record_id: order,
    op: "command",
    fields: { kind: "plan", from: "approved" },
    access: 9, // the phone queued it under access that has since ended
  });
  const review = text(late, "receipts.0.review_id");
  const queued = await last(review, "review_entry_waiting");
  const entry = await sent(queued, supervisor);
  assert.deepEqual(entry.data.record.detail, {
    review: await listed(supervisor, "review", review),
  });
  assert.equal(
    at(fieldsOf(entry, "sync_conflict")?.late_was?.after, "status"),
    "to_plan",
    "statuses go by the names a key reads",
  );
  const cut = await sent(queued, viewer);
  assert.equal(at(cut.data.record.detail, "review.0.row.detail"), false);
  assert.equal(fieldsOf(cut, "sync_conflict")?.late_was, undefined);
  assert.equal(await attempt(queued, requester), null);

  const settled = await api("Supervisor", "POST", "/api/sync/push", {
    changes: [
      {
        change_id: randomUUID(),
        site_id: site,
        table: "sync_conflict",
        record_id: conflict,
        op: "command",
        fields: {
          kind: "settle",
          keep: "server",
          seen: at(whole.data.record.detail, "open.0.record.field_version"),
        },
        base: {},
        made_at: new Date().toISOString(),
        made_offline: false,
      },
    ],
  });
  assert.equal(at(settled, "receipts.0.outcome"), "applied");
  assert.equal(await attempt(waiting, supervisor), null, "no longer waiting");
});
