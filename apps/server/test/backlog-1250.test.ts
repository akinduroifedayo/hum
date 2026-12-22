import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, it } from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  type BacklogOrder,
  type BacklogUnavailable,
  parseBacklog,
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

async function done(who: Who, method: string, path: string, body: unknown) {
  const res = await call(who, method, path, body);
  assert.ok(res.status < 300, `${method} ${path} ${JSON.stringify(res.data)}`);
}

const pathOf = (site: string, at?: string) =>
  `/api/sites/${site}/backlog${at ? `?at=${encodeURIComponent(at)}` : ""}`;

async function backlog(site: string, at?: string) {
  const res = await call("Viewer", "GET", pathOf(site, at));
  assert.equal(res.status, 200, JSON.stringify(res.data));
  return parseBacklog(res.data);
}

const titles = (orders: readonly BacklogOrder[]) =>
  orders.map((order) => order.title).sort();

async function instantBetweenWrites(): Promise<string> {
  await wait(5);
  const at = new Date().toISOString();
  await wait(5);
  return at;
}

async function newSite(name: string) {
  const site = (await h.createSite(name, [], ["Viewer"])).id;
  return withActor(h.appPool, h.admin, async (tx) => {
    for (const who of [...READERS, "Requester"] as Role[])
      await createRecord(tx, "site_member", {
        site_id: site,
        person_id: person(who),
        roles: [who],
      });
    const place = async (placeName: string, parent: string | null) =>
      (
        await createRecord(tx, "location", {
          site_id: site,
          name: placeName,
          parent_id: parent,
        })
      ).id as string;
    const packaging = await place("Packaging", null);
    const line3 = await place("Line 3", packaging);
    const line4 = await place("Line 4", packaging);
    const filler = (
      await createRecord(tx, "asset", {
        site_id: site,
        location_id: line3,
        name: "Filler F-1",
      })
    ).id as string;
    return { site, packaging, line3, line4, filler };
  });
}

async function makeOrder(site: string, asset: string, title: string) {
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
    }),
  );
  return id;
}

const move = (order: string, kind: string, from: string) =>
  done("Planner", "POST", `/api/work-orders/${order}/${kind}`, { from });

async function writeLegacyOrderState(order: string, set: string) {
  const client = await h.pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL session_replication_role = replica");
    await client.query(`UPDATE work_order SET ${set} WHERE id = $1`, [order]);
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

it("counts one order per status, and each missing schedule half", async () => {
  const { site, filler } = await newSite("Example Bottling 1");
  const make = (title: string) => makeOrder(site, filler, title);
  await make("approved");
  for (const status of [
    "requested",
    "planned",
    "in_progress",
    "on_hold",
    "complete",
    "closed",
    "cancelled",
  ])
    await writeLegacyOrderState(await make(status), `status = '${status}'`);

  const full = await make("scheduled in full");
  await readyToSchedule(h.appPool, person("Planner"), full);
  await writeLegacyOrderState(full, "status = 'scheduled'");
  const noShift = await make("scheduled, no shift");
  await writeLegacyOrderState(
    noShift,
    "status = 'scheduled', scheduled_day = '2026-12-22'",
  );
  const noDay = await make("scheduled, no day");
  await writeLegacyOrderState(
    noDay,
    `status = 'scheduled', scheduled_shift_id =
       (SELECT id FROM site_shift WHERE site_id = '${site}' LIMIT 1)`,
  );
  await writeLegacyOrderState(
    await make("scheduled, neither"),
    "status = 'scheduled'",
  );

  const { orders, definition } = await backlog(site);
  assert.deepEqual(titles(orders), [
    "approved",
    "planned",
    "scheduled, neither",
    "scheduled, no day",
    "scheduled, no shift",
  ]);
  assert.match(definition, /missing a day or shift/);
});

it("drops an order on refresh once its schedule is complete, and keeps the dated record", async () => {
  const { site, filler } = await newSite("Example Bottling 2");
  const order = await makeOrder(site, filler, "Inspect belt");
  await move(order, "plan", "approved");
  const [row] = (await backlog(site)).orders;
  assert.equal(row?.id, order);
  assert.equal(row?.status, "planned");
  const earlier = await instantBetweenWrites();

  await readyToSchedule(h.appPool, person("Planner"), order);
  await move(order, "schedule", "planned");
  assert.deepEqual((await backlog(site)).orders, []);

  const then = await backlog(site, earlier);
  assert.equal(then.as_of, earlier);
  assert.deepEqual(titles(then.orders), ["Inspect belt"]);
  assert.equal(then.orders[0]?.status, "planned");
});

it("dates priority, asset location and line changes without moving the past", async () => {
  const { site, packaging, line3, line4, filler } =
    await newSite("Example Bottling 3");
  const order = await makeOrder(site, filler, "Replace seal");
  const facts = async (at?: string) => {
    const [row] = (await backlog(site, at)).orders;
    assert.equal(row?.id, order);
    assert.equal(row?.asset?.id, filler);
    return [row?.priority, row?.locations.map((l) => l.name)];
  };
  const first = await instantBetweenWrites();

  await withActor(h.appPool, h.admin, (tx) =>
    updateRecord(tx, "asset", filler, { location_id: line4 }),
  );
  const moved = await instantBetweenWrites();

  await withActor(h.appPool, h.admin, async (tx) => {
    const hall = await createRecord(tx, "location", {
      site_id: site,
      name: "Hall B",
    });
    await updateRecord(tx, "location", line4, { parent_id: hall.id });
    await updateRecord(tx, "location", packaging, { name: "Hall A" });
    await updateRecord(tx, "location", line3, { name: "Line 3 old" });
  });
  await done("Planner", "POST", `/api/work-orders/${order}/priority`, {
    from: 3,
    to: 1,
    reason: "Line waits on it",
  });

  assert.deepEqual(await facts(first), [3, ["Packaging", "Line 3"]]);
  assert.deepEqual(await facts(moved), [3, ["Packaging", "Line 4"]]);
  assert.deepEqual(await facts(), [1, ["Hall B", "Line 4"]]);
  assert.deepEqual(await facts(await instantBetweenWrites()), await facts());
});

it("says a date before the first record is unavailable, never zero", async () => {
  const { site, filler } = await newSite("Example Bottling 4");
  await makeOrder(site, filler, "Check guard");
  const res = await call("Viewer", "GET", pathOf(site, "2020-01-01T00:00:00Z"));
  assert.equal(res.status, 200);
  const answer = res.data as BacklogUnavailable;
  assert.equal(answer.state, "unavailable");
  assert.equal(answer.reason, "before_history");
  assert.ok(Date.parse(answer.recorded_from ?? "") > Date.parse("2020-01-01"));
  assert.ok(!("orders" in answer));
  assert.throws(() => parseBacklog(res.data));
});

it("says a date is unavailable when an asset's history starts later than its order", async () => {
  const { site, filler } = await newSite("Example Bottling 5");
  await makeOrder(site, filler, "Check coupling");
  const client = await h.pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL session_replication_role = replica");
    await client.query(
      "DELETE FROM audit_entry WHERE table_name = 'asset' AND record_id = $1",
      [filler],
    );
    await client.query("COMMIT");
  } finally {
    client.release();
  }
  const res = await call(
    "Viewer",
    "GET",
    pathOf(site, await instantBetweenWrites()),
  );
  assert.partialDeepStrictEqual(res.data, {
    state: "unavailable",
    reason: "incomplete_history",
  });
  assert.equal((await backlog(site)).orders.length, 1);
});

