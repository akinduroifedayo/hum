import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, it } from "node:test";
import { createRecord, withActor } from "@hum/db";
import {
  parsePmComplianceCyclesAnswer,
  parsePmRecoveryAnswer,
  type Role,
} from "@hum/session";
import { runPmSweep } from "../src/pms.ts";
import {
  noCloseOutRequired,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

const ZONE = "Pacific/Kiritimati";
const HOUR = 3_600_000;
/** Noon at the site, still the day before in UTC. */
const date = (n: number) => new Date(Date.UTC(2025, 9, 1 + n, 12) - 14 * HOUR);
const on = (n: number) =>
  new Date(Date.UTC(2025, 9, 1 + n)).toISOString().slice(0, 10);

let h: SyncHarness;
let site: string;
let line: string;
let clock = date(0);

type Who = Role | "Outsider";
const people = new Map<Who, { id: string; token: string }>();
const MEMBERS: Role[] = [
  "Admin",
  "Manager",
  "Planner",
  "Team lead",
  "Technician",
  "Viewer",
  "Requester",
];
const person = (who: Who) => people.get(who)?.id ?? "";

interface PmFixture {
  title?: string;
  mode?: "fixed" | "floating";
  interval_days?: number | undefined;
  start_on?: string | undefined;
  lead_days?: number | undefined;
  meter_id?: string;
  meter_interval?: number;
  start_reading?: number;
}

function idIn(answer: unknown, key: string): string {
  assert.ok(typeof answer === "object" && answer !== null, "an object answer");
  const record: unknown = Reflect.get(answer, key);
  assert.ok(
    typeof record === "object" && record !== null && "id" in record,
    `the answer has ${key}`,
  );
  const { id } = record;
  assert.ok(typeof id === "string" && id !== "", `${key} has an id`);
  return id;
}

async function call(
  who: Who,
  method: string,
  path: string,
  body?: unknown,
): Promise<{ status: number; data: unknown }> {
  const res = await h.app.request(path, {
    method,
    headers: {
      ...h.bearer(people.get(who)?.token ?? ""),
      "content-type": "application/json",
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: res.status, data: await res.json() };
}

async function api(
  who: Who,
  method: string,
  path: string,
  body?: unknown,
  status = 200,
): Promise<unknown> {
  const res = await call(who, method, path, body);
  assert.equal(
    res.status,
    status,
    `${method} ${path} ${JSON.stringify(res.data)}`,
  );
  return res.data;
}

const recoveryPath = (at = site) => `/api/sites/${at}/pm-compliance/recovery`;
const recovery = async (who: Who = "Viewer") =>
  parsePmRecoveryAnswer(await api(who, "GET", recoveryPath()));
const statuses = async () =>
  Object.fromEntries(
    (await recovery()).rows.map((row) => [row.pm.name, row.status]),
  );

async function newSite(name: string) {
  site = (await h.createSite(name, [], ["Viewer"], ZONE)).id;
  await noCloseOutRequired(h.appPool, site);
  line = await withActor(h.appPool, h.admin, async (tx) => {
    for (const role of MEMBERS)
      await createRecord(tx, "site_member", {
        site_id: site,
        person_id: person(role),
        roles: role === "Admin" ? ["Admin", "Planner"] : [role],
      });
    return (
      await createRecord(tx, "location", { site_id: site, name: "Line 3" })
    ).id;
  });
  return site;
}

const makeAsset = (name: string) =>
  withActor(
    h.appPool,
    h.admin,
    async (tx) =>
      (
        await createRecord(tx, "asset", {
          site_id: site,
          location_id: line,
          name,
        })
      ).id,
  );

async function makePm(asset: string, over: PmFixture = {}): Promise<string> {
  const made = await api(
    "Planner",
    "POST",
    `/api/sites/${site}/pms`,
    {
      asset_id: asset,
      title: "Inspect seals",
      interval_days: 10,
      start_on: on(0),
      lead_days: 4,
      ...over,
    },
    201,
  );
  return idIn(made, "pm");
}

async function orderOf(pm: string): Promise<string> {
  const detail = await api("Viewer", "GET", `/api/sites/${site}/pms/${pm}`);
  return idIn(detail, "open_work_order");
}

async function meterOf(asset: string, start: number) {
  const reading = randomUUID();
  const made = await api(
    "Admin",
    "POST",
    `/api/sites/${site}/assets/${asset}/meters`,
    {
      name: "Run hours",
      kind: "counter",
      unit: "hr",
      flag_multiple: 1000,
      starting_reading: {
        id: reading,
        value: start,
        source: "typed",
        recorded_at: clock.toISOString(),
      },
    },
  );
  return { id: idIn(made, "meter"), reading };
}

async function read(meter: string, value: number, day: number) {
  clock = date(day);
  const id = randomUUID();
  await api(
    "Technician",
    "POST",
    `/api/sites/${site}/meters/${meter}/readings`,
    { id, value, source: "typed", recorded_at: clock.toISOString() },
  );
  return id;
}

const orderCount = async () =>
  (
    await h.pool.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM work_order WHERE site_id=$1",
      [site],
    )
  ).rows[0]?.n;

before(async () => {
  h = await startSyncHarness({ now: () => clock.getTime() });
  for (const who of [...MEMBERS, "Outsider"] as Who[]) {
    const id = await h.person(`Sample ${who}`);
    people.set(who, { id, token: (await h.signIn(id)).token });
  }
});
after(() => h?.close());

it("goes from upcoming to at risk to late on the site's own day, fixed and floating, and an Overdue cycle with no order adds no row", async () => {
  await newSite("Example Recovery 1");
  clock = date(6);
  const fixed = await makePm(await makeAsset("Filler F-1"), { mode: "fixed" });
  const floating = await makePm(await makeAsset("Capper C-2"), {
    title: "Check torque",
    mode: "floating",
  });
  const order = await orderOf(fixed);
  for (const [day, status] of [
    [8, "upcoming"],
    [9, "at_risk"],
    [11, "at_risk"],
    [12, "late"],
  ] as const) {
    clock = date(day);
    assert.equal((await recovery()).today, on(day));
    assert.deepEqual(
      await statuses(),
      { "Inspect seals": status, "Check torque": status },
      `day ${day}`,
    );
  }

  clock = date(31);
  await runPmSweep(h.appPool, clock);
  const history = parsePmComplianceCyclesAnswer(
    await api(
      "Viewer",
      "GET",
      `/api/sites/${site}/pm-compliance/cycles?outcome=overdue`,
    ),
  );
  assert.equal(history.cycles.length, 2, "history keeps the overdue cycles");
  const orders = await orderCount();
  const rows = (await recovery()).rows.filter((row) => row.pm.id === fixed);
  assert.equal(rows.length, 1);
  assert.equal(rows[0]?.work_order.id, order);
  assert.deepEqual(rows[0]?.window, {
    kind: "time",
    due_on: on(10),
    from: on(9),
    through: on(11),
  });
  assert.equal(await orderCount(), orders, "reading the list makes no job");

  await api("Team lead", "POST", `/api/sites/${site}/pms/${floating}/skip`, {
    kind: "skip",
    cycle_index: 1,
    reason: "Line stopped for cleaning",
  });
  assert.deepEqual(await statuses(), { "Inspect seals": "late" });
});

it("judges a meter PM by its last confirmed reading, and flags it when none is left", async () => {
  await newSite("Example Recovery 2");
  clock = date(5);
  const compressor = await makeAsset("Compressor A-12");
  const hours = await meterOf(compressor, 1000);
  const pm = await makePm(compressor, {
    title: "Change oil",
    interval_days: undefined,
    start_on: undefined,
    lead_days: undefined,
    meter_id: hours.id,
    meter_interval: 500,
    start_reading: 1000,
  });
  assert.deepEqual((await recovery()).rows, [], "no order yet");

  const first = await read(hours.id, 1460, 8);
  const order = await orderOf(pm);
  const [row] = (await recovery()).rows;
  assert.equal(row?.work_order.id, order);
  assert.equal(row?.status, "at_risk");
  assert.deepEqual(row?.window, {
    kind: "meter",
    due: 1500,
    from: 1450,
    through: 1550,
    reading: 1460,
    unit: "hr",
  });

  const second = await read(hours.id, 1600, 9);
  assert.deepEqual(await statuses(), { "Change oil": "late" });

  for (const reading_id of [second, first, hours.reading])
    await api(
      "Team lead",
      "POST",
      `/api/sites/${site}/meters/${hours.id}/decisions`,
      { kind: "void", reading_id, reason: "Wrong dial" },
    );
  const [unread] = (await recovery()).rows;
  assert.equal(unread?.work_order.id, order);
  assert.deepEqual(
    [unread?.status, unread?.missing_reading],
    [null, true],
    "a start reading is not a confirmed one",
  );
});

it("checks access on every read and shows only the open site's jobs", async () => {
  const other = await newSite("Example Recovery 3");
  clock = date(6);
  await makePm(await makeAsset("Canner Z-1"), { title: "Other site's check" });
  const mine = await newSite("Example Recovery 4");
  await makePm(await makeAsset("Filler F-7"));
  assert.deepEqual(await statuses(), { "Inspect seals": "upcoming" });

  for (const who of ["Requester", "Outsider"] as const)
    assert.deepEqual(await call(who, "GET", recoveryPath(mine)), {
      status: 404,
      data: { error: "not_found" },
    });
  for (const who of ["Technician", "Team lead", "Manager"] as const)
    assert.equal((await recovery(who)).rows.length, 1, who);

  assert.equal((await call("Viewer", "GET", recoveryPath(other))).status, 200);
  await withActor(h.appPool, h.admin, (tx) =>
    tx.client.query(
      "UPDATE site_member SET deleted_at = now() WHERE site_id=$1 AND person_id=$2",
      [other, person("Viewer")],
    ),
  );
  assert.equal((await call("Viewer", "GET", recoveryPath(other))).status, 404);
});
