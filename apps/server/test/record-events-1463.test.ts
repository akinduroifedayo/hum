import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import {
  type ActorTx,
  createRecord,
  type NamedSource,
  setAuditContext,
  updateRecord,
  withActor,
} from "@hum/db";
import {
  type AgentKind,
  type GrantAction,
  makesNotification,
  parseAgentCallError,
  parseAgentProposalAnswer,
  parseAgentProposalDetail,
  parseAgentWithKey,
  parseAgentWrittenAnswer,
  parseLocationRow,
  parseWorkOrderDetail,
  type Role,
  readPm,
} from "@hum/session";
import type { Change } from "@hum/sync";
import { asSystem } from "../src/close-out.ts";
import { copyDefaultPms } from "../src/default-pm-copies.ts";
import { type ReadEvent, readEvents } from "../src/event-readers.ts";
import { emitEvent } from "../src/events.ts";
import { dispatchEvents } from "../src/notifications.ts";
import { runPmSweep } from "../src/pms.ts";
import { REVIEW_UNDO_GRACE_MS } from "../src/undo-time.ts";
import { insertWorkOrder } from "../src/work-orders.ts";
import {
  callHeaders,
  closeOutRuleAt,
  noCloseOutRequired,
  readyToSchedule,
  type SyncHarness,
  services,
  startSyncHarness,
} from "./sync-harness.ts";

const RECORD_KINDS = [
  "work_order_created",
  "work_order_status_moved",
  "asset_created",
  "asset_changed",
  "location_created",
  "location_changed",
  "pm_created",
  "pm_changed",
] as const;

let h: SyncHarness;
let site: string;
let line: string;
let motor: string;
let pumpType: string;
let clock = Date.now();
const people = new Map<Role, { id: string; token: string }>();

const id = (role: Role) => people.get(role)?.id as string;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function part(answer: unknown, key: string): unknown {
  assert.ok(
    isObject(answer) && key in answer,
    `no ${key} in ${JSON.stringify(answer)}`,
  );
  return answer[key];
}

function orderIn(answer: unknown) {
  const detail = parseWorkOrderDetail(answer);
  assert.ok(detail, `not a work order: ${JSON.stringify(answer)}`);
  return detail;
}

async function call(
  token: string,
  method: string,
  path: string,
  body: object,
  headers: Record<string, string> = {},
) {
  const res = await h.app.request(
    `http://hum.test${path}`,
    {
      method,
      headers: callHeaders({ ...h.bearer(token), ...headers }),
      ...(method === "GET" ? {} : { body: JSON.stringify(body) }),
    },
    { incoming: { socket: { remoteAddress: "192.0.2.10" } } },
  );
  const text = await res.text();
  const streamed = /^data: (.+)$/m.exec(text)?.[1];
  const answer: unknown = JSON.parse(streamed ?? text);
  return { status: res.status, answer };
}
async function send(...sent: Parameters<typeof call>) {
  const [, method, path] = sent;
  const { status, answer } = await call(...sent);
  assert.ok(status < 300, `${method} ${path}: ${JSON.stringify(answer)}`);
  return answer;
}
const api = (role: Role, method: string, path: string, body: object = {}) =>
  send(people.get(role)?.token as string, method, path, body);

const move = (order: string, kind: string, from: string, role: Role) =>
  api(role, "POST", `/api/work-orders/${order}/${kind}`, {
    from,
    ...(["back", "cancel", "reopen"].includes(kind) && { reason: "Checked" }),
  });

const plainWork = {
  location_id: null,
  work_type: "corrective",
  sub_type_id: null,
  description: null,
  estimated_hours: 2,
  urgency: "normal",
} as const;

async function createOrder(title: string, work_type = "corrective") {
  const made = await api("Planner", "POST", `/api/sites/${site}/work-orders`, {
    ...plainWork,
    asset_id: motor,
    title,
    work_type,
  });
  return orderIn(made).work_order.id;
}

async function startOrder(order: string) {
  await move(order, "plan", "approved", "Planner");
  await readyToSchedule(h.appPool, id("Planner"), order);
  await move(order, "schedule", "planned", "Planner");
  await move(order, "start", "scheduled", "Technician");
}

async function push(
  role: Role,
  change: Partial<Change> & Pick<Change, "table" | "record_id" | "op">,
): Promise<Record<string, unknown>> {
  const sent = {
    change_id: randomUUID(),
    site_id: site,
    fields: {},
    base: {},
    made_at: new Date(clock).toISOString(),
    made_offline: true,
    ...change,
  };
  const answer = await api(role, "POST", "/api/sync/push", { changes: [sent] });
  const receipts = part(answer, "receipts");
  const receipt: unknown = Array.isArray(receipts) ? receipts[0] : undefined;
  assert.ok(
    isObject(receipt) &&
      receipt.change_id === sent.change_id &&
      typeof receipt.outcome === "string",
    `no receipt for the change in ${JSON.stringify(answer)}`,
  );
  return receipt;
}

