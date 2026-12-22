import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, it } from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  MAX_BACKLOG_HISTORY_INSTANTS,
  parseBacklog,
  parseBacklogHistory,
  type Role,
} from "@hum/session";
import { createBacklogService } from "../src/backlog.ts";
import {
  readyToSchedule,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

type Who = Role | "Outsider";
const READERS: Role[] = [
  "Admin",
  "Manager",
  "Planner",
  "Supervisor",
  "Team lead",
  "Technician",
  "Viewer",
];
const BEFORE_HISTORY = "2020-01-01T00:00:00.000Z";

let h: SyncHarness;
const people = new Map<Who, { id: string; token: string }>();
const person = (who: Who) => people.get(who)?.id ?? "";

async function call(who: Who, method: string, path: string, body?: unknown) {
  const res = await h.app.request(path, {
    method,
    headers: {
      ...h.bearer(people.get(who)?.token ?? ""),
      "content-type": "application/json",
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: res.status, data: (await res.json()) as unknown };
}

async function done(who: Who, path: string, body: unknown) {
  const res = await call(who, "POST", path, body);
  assert.ok(res.status < 300, `${path} ${JSON.stringify(res.data)}`);
}

const pathOf = (site: string) => `/api/sites/${site}/backlog`;

async function dated(site: string, at: string) {
  const res = await call(
    "Viewer",
    "GET",
    `${pathOf(site)}?at=${encodeURIComponent(at)}`,
  );
  assert.equal(res.status, 200, JSON.stringify(res.data));
  return res.data;
}

const ask = (who: Who, site: string, body: unknown) =>
  call(who, "POST", `${pathOf(site)}/history`, body);

async function history(site: string, instants: string[]) {
  const res = await ask("Viewer", site, { instants });
  assert.equal(res.status, 200, JSON.stringify(res.data));
  parseBacklogHistory(res.data, instants);
  return (res.data as { readings: unknown[] }).readings;
}

async function instantBetweenWrites(): Promise<string> {
  await wait(5);
  const at = new Date().toISOString();
  await wait(5);
  return at;
}

async function newSite(name: string) {
  const site = (await h.createSite(name, [])).id;
  return withActor(h.appPool, h.admin, async (tx) => {
    for (const who of [...READERS, "Requester"] as Role[])
      await createRecord(tx, "site_member", {
        site_id: site,
        person_id: person(who),
        roles: [who],
      });
    const line = async (placeName: string) => {
      const location = await createRecord(tx, "location", {
        site_id: site,
        name: placeName,
      });
      const asset = await createRecord(tx, "asset", {
        site_id: site,
        location_id: location.id,
        name: `Filler on ${placeName}`,
      });
      return { location: location.id as string, asset: asset.id as string };
    };
    return { site, line3: await line("Line 3"), line4: await line("Line 4") };
  });
}

async function makeOrder(
  site: string,
  asset: string,
  title: string,
  plan: Record<string, unknown> = {},
) {
  const id = randomUUID();
  await withActor(h.appPool, person("Planner"), (tx) =>
    createRecord(tx, "work_order", {
      id,
      site_id: site,
      asset_id: asset,
      title,
      work_type: "corrective",
      urgency: "normal",
      priority: 3,
      target_from: "2026-12-01T00:00:00Z",
      finish_by: "2026-12-31T00:00:00Z",
      ...plan,
    }),
  );
  return id;
}

async function rewriteRecords(sql: string, params: unknown[]) {
  const client = await h.pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL session_replication_role = replica");
    await client.query(sql, params);
    await client.query("COMMIT");
  } finally {
    client.release();
  }
}

before(async () => {
  h = await startSyncHarness();
  for (const who of [...READERS, "Requester", "Outsider"] as Who[]) {
    const id = await h.person(`Sample ${who}`);
    people.set(who, { id, token: (await h.signIn(id)).token });
  }
});
after(() => h?.close());

it("answers each instant exactly as the dated read does, in the order asked", async () => {
  const { site, line3, line4 } = await newSite("Example History 1");
  const crew = await withActor(h.appPool, h.admin, async (tx) => {
    const { id } = await createRecord(tx, "site_crew", {
      site_id: site,
      name: "Crew A",
      member_ids: JSON.stringify([person("Planner")]),
    });
    return id as string;
  });
  const belt = await makeOrder(site, line3.asset, "Inspect belt", {
    crew_id: crew,
    estimated_hours: 2,
  });
  const first = await instantBetweenWrites();

  await withActor(h.appPool, h.admin, async (tx) => {
    await updateRecord(tx, "asset", line3.asset, {
      location_id: line4.location,
    });
    await updateRecord(tx, "location", line4.location, { name: "Line 4 new" });
    await updateRecord(tx, "site_crew", crew, {
      member_ids: JSON.stringify([person("Technician")]),
    });
  });
  await done("Planner", `/api/work-orders/${belt}/priority`, {
    from: 3,
    to: 1,
    reason: "Line waits on it",
  });
  const moved = await instantBetweenWrites();

  await makeOrder(site, line4.asset, "Replace seal");
  await done("Planner", `/api/work-orders/${belt}/plan`, { from: "approved" });
  await readyToSchedule(h.appPool, person("Planner"), belt);
  await done("Planner", `/api/work-orders/${belt}/schedule`, {
    from: "planned",
  });
  const last = await instantBetweenWrites();

  const instants = [last, BEFORE_HISTORY, first, moved, first];
  const readings = await history(site, instants);
  const expected: unknown[] = [];
  for (const at of instants) expected.push(await dated(site, at));
  assert.deepEqual(readings, expected);

  const facts = [first, moved, last].map((at) =>
    parseBacklog(readings[instants.indexOf(at)]).orders.map((order) => [
      order.title,
      order.priority,
      order.locations.map(({ name }) => name),
      order.assigned.map(({ name }) => name),
    ]),
  );
  assert.deepEqual(facts, [
    [["Inspect belt", 3, ["Line 3"], ["Sample Planner"]]],
    [["Inspect belt", 1, ["Line 4 new"], ["Sample Technician"]]],
    [["Replace seal", 3, ["Line 4 new"], []]],
  ]);
  assert.partialDeepStrictEqual(readings[1], {
    state: "unavailable",
    reason: "before_history",
    as_of: BEFORE_HISTORY,
  });
});

it("marks only the readings whose own records are incomplete", async () => {
  const { site, line3, line4 } = await newSite("Example History 2");
  await makeOrder(site, line3.asset, "Check guard");
  const whole = await instantBetweenWrites();
  await makeOrder(site, line4.asset, "Check coupling");
  await rewriteRecords(
    "DELETE FROM audit_entry WHERE table_name = 'asset' AND record_id = $1",
    [line4.asset],
  );
  const broken = await instantBetweenWrites();

  const readings = await history(site, [broken, whole]);
  assert.partialDeepStrictEqual(readings[0], {
    state: "unavailable",
    reason: "incomplete_history",
  });
  assert.equal(parseBacklog(readings[1]).orders.length, 1);
  assert.deepEqual(readings, [
    await dated(site, broken),
    await dated(site, whole),
  ]);
});

it("answers site readers only, and never another site's work", async () => {
  const { site, line3 } = await newSite("Example History 3");
  const other = await newSite("Example History 4");
  await makeOrder(site, line3.asset, "Ours");
  await makeOrder(other.site, other.line3.asset, "Theirs");
  const body = { instants: [await instantBetweenWrites()] };

  for (const who of READERS) {
    const res = await ask(who, site, body);
    assert.equal(res.status, 200, who);
    const [reading] = parseBacklogHistory(res.data, body.instants).readings;
    assert.deepEqual(
      parseBacklog(reading).orders.map(({ title }) => title),
      ["Ours"],
      who,
    );
  }
  const refused = { status: 404, data: { error: "not_found" } };
  for (const who of ["Requester", "Outsider"] as const)
    for (const sent of [body, { instants: [] }])
      assert.deepEqual(await ask(who, site, sent), refused, who);
  assert.deepEqual(await ask("Viewer", randomUUID(), body), refused);
  assert.deepEqual(await ask("Viewer", "not-a-site", body), refused);
  const signedOut = await h.app.request(`${pathOf(site)}/history`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  assert.equal(signedOut.status, 401);

  await withActor(h.appPool, h.admin, async (tx) => {
    const member = await tx.client.query<{ id: string }>(
      "SELECT id FROM site_member WHERE site_id = $1 AND person_id = $2",
      [site, person("Viewer")],
    );
    await updateRecord(tx, "site_member", member.rows[0]?.id ?? "", {
      roles: ["Requester"],
    });
  });
  assert.deepEqual(await ask("Viewer", site, body), refused);
});

it("takes 1 to 24 past UTC instants and refuses anything else", async () => {
  const { site } = await newSite("Example History 5");
  const at = await instantBetweenWrites();
  const most = Array.from({ length: MAX_BACKLOG_HISTORY_INSTANTS }, () => at);
  assert.equal(most.length, 24);
  assert.equal((await history(site, most)).length, 24);
  assert.equal((await history(site, [at])).length, 1);

  for (const instants of [
    undefined,
    null,
    at,
    { 0: at, length: 1 },
    [],
    [...most, at],
    [at, null],
    [at, Date.parse(at)],
    [at, "yesterday"],
    [at, "2026-12-21"],
    [at, "2026-12-21T10:00:00"],
    [at, "2026-12-21T10:00:00+00:00"],
    [at, "2026-13-01T00:00:00Z"],
    [at, "2025-02-29T12:00:00Z"],
    [at, "2999-01-01T00:00:00Z"],
  ])
    assert.deepEqual(
      await ask("Viewer", site, { instants }),
      {
        status: 400,
        data: {
          error: "bad_request",
          field: "instants",
          problem: "not_allowed",
        },
      },
      JSON.stringify(instants),
    );
  assert.equal((await ask("Viewer", site, undefined)).status, 400);
  assert.equal((await ask("Viewer", site, [at])).status, 400);
});

it("refuses days that don't exist, and keeps leap days and offsets", async () => {
  const { site } = await newSite("Example History 9");
  for (const at of [
    "2025-02-29T12:00:00Z",
    "2025-02-29T12:00:00+02:00",
    "1900-02-29T12:00:00Z",
    "2026-04-31T12:00:00Z",
  ]) {
    const res = await call(
      "Viewer",
      "GET",
      `${pathOf(site)}?at=${encodeURIComponent(at)}`,
    );
    assert.deepEqual(
      res,
      {
        status: 400,
        data: { error: "bad_request", field: "at", problem: "not_allowed" },
      },
      at,
    );
  }
  for (const [at, as_of] of [
    ["2024-02-29T12:00:00Z", "2024-02-29T12:00:00.000Z"],
    ["2024-03-01T01:00:00+02:00", "2024-02-29T23:00:00.000Z"],
    ["2024-02-29T23:30:00-02:00", "2024-03-01T01:30:00.000Z"],
  ] as const)
    assert.partialDeepStrictEqual(await dated(site, at), { as_of });
  assert.partialDeepStrictEqual(await history(site, ["2024-02-29T12:00:00Z"]), [
    { as_of: "2024-02-29T12:00:00.000Z" },
  ]);
});

it("queries once per table however many instants, and scans each distinct one once", async () => {
  const { site, line3 } = await newSite("Example History 6");
  await makeOrder(site, line3.asset, "Inspect belt");
  const at = await instantBetweenWrites();
  const start = Date.parse(at);
  const queriesFor = async (instants: string[], scanned: string[]) => {
    let queries = 0;
    let connections = 0;
    const counted = createBacklogService({
      now: () => start + 60_000,
      pool: {
        connect: async () => {
          connections += 1;
          const client = await h.appPool.connect();
          return {
            query: (sql: string, params?: unknown[]) => {
              queries += 1;
              if (sql.includes("WITH ORDINALITY"))
                assert.deepEqual(params?.[1], scanned);
              return client.query(sql, params);
            },
            release: () => client.release(),
          };
        },
      } as never,
    });
    const answer = await counted.history(person("Viewer"), site, { instants });
    assert.ok("readings" in answer);
    assert.deepEqual(
      answer.readings.map(({ as_of }) => Date.parse(as_of)),
      instants.map((instant) => Date.parse(instant)),
    );
    assert.equal(connections, 1);
    return queries;
  };
  const distinct = Array.from({ length: 24 }, (_, n) =>
    new Date(start + n).toISOString(),
  );
  const later = new Date(start + 1).toISOString();
  const respelled = at.replace("Z", "000Z");
  const one = await queriesFor([at], [at]);
  assert.equal(await queriesFor(distinct, distinct), one);
  assert.equal(
    await queriesFor([later, at, respelled, later], [later, at]),
    one,
  );
});

it("dates a job from its creation, then from its reopen, without moving the past", async () => {
  const { site, line3 } = await newSite("Example History 7");
  const order = await makeOrder(site, line3.asset, "Replace seal");
  const opened = async (at: string) =>
    parseBacklog(await dated(site, at)).orders[0]?.opened_at;
  const now = async () => {
    const res = await call("Viewer", "GET", pathOf(site));
    return parseBacklog(res.data).orders[0]?.opened_at;
  };
  const { rows: made } = await h.pool.query<{ created_at: Date }>(
    "SELECT created_at FROM work_order WHERE id = $1",
    [order],
  );
  const created = made[0]?.created_at.toISOString();
  assert.ok(created);
  const first = await instantBetweenWrites();
  assert.equal(await now(), created);

  await readyToSchedule(h.appPool, person("Planner"), order);
  await rewriteRecords(
    "UPDATE work_order SET status = 'closed' WHERE id = $1",
    [order],
  );
  const move = (kind: string, from: string) =>
    done("Supervisor", `/api/work-orders/${order}/${kind}`, {
      from,
      reason: "Seal leaks again",
    });
  await move("reopen", "closed");
  await move("back", "in_progress");
  await move("back", "scheduled");
  const { rows: events } = await h.pool.query<{ created_at: Date }>(
    `SELECT created_at FROM work_order_event
     WHERE work_order_id = $1 AND kind = 'reopened'`,
    [order],
  );
  const reopened = events[0]?.created_at.toISOString();
  assert.ok(reopened && reopened > created);
  const last = await instantBetweenWrites();

  assert.equal(await now(), reopened);
  assert.equal(await opened(first), created);
  assert.equal(await opened(last), reopened);
  const readings = await history(site, [last, first]);
  assert.deepEqual(
    readings.map((reading) => parseBacklog(reading).orders[0]?.opened_at),
    [reopened, created],
  );
});

it("opens a job by the device's earlier clock, and says null without a record", async () => {
  const { site, line3 } = await newSite("Example History 8");
  const order = await makeOrder(site, line3.asset, "Check guard");
  const opened = async () => {
    const res = await call("Viewer", "GET", pathOf(site));
    const [row] = parseBacklog(res.data).orders;
    assert.equal(row?.id, order);
    return row.opened_at;
  };
  const offline = "2026-12-01T08:00:00.000Z";
  await rewriteRecords(
    "UPDATE work_order_event SET made_at = $2 WHERE work_order_id = $1",
    [order, offline],
  );
  assert.equal(await opened(), offline);
  await rewriteRecords(
    "DELETE FROM work_order_event WHERE work_order_id = $1",
    [order],
  );
  assert.equal(await opened(), null);
});