it("refuses a date it can't read or that hasn't come", async () => {
  const { site } = await newSite("Example Bottling 6");
  for (const at of ["yesterday", "2026-12-21", "2999-01-01T00:00:00Z"]) {
    const res = await call("Viewer", "GET", pathOf(site, at));
    assert.equal(res.status, 400, at);
    assert.partialDeepStrictEqual(res.data, { error: "bad_request" });
  }
});

it("answers site readers only, on current and dated reads, and never another site's work", async () => {
  const { site, filler } = await newSite("Example Bottling 7");
  const other = await newSite("Example Bottling 8");
  await makeOrder(site, filler, "Ours");
  await makeOrder(other.site, other.filler, "Theirs");
  const at = await instantBetweenWrites();
  assert.deepEqual(titles((await backlog(site)).orders), ["Ours"]);
  assert.deepEqual(titles((await backlog(site, at)).orders), ["Ours"]);

  for (const path of [pathOf(site), pathOf(site, at)]) {
    for (const who of READERS)
      assert.equal((await call(who, "GET", path)).status, 200, who);
    for (const who of ["Requester", "Outsider"] as const)
      assert.deepEqual(await call(who, "GET", path), {
        status: 404,
        data: { error: "not_found" },
      });
    assert.equal((await h.app.request(path)).status, 401);
  }

  await withActor(h.appPool, h.admin, async (tx) => {
    const member = await tx.client.query<{ id: string }>(
      "SELECT id FROM site_member WHERE site_id = $1 AND person_id = $2",
      [site, person("Viewer")],
    );
    await updateRecord(tx, "site_member", member.rows[0]?.id ?? "", {
      roles: ["Requester"],
    });
  });
  for (const path of [pathOf(site), pathOf(site, at)])
    assert.equal((await call("Viewer", "GET", path)).status, 404);
});

it("fails a broken read instead of answering an empty Backlog", async () => {
  const { site } = await newSite("Example Bottling 9");
  assert.deepEqual((await backlog(site)).orders, []);
  const broken = createBacklogService({
    pool: {
      connect: async () => {
        const client = await h.appPool.connect();
        return {
          query: (sql: string, params?: unknown[]) =>
            sql.includes("FROM work_order")
              ? Promise.reject(new Error("read failed"))
              : client.query(sql, params),
          release: () => client.release(),
        };
      },
    } as never,
  });
  await assert.rejects(broken.read(person("Viewer"), site, undefined), {
    message: "read failed",
  });
});