async function events(...records: string[]): Promise<ReadEvent[]> {
  const res = await h.pool.query<ReadEvent>(
    `SELECT * FROM hum_event WHERE record_id = ANY($1::uuid[]) AND kind = ANY($2)
     ORDER BY created_at`,
    [records, RECORD_KINDS],
  );
  return res.rows;
}
const kinds = async (...records: string[]) =>
  (await events(...records)).map((e) => e.kind);

const fields = (event: ReadEvent | undefined) => {
  assert.equal(event?.changes?.length, 1);
  assert.equal(event?.changes?.[0]?.record_id, event?.record_id);
  return event?.changes?.[0]?.fields ?? {};
};

const moves = async (order: string) =>
  (await events(order))
    .filter((e) => e.kind === "work_order_status_moved")
    .map((e) => {
      const { status } = fields(e);
      return `${status?.before} > ${status?.after}`;
    });

const as = <T>(actor: string, fn: (tx: ActorTx) => Promise<T>) =>
  withActor(h.appPool, actor, fn);

const auditCount = async (record: string) =>
  (
    await h.pool.query("SELECT 1 FROM audit_entry WHERE record_id = $1", [
      record,
    ])
  ).rowCount;

before(async () => {
  h = await startSyncHarness({ now: () => clock });
  site = (await h.createSite("Example Plant 02", [])).id;
  await noCloseOutRequired(h.pool, site);
  for (const role of [
    "Planner",
    "Technician",
    "Supervisor",
    "Manager",
  ] as const) {
    const person = await h.person(`Sample ${role}`);
    await as(h.admin, (tx) =>
      createRecord(tx, "site_member", {
        site_id: site,
        person_id: person,
        roles: [role],
      }),
    );
    people.set(role, { id: person, token: (await h.signIn(person)).token });
  }
  await as(h.admin, async (tx) => {
    line = (await createRecord(tx, "location", { site_id: site, name: "Hall" }))
      .id;
    motor = (
      await createRecord(tx, "asset", {
        site_id: site,
        name: "Drive Motor M-304",
        location_id: line,
      })
    ).id;
  });
  const types = await h.pool.query<{ id: string }>(
    "SELECT id FROM asset_type WHERE name = 'Pump'",
  );
  pumpType = types.rows[0]?.id as string;
});
after(() => h?.close());

test("a work order made on the web raises one created event, and each move of its life names both statuses", async () => {
  const order = await createOrder("Inspect the drive motor");
  const [made, ...others] = await events(order);
  assert.deepEqual(
    [made?.kind, made?.site_id, made?.actor, made?.actor_role, made?.source],
    ["work_order_created", site, id("Planner"), "Planner", "person"],
  );
  assert.deepEqual(others, []);
  assert.deepEqual(fields(made).status, { before: null, after: "approved" });
  assert.deepEqual(fields(made).title?.after, "Inspect the drive motor");

  await api("Planner", "PATCH", `/api/work-orders/${order}`, {
    title: "Inspect both motors",
    lead_id: id("Technician"),
  });
  assert.equal((await events(order)).length, 1, "an edit is no status move");

  await move(order, "plan", "approved", "Planner");
  await move(order, "back", "planned", "Supervisor");
  await startOrder(order);
  const hold = async () => {
    const answer = await api(
      "Technician",
      "POST",
      `/api/work-orders/${order}/hold`,
      { from: "in_progress", reason_key: "parts" },
    );
    const held = orderIn(answer).holds.at(-1);
    assert.ok(held, `no hold in ${JSON.stringify(answer)}`);
    return held.id;
  };
  await api("Technician", "POST", `/api/work-orders/${order}/undo-hold`, {
    hold_id: await hold(),
  });
  await api("Technician", "POST", `/api/work-orders/${order}/resume`, {
    hold_id: await hold(),
  });
  await move(order, "complete", "in_progress", "Technician");
  await move(order, "back", "complete", "Supervisor");
  await move(order, "complete", "in_progress", "Technician");
  await move(order, "close", "complete", "Supervisor");
  await move(order, "reopen", "closed", "Supervisor");
  await move(order, "cancel", "in_progress", "Supervisor");
  assert.deepEqual(await moves(order), [
    "approved > planned",
    "planned > approved",
    "approved > planned",
    "planned > scheduled",
    "scheduled > in_progress",
    "in_progress > on_hold",
    "on_hold > in_progress",
    "in_progress > on_hold",
    "on_hold > in_progress",
    "in_progress > complete",
    "complete > in_progress",
    "in_progress > complete",
    "complete > closed",
    "closed > in_progress",
    "in_progress > cancelled",
  ]);
});

test("two moves in one transaction are two events, each under who made it", async () => {
  await closeOutRuleAt(h.pool, site, "breakdown", {
    required: [],
    close_automatically: true,
  });
  const order = await createOrder("Clear the jam", "breakdown");
  await api("Planner", "PATCH", `/api/work-orders/${order}`, {
    lead_id: id("Technician"),
  });
  await startOrder(order);
  await move(order, "complete", "in_progress", "Technician");
  assert.deepEqual((await moves(order)).slice(-2), [
    "in_progress > complete",
    "complete > closed",
  ]);
  assert.deepEqual(
    (await events(order)).slice(-2).map((e) => [e.actor, e.source]),
    [
      [id("Technician"), "person"],
      ["system:auto-close", "hum"],
    ],
  );
});

