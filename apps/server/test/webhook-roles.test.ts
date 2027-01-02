import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { type ActorTx, createRecord, withActor } from "@hum/db";
import {
  type AgentProposalKind,
  backlogViewSettings,
  can,
  type NotificationKind,
  neverSent,
  newReportChart,
  openingBacklogView,
  parseAgentProposalAnswer,
  parseAgentWithKey,
  type Role,
  roles,
  rolesSee,
  type WebhookEventGroupId,
  webhookEventGroup,
} from "@hum/session";
import { rolesAt } from "../src/access.ts";
import type { ReadEvent } from "../src/event-readers.ts";
import { emitEvent } from "../src/events.ts";
import {
  createPurchasingService,
  signedInPurchasing,
} from "../src/purchasing.ts";
import { sweepStockAlerts } from "../src/stock-replenishment.ts";
import { webhookPayload } from "../src/webhook-payload.ts";
import {
  callHeaders,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";
import { everyKindOfProposal } from "./webhook-proposals.ts";

// The event picker's table, `rolesSee`, against what `webhookPayload` answers
// each role for a real record of every group (#1490; Webhook rule 3).

let h: SyncHarness;
let site: string;
let reviewComments = false;
let organisation: string;
let proposals: Awaited<ReturnType<typeof everyKindOfProposal>>;
const people = new Map<Role, { id: string; token: string }>();
/** One event of each group, about a record none of the roles' people made. */
const events = new Map<WebhookEventGroupId, ReadEvent>();

type MadeKind =
  | "request_waiting"
  | "equipment_flagged"
  | "document_needs_update";
/** A request names its own ID, and keeps only hashes of where it came from. */
const noTrace = () => ({
  id: randomUUID(),
  token_hash: randomBytes(32).toString("hex"),
  device_hash: "0".repeat(64),
  ip_hash: "0".repeat(64),
});

const as = <T>(actor: string, fn: (tx: ActorTx) => Promise<T>) =>
  withActor(h.appPool, actor, fn);
const personOf = (role: Role) => {
  const found = people.get(role);
  assert.ok(found);
  return found;
};

async function call(token: string, method: string, path: string, body: object) {
  const res = await h.app.request(
    `http://hum.test${path}`,
    {
      method,
      headers: callHeaders(h.bearer(token)),
      body: JSON.stringify(body),
    },
    { incoming: { socket: { remoteAddress: "192.0.2.10" } } },
  );
  // biome-ignore lint/suspicious/noExplicitAny: test answers are read loosely
  const answer: any = await res.json();
  assert.ok(res.ok, `${method} ${path}: ${JSON.stringify(answer)}`);
  return answer;
}

async function last(
  kind: NotificationKind,
  record?: string,
): Promise<ReadEvent> {
  const { rows } = await h.pool.query<ReadEvent>(
    "SELECT * FROM hum_event WHERE kind=$1 AND (site_id=$2 OR site_id IS NULL) AND ($3::uuid IS NULL OR record_id=$3) ORDER BY created_at DESC, id LIMIT 1",
    [kind, site, record ?? null],
  );
  assert.ok(rows[0], `no ${kind}`);
  return rows[0];
}

async function sends(event: ReadEvent, role: Role): Promise<boolean> {
  const { id } = personOf(role);
  const held = await rolesAt(h.appPool, id, site);
  const envelope = await webhookPayload(h.appPool, {
    deliveryId: randomUUID(),
    event,
    target: { siteId: site, accountId: id, held },
  });
  return envelope !== null;
}

async function publishHome(role: Role) {
  const token = (await h.signIn(h.admin)).token;
  await call(token, "PUT", `/api/sites/${site}/home-defaults/${randomUUID()}`, {
    revision: 0,
    name: `Start for ${role}`,
    summary: "Backlog first",
    audience: { level: "role", role },
    widgets: [
      {
        kind: "backlog",
        name: "Backlog",
        size: "small",
        settings: backlogViewSettings(openingBacklogView),
      },
    ],
  });
  return last("home_default_changed");
}

/** A report this person saved and ran, as nobody else may open. */
async function runReport(token: string) {
  const [report, run] = [randomUUID(), randomUUID()];
  await call(token, "PUT", `/api/sites/${site}/reports/${report}`, {
    name: `Backlog ${report}`,
    revision: 0,
    definition: { charts: [newReportChart(randomUUID(), "backlog_count")] },
  });
  await call(token, "POST", `/api/sites/${site}/report-runs`, {
    id: run,
    source: { kind: "report", report_id: report, view_id: null },
  });
  await as(h.admin, (tx) =>
    emitEvent(tx, { kind: "report_ready", siteId: site, recordId: run }),
  );
  return last("report_ready");
}

before(async () => {
  h = await startSyncHarness({
    purchasing: { policy: signedInPurchasing },
    reviewOutsideWrites: (siteId) => reviewComments && siteId === site,
  });
  const plant = await h.createSite("Example Plant 21", [h.admin]);
  site = plant.id;
  organisation = plant.organisation_id;
  for (const role of roles) {
    const id = await h.person(`Sample ${role}`);
    await as(h.admin, (tx) =>
      createRecord(tx, "site_member", {
        site_id: site,
        person_id: id,
        roles: [role],
      }),
    );
    people.set(role, { id, token: (await h.signIn(id)).token });
  }
  const admin = (await h.signIn(h.admin)).token;
  const at = `/api/sites/${site}`;
  const by = (role: Role, method: string, path: string, body: object) =>
    call(personOf(role).token, method, path, body);

  const made = await as(h.admin, async (tx) => {
    const tell = (kind: MadeKind, recordId: string) =>
      emitEvent(tx, { kind, recordId, siteId: site });
    const share = (kind: "part_created" | "vendor_created", recordId: string) =>
      emitEvent(tx, {
        kind,
        recordId,
        siteId: null,
        organisationId: organisation,
      });
    const place = await createRecord(tx, "location", {
      site_id: site,
      name: "Hall",
    });
    const asset = await createRecord(tx, "asset", {
      site_id: site,
      name: "Feed pump",
      location_id: place.id,
    });
    const flag = await createRecord(tx, "equipment_flag", {
      site_id: site,
      location_id: place.id,
      name: "Unlisted fan",
    });
    await tell("equipment_flagged", flag.id);
    const document = await createRecord(tx, "document", {
      id: randomUUID(),
      organisation_id: organisation,
      site_id: site,
      asset_id: asset.id,
      title: "Pump manual",
    });
    await tell("document_needs_update", document.id);
    const vendor = await createRecord(tx, "vendor", {
      organisation_id: organisation,
      site_id: null,
      name: "Example Seal Trade",
    });
    await share("vendor_created", vendor.id);
    const part = await createRecord(tx, "part", {
      organisation_id: organisation,
      site_id: null,
      name: "Return seal",
      stock_unit: "each",
    });
    await share("part_created", part.id);
    const far = await createRecord(tx, "site", {
      organisation_id: organisation,
      name: "Example Plant 22",
      code: "EP22",
      time_zone: "America/Chicago",
      currency: "USD",
    });
    // Sends a part here, so works there too.
    await createRecord(tx, "site_member", {
      site_id: far.id,
      person_id: personOf("Storekeeper").id,
      roles: ["Storekeeper", "Manager"],
    });
    const shelf = async (siteId: string) => {
      const room = await createRecord(tx, "storeroom", {
        site_id: siteId,
        name: "Seal store",
      });
      const bin = await createRecord(tx, "storeroom_bin", {
        site_id: siteId,
        storeroom_id: room.id,
        name: "Rack",
      });
      const placed = await createRecord(tx, "part_bin", {
        site_id: siteId,
        storeroom_id: room.id,
        bin_id: bin.id,
        part_id: part.id,
      });
      return { room: room.id, bin: bin.id, placed: placed.id };
    };
    const link = await createRecord(tx, "part_vendor", {
      site_id: site,
      part_id: part.id,
      vendor_id: vendor.id,
      pack_size: 4,
      whole_pack_only: true,
      last_price: "60.00",
      lead_time_days: 2,
    });
    return {
      place: place.id,
      asset: asset.id,
      part: part.id,
      link: link.id,
      far: far.id,
      near: await shelf(site),
      away: await shelf(far.id),
    };
  });

  const order = await by("Planner", "POST", `${at}/work-orders`, {
    asset_id: made.asset,
    location_id: null,
    work_type: "corrective",
    sub_type_id: null,
    title: "Balance the pump",
    description: null,
    estimated_hours: 2,
    urgency: "normal",
  });
  const pmOrder = order.work_order.id as string;
  await by("Planner", "POST", `${at}/pms`, {
    asset_id: made.asset,
    title: "Grease bearings",
    interval_days: 10,
    start_on: new Date().toISOString().slice(0, 10),
    lead_days: 4,
  });
  const meter = await by(
    "Planner",
    "POST",
    `${at}/assets/${made.asset}/meters`,
    {
      name: "Feed dial",
      kind: "hours",
      unit: "hr",
    },
  );
  await by("Technician", "POST", `${at}/meters/${meter.meter.id}/readings`, {
    id: randomUUID(),
    value: 5,
    recorded_at: new Date(Date.now() - 60_000).toISOString(),
    source: "typed",
  });
  await as(h.admin, async (tx) => {
    const request = await createRecord(tx, "request", {
      site_id: site,
      asset_id: made.asset,
      location_id: null,
      description: "It rattles",
      ...noTrace(),
    });
    await emitEvent(tx, {
      kind: "request_waiting",
      siteId: site,
      recordId: request.id,
    });
    await emitEvent(tx, {
      kind: "pm_work_orders_summary",
      siteId: site,
      recordId: site,
      payload: { work_order_ids: [pmOrder] },
    });
  });

  // Stores and buying.
  const stock = (where: string, bin: string) =>
    by("Storekeeper", "POST", `/api/sites/${where}/parts/opening-balances`, {
      source: "person",
      rows: [{ part_id: made.part, bin_id: bin, quantity: 20, unit_cost: 7 }],
    });
  await stock(made.far, made.away.bin);
  await by("Storekeeper", "POST", `/api/sites/${made.far}/part-transfers`, {
    id: randomUUID(),
    source_part_bin_id: made.away.placed,
    destination_site_id: site,
    destination_bin_id: made.near.bin,
    quantity: 1,
    source_on_hand: 20,
    made_at: new Date().toISOString(),
  });
  await by(
    "Manager",
    "PUT",
    `${at}/parts/${made.part}/storerooms/${made.near.room}/stock-targets`,
    { minimum: 30, maximum: 60, version: 0 },
  );
  await sweepStockAlerts(h.appPool);
  const buying = createPurchasingService({
    pool: h.appPool,
    policy: signedInPurchasing,
  });
  const buyer = personOf("Storekeeper").id;
  const asked = await buying.submit(buyer, site, {
    part_bin_id: made.near.placed,
    part_vendor_id: made.link,
    units: 8,
    jobs: [],
  });
  assert.ok("request" in asked, JSON.stringify(asked));
  const approved = await buying.decideRequest(
    personOf("Manager").id,
    site,
    asked.request.id,
    asked.request.version,
    { decision: "approve", reason: null },
  );
  assert.ok("request" in approved, JSON.stringify(approved));
  const ordered = await buying.createOrder(
    buyer,
    site,
    asked.request.id,
    approved.request.version,
  );
  assert.ok("request" in ordered, JSON.stringify(ordered));

  // A conflict: a phone changed a name the office had changed too.
  await by("Manager", "PATCH", `/api/locations/${made.place}`, {
    name: "Pump hall",
  });
  await by("Planner", "POST", "/api/sync/push", {
    changes: [
      {
        change_id: randomUUID(),
        site_id: site,
        table: "location",
        record_id: made.place,
        op: "update",
        fields: { name: "Pump bay" },
        base: { name: 0 },
        made_at: new Date().toISOString(),
        made_offline: true,
      },
    ],
  });

  const { agent, key } = parseAgentWithKey(
    await call(admin, "POST", "/api/agents", {
      kind: "agent",
      name: "Example copilot",
      acts_for_id: null,
      sites: [{ site_id: site, roles: ["Planner"] }],
      company_role: null,
    }),
  );
  await call(admin, "PUT", `/api/agents/${agent.id}/grants`, {
    site_id: site,
    action: "planWorkOrders",
    on: true,
  });
  parseAgentProposalAnswer(
    await call(key.key, "PATCH", `/api/assets/${made.asset}`, {
      model: "M-9",
      reason: "The nameplate says so",
    }),
  );

  reviewComments = true;
  try {
    proposals = await everyKindOfProposal(h, {
      site,
      location: made.place,
      asset: made.asset,
      order: pmOrder,
      asker: personOf("Technician").id,
      agent: agent.id,
      asPlanner: (method, path, body) => by("Planner", method, path, body),
      propose: async (method, path, body) =>
        parseAgentProposalAnswer(
          await call(key.key, method, path, { reason: "An example", ...body }),
        ).proposal.id,
    });
  } finally {
    reviewComments = false;
  }

  for (const kind of [
    "work_order_created",
    "request_waiting",
    "asset_created",
    "location_created",
    "pm_created",
    "meter_reading_recorded",
    "document_needs_update",
    "equipment_flagged",
    "part_created",
    "stock_below_minimum",
    "part_transfer_dispatched",
    "purchase_request_needs_approval",
    "purchase_order_changed",
    "vendor_created",
    "conflict_waiting",
    "pm_work_orders_summary",
    "agent_added",
  ] as const)
    events.set(webhookEventGroup(kind), await last(kind));
  // The kinds of proposal differ, so this is one of them; each has its own check below.
  events.set(
    webhookEventGroup("agent_proposal_made"),
    await last("agent_proposal_made", proposals.change.id),
  );
});
after(() => h?.close());

test("the event picker says a role sees a group exactly when the payload sends it one", async () => {
  const wrong: string[] = [];
  const check = async (
    group: WebhookEventGroupId,
    role: Role,
    event: ReadEvent,
  ) => {
    const sent = await sends(event, role);
    if (sent !== rolesSee([role], group))
      wrong.push(`${group} to ${role}: ${sent ? "sent" : "not sent"}`);
  };
  for (const role of roles) {
    for (const [group, event] of events) await check(group, role, event);
    // To the people it is published to (never Requesters), and as the one who
    // asked for it.
    const audience = role === "Requester" ? "Planner" : role;
    await check("home_default", role, await publishHome(audience));
    if (role !== "Requester")
      await check("report_run", role, await runReport(personOf(role).token));
  }
  assert.deepEqual(wrong, []);
  assert.equal(events.size, 18, "each other group has its event");
  assert.ok(neverSent("report_run"));
});

test("the picker's word on proposals holds for every kind: each role it names is sent some, and no other role any", async () => {
  const sees = roles.filter((role) =>
    rolesSee([role], webhookEventGroup("agent_proposal_made")),
  );
  // One that made no record needs the whole trail and the right to make it.
  const expected: Record<AgentProposalKind, Role[]> = {
    create: [],
    change: sees,
    priority: sees,
    asset_create: ["Manager", "Admin"],
    asset_change: sees,
    location_create: ["Manager", "Admin"],
    location_change: sees,
    triage: sees,
    meter_reading: sees,
    // A comment's words, where its own entries show: to who sees its history.
    comment: ["Supervisor", "Manager", "Admin"],
    comment_edit: ["Supervisor", "Manager", "Admin"],
    comment_withdraw: ["Supervisor", "Manager", "Admin"],
    status_move: sees,
    request_create: ["Manager", "Admin"],
  };
  const got: Record<string, Role[]> = {};
  for (const [kind, { id }] of Object.entries(proposals)) {
    const event = await last("agent_proposal_made", id);
    const sent: Role[] = [];
    for (const role of roles) if (await sends(event, role)) sent.push(role);
    got[kind] = sent;
  }
  const sorted = (by: Record<string, Role[]>) =>
    Object.fromEntries(Object.entries(by).map(([k, v]) => [k, [...v].sort()]));
  assert.deepEqual(sorted(got), sorted(expected));
});

test("a grant goes with its agent", async () => {
  const event = await last("agent_grant_given");
  assert.equal(webhookEventGroup("agent_grant_given"), "agent");
  for (const role of roles)
    assert.equal(await sends(event, role), rolesSee([role], "agent"), role);
});

test("a program's meter reading, its proposal and its grant follow the same table", async () => {
  const admin = (await h.signIn(h.admin)).token;
  const { agent, key } = parseAgentWithKey(
    await call(admin, "POST", "/api/agents", {
      kind: "integration",
      name: "Example line reader",
      acts_for_id: null,
      sites: [{ site_id: site, roles: ["Technician"] }],
      company_role: null,
    }),
  );
  const { rows } = await h.pool.query<{ meter_id: string }>(
    "SELECT meter_id FROM meter_reading WHERE site_id = $1 LIMIT 1",
    [site],
  );
  const send = (value: number) =>
    call(
      key.key,
      "POST",
      `/api/sites/${site}/meters/${rows[0]?.meter_id}/readings`,
      {
        value,
        recorded_at: new Date(Date.now() - 1000).toISOString(),
        reason: "Read from the line controller",
      },
    );
  await send(100_001);
  await call(admin, "PUT", `/api/agents/${agent.id}/grants`, {
    site_id: site,
    action: "recordMeterReading",
    on: true,
  });
  await send(100_002);
  for (const kind of [
    "agent_proposal_made",
    "agent_grant_given",
    "meter_reading_recorded",
  ] as const) {
    const event = await last(kind);
    assert.equal(
      event.actor,
      kind === "agent_grant_given" ? h.admin : agent.id,
    );
    for (const role of roles)
      assert.equal(
        await sends(event, role),
        rolesSee([role], webhookEventGroup(kind)),
        `${kind} to ${role}`,
      );
  }
});

test("an account that works in Hum itself is sent what it made, too", async () => {
  for (const role of roles) {
    const { id } = personOf(role);
    for (const [group, kind, action, fields] of [
      [
        "request",
        "request_waiting",
        "sendAppRequest",
        { description: "It hums", ...noTrace() },
      ],
      [
        "equipment_flag",
        "equipment_flagged",
        "flagEquipment",
        { name: "Another fan" },
      ],
    ] as const) {
      if (!can(role, action)) continue;
      const event = await as(id, async (tx) => {
        const row = await createRecord(tx, group, {
          site_id: site,
          location_id: events.get("location")?.record_id,
          ...fields,
        });
        await emitEvent(tx, { kind, siteId: site, recordId: row.id });
        return row.id as string;
      });
      const told = await last(kind);
      assert.equal(told.record_id, event);
      assert.equal(await sends(told, role), true, `${group} by ${role}`);
      assert.equal(rolesSee([role], group, true), true, `${group} by ${role}`);
    }
    if (role === "Viewer")
      assert.equal(rolesSee([role], "equipment_flag", true), false);
  }
});
