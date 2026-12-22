import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, it } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import {
  type CrewHomeData,
  type CrewLeads,
  monitorPath,
  openingBacklogView,
  parseMonitorAnswer,
  pmDay,
  pmIsoDay,
  type Role,
  siteToday,
} from "@hum/session";
import { createMonitorService } from "../src/monitor.ts";
import {
  noonZone,
  type SyncHarness,
  services,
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

/** The same read once crews have designated leads. */
async function readLed(who: Who, leads: CrewLeads[]): Promise<CrewHomeData> {
  const { backlog, homePins, pmCompliance, reportRuns } = services(h.appPool);
  const monitor = createMonitorService({
    pool: h.appPool,
    backlog,
    homePins,
    pmCompliance,
    reportRuns,
    crewLeads: async () => leads,
  });
  const answer = await monitor.read("crew", id(who), site, NONE);
  assert.ok(!("error" in answer));
  const body: unknown = JSON.parse(JSON.stringify(answer));
  return parseMonitorAnswer("crew", body, { site, filters: NONE }).data;
}

const titles = (data: CrewHomeData, ids: readonly string[]) =>
  ids.map((each) => data.orders.find((o) => o.id === each)?.title);

const change = (
  table: "site_crew" | "site_member",
  record: string,
  fields: Record<string, unknown>,
) =>
  withActor(h.pool, h.admin, (tx) => updateRecord(tx, table, record, fields));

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

it("lists only the led crew's blocked work, and drops it when the crew or role goes", async () => {
  const leads = [{ crew_id: crewA, person_ids: [id("lee")] }];
  const led = async () => {
    const data = await readLed("lee", leads);
    return data.led.map((crew) => [crew.name, ...titles(data, crew.blocked)]);
  };
  assert.deepEqual(await led(), [["Crew A", "Held in A"]]);
  assert.ok(!JSON.stringify(await readLed("lee", leads)).includes("Held in B"));

  await change("site_crew", crewA, { archived_at: new Date() });
  assert.deepEqual(await led(), []);
  await change("site_crew", crewA, { archived_at: null });

  const member = people.get("lee")?.member ?? "";
  await change("site_member", member, { roles: ["Technician"] });
  assert.deepEqual(await led(), []);
  await change("site_member", member, { roles: ["Team lead"] });

  const without = [id("sam"), id("tess"), id("omar")];
  await change("site_crew", crewA, { member_ids: JSON.stringify(without) });
  assert.deepEqual(await led(), []);
  await change("site_crew", crewA, {
    member_ids: JSON.stringify([...without, id("lee")]),
  });
  assert.equal((await led()).length, 1);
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
  await change("site_member", member, { roles: ["Viewer"] });
  assert.deepEqual(await read("sam"), nothing);
  await change("site_member", member, { roles: ["Supervisor"] });
});