test("assets, locations and PMs raise one event for each save, with what it changed", async () => {
  const added = await api("Manager", "POST", `/api/sites/${site}/locations`, {
    id: randomUUID(),
    name: "Line 4",
    parent_id: line,
  });
  const location = parseLocationRow(part(added, "location"));
  await api("Manager", "PATCH", `/api/locations/${location.id}`, {
    name: "Line 5",
  });
  await api("Manager", "PATCH", `/api/locations/${location.id}`, {
    name: "Line 5",
  });
  const [placed, renamed, ...none] = await events(location.id);
  assert.deepEqual(
    [placed?.kind, renamed?.kind, none],
    ["location_created", "location_changed", []],
    "a save that changes nothing raises nothing",
  );
  assert.deepEqual(fields(renamed), {
    name: { before: "Line 4", after: "Line 5" },
  });

  const parent = randomUUID();
  await api("Manager", "POST", `/api/sites/${site}/assets`, {
    id: parent,
    name: "Feed pump",
    location_id: line,
    parent_id: null,
    asset_type_id: pumpType,
    field_values: {},
  });
  const child = await as(h.admin, (tx) =>
    createRecord(tx, "asset", {
      site_id: site,
      name: "Seal",
      location_id: line,
      parent_id: parent,
    }),
  );
  await api("Manager", "POST", `/api/assets/${parent}/move`, {
    from: { location_id: line, parent_id: null },
    to: { location_id: location.id, parent_id: null },
  });
  for (const asset of [parent, child.id]) {
    const [made, moved, ...rest] = await events(asset);
    assert.deepEqual(
      [made?.kind, moved?.kind, rest],
      ["asset_created", "asset_changed", []],
    );
    assert.deepEqual(fields(moved), {
      location_id: { before: line, after: location.id },
    });
  }
  const copies = await h.pool.query<{ id: string }>(
    "SELECT id FROM pm WHERE asset_id = $1",
    [parent],
  );
  assert.deepEqual(await kinds(...copies.rows.map((r) => r.id)), [
    "pm_created",
    "pm_created",
  ]);
});

test("a PM raises created once with its due day, then its work order, and never its inner schedule", async () => {
  const today = new Date(clock).toISOString().slice(0, 10);
  const added = await api("Planner", "POST", `/api/sites/${site}/pms`, {
    asset_id: motor,
    title: "Inspect seals",
    interval_days: 10,
    start_on: today,
    lead_days: 4,
  });
  const pm = readPm(part(added, "pm"));
  assert.ok(pm, `not a PM: ${JSON.stringify(added)}`);
  await api("Planner", "PATCH", `/api/sites/${site}/pms/${pm.id}`, {
    asset_id: motor,
    title: "Inspect seals and guards",
    version: pm.version,
    interval_days: 10,
    start_on: today,
    lead_days: 4,
  });
  const [made, renamed, ...rest] = await events(pm.id);
  assert.deepEqual(
    [made?.kind, renamed?.kind, rest],
    ["pm_created", "pm_changed", []],
  );
  assert.ok(fields(made).next_due_on?.after);
  assert.deepEqual(fields(renamed), {
    title: { before: "Inspect seals", after: "Inspect seals and guards" },
  });

  await runPmSweep(h.appPool, new Date(clock + 8 * 86_400_000));
  const raised = await h.pool.query<{ id: string }>(
    "SELECT id FROM work_order WHERE pm_id = $1",
    [pm.id],
  );
  assert.equal(raised.rowCount, 1);
  const [order, ...others] = await events(raised.rows[0]?.id as string);
  assert.deepEqual(
    [order?.kind, order?.actor, order?.source, others],
    ["work_order_created", "system:pm", "hum", []],
  );
  assert.equal(fields(order).pm_id?.after, pm.id);
  for (const event of await events(pm.id))
    for (const inner of [
      "schedule",
      "next_check_on",
      "meter_adjustment",
      "last_completed_at",
      "cycle_index",
    ])
      assert.ok(!(inner in fields(event)), inner);
});

