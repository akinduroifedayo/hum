import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import {
  type ActorTx,
  createRecord,
  removeRecord,
  setAuditContext,
  updateRecord,
  withActor,
} from "@hum/db";
import {
  type AgentProposalKind,
  agentWrites,
  backlogViewSettings,
  isNotificationKind,
  labelToken,
  NOTIFICATION_EVENTS,
  type NotificationKind,
  openingBacklogView,
  parseAgentProposalAnswer,
  parseAgentWithKey,
  type Role,
} from "@hum/session";
import { mediaDigest } from "@hum/sync";
import { Pool } from "pg";
import { rolesAt } from "../src/access.ts";
import {
  type AuditService,
  createAuditService,
  readAuditEntry,
} from "../src/audit.ts";
import type { ReadEvent } from "../src/event-readers.ts";
import { emitEvent } from "../src/events.ts";
import { sweepPmSummaries } from "../src/pm-summary.ts";
import {
  createPurchasingService,
  signedInPurchasing,
} from "../src/purchasing.ts";
import { sweepStockAlerts } from "../src/stock-replenishment.ts";
import { REVIEW_UNDO_GRACE_MS } from "../src/undo-time.ts";
import {
  WEBHOOK_EVENTS,
  type WebhookEnvelope,
  webhookPayload,
} from "../src/webhook-payload.ts";
import { createWorkOrdersService } from "../src/work-orders.ts";
import { csv, importRunner, onlyId, upload } from "./import-runner.ts";
import { programComments } from "./program-comments.ts";
import {
  callHeaders,
  noCloseOutRequired,
  readyToSchedule,
  type SyncHarness,
  services,
  startSyncHarness,
} from "./sync-harness.ts";
import { everyKindOfProposal } from "./webhook-proposals.ts";

interface Account {
  id: string;
  key: string;
}

