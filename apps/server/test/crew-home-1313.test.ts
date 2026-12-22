import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, it } from "node:test";
import {
  createRecord,
  removeRecord,
  restoreRecord,
  updateRecord,
  withActor,
} from "@hum/db";
import {
  type CrewHomeData,
  monitorPath,
  openingBacklogView,
  parseMonitorAnswer,
  pmDay,
  pmIsoDay,
  type Role,
  type ScheduleSetup,
  siteToday,
} from "@hum/session";
import {
  noonZone,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

const NONE = openingBacklogView.filters;
const ZONE = noonZone();
const day = (n: number) => pmIsoDay(pmDay(siteToday(new Date(), ZONE)) + n);
const SINCE = new Date(Date.now() - 30 * 60_000).toISOString();

const ROLES = {
  sam: ["Supervisor"],
  lee: ["Team lead"],
  tess: ["Technician"],
  omar: ["Technician"],
  vic: ["Viewer"],
} as const satisfies Record<string, readonly Role[]>;
type Who = keyof typeof ROLES;
const WHO = Object.keys(ROLES) as Who[];

let h: SyncHarness;
let site = "";
let crewA = "";
let crewB = "";
const people = new Map<Who, { id: string; token: string; member: string }>();
const orders = new Map<string, string>();
const id = (who: Who) => people.get(who)?.id ?? "";

/** Rows a test needs in a state their own rules would take many steps to reach. */
async function direct(sql: string, values: unknown[]) {
  const client = await h.pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL session_replication_role = replica");
    await client.query(sql, values);
    await client.query("COMMIT");
  } finally {
    client.release();
  }
}

async function read(who: Who): Promise<CrewHomeData> {
  const res = await h.app.request(monitorPath(site, "crew", NONE), {
    headers: h.bearer(people.get(who)?.token ?? ""),
  });
  const body = (await res.json()) as unknown;
  assert.equal(res.status, 200, JSON.stringify(body));
  return parseMonitorAnswer("crew", body, { site, filters: NONE }).data;
}

/** Saves a crew as its editor does, in Crews & shifts. */
async function saveCrew(crew: string, change: Record<string, unknown>) {
  const headers = h.bearer(people.get("sam")?.token ?? "");
  const setup = await h.app.request(`/api/sites/${site}/schedule-setup`, {
    headers,
  });
  const { crews } = (await setup.json()) as ScheduleSetup;
  const version = crews.find((each) => each.id === crew)?.version;
  const res = await h.app.request(`/api/sites/${site}/crews/${crew}`, {
    method: "PATCH",
    headers: { ...headers, "content-type": "application/json" },
    body: JSON.stringify({ version, ...change }),
  });
  assert.equal(res.status, 200, await res.text());
}

const titles = (data: CrewHomeData, ids: readonly string[]) =>
  ids.map((each) => data.orders.find((o) => o.id === each)?.title);

const change = (member: string, fields: Record<string, unknown>) =>
  withActor(h.pool, h.admin, (tx) =>
    updateRecord(tx, "site_member", member, fields),
  );

before(async () => {
  h = await startSyncHarness();
  site = (await h.createSite("Example Bottling 1", [], [], ZONE)).id;
  await withActor(h.appPool, h.admin, async (tx) => {
    const line = await createRecord(tx, "location", {
      site_id: site,
      name: "Line 3",
    });
    const filler = await createRecord(tx, "asset", {
      site_id: site,
      location_id: line.id,
      name: "Filler F-1",
    });
    orders.set("asset", filler.id);
  });
  for (const who of WHO) {
    const person = await h.person(`Sample ${who}`);
    const member = await withActor(h.appPool, h.admin, (tx) =>
      createRecord(tx, "site_member", {
        site_id: site,
        person_id: person,
        roles: [...ROLES[who]],
      }),
    );
    const { token } = await h.signIn(person);
    people.set(who, { id: person, token, member: member.id });
  }
  await withActor(h.appPool, h.admin, async (tx) => {
    const crew = async (name: string, ...members: Who[]) =>
      (
        await createRecord(tx, "site_crew", {
          site_id: site,
          name,
          member_ids: JSON.stringify(members.map(id)),
        })
      ).id;
    crewA = await crew("Crew A", "sam", "lee", "tess", "omar");
    crewB = await crew("Crew B", "lee");
    const add = async (title: string, fields: Record<string, unknown>) => {
      const made = await createRecord(tx, "work_order", {
        id: randomUUID(),
        site_id: site,
        title,
        asset_id: orders.get("asset"),
        work_type: "corrective",
        urgency: "normal",
        priority: 3,
        target_from: "2026-12-01T00:00:00Z",
        finish_by: "2026-12-31T00:00:00Z",
        ...fields,
      });
      orders.set(title, made.id);
    };
    await add("Replace seal", { lead_id: id("tess") });
    await add("Held in A", { crew_id: crewA });
    await add("Held in B", { crew_id: crewB });
    await add("Late job", { lead_id: id("omar") });
    await add("Already done", { lead_id: id("omar") });
    await add("Lead's own job", { lead_id: id("lee") });
  });
  const set = (title: string, status: string, on: string | null = null) =>
    direct(
      "UPDATE work_order SET status = $2, scheduled_day = $3 WHERE id = $1",
      [orders.get(title), status, on],
    );
  await set("Replace seal", "in_progress");
  await set("Held in A", "on_hold");
  await set("Held in B", "on_hold");
  await set("Late job", "scheduled", day(-2));
  await set("Already done", "complete");
  await set("Lead's own job", "scheduled", day(0));
  for (const title of ["Held in A", "Held in B"])
    await direct(
      `INSERT INTO work_order_hold (site_id, work_order_id, reason_key, reason,
         from_status, started_at, held_by_name, created_by)
       VALUES ($1, $2, 'parts', 'Waiting for parts', 'in_progress', $3, 'Sample tess', $4)`,
      [site, orders.get(title), SINCE, id("tess")],
    );
  for (const [title, who] of [
    ["Replace seal", "tess"],
    ["Already done", "omar"],
  ] as const)
    await direct(
      `INSERT INTO work_order_time (site_id, work_order_id, person_id, kind, started_at, created_by)
       VALUES ($1, $2, $3, 'start', $4, $5)`,
      [site, orders.get(title), id(who), SINCE, id(who)],
    );
});
after(() => h?.close());