test("a phone's queued and on-the-spot work raises the same events once, with the time on the device", async () => {
  const madeAt = new Date(clock - 3_600_000).toISOString();
  const [location, asset, order, spot] = [0, 1, 2, 3].map(() => randomUUID());
  const queued: Parameters<typeof push>[] = [
    [
      "Manager",
      {
        table: "location",
        record_id: location as string,
        op: "create",
        fields: { name: "Line 6", parent_id: null },
      },
    ],
    [
      "Manager",
      {
        table: "asset",
        record_id: asset as string,
        op: "create",
        fields: { name: "Spare fan", location_id: line, parent_id: null },
      },
    ],
    [
      "Planner",
      {
        table: "work_order",
        record_id: order as string,
        op: "create",
        fields: {
          asset_id: motor,
          title: "Tighten the belt",
          work_type: "corrective",
          urgency: "normal",
        },
      },
    ],
    [
      "Planner",
      {
        table: "work_order",
        record_id: order as string,
        op: "command",
        fields: { kind: "plan", from: "approved" },
      },
    ],
    [
      "Technician",
      {
        table: "work_order",
        record_id: spot as string,
        op: "create",
        fields: {
          title: "Belt snapped",
          asset_id: motor,
          location_id: line,
          work_type: "breakdown",
          urgency: "high",
        },
        on_the_spot: {
          person_id: id("Technician"),
          machine_stopped: false,
          timer_snapshot: [],
        },
      },
    ],
  ];
  for (const [role, change] of queued) {
    const sent = { change_id: randomUUID(), made_at: madeAt, ...change };
    const receipt = await push(role, sent);
    assert.equal(receipt.outcome, "applied", JSON.stringify(receipt));
    assert.deepEqual(await push(role, sent), { ...receipt, replayed: true });
  }
  assert.deepEqual(await kinds(location as string), ["location_created"]);
  assert.deepEqual(await kinds(asset as string), ["asset_created"]);
  assert.deepEqual(await kinds(order as string), [
    "work_order_created",
    "work_order_status_moved",
  ]);
  const [started, ...rest] = await events(spot as string);
  assert.deepEqual(
    [started?.kind, fields(started).status?.after, rest],
    ["work_order_created", "in_progress", []],
  );
  for (const event of await events(
    location as string,
    asset as string,
    order as string,
    spot as string,
  )) {
    assert.equal(event.made_offline, true);
    assert.equal(event.made_at?.toISOString(), madeAt);
    assert.ok(event.created_at.getTime() > Date.parse(madeAt));
  }

  const stale = await push("Planner", {
    table: "work_order",
    record_id: order as string,
    op: "command",
    fields: { kind: "plan", from: "approved" },
  });
  assert.notEqual(stale.outcome, "applied");
  assert.equal((await events(order as string)).length, 2);
});

const why = { reason: "Bearing noise rose on the last three rounds" };

async function addAgent(
  name: string,
  grants: readonly GrantAction[] = [],
  kind: AgentKind = "agent",
) {
  const admin = (await h.signIn(h.admin)).token;
  const { agent, key } = parseAgentWithKey(
    await send(admin, "POST", "/api/agents", {
      kind,
      name,
      acts_for_id: null,
      sites: [{ site_id: site, roles: ["Planner"] }],
      company_role: null,
    }),
  );
  for (const action of grants)
    await send(admin, "PUT", `/api/agents/${agent.id}/grants`, {
      site_id: site,
      action,
      on: true,
    });
  return { id: agent.id, key: key.key };
}

test("a confirmed proposal raises what the person's own change would", async () => {
  const { key } = await addAgent("Plant Copilot");
  const propose = async (method: string, path: string, body: object) => {
    const { proposal } = parseAgentProposalAnswer(
      await send(key, method, path, { ...why, ...body }),
    );
    const view = await api(
      "Planner",
      "GET",
      `/api/agent-proposals/${proposal.id}`,
    );
    return parseAgentProposalDetail(view).proposal;
  };
  const create = await propose("POST", `/api/sites/${site}/work-orders`, {
    asset_id: motor,
    location_id: null,
    title: "Replace the bearing",
    work_type: "corrective",
    urgency: "normal",
  });
  const edit = await propose("PATCH", `/api/assets/${motor}`, {
    model: "M-304 B",
  });
  assert.equal((await events(create.id)).length, 0);
  await api("Planner", "POST", `/api/agent-proposals/${create.id}/confirm`, {
    seen: create.seen,
    urgency: "normal",
    priority: create.urgency?.options.find((o) => o.urgency === "normal")
      ?.priority,
  });
  await api("Planner", "POST", `/api/agent-proposals/${edit.id}/confirm`, {
    seen: edit.seen,
  });
  assert.deepEqual(
    await kinds(motor),
    ["asset_created"],
    "an edit waits for its Undo time",
  );
  clock += REVIEW_UNDO_GRACE_MS + 1;
  const { agentProposals } = services(
    h.appPool,
    undefined,
    undefined,
    () => clock,
  );
  await agentProposals.finalizeDue();
  await agentProposals.finalizeDue();
  const confirmed = [
    ...(await events(create.id)),
    ...(await events(motor)).slice(1),
  ];
  assert.deepEqual(
    confirmed.map((e) => [e.kind, e.actor, e.source]),
    [
      ["work_order_created", id("Planner"), "person"],
      ["asset_changed", id("Planner"), "person"],
    ],
  );
  assert.deepEqual(fields(confirmed[1]), {
    model: { before: null, after: "M-304 B" },
  });
});

const byAgent = (event: ReadEvent | undefined, agent: string) =>
  assert.deepEqual(
    [event?.actor, event?.actor_person_id, event?.source],
    [agent, agent, "agent"],
  );