let h: SyncHarness;
let site: string;
let reviewComments = false;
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
  { deliveryId = randomUUID() as string, siteId = site, pool = h.appPool } = {},
): Promise<WebhookEnvelope | null> {
  const envelope = await webhookPayload(pool, {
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

/**
 * One delivery tried again and again as its account's role changes: what
 * changed in `table` goes while the role may see it, and no value or id of it
 * goes while it may not. Answers the changes sent.
 */
async function followsRole(
  event: ReadEvent,
  who: { id: string },
  table: string,
  { may, mayNot }: { may: Role[]; mayNot: Role[] },
  hidden: readonly string[],
  siteId = site,
) {
  const deliveryId = randomUUID();
  const ids = (event.changes ?? [])
    .filter((change) => change.table === table)
    .map((change) => change.record_id);
  assert.ok(ids.length > 0, `no change to ${table} in ${event.kind}`);
  const told = [];
  for (const roles of [may, mayNot, may, mayNot, may]) {
    await setRoles(who.id, roles, siteId);
    const envelope = await attempt(event, who, { deliveryId, siteId });
    const changes = envelope?.data.event.changes?.filter(
      ({ record }) => record.type === table,
    );
    if (roles === may) {
      assert.deepEqual(changes?.map(({ record }) => record.id).sort(), [
        ...ids.sort(),
      ]);
      told.push(changes);
    } else {
      assert.deepEqual(changes ?? [], [], `${table} to ${mayNot}`);
      for (const value of [...ids, ...hidden])
        assert.ok(!JSON.stringify(envelope).includes(value), value);
    }
  }
  assert.deepEqual(told[1], told[0]);
  assert.deepEqual(told[2], told[0]);
  return told[0]?.map((change) => change.fields) ?? [];
}

/** Each change as if its row were another site's, and another site's row as if it were this one's. */
async function keepsToItsSite(
  event: ReadEvent,
  who: { id: string },
  table: string,
  elsewhere?: string,
) {
  const changes = event.changes ?? [];
  const other = randomUUID();
  const moved = await attempt(
    { ...event, changes: changes.map((c) => ({ ...c, site_id: other })) },
    who,
  );
  assert.deepEqual(moved?.data.event.changes ?? [], []);
  if (!elsewhere) return;
  const [change] = changes.filter((c) => c.table === table);
  assert.ok(change);
  const forged = await attempt(
    { ...event, changes: [{ ...change, record_id: elsewhere }] },
    who,
  );
  assert.ok(forged);
  assert.deepEqual(forged.data.event.changes, [], `another site's ${table}`);
}

let organisation: string;
/** Another site of the same organisation. */
let away: string;
/** A part in a bin of its own, bought in at a cost only the stores typed. */
async function stock(name: string, quantity: number, at = site) {
  const placed = await as(h.admin, async (tx) => {
    const part = await createRecord(tx, "part", {
      organisation_id: organisation,
      site_id: at,
      name,
      stock_unit: "each",
    });
    const room = await createRecord(tx, "storeroom", {
      site_id: at,
      name: `${name} store`,
    });
    const bin = await createRecord(tx, "storeroom_bin", {
      site_id: at,
      storeroom_id: room.id,
      name: "Shelf 1",
    });
    const placement = await createRecord(tx, "part_bin", {
      site_id: at,
      storeroom_id: room.id,
      bin_id: bin.id,
      part_id: part.id,
    });
    return { part: part.id, bin: bin.id, placement: placement.id };
  });
  if (quantity > 0)
    await api("Manager", "POST", `/api/sites/${at}/parts/opening-balances`, {
      source: "person",
      rows: [
        {
          part_id: placed.part,
          bin_id: placed.bin,
          quantity,
          unit_cost: 731,
          note: "Counted by hand",
        },
      ],
    });
  return placed;
}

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
  h = await startSyncHarness({
    purchasing: { policy: signedInPurchasing },
    reviewOutsideComments: (siteId) => reviewComments && siteId === site,
  });
  const plant = await h.createSite("Example Plant 12", []);
  site = plant.id;
  organisation = plant.organisation_id;
  away = (await h.createSite("Example Plant 13", [])).id;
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
          rule: null,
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
    .filter(([, placed]) =>
      ["asker_only", "upgrade_only", "named_people_only"].includes(placed),
    )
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
  assert.deepEqual(
    [
      fieldsOf(posted, "part_opening_balance")?.quantity,
      fieldsOf(posted, "part_opening_balance")?.unit_cost,
    ],
    [
      { before: null, after: 20 },
      { before: null, after: 731 },
    ],
  );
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
  for (const [kind, table, hidden] of [
    ["agent_added", "site_member", [other]],
    ["agent_key_issued", "agent_key", []],
    ["agent_key_revoked", "agent_key", []],
  ] as const) {
    const event = await last(bot, kind);
    const rows = event.changes?.filter((c) => c.table === table) ?? [];
    const here = rows.filter((c) => c.site_id !== other);
    const [fields] = await followsRole(
      { ...event, changes: here },
      admin,
      table,
      { may: ["Admin"], mayNot: ["Manager"] },
      hidden,
    );
    assert.ok(fields);
    if (kind === "agent_added") {
      assert.equal(rows.length, 2);
      assert.deepEqual(fields, {
        person_id: { before: null, after: bot },
        roles: { before: null, after: ["Planner"] },
      });
      const all = (await sent(event, admin)).data.event.changes;
      assert.equal(
        all?.filter(({ record }) => record.type === table).length,
        1,
        "its membership here only",
      );
    }
    if (kind === "agent_key_revoked")
      assert.deepEqual(Object.keys(fields), ["revoked_at"]);
  }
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

test("a job's stock changes go to whoever reads the site, and to nobody else", async () => {
  const reader = await person(["Viewer"], "Sample Stock Reader");
  const roles = {
    may: ["Viewer"] satisfies Role[],
    mayNot: ["Requester"] satisfies Role[],
  };
  const seal = await stock("Shaft Seal", 9);
  const order = await createOrder("Fit the shaft seal");
  const reservation = randomUUID();
  await api("Planner", "POST", `/api/work-orders/${order}/part-reservations`, {
    kind: "reserve_part",
    reservation_id: reservation,
    part_bin_id: seal.placement,
    quantity: 4,
  });
  const reserved = await last(order, "work_parts_reserved");
  const [held] = await followsRole(
    reserved,
    reader,
    "work_order_part_reservation",
    roles,
    [seal.placement],
  );
  assert.deepEqual(held?.reserved, { before: null, after: 4 });
  assert.deepEqual(held?.work_order_id?.after, order);
  assert.deepEqual(await followsRole(reserved, reader, "part_bin", roles, []), [
    { reserved: { before: 0, after: 4 } },
  ]);
  const there = await stock("Far Seal", 0, away);
  await keepsToItsSite(reserved, reader, "part_bin", there.placement);

  await api("Storekeeper", "POST", `/api/work-orders/${order}/part-kit/picks`, {
    pick_id: randomUUID(),
    reservation_id: reservation,
    quantity: 3,
    staging_spot: "Cage 4",
  });
  const picked = await last(order, "work_parts_picked");
  const [pick] = await followsRole(
    picked,
    reader,
    "work_order_part_pick",
    roles,
    ["Cage 4"],
  );
  assert.deepEqual(pick?.staging_spot, { before: null, after: "Cage 4" });
  const issue = randomUUID();
  await api("Storekeeper", "POST", `/api/sites/${site}/part-issues`, {
    id: issue,
    part_bin_id: seal.placement,
    quantity: 2,
    work_order_id: order,
  });
  const issued = await last(order, "work_parts_issued");
  const [movement] = await followsRole(issued, reader, "part_movement", roles, [
    "731",
  ]);
  assert.deepEqual(movement?.unit_cost, { before: null, after: 731 });
  for (const kept of ["variance", "receipt_unit_cost", "site_id"])
    assert.ok(!Object.hasOwn(movement ?? {}, kept), kept);
  await api(
    "Storekeeper",
    "POST",
    `/api/sites/${site}/part-issues/${issue}/returns`,
    {
      id: randomUUID(),
      quantity: 1,
    },
  );
  const returned = await sent(await last(order, "work_parts_returned"), reader);
  assert.equal(fieldsOf(returned, "part_movement")?.issue_id?.after, issue);

  // A row removed since still tells its change: pull sends its removal by the same rule.
  await as(h.admin, (tx) =>
    removeRecord(tx, "work_order_part_reservation", reservation),
  );
  assert.deepEqual(
    await followsRole(
      reserved,
      reader,
      "work_order_part_reservation",
      roles,
      [],
    ),
    [held],
  );
});

test("a failed serial inspection sends its outcome, without what only pull's server keeps", async () => {
  const reader = await person(["Viewer"], "Sample Serial Reader");
  const pump = await stock("Serial Pump", 0);
  const repair = await createOrder("Repair the serial pump");
  const waiting = await createOrder("Fit the serial pump");
  const cycle = await as(h.admin, async (tx) => {
    await updateRecord(tx, "work_order", waiting, {
      lead_id: id("Technician"),
    });
    await createRecord(tx, "work_order_part_reservation", {
      id: randomUUID(),
      site_id: site,
      work_order_id: waiting,
      part_bin_id: pump.placement,
      requested: 1,
      reserved: 0,
    });
    const issue = await createRecord(tx, "part_movement", {
      id: randomUUID(),
      site_id: site,
      part_bin_id: pump.placement,
      part_id: pump.part,
      work_order_id: waiting,
      location_id: line,
      quantity: 1,
      unit_cost: 12.5,
      amount: 12.5,
      no_cost: false,
      currency: "EUR",
      made_at: new Date(),
    });
    const made = await createRecord(tx, "serial_spare_repair_cycle", {
      id: randomUUID(),
      site_id: site,
      part_bin_id: pump.placement,
      part_id: pump.part,
      repair_work_order_id: repair,
      serial_number: "EX-1490",
      original_issue_id: issue.id,
    });
    return made.id;
  });
  await api(
    "Technician",
    "POST",
    `/api/sites/${site}/serial-spare-cycles/${cycle}/actions`,
    { kind: "inspect", id: randomUUID(), outcome: "fail" },
  );
  const failed = await last(waiting, "serial_spare_inspection_failed");
  assert.deepEqual(
    await followsRole(
      failed,
      reader,
      "serial_spare_action",
      { may: ["Viewer"], mayNot: ["Requester"] },
      [cycle],
    ),
    [
      {
        kind: { before: null, after: "inspect" },
        outcome: { before: null, after: "fail" },
        cycle_id: { before: null, after: cycle },
      },
    ],
  );
  const [action] =
    failed.changes?.filter((c) => c.table === "serial_spare_action") ?? [];
  assert.ok(action);
  const kept = await sent(
    {
      ...failed,
      changes: [
        {
          ...action,
          fields: {
            ...action.fields,
            passing_kind: { before: null, after: "Kept by pull" },
          },
        },
      ],
    },
    reader,
  );
  assert.ok(!JSON.stringify(kept).includes("Kept by pull"));
  await keepsToItsSite(failed, reader, "serial_spare_action");
});

test("a part's vendors, balances and fits go to whoever the part's own lists answer, removed or not", async () => {
  const reader = await person(["Viewer"], "Sample Parts Reader");
  const roles = {
    may: ["Viewer"] satisfies Role[],
    mayNot: ["Requester"] satisfies Role[],
  };
  const belt = await stock("Drive Belt", 6);
  const balance = await last(belt.part, "part_opening_balance_posted");
  const [posted] = await followsRole(
    balance,
    reader,
    "part_opening_balance",
    roles,
    ["Counted by hand", "731"],
  );
  assert.equal(posted?.unit_cost?.after, 731);

  const vendor = text(
    await api("Manager", "POST", `/api/sites/${site}/vendors`, {
      scope: "local",
      name: "Example Belt Trade",
    }),
    "vendor.id",
  );
  const vendors = `/api/sites/${site}/parts/${belt.part}/vendors`;
  const link = text(
    await api("Manager", "POST", vendors, {
      vendor_id: vendor,
      vendor_part_number: "BELT-1490",
      last_price: "18.50",
      lead_time_days: 3,
    }),
    "part_vendor.id",
  );
  const linked = await last(belt.part, "part_vendor_updated");
  const [offer] = await followsRole(linked, reader, "part_vendor", roles, [
    "BELT-1490",
    vendor,
  ]);
  assert.equal(offer?.last_price?.after, 18.5);
  const gone = await h.app.request(
    `http://hum.test${vendors}/${link}`,
    {
      method: "DELETE",
      headers: callHeaders(h.bearer(people.get("Manager")?.token as string)),
    },
    { incoming: { socket: { remoteAddress: "192.0.2.10" } } },
  );
  assert.ok(gone.ok, await gone.text());
  const removed = await last(belt.part, "part_vendor_updated");
  assert.notEqual(removed.id, linked.id);
  const [ended] = await followsRole(removed, reader, "part_vendor", roles, []);
  assert.equal(typeof ended?.deleted_at?.after, "string");
  assert.deepEqual(
    await followsRole(linked, reader, "part_vendor", roles, []),
    [offer],
    "the link has gone since",
  );

  const spares = `/api/sites/${site}/assets/${motor}/parts`;
  await api("Planner", "POST", spares, {
    part_id: belt.part,
    notes: "Two per motor",
  });
  const fitted = await last(motor, "part_fit_linked");
  const [fit] = await followsRole(fitted, reader, "asset_part", roles, [
    "Two per motor",
  ]);
  assert.equal(fit?.notes?.after, "Two per motor");
  const token = (await h.signIn(h.admin)).token;
  const type = await as(h.admin, (tx) =>
    createRecord(tx, "asset_type", {
      organisation_id: organisation,
      name: "Belt drive",
      fields: "[]",
    }),
  );
  const shared = await as(h.admin, (tx) =>
    createRecord(tx, "part", {
      organisation_id: organisation,
      site_id: null,
      name: "Shared Belt",
      stock_unit: "each",
    }),
  );
  await call(token, "POST", `/api/sites/${site}/asset-types/${type.id}/parts`, {
    part_id: shared.id,
    notes: "Every drive has one",
  });
  const everywhere = await last(shared.id, "part_fit_linked");
  assert.equal(everywhere.site_id, null);
  const [typed] = await followsRole(
    everywhere,
    reader,
    "asset_type_part",
    roles,
    ["Every drive has one"],
  );
  assert.equal(typed?.asset_type_id?.after, type.id);

  const far = await stock("Far Belt", 0, away);
  const others = await as(h.admin, async (tx) => {
    const fromAway = await createRecord(tx, "part_vendor", {
      site_id: away,
      part_id: shared.id,
      vendor_id: (
        await createRecord(tx, "vendor", {
          organisation_id: organisation,
          site_id: null,
          name: "Example Far Trade",
        })
      ).id,
      pack_size: 1,
      whole_pack_only: false,
    });
    return { vendor: fromAway.id, bin: far.placement };
  });
  await keepsToItsSite(removed, reader, "part_vendor", others.vendor);
  await keepsToItsSite(balance, reader, "part_opening_balance");
  await keepsToItsSite(fitted, reader, "asset_part");
});

test("a safety procedure's waiting version goes to those who manage it; others hear of the work order only", async () => {
  const reader = await account(["Planner"], "Procedures feed");
  const order = await createOrder("Lock out the drive");
  const bytes = Buffer.from("Example lockout steps");
  const hash = createHash("sha256").update(bytes).digest("hex");
  const file = {
    version_id: randomUUID(),
    file_name: "lockout-steps.pdf",
    mime_type: "application/pdf",
    byte_size: bytes.length,
    part_size: 64 * 1024,
    part_count: 1,
    digest: mediaDigest([createHash("sha256").update(bytes).digest()]),
  };
  await api("Planner", "POST", "/api/documents", {
    owner: { kind: "work_order", id: order },
    kind: "instruction",
    safety: true,
    title: "Lockout",
    file,
  });
  const put = await h.app.request(
    `http://hum.test/api/document-versions/${file.version_id}/parts/0`,
    {
      method: "PUT",
      headers: {
        ...h.bearer(people.get("Planner")?.token as string),
        "content-type": "application/octet-stream",
        "x-hum-part-sha256": hash,
      },
      body: bytes,
    },
    { incoming: { socket: { remoteAddress: "192.0.2.10" } } },
  );
  assert.ok(put.ok, await put.text());
  const waiting = await last(order, "safety_procedure_waiting");
  const [version] = await followsRole(
    waiting,
    reader,
    "document_version",
    { may: ["Planner"], mayNot: ["Technician"] },
    [file.digest],
  );
  assert.equal(typeof version?.verified_at?.after, "string");
  await setRoles(reader.id, ["Technician"]);
  assert.ok(await attempt(waiting, reader), "the work order's own event");
  await setRoles(reader.id, ["Planner"]);
  const told = await sent(
    {
      ...waiting,
      changes: (waiting.changes ?? []).map((c) => ({
        ...c,
        fields: { ...c.fields, digest: { before: null, after: file.digest } },
      })),
    },
    reader,
  );
  assert.deepEqual(fieldsOf(told, "document_version"), version);
  assert.ok(!JSON.stringify(told).includes(file.digest));
  await keepsToItsSite(waiting, reader, "document_version");
});

test("a request's photos go to the site's readers and its own reporter, without their hash", async () => {
  const [reporter, stranger] = [
    await person(["Requester"], "Sample Photo Reporter"),
    await person(["Requester"], "Sample Photo Stranger"),
  ];
  const reader = await person(["Viewer"], "Sample Photo Reader");
  const photo = {
    id: randomUUID(),
    byte_size: 512,
    part_size: 64 * 1024,
    digest: "a".repeat(64),
  };
  const request = randomUUID();
  await as(h.admin, (tx) =>
    updateRecord(tx, "site", site, { request_sign_in_required: true }),
  );
  await call(reporter.token, "POST", "/api/requester/requests", {
    id: request,
    label: labelToken({ kind: "asset", id: motor }),
    description: "Belt squeals",
    photos: [photo],
  });
  const event = await last(request, "request_waiting");
  const [seen] = await followsRole(
    event,
    reader,
    "media",
    { may: ["Viewer"], mayNot: ["Requester"] },
    [photo.digest],
  );
  assert.equal(seen?.byte_size?.after, 512);
  for (const who of [reader, reporter]) {
    await setRoles(reader.id, ["Viewer"]);
    const told = await sent(event, who);
    assert.equal(fieldsOf(told, "media")?.request_id?.after, request);
    assert.ok(!JSON.stringify(told).includes(photo.digest));
  }
  assert.equal(await attempt(event, stranger), null);
  await keepsToItsSite(event, reader, "media");

  // Other tables' changes, on an event the reporter does hear of.
  const other = randomUUID();
  await call(stranger.token, "POST", "/api/requester/requests", {
    id: other,
    label: labelToken({ kind: "asset", id: motor }),
    description: "Belt smells hot",
    photos: [{ ...photo, id: randomUUID() }],
  });
  const seal = await stock("Reported Seal", 2);
  await api("Planner", "POST", `/api/sites/${site}/assets/${motor}/parts`, {
    part_id: seal.part,
    notes: "One per motor",
  });
  const feed = await account(["Viewer"], "Keyed feed");
  await call(
    (await h.signIn(h.admin)).token,
    "POST",
    `/api/agents/${feed.id}/keys`,
  );
  const order = await createOrder("Fit the reported seal");
  await api("Planner", "POST", `/api/work-orders/${order}/part-reservations`, {
    kind: "reserve_part",
    reservation_id: randomUUID(),
    part_bin_id: seal.placement,
    quantity: 1,
  });
  const strange = (
    await Promise.all([
      last(other, "request_waiting"),
      last(seal.part, "part_opening_balance_posted"),
      last(motor, "part_fit_linked"),
      last(feed.id, "agent_added"),
      last(feed.id, "agent_key_issued"),
      last(order, "work_parts_reserved"),
    ])
  ).flatMap(({ changes }) => changes ?? []);
  const tables = new Set(strange.map((c) => c.table));
  for (const table of [
    "agent_key",
    "asset_part",
    "media",
    "part_bin",
    "part_opening_balance",
    "work_order_part_reservation",
  ])
    assert.ok(tables.has(table), table);
  const mixed = {
    ...event,
    changes: [...(event.changes ?? []), ...strange],
  };
  assert.deepEqual(
    (await sent(mixed, reporter)).data.event.changes,
    (await sent(event, reporter)).data.event.changes,
  );
  const staff = (await sent(mixed, reader)).data.event.changes ?? [];
  const types = new Set(staff.map(({ record }) => record.type));
  assert.ok(types.has("part_bin"));
  assert.ok(!types.has("agent_key"), "a key, on an event not about its agent");
  assert.ok(!types.has("site_member"));
});

/** What an agent asks a person to decide, through its own key. */
async function proposer(name: string, at = site) {
  const admin = (await h.signIn(h.admin)).token;
  const { key, agent } = parseAgentWithKey(
    await call(admin, "POST", "/api/agents", {
      kind: "agent",
      name,
      acts_for_id: null,
      sites: [{ site_id: at, roles: ["Planner"] }],
      company_role: null,
    }),
  );
  return {
    id: agent.id,
    propose: async (method: string, path: string, body: object) =>
      parseAgentProposalAnswer(
        await call(key.key, method, path, {
          reason: "Bearing noise rose on three rounds",
          ...body,
        }),
      ).proposal.id,
  };
}
const proposalsAt = (now: number) =>
  services(h.appPool, undefined, undefined, () => now).agentProposals;

test("a proposal goes as the audit trail shows it, to whoever the trail shows it, and reading it decides nothing", async () => {
  const copilot = await proposer("Sample Copilot");
  const order = await createOrder("Check the noisy bearing");
  const proposal = await copilot.propose("PATCH", `/api/work-orders/${order}`, {
    estimated_hours: 9,
  });
  const reader = await account(["Planner"], "Proposal feed");
  const made = await last(proposal, "agent_proposal_made");
  const roles = {
    may: ["Planner"] satisfies Role[],
    mayNot: [] satisfies Role[],
  };
  const [asked] = await followsRole(made, reader, "agent_proposal", roles, [
    "Bearing noise rose",
  ]);
  assert.deepEqual(asked?.work_order_id, { before: null, after: order });
  assert.deepEqual(asked?.status, { before: null, after: "waiting" });
  for (const kept of ["proposed", "sources", "agent_key_id", "seen"])
    assert.ok(!Object.hasOwn(asked ?? {}, kept), kept);
  const envelope = await sent(made, reader);
  const entry = at(envelope.data.record.detail, "entry");
  assert.ok(isObject(entry));
  const trail = (await call(
    reader.key,
    "GET",
    `/api/sites/${site}/audit?table=work_order&record=${order}`,
  )) as { entries: Record<string, unknown>[] };
  const {
    id: _id,
    actorEmail,
    sourceBy,
    ...listed
  } = trail.entries.find(
    (e) => e.id === String(made.changes?.[0]?.audit_entry_id),
  ) ?? {};
  assert.deepEqual(entry, listed);
  assert.ok(!/actorEmail|sourceBy|@/.test(JSON.stringify(envelope)));
  await keepsToItsSite(made, reader, "agent_proposal");
  const far = await account(["Admin"], "Far proposal feed", away);
  assert.equal(await attempt(made, far, { siteId: away }), null);
  assert.equal(await attempt({ ...made, changes: [] }, reader), null);

  // Rejected, with its Undo long over and nothing since to make it final.
  const rejected = await proposalsAt(Date.now() - 3_600_000).reject(
    id("Planner"),
    proposal,
    { reason: "Raised by hand" },
  );
  assert.ok(!("error" in rejected), JSON.stringify(rejected));
  const row = async () =>
    (
      await h.pool.query(
        `SELECT to_jsonb(p) AS proposal, (SELECT max(id) FROM audit_entry) AS audited,
                (SELECT count(*) FROM hum_event) AS events
         FROM agent_proposal p WHERE id = $1`,
        [proposal],
      )
    ).rows[0];
  const before = await row();
  assert.equal(before.proposal.status, "waiting");
  // A decision inside its Undo is an entry the trail doesn't show.
  const { rows: undoing } = await h.pool.query<{ id: string }>(
    "SELECT max(id) AS id FROM audit_entry WHERE record_id = $1",
    [proposal],
  );
  const pending = (made.changes ?? []).map((c) => ({
    ...c,
    audit_entry_id: Number(undoing[0]?.id),
  }));
  assert.notDeepEqual(pending, made.changes);
  assert.equal(await attempt({ ...made, changes: pending }, reader), null);
  assert.ok(await attempt(made, reader));
  assert.deepEqual(await row(), before, "the read wrote nothing");
  await proposalsAt(Date.now()).finalizeDue();
  const decided = await last(proposal, "agent_proposal_decided");
  const [decision] = await followsRole(
    decided,
    reader,
    "agent_proposal",
    roles,
    ["Raised by hand"],
  );
  assert.deepEqual(decision?.status, { before: "waiting", after: "rejected" });

  // The trail gives an Admin the decider's email. A webhook never does.
  const admin = await account(["Admin"], "Admin proposal feed");
  const shown = (await call(
    admin.key,
    "GET",
    `/api/sites/${site}/audit?table=work_order&record=${order}`,
  )) as { entries: Record<string, unknown>[] };
  const email = shown.entries.find(
    (e) => e.id === String(decided.changes?.[0]?.audit_entry_id),
  )?.actorEmail;
  assert.equal(typeof email, "string");
  assert.ok(
    !JSON.stringify(await sent(decided, admin)).includes(email as string),
  );

  // About an asset since removed, there is nothing left to read it on.
  const asset = await as(h.admin, (tx) =>
    createRecord(tx, "asset", {
      site_id: site,
      name: "Spare motor",
      location_id: line,
    }),
  );
  const change = await copilot.propose("PATCH", `/api/assets/${asset.id}`, {
    model: "M-9",
  });
  const about = await last(change, "agent_proposal_made");
  assert.ok(await attempt(about, admin));
  await as(h.admin, (tx) => removeRecord(tx, "asset", asset.id));
  assert.equal(await attempt(about, admin), null);
});

test("a proposal about a work order whose import is undone after the event is not sent", async () => {
  const imports = importRunner(h, (await h.signIn(h.admin)).token, site);
  const work = upload(
    csv("old-work.csv", [
      ["ID", "Title", "Place"],
      ["W1", "Old bearing job", "L1"],
    ]),
    {
      kind: "work_order",
      heads: { Title: "name", Place: "location" },
    },
  );
  const report = await imports.load(
    upload(
      csv("old-places.csv", [
        ["ID", "Name"],
        ["L1", "Old bay"],
      ]),
      {
        kind: "location",
        heads: { Name: "name" },
      },
    ),
    {
      ...work,
      sources: work.sources.map((source) => ({
        ...source,
        mappings: source.mappings.map((mapping) => ({
          ...mapping,
          blanks: {
            status: "approved",
            priority: "normal",
            work_type: "corrective",
          },
        })),
      })),
    },
  );
  const order = onlyId(report, "work_order");
  const copilot = await proposer("Old Work Copilot");
  const proposal = await copilot.propose("PATCH", `/api/work-orders/${order}`, {
    estimated_hours: 9,
  });
  const reader = await account(["Admin"], "Old work feed");
  const made = await last(proposal, "agent_proposal_made");
  assert.ok(await attempt(made, reader));
  await api("Planner", "POST", `/api/work-orders/${order}/cancel`, {
    from: "approved",
    reason: "Raised twice",
  });
  assert.ok(await attempt(made, reader), "Cancelled alone, it is still sent");
  await imports.undo(report.id);
  assert.equal(await attempt(made, reader), null);
});

test("a proposal to make a work order goes only to an account that plans work and may read the whole trail", async () => {
  const copilot = await proposer("Sample Maker");
  const proposal = await copilot.propose(
    "POST",
    `/api/sites/${site}/work-orders`,
    {
      asset_id: motor,
      location_id: null,
      title: "Replace the noisy bearing",
      work_type: "corrective",
      urgency: "normal",
    },
  );
  const reader = await account(["Manager"], "New work feed");
  const made = await last(proposal, "agent_proposal_made");
  const deliveryId = randomUUID();
  const both: Role[] = ["Planner", "Manager"];
  for (const roles of [both, ["Planner"], both, ["Manager"]] as Role[][]) {
    await setRoles(reader.id, roles);
    const envelope = await attempt(made, reader, { deliveryId });
    assert.equal(envelope !== null, roles === both, roles.join());
    assert.ok(
      !JSON.stringify(envelope?.data.event ?? null).includes("noisy bearing"),
    );
  }
});

/** A program that sends readings, and a meter of its own to send them to. */
async function meterReader(name: string) {
  const token = (await h.signIn(h.admin)).token;
  const { agent, key } = parseAgentWithKey(
    await call(token, "POST", "/api/agents", {
      kind: "integration",
      name,
      acts_for_id: null,
      sites: [{ site_id: site, roles: ["Technician"] }],
      company_role: null,
    }),
  );
  const asset = await as(h.admin, (tx) =>
    createRecord(tx, "asset", {
      site_id: site,
      name: `${name} press`,
      location_id: line,
    }),
  );
  const meter = text(
    await api(
      "Planner",
      "POST",
      `/api/sites/${site}/assets/${asset.id}/meters`,
      { name: "Strokes", kind: "counter", unit: "strokes" },
    ),
    "meter.id",
  );
  return {
    id: agent.id,
    asset: asset.id as string,
    meter,
    grant: (on: boolean, action = "recordMeterReading") =>
      call(token, "PUT", `/api/agents/${agent.id}/grants`, {
        site_id: site,
        action,
        on,
      }),
    send: (value: number) =>
      call(key.key, "POST", `/api/sites/${site}/meters/${meter}/readings`, {
        value,
        recorded_at: new Date(Date.now() - 60_000).toISOString(),
        reason: "Read from the line controller",
      }),
    comment: (order: string, body: string) =>
      call(key.key, "POST", `/api/work-orders/${order}/comments`, {
        body,
        mentions: [],
        reason: "The run log shows it",
      }),
    keyId: key.id,
    /** Nothing of its key may be in a body. */
    hidesKey(body: string) {
      for (const part of [
        key.key,
        key.key.slice(-8),
        `"${key.last_four}"`,
        createHash("sha256").update(key.key).digest("hex"),
      ])
        assert.ok(!body.includes(part), "part of its key");
    },
  };
}

test("a reading a program sent says so, whether it was saved at once or a person confirmed it", async () => {
  const program = await meterReader("Example line reader");
  const viewer = await account(["Viewer"], "Readings feed");
  const far = await account(["Admin"], "Far readings feed", away);
  await program.grant(true);
  const direct = text(await program.send(100), "written.reading.id");
  await program.grant(false);
  const proposed = text(await program.send(110), "proposal.id");
  const waiting = await last(proposed, "agent_proposal_made");
  const service = proposalsAt(Date.now());
  const seen = await service.detail(id("Technician"), proposed, agentWrites);
  assert.ok("proposal" in seen, JSON.stringify(seen));
  const confirmed = await service.confirm(id("Technician"), proposed, {
    seen: seen.proposal.seen,
  });
  assert.ok(!("error" in confirmed), JSON.stringify(confirmed));
  await proposalsAt(Date.now() + REVIEW_UNDO_GRACE_MS + 1).finalizeDue();

  for (const [reading, accepted] of [
    [direct, null],
    [proposed, { by_name: "Sample Technician", edited: false }],
  ] as const) {
    const event = await last(reading, "meter_reading_recorded");
    const envelope = await sent(event, viewer);
    assert.deepEqual(envelope.data.event.actor, {
      type: "integration",
      id: program.id,
      name: "Example line reader",
      role: "Technician",
    });
    assert.equal(envelope.data.event.source, "integration");
    const { detail } = envelope.data.record;
    assert.equal(at(detail, "reading.source"), "api");
    assert.deepEqual(at(detail, "reading.program.accepted"), accepted);
    assert.equal(at(detail, "reading.program.id"), program.id);
    assert.equal(fieldsOf(envelope, "meter_reading")?.source?.after, "api");
    const body = JSON.stringify(envelope);
    program.hidesKey(body);
    assert.ok(!body.includes(program.keyId), "names its key");
    assert.equal(await attempt(event, far, { siteId: away }), null);
  }

  // The proposal: to whoever reads its asset, and which meter it is for.
  const decided = await last(proposed, "agent_proposal_decided");
  for (const [event, status] of [
    [waiting, { before: null, after: "waiting" }],
    [decided, { before: "waiting", after: "confirmed" }],
  ] as const) {
    const envelope = await sent(event, viewer);
    const fields = fieldsOf(envelope, "agent_proposal");
    assert.deepEqual(fields?.status, status);
    if (event === waiting) {
      assert.deepEqual(fields?.kind?.after, "meter_reading");
      assert.deepEqual(fields?.meter_id?.after, program.meter);
      assert.deepEqual(fields?.asset_id?.after, program.asset);
    }
    const body = JSON.stringify(envelope);
    program.hidesKey(body);
    assert.ok(!body.includes(program.keyId), "names its key");
    assert.equal(await attempt(event, far, { siteId: away }), null);
    await keepsToItsSite(event, viewer, "agent_proposal");
    await followsRole(
      event,
      viewer,
      "agent_proposal",
      { may: ["Viewer"], mayNot: ["Requester"] },
      [program.meter, "line controller"],
    );
  }

  // Why a confirmed one went back to waiting is for those who decide it.
  const returned = {
    ...waiting,
    changes: (waiting.changes ?? []).map((change) => ({
      ...change,
      fields: {
        ...change.fields,
        returned_as: { before: "reading_flag_changed", after: null },
      },
    })),
  };
  assert.ok(
    !JSON.stringify(await sent(returned, viewer)).includes("returned_as"),
  );
});

test("a program's own grants show in its record, to that site's Admins only", async () => {
  const program = await meterReader("Example granted reader");
  const [admin, manager, far] = [
    await account(["Admin"], "Grants feed"),
    await account(["Manager"], "Manager grants feed"),
    await account(["Admin"], "Far grants feed", away),
  ];
  for (const [action, on] of [
    ["recordMeterReading", true],
    ["recordMeterReading", false],
    ["commentOnWorkOrders", true],
    ["commentOnWorkOrders", false],
  ] as const) {
    await program.grant(on, action);
    const { rows } = await h.pool.query<ReadEvent>(
      `SELECT e.* FROM hum_event e JOIN agent_grant g ON g.id = e.record_id
       WHERE e.kind = $1 AND g.agent_id = $2 AND g.action = $3`,
      [on ? "agent_grant_given" : "agent_grant_removed", program.id, action],
    );
    const event = rows[0] as ReadEvent;
    const envelope = await sent(event, admin);
    const { detail } = envelope.data.record;
    assert.equal(at(detail, "grant.action"), action);
    const grants = at(detail, "agent.grants.0.grants") as { action: string }[];
    assert.deepEqual(
      grants.map(({ action }) => action),
      on ? [action] : [],
    );
    program.hidesKey(JSON.stringify(envelope));
    assert.equal(await attempt(event, manager), null);
    assert.equal(await attempt(event, far, { siteId: away }), null);
    assert.equal(
      await attempt({ ...event, site_id: away }, far, { siteId: away }),
      null,
    );
  }
});

test("an asset an undone import kept is gone: nothing about it is sent", async () => {
  const copilot = await proposer("Sample Undone Copilot");
  const viewer = await account(["Viewer"], "Undone feed");
  const kept = await as(h.admin, (tx) =>
    createRecord(tx, "asset", {
      site_id: site,
      name: "Imported press",
      location_id: line,
    }),
  );
  await api("Planner", "PATCH", `/api/assets/${kept.id}`, { model: "M-4" });
  const proposal = await copilot.propose("PATCH", `/api/assets/${kept.id}`, {
    model: "M-9",
  });
  const told = [
    await last(kept.id, "asset_changed"),
    await last(proposal, "agent_proposal_made"),
  ];
  for (const event of told) assert.ok(await attempt(event, viewer));
  await as(h.admin, (tx) =>
    updateRecord(tx, "asset", kept.id, { undone_at: new Date().toISOString() }),
  );
  for (const event of told)
    assert.equal(await attempt(event, viewer), null, event.kind);
});

/**
 * What the audit trail's own page shows the account of the same entry, less
 * the parts a webhook drops: what the projection must say. A page is slow, so
 * `pages` keeps each for the next event on it.
 */
async function trailShows(
  event: ReadEvent,
  who: { id: string },
  pages = new Map<string, ReturnType<AuditService["page"]>>(),
) {
  const told = event.changes?.find((c) => c.table === "agent_proposal");
  assert.ok(told);
  const { rows } = await h.pool.query<Record<string, string | null>>(
    "SELECT after_value ->> 'work_order_id' AS work_order, after_value ->> 'asset_id' AS asset, after_value ->> 'location_id' AS location, after_value ->> 'request_id' AS request FROM audit_entry WHERE id = $1",
    [told.audit_entry_id],
  );
  const table = (["work_order", "asset", "location", "request"] as const).find(
    (one) => rows[0]?.[one],
  );
  const record = (table && rows[0]?.[table]) ?? told.record_id;
  const trail = createAuditService({ pool: h.appPool });
  const key = `${who.id} ${record}`;
  const { site_id } = event;
  assert.ok(site_id);
  const asked =
    pages.get(key) ?? trail.page(who.id, site_id, { record, table }, 200);
  pages.set(key, asked);
  const page = await asked;
  if ("error" in page) return null;
  const found = page.entries.find((e) => e.id === String(told.audit_entry_id));
  if (!found) return null;
  const { id: _id, actorEmail, sourceBy, ...entry } = found;
  return { id: told.record_id, site_id, entry };
}

async function everyKind(copilot: Awaited<ReturnType<typeof proposer>>) {
  reviewComments = true;
  try {
    return await everyKindOfProposal(h, {
      site,
      location: line,
      asset: motor,
      order: await createOrder("Check the hot gearbox"),
      asker: id("Technician"),
      agent: copilot.id,
      asPlanner: (method, path, body) => api("Planner", method, path, body),
      propose: copilot.propose,
    });
  } finally {
    reviewComments = false;
  }
}

/** Every envelope's proposal is safe to send: no address, key, source, proposed value's column or decider's list. */
const nothingKept = (envelope: WebhookEnvelope) =>
  assert.doesNotMatch(
    JSON.stringify(envelope),
    /@|actorEmail|sourceBy|"proposed"|"base"|"sources"|agent_key|last_four|key_ending|can_decide|confirmers/,
  );

test("each kind of proposal goes to the roles the trail shows it to, in the trail's words", async () => {
  const copilot = await proposer("Every Kind Copilot");
  const asked = await everyKind(copilot);
  const roles: Role[][] = [
    ["Planner"],
    ["Admin"],
    ["Viewer"],
    ["Manager"],
    ["Planner", "Manager"],
  ];
  const readers: [string, { id: string }][] = await Promise.all(
    roles.map(async (held) => [
      held.join(" and "),
      await account(held, `Every kind ${held.join(" and ")}`),
    ]),
  );
  // A webhook's account can't be a Requester, so a person stands in for one.
  readers.push(["Requester", await person(["Requester"], "Sample Asker")]);
  const readsSite = [
    "Planner",
    "Admin",
    "Viewer",
    "Manager",
    "Planner and Manager",
  ];
  // One that made no record: who may export the trail and could make the record.
  const expected: Record<AgentProposalKind, string[]> = {
    create: ["Planner and Manager"],
    change: readsSite,
    priority: readsSite,
    asset_create: ["Admin", "Manager", "Planner and Manager"],
    asset_change: readsSite,
    location_create: ["Admin", "Manager", "Planner and Manager"],
    location_change: readsSite,
    triage: readsSite,
    meter_reading: readsSite,
    // A comment's words, where its own entries show: to who sees its history.
    comment: ["Admin", "Manager", "Planner and Manager"],
    comment_edit: ["Admin", "Manager", "Planner and Manager"],
    comment_withdraw: ["Admin", "Manager", "Planner and Manager"],
    status_move: readsSite,
    request_create: ["Admin", "Manager", "Planner and Manager"],
  };
  const pages: Parameters<typeof trailShows>[2] = new Map();
  const check = async (kind: NotificationKind, parity = true) => {
    const got: Record<string, string[]> = {};
    for (const [name, { id: proposal, table, linked }] of Object.entries(
      asked,
    )) {
      const event = await last(proposal, kind);
      got[name] = [];
      for (const [role, who] of readers) {
        const envelope = await attempt(event, who);
        if (parity)
          assert.deepEqual(
            envelope?.data.record.detail ?? null,
            await trailShows(event, who, pages),
            `${name} to ${role}`,
          );
        if (!envelope) continue;
        got[name].push(role);
        nothingKept(envelope);
        const entry = at(envelope.data.record.detail, "entry");
        assert.equal(at(entry, "recordId"), linked ?? proposal);
        const fields = fieldsOf(envelope, "agent_proposal");
        for (const one of ["work_order", "asset", "location", "request"])
          if (kind === "agent_proposal_made")
            assert.equal(
              fields?.[`${one}_id`]?.after ?? null,
              one === table ? linked : null,
              `${name}'s ${one}`,
            );
      }
    }
    return got;
  };
  assert.deepEqual(await check("agent_proposal_made", false), expected);

  for (const { id: proposal } of Object.values(asked)) {
    const answer = await proposalsAt(Date.now() - 3_600_000).reject(
      id("Planner"),
      proposal,
      { reason: "Not this week" },
      agentWrites,
    );
    assert.ok(!("error" in answer), JSON.stringify(answer));
  }
  await proposalsAt(Date.now()).finalizeDue();
  // Without statistics the trail's own pages, read here to compare, take seconds each.
  await h.pool.query("ANALYZE");
  assert.deepEqual(await check("agent_proposal_decided"), expected);
  assert.deepEqual(await check("agent_proposal_made"), expected);
});

test("a proposal to make an asset follows its account's role and access from one try to the next", async () => {
  const copilot = await proposer("Role Change Copilot");
  const proposal = await copilot.propose("POST", `/api/sites/${site}/assets`, {
    id: randomUUID(),
    name: "Labeller L-10",
    location_id: line,
  });
  const made = await last(proposal, "agent_proposal_made");
  const reader = await account(["Manager"], "Role change feed");
  const deliveryId = randomUUID();
  const tries = [];
  for (const roles of [
    ["Manager"],
    ["Viewer"],
    ["Admin"],
    ["Planner"],
    ["Manager"],
  ] as Role[][]) {
    await setRoles(reader.id, roles);
    const envelope = await attempt(made, reader, { deliveryId });
    tries.push([roles[0], envelope !== null]);
  }
  assert.deepEqual(tries, [
    ["Manager", true],
    ["Viewer", false],
    ["Admin", true],
    ["Planner", false],
    ["Manager", true],
  ]);

  // The roles a delivery began with don't outlive the access they came from.
  const target = {
    siteId: site,
    accountId: reader.id,
    held: await rolesAt(h.appPool, reader.id, site),
  };
  const retry = () =>
    webhookPayload(h.appPool, { deliveryId, event: made, target });
  assert.ok(await retry());
  await as(h.admin, async (tx) => {
    const { rows } = await tx.client.query<{ id: string }>(
      "SELECT id FROM site_member WHERE person_id = $1",
      [reader.id],
    );
    await removeRecord(tx, "site_member", rows[0]?.id as string, { roles: [] });
  });
  assert.equal(await retry(), null, "its access ended before the retry");
});

test("a proposal never goes to another site's webhook, nor under an entry that isn't its own", async () => {
  const copilot = await proposer("One Site Copilot");
  const order = await createOrder("Check the guard");
  const [first, second] = [
    await copilot.propose("PATCH", `/api/work-orders/${order}`, {
      estimated_hours: 5,
    }),
    await copilot.propose("PATCH", `/api/assets/${motor}`, { model: "DM-1" }),
  ];
  const [made, other] = [
    await last(first, "agent_proposal_made"),
    await last(second, "agent_proposal_made"),
  ];
  const far = await account(["Admin"], "Other site proposal feed", away);
  const both = await account(["Admin"], "Both sites proposal feed");
  await as(h.admin, (tx) =>
    createRecord(tx, "site_member", {
      site_id: away,
      person_id: both.id,
      roles: ["Admin"],
    }),
  );
  assert.ok(await attempt(made, both));
  // The event as stored, and the same one claiming the other site or the organisation.
  for (const event of [
    made,
    { ...made, site_id: away },
    { ...made, site_id: null },
  ]) {
    assert.equal(await attempt(event, far, { siteId: away }), null);
    assert.equal(await attempt(event, far), null);
    assert.equal(await attempt(event, both, { siteId: away }), null);
  }
  // The trail's own read of one entry keeps to the record it is asked on.
  const entry = String(made.changes?.[0]?.audit_entry_id);
  for (const [table, record, shown] of [
    ["work_order", order, entry],
    ["asset", motor, undefined],
  ] as const) {
    const on = { table, record };
    const found = await readAuditEntry(h.appPool, both.id, site, entry, on);
    assert.equal(found && "id" in found ? found.id : undefined, shown, table);
  }

  const { rows } = await h.pool.query<{ id: string }>(
    "SELECT id FROM audit_entry WHERE table_name = 'work_order' AND record_id = $1 LIMIT 1",
    [order],
  );
  const under = (entry: number | undefined) => ({
    ...made,
    changes: (made.changes ?? []).map((c) => ({
      ...c,
      audit_entry_id: entry as number,
    })),
  });
  for (const [entry, whose] of [
    [other.changes?.[0]?.audit_entry_id, "another proposal's"],
    [Number(rows[0]?.id), "its work order's"],
    [2_000_000_000, "no"],
  ] as const) {
    assert.notEqual(entry, made.changes?.[0]?.audit_entry_id);
    assert.equal(await attempt(under(entry), both), null, `${whose} entry`);
  }
  assert.equal(await attempt({ ...made, record_id: second }, both), null);

  // Hum never moves a proposal. One found at another site than its entry says isn't sent.
  const moveTo = async (at: string) => {
    const client = await h.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SET LOCAL session_replication_role = replica");
      await client.query(
        "UPDATE agent_proposal SET site_id = $2 WHERE id = $1",
        [first, at],
      );
      await client.query("COMMIT");
    } finally {
      client.release();
    }
  };
  await moveTo(away);
  assert.equal(await attempt(made, both), null);
  await moveTo(site);
  assert.ok(await attempt(made, both));
});

test("a proposal sent late says what its own change said, and nothing once its record or site is gone", async () => {
  const copilot = await proposer("Late Copilot");
  const asked = await everyKind(copilot);
  const wide = await account(["Planner", "Manager"], "Late wide feed");
  const viewer = await account(["Viewer"], "Late viewer feed");
  const early = new Map<string, WebhookEnvelope>();
  for (const [name, { id: proposal }] of Object.entries(asked))
    early.set(
      name,
      await sent(await last(proposal, "agent_proposal_made"), wide, {
        deliveryId: proposal,
      }),
    );

  // Decided: the made event still tells of the making, never of the decision.
  const planner = proposalsAt(Date.now() - 3_600_000);
  const refused = await planner.reject(id("Planner"), asked.change.id, {
    reason: "Too long",
  });
  assert.ok(!("error" in refused), JSON.stringify(refused));
  for (const name of [
    "create",
    "asset_create",
    "location_create",
    "meter_reading",
  ] as const) {
    const seen = await planner.detail(
      id("Planner"),
      asked[name].id,
      agentWrites,
    );
    assert.ok(!("error" in seen), JSON.stringify(seen));
    const confirmed = await planner.confirm(id("Planner"), asked[name].id, {
      seen: seen.proposal.seen,
      ...(name === "create" && { urgency: "normal", priority: 3 }),
    });
    assert.ok(!("error" in confirmed), JSON.stringify(confirmed));
  }
  await proposalsAt(Date.now()).finalizeDue();
  const again = async (name: keyof typeof asked, who = wide) =>
    attempt(await last(asked[name].id, "agent_proposal_made"), who, {
      deliveryId: asked[name].id,
    });
  for (const name of [
    "change",
    "create",
    "asset_create",
    "meter_reading",
  ] as const)
    assert.deepEqual(await again(name), early.get(name), name);
  assert.ok(!JSON.stringify(await again("change")).includes("Too long"));

  // A create that made its record: that decision is on the record, for its readers.
  const madeBy = async (name: "create" | "asset_create", column: string) => {
    const decided = await last(asked[name].id, "agent_proposal_decided");
    const envelope = await sent(decided, viewer);
    assert.deepEqual(
      envelope.data.record.detail,
      await trailShows(decided, viewer),
    );
    assert.equal(await again(name, viewer), null, "the making stays narrow");
    const record = fieldsOf(envelope, "agent_proposal")?.[column]?.after;
    assert.equal(typeof record, "string");
    return { decided, record: record as string };
  };
  await h.pool.query("ANALYZE");
  await madeBy("create", "work_order_id");
  const asset = await madeBy("asset_create", "asset_id");

  // A location has the ID of the proposal that made it: its own entry isn't the proposal's.
  const placed = asked.location_create.id;
  const { rows } = await h.pool.query<{ id: string }>(
    "SELECT id FROM audit_entry WHERE table_name = 'location' AND record_id = $1",
    [placed],
  );
  assert.ok(rows[0]);
  const decided = await last(placed, "agent_proposal_decided");
  assert.ok(await attempt(decided, wide));
  const changes = (decided.changes ?? []).map((c) => ({
    ...c,
    audit_entry_id: Number(rows[0]?.id),
  }));
  assert.equal(await attempt({ ...decided, changes }, wide), null);

  // Gone: nothing, whoever asks. Hum never removes a work order or a request.
  const remove = (table: "asset" | "location", gone: string) =>
    as(h.admin, (tx) => removeRecord(tx, table, gone));
  for (const [name, table] of [
    ["asset_change", "asset"],
    ["location_change", "location"],
    ["meter_reading", "asset"],
  ] as const) {
    assert.ok(await again(name, viewer), name);
    await remove(table, asked[name].linked as string);
    for (const who of [wide, viewer])
      assert.equal(await again(name, who), null, `${name}'s record is gone`);
  }
  await remove("asset", asset.record);
  for (const who of [wide, viewer])
    assert.equal(
      await attempt(asset.decided, who),
      null,
      "what it made is gone",
    );
  // The making named no record, so it reads on as the trail still shows it.
  assert.deepEqual(await again("asset_create"), early.get("asset_create"));

  const closing = (await h.createSite("Example Plant 14", [])).id;
  const [spare] = await as(h.admin, async (tx) => {
    const { id: hall } = await createRecord(tx, "location", {
      site_id: closing,
      name: "Closing hall",
    });
    return [
      await createRecord(tx, "asset", {
        site_id: closing,
        name: "Closing motor",
        location_id: hall,
      }),
    ];
  });
  const there = await proposer("Closing Copilot", closing);
  const about = await last(
    await there.propose("PATCH", `/api/assets/${spare?.id}`, { model: "C-1" }),
    "agent_proposal_made",
  );
  const reader = await account(["Admin"], "Closing feed", closing);
  assert.ok(await attempt(about, reader, { siteId: closing }));
  await as(h.admin, (tx) => removeRecord(tx, "site", closing));
  assert.equal(await attempt(about, reader, { siteId: closing }), null);
});

test("reading a proposal writes nothing, with an Undo overdue, and needs no more than a read-only connection", async () => {
  const copilot = await proposer("Read Only Copilot");
  const asked = await everyKind(copilot);
  const wide = await account(["Planner", "Manager"], "Read only feed");
  // Each is decided with its Undo long over, so any read that decides would write.
  // A confirmed one would write its record, as the person who confirmed it. A
  // confirmed create has no Undo: it is made at once.
  const planner = proposalsAt(Date.now() - 3_600_000);
  const shown = [];
  for (const [name, { id: proposal }] of Object.entries(asked)) {
    const seen = await planner.detail(id("Planner"), proposal, agentWrites);
    assert.ok(!("error" in seen), JSON.stringify(seen));
    shown.push({ name, proposal, seen: seen.proposal.seen });
  }
  for (const { name, proposal, seen } of shown) {
    const answer =
      name === "change" || name === "triage"
        ? await planner.reject(id("Planner"), proposal, {
            reason: "Kept to ourselves",
          })
        : await planner.confirm(id("Planner"), proposal, {
            seen,
            ...(name === "create" && { urgency: "normal", priority: 3 }),
          });
    assert.ok(!("error" in answer), `${name}: ${JSON.stringify(answer)}`);
  }
  const everything = async () => {
    const { rows: tables } = await h.pool.query<{ name: string }>(
      "SELECT c.oid::regclass::text AS name FROM pg_class c WHERE c.relkind = 'r' AND c.relnamespace = 'public'::regnamespace ORDER BY 1",
    );
    const all: Record<string, unknown> = {};
    for (const { name } of tables)
      all[name] = (
        await h.pool.query(
          `SELECT count(*), md5(string_agg(t::text, ',' ORDER BY t::text)) FROM ${name} t`,
        )
      ).rows[0];
    for (const written of ["agent_proposal", "meter_reading", "notification"])
      assert.ok(all[written], written);
    return all;
  };
  const pool = new Pool({
    ...h.appPool.options,
    options: "-c default_transaction_read_only=on",
  });
  try {
    const { rows } = await pool.query(
      "SELECT current_setting('transaction_read_only') AS only_reads, current_setting('jit') AS jit",
    );
    assert.deepEqual(rows, [{ only_reads: "on", jit: "on" }]);
    const before = await everything();
    for (const [name, { id: proposal }] of Object.entries(asked)) {
      const made = await last(proposal, "agent_proposal_made");
      for (const on of [pool, h.appPool]) {
        const envelope = await sent(made, wide, { pool: on });
        assert.ok(
          !JSON.stringify(envelope).includes("Kept to ourselves"),
          `${name} tells of a decision inside its Undo`,
        );
      }
      const { rows: pending } = await h.pool.query<{ id: string }>(
        `SELECT max(e.id) AS id FROM audit_entry e JOIN agent_proposal p ON p.id = e.record_id
         WHERE p.id = $1 AND p.pending IS NOT NULL AND e.table_name = 'agent_proposal'
         HAVING count(*) > 0`,
        [proposal],
      );
      assert.equal(pending.length, name.endsWith("create") ? 0 : 1, name);
      if (!pending[0]) continue;
      const changes = (made.changes ?? []).map((c) => ({
        ...c,
        audit_entry_id: Number(pending[0]?.id),
      }));
      assert.notDeepEqual(changes, made.changes);
      for (const on of [pool, h.appPool])
        assert.equal(
          await attempt({ ...made, changes }, wide, { pool: on }),
          null,
        );
    }
    assert.deepEqual(await everything(), before);

    // The Undo was overdue all along: Hum's own sweep now writes the decisions.
    assert.ok((await proposalsAt(Date.now()).finalizeDue()) >= 6);
    const decided = await everything();
    assert.notDeepEqual(decided.meter_reading, before.meter_reading);
    const admin = await account(["Admin"], "Read only agent feed");
    const program = await meterReader("Read only line reader");
    await program.grant(true);
    const { rows: about } = await h.pool.query<ReadEvent>(
      `SELECT * FROM hum_event WHERE record_id = $1 AND kind IN ('agent_added', 'agent_key_issued')
       UNION ALL SELECT e.* FROM hum_event e JOIN agent_grant g ON g.id = e.record_id WHERE g.agent_id = $1`,
      [program.id],
    );
    assert.deepEqual(about.map(({ kind }) => kind).sort(), [
      "agent_added",
      "agent_grant_given",
      "agent_key_issued",
    ]);
    const settled = await everything();
    for (const event of about) await sent(event, admin, { pool });
    for (const { id: proposal } of Object.values(asked))
      for (const kind of [
        "agent_proposal_made",
        "agent_proposal_decided",
      ] as const)
        await sent(await last(proposal, kind), wide, { pool });
    assert.deepEqual(await everything(), settled);
  } finally {
    await pool.end();
  }
});

/** A made proposal's event, on an audit entry like its own but for `with`, as a newer Hum might leave one. */
async function onEntry(
  made: ReadEvent,
  changed: { value?: object; site?: string },
): Promise<ReadEvent> {
  const { rows } = await withActor(h.pool, "system:example", (tx) =>
    tx.client.query<{ id: string }>(
      `INSERT INTO audit_entry (organisation_id, site_id, table_name, record_id, action, after_value, sync_seq, created_at, created_by)
       SELECT organisation_id, coalesce($2::uuid, site_id), table_name, record_id, action, after_value || $3::jsonb, sync_seq, created_at, created_by
       FROM audit_entry WHERE id = $1 RETURNING id`,
      [
        made.changes?.[0]?.audit_entry_id,
        changed.site ?? null,
        JSON.stringify(changed.value ?? {}),
      ],
    ),
  );
  return {
    ...made,
    changes: (made.changes ?? []).map((change) => ({
      ...change,
      audit_entry_id: Number(rows[0]?.id),
    })),
  };
}

test("a proposal of a kind or status Hum doesn't know isn't sent, and a column it doesn't know is left out", async () => {
  const copilot = await proposer("Newer Copilot");
  const order = await createOrder("Check the seal");
  const wide = await account(["Planner", "Manager"], "Newer feed");
  const made = await last(
    await copilot.propose("PATCH", `/api/work-orders/${order}`, {
      estimated_hours: 3,
    }),
    "agent_proposal_made",
  );
  const envelope = await sent(await onEntry(made, {}), wide);
  assert.equal(fieldsOf(envelope, "agent_proposal")?.kind?.after, "change");

  for (const value of [
    { kind: "invented_kind" },
    { kind: null },
    { status: "invented_status" },
    { status: null },
  ])
    assert.equal(
      await attempt(await onEntry(made, { value }), wide),
      null,
      JSON.stringify(value),
    );
  const saying = (fields: object): ReadEvent => ({
    ...made,
    changes: (made.changes ?? []).map((change) => ({
      ...change,
      fields: { ...change.fields, ...fields },
    })),
  });
  for (const fields of [
    { kind: { before: null, after: "invented_kind" } },
    { status: { before: "invented_status", after: "waiting" } },
    { status: { before: null, after: 7 } },
  ])
    assert.equal(
      await attempt(saying(fields), wide),
      null,
      JSON.stringify(fields),
    );
  assert.equal(await attempt(await onEntry(made, { site: away }), wide), null);

  const canary = `canary${randomUUID()}`;
  const body = JSON.stringify([
    await sent(await onEntry(made, { value: { invented: canary } }), wide),
    await sent(saying({ invented: { before: null, after: canary } }), wide),
  ]);
  assert.ok(!body.includes(canary) && !body.includes("invented"));
});

test("a PM summary names only the work orders its account reads now, and nothing once its event is gone", async () => {
  // Past 06:00 at the site: before then the day's summary isn't due.
  const now = new Date("2026-12-10T12:00:00Z");
  const day = new Date(now.getTime() - 2 * 86_400_000);
  const make = (at: string, place: string, title: string) =>
    as(h.admin, async (tx) => {
      const order = await createRecord(tx, "work_order", {
        site_id: at,
        location_id: place,
        title,
        work_type: "preventive",
        urgency: "normal",
        priority: 3,
        target_from: day,
        finish_by: day,
      });
      await emitEvent(tx, {
        kind: "pm_work_order_created",
        siteId: at,
        recordId: order.id,
        at: day,
      });
      return order.id as string;
    });
  const grease = await make(site, line, "Grease the bearing");
  const inspect = await make(site, line, "Inspect the seal");
  const { id: farPlace } = await as(h.admin, (tx) =>
    createRecord(tx, "location", { site_id: away, name: "Far bay" }),
  );
  const farOrder = await make(away, farPlace, "Grease the far bearing");
  await sweepPmSummaries(h.appPool, now);
  const { rows } = await h.pool.query<ReadEvent>(
    "SELECT * FROM hum_event WHERE kind = 'pm_work_orders_summary' AND site_id = $1",
    [site],
  );
  const summary = rows[0];
  assert.ok(summary);
  const reader = await account(["Viewer"], "PM feed");
  const named = async () => {
    const orders = at(
      (await sent(summary, reader)).data.record.detail,
      "work_orders",
    );
    return (orders as { id: string; title: string }[]).map((o) => [
      o.id,
      o.title,
    ]);
  };
  const both = [
    [grease, "Grease the bearing"],
    [inspect, "Inspect the seal"],
  ].sort();
  assert.deepEqual((await named()).sort(), both);
  assert.ok(
    !/lead_ids|"payload"|"day"/.test(
      JSON.stringify(await sent(summary, reader)),
    ),
  );
  await setRoles(reader.id, []);
  assert.equal(await attempt(summary, reader), null, "no order it can read");
  await setRoles(reader.id, ["Viewer"]);
  assert.equal((await named()).length, 2);

  // An id the event shouldn't hold: the other site's order never goes, even to a reader of both.
  await as(h.admin, (tx) =>
    createRecord(tx, "site_member", {
      site_id: away,
      person_id: reader.id,
      roles: ["Viewer"],
    }),
  );
  const name = (orders: string[]) =>
    h.pool.query(
      `UPDATE hum_event SET payload = jsonb_set(payload, '{work_order_ids}', $2::jsonb) WHERE id = $1`,
      [summary.id, JSON.stringify(orders)],
    );
  await name([farOrder, inspect]);
  assert.deepEqual(await named(), [[inspect, "Inspect the seal"]]);
  await name([farOrder]);
  assert.equal(await attempt(summary, reader), null);
  assert.equal(
    await attempt({ ...summary, id: randomUUID() }, reader),
    null,
    "its event was pruned",
  );
});

test("an event an automation rule caused names the rule, never whose rule it is", async () => {
  const reader = await account(["Viewer"], "Automation feed");
  const order = await createOrder("Check the hot bearing");
  const rule = {
    kind: "automation_rule",
    id: randomUUID(),
    name: "Hot bearing rule",
    by: {
      personId: id("Supervisor"),
      role: { role: "Supervisor", company: false },
    },
  } as const;
  await as("system:automation", async (tx) => {
    await setAuditContext(tx, { source: rule });
    await updateRecord(tx, "work_order", order, { status: "planned" });
    await emitEvent(tx, {
      kind: "work_reopened",
      siteId: site,
      recordId: order,
    });
  });
  const event = await last(order, "work_order_status_moved");
  const envelope = await sent(event, reader);
  assert.equal(envelope.data.event.source, "automation_rule");
  const named = { id: rule.id, name: rule.name };
  assert.deepEqual(envelope.data.event.rule, named);
  assert.deepEqual(envelope.data.event.actor.type, "hum");
  const hidden = [id("Supervisor"), "Sample Supervisor"];
  for (const words of hidden)
    assert.ok(!JSON.stringify(envelope).includes(words), words);

  // The same event as #1494 reads it: the rule's id on it, and columns that stay in Hum.
  const later = (over: object = {}): ReadEvent => {
    const kept: object = {
      caused_by_rule: rule.id,
      rules_on: [randomUUID()],
      facts: { "work_order.title": "Kept in Hum" },
    };
    return { ...event, ...kept, ...over };
  };
  const again = await sent(later(), reader, { deliveryId: envelope.id });
  assert.deepEqual(again, envelope);
  const noted = await sent(later({ changes: [] }), reader);
  assert.deepEqual(noted.data.event.rule, {
    id: rule.id,
    name: null,
  });
  const quiet = await sent(
    later({ caused_by_rule: null, changes: [] }),
    reader,
  );
  assert.equal(quiet.data.event.rule, null);

  const byHand = await sent(await last(order, "work_order_created"), reader);
  assert.equal(byHand.data.event.rule, null);
  const claimed = await sent(later({ source: "person" }), reader);
  assert.equal(claimed.data.event.rule, null);
  await setRoles(reader.id, []);
  assert.equal(await attempt(event, reader), null);
});

// Last in the file: its entries make every trail page above it slow.
test("reading a proposal costs the same however long the trail is, with PostgreSQL's JIT on", async () => {
  const copilot = await proposer("Long Trail Copilot");
  const asked = await everyKind(copilot);
  const wide = await account(["Planner", "Manager"], "Long trail feed");
  await withActor(h.pool, "system:example", (tx) =>
    tx.client.query(
      `INSERT INTO audit_entry (organisation_id, site_id, table_name, record_id, action, after_value, sync_seq, created_at, created_by)
     SELECT $1::uuid, $2::uuid, (ARRAY['work_order', 'asset', 'work_order_time'])[1 + n % 3], gen_random_uuid(), 'create',
            jsonb_build_object('work_order_id', gen_random_uuid(), 'title', 'Example ' || n), n, now(), 'system:example'
     FROM generate_series(1, 20000) n`,
      [organisation, site],
    ),
  );
  await h.pool.query("ANALYZE audit_entry");
  const { rows } = await h.appPool.query<{ jit: string; above: string }>(
    "SELECT current_setting('jit') AS jit, current_setting('jit_above_cost') AS above",
  );
  assert.equal(rows[0]?.jit, "on");
  const above = Number(rows[0]?.above);
  assert.ok(above > 0);

  /** The plan of every query `read` sends. */
  const plansOf = async (read: (pool: Pool) => Promise<unknown>) => {
    const asks: [string, unknown[]][] = [];
    const pool = new Pool(h.appPool.options);
    const query = pool.query.bind(pool);
    Object.assign(pool, {
      query: (sql: string, params: unknown[]) => {
        asks.push([sql, params]);
        return query(sql, params);
      },
    });
    try {
      await read(pool);
      const plans = [];
      for (const [sql, params] of asks) {
        const { rows } = await query(`EXPLAIN (FORMAT JSON) ${sql}`, params);
        const [plan] = rows[0]["QUERY PLAN"] as [
          { Plan: object; JIT?: object },
        ];
        plans.push({
          sql,
          cost: at(plan, "Plan.Total Cost") as number,
          jit: "JIT" in plan,
        });
      }
      return plans;
    } finally {
      await pool.end();
    }
  };
  for (const [name, { id: proposal }] of Object.entries(asked)) {
    const made = await last(proposal, "agent_proposal_made");
    const plans = await plansOf((pool) => sent(made, wide, { pool }));
    const trail = plans.filter(({ sql }) => sql.includes("FROM audit_entry e"));
    assert.equal(trail.length, 1, `${name} reads the trail once`);
    // A fraction of the threshold, not a time: the estimate is the same on any machine.
    for (const { sql, cost, jit } of plans)
      assert.ok(!jit && cost < above / 10, `${name}: ${cost} for ${sql}`);
  }
});

const COMMENT_ROLES: Role[] = [
  "Viewer",
  "Technician",
  "Planner",
  "Supervisor",
  "Manager",
  "Admin",
];
const seesHistory = (role: Role) =>
  ["Supervisor", "Manager", "Admin"].includes(role);

test("a program's comments and proposals tell each role what Hum's own reads do, and no words since replaced or withdrawn", async (t) => {
  // Its clock is ahead, so what it finalizes is past the Undo of a confirm made now.
  const said = await programComments(h, { now: Date.now() + 60_000 });
  const { order, order2, goneOrder } = said.orders;
  const program = said.callers["Line Watch"] as { id: string; secret: string };
  const { rows: events } = await h.pool.query<ReadEvent>(
    `SELECT * FROM hum_event WHERE site_id = $1 AND kind IN
       ('mentioned', 'work_commented', 'agent_proposal_made', 'agent_proposal_decided')
     ORDER BY created_at, id`,
    [said.site],
  );
  const { rows: proposals } = await h.pool.query<{
    id: string;
    work_order_id: string;
    words: string[];
  }>(
    `SELECT id, work_order_id, array_remove(ARRAY[proposed ->> 'comment', decision -> 'values' ->> 'comment'], NULL) AS words
     FROM agent_proposal WHERE site_id = $1`,
    [said.site],
  );
  const { rows: versions } = await h.pool.query<{ body: string }>(
    "SELECT DISTINCT body FROM comment_version WHERE site_id = $1 AND body IS NOT NULL",
    [said.site],
  );
  const every = [
    ...new Set([
      ...versions.map(({ body }) => body),
      ...proposals.flatMap(({ words }) => words),
    ]),
  ];
  const quoted = (words: string) => JSON.stringify(words).slice(1, -1);
  const [requester, admin] = [
    await person(["Requester"], "Sample Comment Asker", said.site),
    await account(["Admin"], "Comment closing feed", said.site),
  ];

  await h.pool.query("ANALYZE");
  for (const role of COMMENT_ROLES)
    await t.test(role, async () => {
      const who = await account([role], `Comments to ${role}`, said.site);
      const thread: { body: string | null }[] = [];
      for (const table of [order, order2])
        thread.push(
          ...((
            (await call(
              who.key,
              "GET",
              `/api/comments?table=work_order&record=${table}`,
            )) as { versions: { body: string | null }[] }
          ).versions ?? []),
        );
      const mayRead = thread.flatMap(({ body }) => (body ? [body] : []));
      const kept = every.filter(
        (words) => !mayRead.some((shown) => shown.includes(words)),
      );
      assert.ok(kept.length > 0, "some words aren't on the thread");
      const pages: Parameters<typeof trailShows>[2] = new Map();
      for (const event of events) {
        const envelope = await attempt(event, who, { siteId: said.site });
        const at = `${event.kind} ${event.record_id}`;
        const proposal = proposals.find(({ id }) => id === event.record_id);
        const on = proposal?.work_order_id ?? event.record_id;
        assert.equal(
          await attempt(event, requester, { siteId: said.site }),
          null,
        );
        if (on === goneOrder) {
          assert.equal(envelope, null, `${at}: its work order is gone`);
          continue;
        }
        const body = JSON.stringify(envelope);
        if (proposal) {
          assert.equal(envelope !== null, seesHistory(role), at);
          assert.deepEqual(
            envelope?.data.record.detail ?? null,
            await trailShows(event, who, pages),
            at,
          );
          // Only in the trail's words, never as a field.
          const changes = JSON.stringify(envelope?.data.event.changes ?? null);
          for (const words of every)
            assert.ok(!changes.includes(quoted(words)), `${at}: ${words}`);
          assert.ok(!changes.includes("confirm_reached_at"));
          // A mention's `@` isn't an address.
          if (envelope)
            nothingKept(JSON.parse(body.replaceAll(/@(?=\w+ Sample)/g, "")));
        } else {
          assert.ok(envelope, at);
          const byProgram = event.actor === program.id;
          assert.deepEqual(envelope.data.event.actor, {
            type: byProgram ? "integration" : "person",
            id: byProgram ? program.id : said.callers.Tess?.id,
            name: byProgram ? "Line Watch" : "Tess Sample",
            role: "Technician",
          });
          assert.equal(
            envelope.data.event.source,
            byProgram ? "integration" : "person",
          );
        }
        assert.ok(!body.includes(program.secret.slice(-8)), "its key");
        if (seesHistory(role)) continue;
        for (const words of kept)
          assert.ok(!body.includes(quoted(words)), `${at}: ${words}`);
      }

      // The proposal's own read gives the words to no fewer than a webhook does.
      const service = proposalsAt(Date.now());
      for (const { id: proposal, words, work_order_id } of proposals) {
        const read = await service.detail(who.id, proposal, agentWrites);
        assert.equal("error" in read, work_order_id === goneOrder);
        const shown = JSON.stringify(read);
        for (const event of events.filter((e) => e.record_id === proposal)) {
          const body = JSON.stringify(
            await attempt(event, who, { siteId: said.site }),
          );
          for (const one of words)
            if (body.includes(quoted(one)))
              assert.ok(shown.includes(quoted(one)), `${proposal}: ${one}`);
        }
      }
    });

  // Why an edit closed, and which comment it was for.
  for (const [reason, proposal] of Object.entries(said.closed)) {
    const told = events.filter((e) => e.record_id === proposal);
    const { rows } = await h.pool.query<{ comment_id: string }>(
      "SELECT comment_id FROM agent_proposal WHERE id = $1",
      [proposal],
    );
    assert.deepEqual(
      told.map(({ kind }) => kind),
      ["agent_proposal_made", "agent_proposal_decided"],
      reason,
    );
    if (reason === "not_saved") continue; // Its work order is gone.
    const [made, decided] = await Promise.all(
      told.map(async (event) =>
        fieldsOf(
          await sent(event, admin, { siteId: said.site }),
          "agent_proposal",
        ),
      ),
    );
    assert.deepEqual(made?.kind, { before: null, after: "comment_edit" });
    assert.deepEqual(made?.comment_id, {
      before: null,
      after: rows[0]?.comment_id,
    });
    assert.deepEqual(decided?.status, { before: "waiting", after: "closed" });
    assert.deepEqual(decided?.closed_as, { before: null, after: reason });
  }
});

test("records gone since are told of as Hum's own reads tell: a removed asset or place not at all, work on one as before", async () => {
  const copilot = await proposer("Sample Gone Copilot");
  const watcher = await meterReader("Example gone watcher");
  await watcher.grant(true, "commentOnWorkOrders");
  const viewer = await account(["Viewer"], "Gone feed");
  const admin = await account(["Admin"], "Gone admin feed");
  const outside = await account(["Admin"], "Gone feed elsewhere", away);
  // A contractor assigned to the work reads it in Hum, but holds no role here.
  const invited = await api("Planner", "POST", `/api/sites/${site}/guests`, {
    name: "Sample Contractor",
    email: "contractor@example.test",
    ends_on: "2099-12-31",
  });
  const guest = text(invited, "guest.id");
  const joined = await h.app.request(
    `http://hum.test/api/links/${text(invited, "link.token")}`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        password: "sample contractor words",
        client: "phone",
        device_id: randomUUID(),
      }),
    },
  );
  assert.ok(joined.ok, await joined.text());
  const undo = (table: "asset" | "location", gone: string) =>
    as(h.admin, (tx) =>
      updateRecord(tx, table, gone, { undone_at: new Date().toISOString() }),
    );
  const remove = (table: "asset" | "location", gone: string) =>
    as(h.admin, (tx) => removeRecord(tx, table, gone));
  const place = (name: string) =>
    as(h.admin, async (tx) => {
      const made = await createRecord(tx, "location", { site_id: site, name });
      return made.id as string;
    });
  const asset = (name: string, location_id: string) =>
    as(h.admin, async (tx) => {
      const made = await createRecord(tx, "asset", {
        site_id: site,
        name,
        location_id,
      });
      return made.id as string;
    });

  for (const [how, take] of [
    ["undone", undo],
    ["removed", remove],
  ] as const) {
    // A person's comment on an asset, and a proposal about it and about a location.
    const [press, bay] = [
      await asset(`Press ${how}`, line),
      await place(`Bay ${how}`),
    ];
    await api("Planner", "POST", "/api/comments", {
      id: randomUUID(),
      table: "asset",
      record: press,
      body: "@Sample Technician see the guard",
      mentions: [
        {
          kind: "person",
          id: id("Technician"),
          label: "Sample Technician",
          at: 0,
        },
      ],
    });
    const told = [
      await last(press, "mentioned"),
      await last(
        await copilot.propose("PATCH", `/api/assets/${press}`, { model: "P2" }),
        "agent_proposal_made",
      ),
      await last(
        await copilot.propose("PATCH", `/api/locations/${bay}`, {
          name: "Bay 9",
        }),
        "agent_proposal_made",
      ),
    ];
    for (const event of told) {
      assert.ok(await attempt(event, viewer), event.kind);
      assert.equal(await attempt(event, outside, { siteId: away }), null);
    }
    await take("asset", press);
    await take("location", bay);
    for (const event of told)
      for (const who of [viewer, admin])
        assert.equal(await attempt(event, who), null, `${how} ${event.kind}`);
  }

  // Work whose own asset or place an import undo removed is still there to
  // read, on its page, in its thread and in its trail. So it is told of.
  const [spot, bench] = [await place("Imported hall"), await place("Bench")];
  const mixer = await asset("Imported mixer", bench);
  for (const [table, gone] of [
    ["asset", mixer],
    ["location", spot],
  ] as const) {
    const order = text(
      await api("Planner", "POST", `/api/sites/${site}/work-orders`, {
        asset_id: table === "asset" ? gone : null,
        location_id: table === "location" ? gone : null,
        work_type: "corrective",
        title: `Check the ${table}`,
        urgency: "normal",
      }),
      "work_order.id",
    );
    await as(id("Planner"), (tx) =>
      updateRecord(tx, "work_order", order, {
        assignee_ids: JSON.stringify([guest]),
      }),
    );
    const words = `Noise from the ${table}`;
    await watcher.comment(order, words);
    await watcher.grant(false, "commentOnWorkOrders");
    const proposal = text(
      await watcher.comment(order, "Please stop it"),
      "proposal.id",
    );
    await watcher.grant(true, "commentOnWorkOrders");
    const [commented, made] = [
      await last(order, "work_commented"),
      await last(proposal, "agent_proposal_made"),
    ];
    const summary = await as(h.admin, async (tx) => {
      await emitEvent(tx, {
        kind: "pm_work_orders_summary",
        siteId: site,
        recordId: site,
        payload: { work_order_ids: [order] },
      });
      const { rows } = await tx.client.query<ReadEvent>(
        "SELECT * FROM hum_event WHERE kind = 'pm_work_orders_summary' AND payload -> 'work_order_ids' ? $1",
        [order],
      );
      return rows[0] as ReadEvent;
    });
    const before = [
      await sent(commented, viewer),
      await sent(made, admin),
      await sent(summary, viewer),
    ];
    await undo(table, gone);
    const read = await apiReads(viewer, `/api/work-orders/${order}`);
    const after = await sent(commented, viewer);
    assert.deepEqual(after.data.record.detail, read, `its ${table} is undone`);
    assert.equal(fieldsOf(after, "comment_version")?.body?.after, words);
    const proposed = await sent(made, admin);
    assert.deepEqual(
      proposed.data.record.detail,
      await trailShows(made, admin),
    );
    assert.deepEqual(proposed.data.record, before[1]?.data.record);
    assert.deepEqual(
      (await sent(summary, viewer)).data.record,
      before[2]?.data.record,
    );
    const orders = createWorkOrdersService({ pool: h.appPool });
    assert.ok(!("error" in (await orders.detail(guest, order))));
    for (const event of [commented, made, summary]) {
      assert.equal(await attempt(event, outside, { siteId: away }), null);
      assert.equal(await attempt(event, { id: guest }), null, "a guest");
    }

    // Hum never deletes a work order. One marked so is gone to every read.
    const client = await h.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SET LOCAL session_replication_role = replica");
      await client.query(
        "UPDATE work_order SET deleted_at = now() WHERE id = $1",
        [order],
      );
      await client.query("COMMIT");
    } finally {
      client.release();
    }
    for (const event of [commented, made, summary])
      for (const who of [viewer, admin])
        assert.equal(await attempt(event, who), null, event.kind);
  }
});