it("shows a Supervisor their crew, who is working, and what needs attention across the site", async () => {
  const data = await read("sam");
  assert.deepEqual(
    data.supervised.map((crew) => crew.name),
    ["Crew A"],
  );
  const status = new Map(
    data.supervised[0]?.members.map((m) => [m.person_id, m.status]),
  );
  assert.deepEqual(status.get(id("tess")), {
    kind: "working",
    order_id: orders.get("Replace seal"),
    since: SINCE,
  });
  assert.deepEqual(status.get(id("lee")), { kind: "free" });
  assert.deepEqual(status.get(id("omar")), { kind: "unknown" });
  assert.deepEqual(titles(data, data.attention).sort(), [
    "Already done",
    "Held in A",
    "Held in B",
    "Late job",
  ]);
  assert.partialDeepStrictEqual(
    data.orders.find((o) => o.title === "Held in A"),
    {
      asset: "Filler F-1",
      location: "Line 3",
      hold: { reason: "Waiting for parts", since: SINCE },
    },
  );
  assert.equal(data.mine, null);
});

it("gives a Team lead their own next job and no crew until one is designated", async () => {
  const data = await read("lee");
  assert.deepEqual(data.mine, {
    kind: "next",
    order_id: orders.get("Lead's own job"),
  });
  assert.deepEqual([data.led, data.supervised, data.attention], [[], [], []]);
  assert.deepEqual(
    data.orders.map((o) => o.title),
    ["Lead's own job"],
  );
});

it("lists only the designated crew's blocked work, and drops it when the designation, crew, role or membership goes", async () => {
  const leeInA = [["Crew A", "Held in A"]];
  const led = async () => {
    const data = await read("lee");
    const shown = data.led.map((crew) => [
      crew.name,
      ...titles(data, crew.blocked),
    ]);
    const sent = JSON.stringify(data);
    for (const hidden of ["Crew B", "Held in B"])
      assert.ok(!sent.includes(hidden), hidden);
    if (shown.length === 0)
      for (const hidden of ["Crew A", "Held in A"])
        assert.ok(!sent.includes(hidden), hidden);
    return shown;
  };
  const designate = () => saveCrew(crewA, { lead_ids: [id("lee")] });
  await designate();
  assert.deepEqual(await led(), leeInA);

  await saveCrew(crewA, { lead_ids: [] });
  assert.deepEqual(await led(), []);
  await designate();

  await saveCrew(crewA, { archived: true });
  assert.deepEqual(await led(), []);
  await saveCrew(crewA, { archived: false });
  assert.deepEqual(await led(), leeInA);

  const member = people.get("lee")?.member ?? "";
  await change(member, { roles: ["Technician"] });
  assert.deepEqual(await led(), []);
  await change(member, { roles: ["Team lead"] });
  assert.deepEqual(await led(), leeInA);

  const without = [id("sam"), id("tess"), id("omar")];
  await saveCrew(crewA, { member_ids: without });
  assert.deepEqual(await led(), []);
  await saveCrew(crewA, { member_ids: [...without, id("lee")] });
  assert.deepEqual(await led(), [], "coming back doesn't lead it again");
  await designate();
  assert.deepEqual(await led(), leeInA);
});

it("refuses the crew read once access to the site ends, designated or not", async () => {
  await saveCrew(crewA, { lead_ids: [id("lee")] });
  const member = people.get("lee")?.member ?? "";
  await withActor(h.pool, h.admin, (tx) =>
    removeRecord(tx, "site_member", member),
  );
  const res = await h.app.request(monitorPath(site, "crew", NONE), {
    headers: h.bearer(people.get("lee")?.token ?? ""),
  });
  assert.equal(res.status, 404);
  assert.ok(!(await res.text()).includes("Crew A"));
  await withActor(h.pool, h.admin, (tx) =>
    restoreRecord(tx, "site_member", member),
  );
});

it("sends no crew facts to someone with neither duty, or once a Supervisor loses theirs", async () => {
  const nothing = {
    today: day(0),
    mine: null,
    led: [],
    supervised: [],
    attention: [],
    orders: [],
  };
  assert.deepEqual(await read("tess"), nothing);
  assert.deepEqual(await read("vic"), nothing);
  const member = people.get("sam")?.member ?? "";
  await change(member, { roles: ["Viewer"] });
  assert.deepEqual(await read("sam"), nothing);
  await change(member, { roles: ["Supervisor"] });
});