test("a granted key's own calls raise one event for each asset and location it makes or edits", async () => {
  const agent = await addAgent("Grant Bot", ["editAssetsAndLocations"]);
  const place = randomUUID();
  const pump = randomUUID();
  const calls = [
    {
      record: place,
      table: "location",
      create: { id: place, name: "Bay 7", parent_id: line },
      edit: { name: "Bay 8" },
      changed: { name: { before: "Bay 7", after: "Bay 8" } },
    },
    {
      record: pump,
      table: "asset",
      create: {
        id: pump,
        name: "Transfer pump",
        location_id: place,
        asset_type_id: pumpType,
      },
      edit: { model: "TP-40" },
      changed: { model: { before: null, after: "TP-40" } },
    },
  ];
  for (const { record, table, create, edit, changed } of calls) {
    const list = `/api/sites/${site}/${table}s`;
    const written = async (method: string, path: string, body: object) => {
      const answer = await send(agent.key, method, path, { ...why, ...body });
      assert.equal(parseAgentWrittenAnswer(answer).written.record_id, record);
    };
    await written("POST", list, create);
    await written("POST", list, create);
    assert.deepEqual(
      await kinds(record),
      [`${table}_created`],
      "a create sent again raises nothing more",
    );
    await written("PATCH", `/api/${table}s/${record}`, edit);
    const every = await h.pool.query<{ kind: string }>(
      "SELECT kind FROM hum_event WHERE record_id = $1 ORDER BY created_at",
      [record],
    );
    assert.deepEqual(
      every.rows.map((e) => e.kind),
      [`${table}_created`, `${table}_changed`],
    );
    const [made, edited] = await events(record);
    byAgent(made, agent.id);
    byAgent(edited, agent.id);
    assert.deepEqual(fields(made).name, { before: null, after: create.name });
    assert.deepEqual(fields(edited), changed);
  }

  const copies = await h.pool.query<{ id: string }>(
    "SELECT id FROM pm WHERE asset_id = $1",
    [pump],
  );
  assert.equal(copies.rowCount, 2);
  for (const copy of copies.rows) {
    const [made, ...rest] = await events(copy.id);
    assert.deepEqual(
      [made?.kind, made?.actor, made?.source, rest],
      ["pm_created", "system:pm", "hum", []],
      "Hum copies the type's PMs in the same write, as for a person",
    );
  }
});

test("a key's call or MCP tool sent again with its request ID raises no second event", async () => {
  const agent = await addAgent("Retry Bot", ["editAssetsAndLocations"]);
  const made = async (name: string) => {
    const found = await h.pool.query<{ id: string }>(
      "SELECT id FROM location WHERE name = $1",
      [name],
    );
    return found.rows.map((r) => r.id);
  };
  const request = () => ({ "x-hum-request-id": randomUUID() });
  const bay = { ...why, name: "Bay 20", parent_id: line };
  const list = `/api/sites/${site}/locations`;
  const once = request();
  const first = await send(agent.key, "POST", list, bay, once);
  assert.deepEqual(await send(agent.key, "POST", list, bay, once), first);
  const [place, ...others] = await made("Bay 20");
  assert.ok(place);
  assert.deepEqual(others, []);
  assert.deepEqual(await kinds(place), ["location_created"]);

  const rename = { ...why, name: "Bay 21" };
  const edit = request();
  const path = `/api/locations/${place}`;
  const renamed = await send(agent.key, "PATCH", path, rename, edit);
  await api("Manager", "PATCH", path, { name: "Bay 22" });
  assert.deepEqual(await send(agent.key, "PATCH", path, rename, edit), renamed);
  assert.deepEqual(await made("Bay 22"), [place], "the retry wrote nothing");
  const raised = await events(place);
  assert.deepEqual(
    raised.map((e) => [e.kind, e.actor]),
    [
      ["location_created", agent.id],
      ["location_changed", agent.id],
      ["location_changed", id("Manager")],
    ],
  );

  const tool = async (call_id: string, name: string) => {
    const answer = await send(
      agent.key,
      "POST",
      "/api/mcp",
      {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: {
          name: "propose_location",
          arguments: { ...bay, site_id: site, name, call_id },
        },
      },
      {
        accept: "application/json, text/event-stream",
        "mcp-protocol-version": "2025-06-18",
      },
    );
    const result = part(answer, "result");
    assert.equal(part(result, "isError"), false, JSON.stringify(answer));
    return result;
  };
  const callId = randomUUID();
  const told = await tool(callId, "Bay 30");
  assert.deepEqual(await tool(callId, "Bay 30"), told);
  await tool(randomUUID(), "Bay 31");
  for (const name of ["Bay 30", "Bay 31"]) {
    const places = await made(name);
    assert.equal(places.length, 1, name);
    const [event, ...rest] = await events(...places);
    assert.deepEqual([event?.kind, rest], ["location_created", []]);
    byAgent(event, agent.id);
  }
});

test("older grants leave creation and moves as proposals and refuse PM writes", async () => {
  const agent = await addAgent("Work Bot", [
    "planWorkOrders",
    "editWorkOrders",
    "overridePriority",
    "editAssetsAndLocations",
    "triageRequests",
  ]);
  const order = await createOrder("Balance the fan");
  const edited = await send(agent.key, "PATCH", `/api/work-orders/${order}`, {
    ...why,
    estimated_hours: 3,
  });
  assert.equal(parseAgentWrittenAnswer(edited).written.record_id, order);
  const proposed = randomUUID();
  const create = await call(
    agent.key,
    "POST",
    `/api/sites/${site}/work-orders`,
    {
      ...why,
      id: proposed,
      asset_id: motor,
      location_id: null,
      title: "Align the fan",
      work_type: "corrective",
      urgency: "normal",
    },
  );
  assert.deepEqual(
    [create.status, parseAgentProposalAnswer(create.answer).proposal.id],
    [202, proposed],
  );
  const planned = await call(
    agent.key,
    "POST",
    `/api/work-orders/${order}/plan`,
    {
      ...why,
      from: "to_plan",
    },
  );
  assert.equal(planned.status, 202);
  assert.equal(
    parseAgentProposalAnswer(planned.answer).proposal.kind,
    "status_move",
  );
  for (const [method, path] of [
    ["POST", `/api/sites/${site}/pms`],
    ["PATCH", `/api/sites/${site}/pms/${randomUUID()}`],
  ] as const) {
    const refused = await call(agent.key, method, path, why);
    assert.deepEqual(
      [refused.status, parseAgentCallError(refused.answer)?.error],
      [403, "not_yet_for_agents"],
      path,
    );
  }
  assert.deepEqual(await kinds(order, proposed), ["work_order_created"]);

  // Exercise the event triggers directly for writes these grants cannot make.
  const [spot, pm] = await as(agent.id, async (tx) => {
    const { id: spot } = await insertWorkOrder(
      tx,
      agent.id,
      site,
      { ...plainWork, asset_id: motor, location_id: line, title: "Clean fan" },
      null,
    );
    const pm = await createRecord(tx, "pm", {
      site_id: site,
      asset_id: motor,
      title: "Check the fan",
      interval_days: 30,
      lead_days: 4,
      start_on: new Date(clock).toISOString().slice(0, 10),
    });
    return [spot, pm.id];
  });
  await as(agent.id, async (tx) => {
    await updateRecord(tx, "work_order", spot, { status: "planned" });
    await updateRecord(tx, "pm", pm, { title: "Check the fan and belt" });
  });
  assert.deepEqual(await kinds(spot), [
    "work_order_created",
    "work_order_status_moved",
  ]);
  assert.deepEqual(await moves(spot), ["approved > planned"]);
  const [made, renamed, ...rest] = await events(pm);
  assert.deepEqual(
    [made?.kind, renamed?.kind, rest],
    ["pm_created", "pm_changed", []],
  );
  assert.deepEqual(fields(renamed), {
    title: { before: "Check the fan", after: "Check the fan and belt" },
  });
  for (const event of await events(spot, pm)) byAgent(event, agent.id);
});

test("a change that rolls back, whole or in part, raises nothing", async () => {
  const order = await createOrder("Check the guard");
  const before = await kinds(motor);
  await assert.rejects(
    as(id("Planner"), async (tx) => {
      await updateRecord(tx, "work_order", order, { status: "planned" });
      throw new Error("stop");
    }),
    /stop/,
  );
  await as(id("Planner"), async (tx) => {
    await tx.client.query("SAVEPOINT part");
    await updateRecord(tx, "work_order", order, { status: "planned" });
    await tx.client.query("ROLLBACK TO SAVEPOINT part");
    await updateRecord(tx, "asset", motor, { name: "Passing name" });
    await updateRecord(tx, "asset", motor, { name: "Drive Motor M-304" });
  });
  assert.deepEqual(await kinds(order), ["work_order_created"]);
  assert.deepEqual(await kinds(motor), before);
});

test("an import, its first schedule and a quiet restore are audited and reach no reader; a person's next change does", async () => {
  await h.appPool.query("SELECT hum_add_event_reader('import_watch')");
  const seen: string[] = [];
  const read = () =>
    readEvents(h.appPool, "import_watch", async (_, event) => {
      seen.push(event.record_id);
    });
  const imported = await as(h.admin, async (tx) => {
    await setAuditContext(tx, { source: "import" });
    const place = await createRecord(tx, "location", {
      site_id: site,
      name: "Old hall",
    });
    const pump = await createRecord(tx, "asset", {
      site_id: site,
      name: "Old pump",
      location_id: place.id,
      asset_type_id: pumpType,
    });
    await copyDefaultPms(tx, pump.id);
    const pm = await createRecord(tx, "pm", {
      site_id: site,
      asset_id: pump.id,
      title: "Old plan",
      interval_days: 10,
      start_on: "2026-01-01",
      lead_days: 4,
    });
    const order = await insertWorkOrder(
      tx,
      h.admin,
      site,
      {
        ...plainWork,
        asset_id: pump.id,
        location_id: place.id,
        title: "Old work",
        urgency: "emergency",
      },
      null,
    );
    return { place, pump, pm, order };
  });
  const records = Object.values(imported).map((r) => r.id);
  await runPmSweep(h.appPool, new Date(clock));
  const started = await h.pool.query<{ schedule: unknown }>(
    "SELECT schedule FROM pm WHERE id = $1",
    [imported.pm.id],
  );
  assert.ok(started.rows[0]?.schedule, "the sweep started the imported PM");
  await as(h.admin, async (tx) => {
    await setAuditContext(tx, { quiet: true });
    await updateRecord(tx, "asset", imported.pump.id, { name: "Older pump" });
    await updateRecord(tx, "work_order", imported.order.id, {
      status: "planned",
    });
  });
  for (const record of records) assert.ok(await auditCount(record));
  const copies = await h.pool.query<{ id: string }>(
    "SELECT id FROM pm WHERE asset_id = $1",
    [imported.pump.id],
  );
  assert.equal(copies.rowCount, 3);
  const raised = await h.pool.query(
    "SELECT kind FROM hum_event WHERE record_id = ANY($1::uuid[])",
    [[...records, ...copies.rows.map((r) => r.id)]],
  );
  assert.deepEqual(raised.rows, []);
  await read();
  assert.ok(!seen.some((record) => records.includes(record)));

  await api("Manager", "PATCH", `/api/assets/${imported.pump.id}`, {
    name: "Pump P-9",
  });
  assert.deepEqual(await kinds(imported.pump.id), ["asset_changed"]);
  await read();
  assert.ok(seen.includes(imported.pump.id));
});

const namedSource = (kind: NamedSource["kind"], name: string): NamedSource => ({
  kind,
  id: randomUUID(),
  name,
  by: {
    personId: id("Planner"),
    role: { role: "Planner", company: false },
  },
});

for (const named of [false, true])
  test(`${named ? "a named" : "an unnamed"} import stays quiet through Hum's own steps and later sources, and each is audited`, async () => {
    const source = named ? namedSource("import", "assets.csv") : "import";
    const steps = await as(h.admin, async (tx) => {
      await setAuditContext(tx, { source });
      const place = await createRecord(tx, "location", {
        site_id: site,
        name: "Import hall",
      });
      const inner = await asSystem(
        tx,
        "import_step",
        ["system:pm", "", "", "hum"],
        (system) =>
          asSystem(system, "inner_step", ["system:pm", "", "", "hum"], (hum) =>
            createRecord(hum, "location", { site_id: site, name: "Hum hall" }),
          ),
      );
      const after = await createRecord(tx, "location", {
        site_id: site,
        name: "Later hall",
      });
      await setAuditContext(tx, { source: "person" });
      const last = await createRecord(tx, "location", {
        site_id: site,
        name: "Last hall",
      });
      await emitEvent(tx, {
        kind: "work_reopened",
        siteId: site,
        recordId: place.id,
      });
      return [place.id, inner.id, after.id, last.id];
    });
    const audited = await h.pool.query<{
      source: string;
      source_name: string | null;
    }>(
      "SELECT source, source_name FROM audit_entry WHERE record_id = ANY($1::uuid[]) ORDER BY id",
      [steps],
    );
    assert.deepEqual(
      audited.rows.map((r) => [r.source, r.source_name]),
      [
        ["import", named ? "assets.csv" : null],
        ["hum", null],
        ["import", named ? "assets.csv" : null],
        ["person", null],
      ],
    );
    const raised = await h.pool.query(
      "SELECT kind FROM hum_event WHERE record_id = ANY($1::uuid[])",
      [steps],
    );
    assert.deepEqual(raised.rows, []);
  });

test("an integration's key and an automation rule each name their source on the events they raise", async () => {
  const gateway = await addAgent(
    "Line Watch",
    ["editAssetsAndLocations"],
    "integration",
  );
  const bay = randomUUID();
  await send(gateway.key, "POST", `/api/sites/${site}/locations`, {
    ...why,
    id: bay,
    name: "Bay 40",
    parent_id: line,
  });
  assert.deepEqual(
    (await events(bay)).map((e) => [e.kind, e.actor, e.source]),
    [["location_created", gateway.id, "integration"]],
  );

  const order = await createOrder("Check the gearbox");
  const source = namedSource("automation_rule", "Hot bearing");
  const hall = await as("system:automation", async (tx) => {
    await setAuditContext(tx, { source });
    const inner = await asSystem(
      tx,
      "rule_step",
      ["system:pm", "", "", "hum"],
      (hum) =>
        createRecord(hum, "location", { site_id: site, name: "Hum bay" }),
    );
    await setAuditContext(tx, { role: { role: "Planner", company: false } });
    await updateRecord(tx, "work_order", order, { status: "planned" });
    await emitEvent(tx, {
      kind: "work_reopened",
      siteId: site,
      recordId: order,
    });
    return inner.id;
  });
  const raised = await h.pool.query<{ kind: string; source: string }>(
    "SELECT kind, source FROM hum_event WHERE record_id = $1 AND actor = 'system:automation' ORDER BY kind",
    [order],
  );
  assert.deepEqual(
    raised.rows.map((e) => [e.kind, e.source]),
    [
      ["work_order_status_moved", "automation_rule"],
      ["work_reopened", "automation_rule"],
    ],
  );
  assert.deepEqual(
    (await events(hall)).map((e) => [e.kind, e.source]),
    [["location_created", "hum"]],
  );
  const entry = await h.pool.query(
    `SELECT source, source_id, source_name, source_by_id FROM audit_entry
     WHERE record_id = $1 ORDER BY id DESC LIMIT 1`,
    [order],
  );
  assert.deepEqual(entry.rows[0], {
    source: "automation_rule",
    source_id: source.id,
    source_name: "Hot bearing",
    source_by_id: id("Planner"),
  });
});

const quietWays: [string, () => Parameters<typeof setAuditContext>[1]][] = [
  ["a restore", () => ({ quiet: true })],
  ["an unnamed import", () => ({ source: "import" })],
  ["a named import", () => ({ source: namedSource("import", "names.csv") })],
];
for (const [label, quiet] of quietWays)
  test(`ordinary writes before ${label} in one transaction raise their own values only`, async () => {
    const save = async (
      tx: ActorTx,
      record: { table: string; id: string },
      name: string,
    ) => {
      const field = ["pm", "work_order"].includes(record.table)
        ? "title"
        : "name";
      await updateRecord(tx, record.table, record.id, { [field]: name });
    };
    const make = async (tx: ActorTx, name: string) => {
      const place = await createRecord(tx, "location", {
        site_id: site,
        name,
      });
      const asset = await createRecord(tx, "asset", {
        site_id: site,
        name,
        location_id: place.id,
      });
      const pm = await createRecord(tx, "pm", {
        site_id: site,
        asset_id: asset.id,
        title: name,
        interval_days: 30,
        lead_days: 4,
        start_on: new Date(clock).toISOString().slice(0, 10),
      });
      const order = await insertWorkOrder(
        tx,
        h.admin,
        site,
        {
          ...plainWork,
          asset_id: asset.id,
          location_id: place.id,
          title: name,
        },
        null,
      );
      return [
        { table: "location", id: place.id },
        { table: "asset", id: asset.id },
        { table: "pm", id: pm.id },
        { table: "work_order", id: order.id },
      ];
    };
    const told = async (record: { table: string; id: string }) => {
      const audit = await h.pool.query<{ id: string; name: string }>(
        `SELECT id, coalesce(after_value ->> 'name', after_value ->> 'title') AS name
         FROM audit_entry WHERE table_name = $1 AND record_id = $2 ORDER BY id`,
        [record.table, record.id],
      );
      const named = new Map(audit.rows.map((r) => [String(r.id), r.name]));
      return {
        audited: audit.rows.map((r) => r.name),
        events: (await events(record.id)).map((e) => {
          const change = fields(e);
          return [
            e.kind,
            (change.name ?? change.title)?.after,
            named.get(String(e.changes?.[0]?.audit_entry_id)),
          ];
        }),
      };
    };

    const records = await as(h.admin, async (tx) => {
      const made = await make(tx, "First");
      for (const record of made) await save(tx, record, "Second");
      await setAuditContext(tx, quiet());
      for (const record of made) await save(tx, record, "Quiet");
      return made;
    });
    for (const record of records)
      assert.deepEqual(await told(record), {
        audited: ["First", "Second", "Quiet"],
        events: [[`${record.table}_created`, "Second", "Second"]],
      });

    await as(h.admin, async (tx) => {
      for (const record of records) await save(tx, record, "Third");
      await tx.client.query("SAVEPOINT undone");
      await setAuditContext(tx, quiet());
      for (const record of records) await save(tx, record, "Undone");
      await tx.client.query("ROLLBACK TO SAVEPOINT undone");
      for (const record of records) await save(tx, record, "Fourth");
      await setAuditContext(tx, quiet());
      for (const record of records) await save(tx, record, "Quiet again");
    });
    await assert.rejects(
      as(h.admin, async (tx) => {
        for (const record of records) await save(tx, record, "Lost");
        await setAuditContext(tx, quiet());
        throw new Error("stop");
      }),
      /stop/,
    );
    for (const record of records) {
      const changed = [`${record.table}_changed`, "Fourth", "Fourth"];
      assert.deepEqual(await told(record), {
        audited: ["First", "Second", "Quiet", "Third", "Fourth", "Quiet again"],
        events: [
          [`${record.table}_created`, "Second", "Second"],
          ...(record.table === "work_order" ? [] : [changed]),
        ],
      });
    }
  });

test("nobody is notified because of these events, and none waits in the notifications queue", async () => {
  for (const kind of RECORD_KINDS) assert.equal(makesNotification(kind), false);
  const waiting = async (kinds: readonly string[] | null) =>
    (
      await h.pool.query(
        `SELECT 1 FROM hum_event
         WHERE dispatched_at IS NULL AND ($1::text[] IS NULL OR kind = ANY($1))`,
        [kinds],
      )
    ).rowCount;
  assert.equal(await waiting(RECORD_KINDS), 0);
  while (await waiting(null)) await dispatchEvents(h.appPool);
  const raised = await h.pool.query<{ kind: string }>(
    "SELECT DISTINCT kind FROM hum_event WHERE kind = ANY($1) ORDER BY kind",
    [RECORD_KINDS],
  );
  assert.deepEqual(
    raised.rows.map((r) => r.kind),
    [...RECORD_KINDS].sort(),
  );
  const told = await h.pool.query(
    `SELECT 1 FROM notification_item i JOIN hum_event e ON e.id = i.event_id
     WHERE e.kind = ANY($1)`,
    [RECORD_KINDS],
  );
  assert.equal(told.rowCount, 0);
});
