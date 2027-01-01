import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import type { Role } from "@hum/session";
import {
  type CostPageAnswer,
  costPage,
  costPageFile,
  openingCostPlace,
  parseCostPageAnswer,
} from "@hum/session/cost-page";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

/** 09:00 on 29 December at the site. */
const NOW = Date.parse("2026-12-29T15:00:00.000Z");
const DATES = "from=2026-12-01&to=2026-12-28";
const WORKER = "Example Cost Fitter";
/** Only labour was ever charged to this one. */
const LABOUR_ONLY = "Example Night Watch";

let h: SyncHarness;
let site = "";
let worker = "";
const member = { manager: "", supervisor: "" };
const people = { admin: "", manager: "", supervisor: "", outsider: "" };
type Who = keyof typeof people;
const tokens = {} as Record<Who, string>;
const jobs = { repair: "", service: "", watch: "" };

/** Writes what Hum won't let anyone date in the past. */
async function past(
  run: (query: (sql: string, values: unknown[]) => Promise<unknown>) => unknown,
) {
  const client = await h.pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL session_replication_role = replica");
    await run((sql, values) => client.query(sql, values));
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

const timed = (job: string, from: string, hours: number, rate: string | null) =>
  past(async (query) => {
    const id = randomUUID();
    const to = new Date(Date.parse(from) + hours * 3_600_000).toISOString();
    await query(
      `INSERT INTO work_order_time (id, site_id, work_order_id, person_id,
         kind, started_at, ended_at, created_by)
       VALUES ($1, $2, $3, $4, 'manual', $5, $6, $4::uuid::text)`,
      [id, site, job, worker, from, to],
    );
    // Hum stores work with no rate as a rate of nothing, from no source.
    await query(
      `INSERT INTO work_order_time_cost (site_id, work_order_id, time_id,
           person_id, kind, worked_at, rate, rate_source, category_key,
           multiplier, created_by)
         VALUES ($1, $2, $3, $4, 'recorded', $5, $6, $7,
           'normal', 1, $4::uuid::text)`,
      [
        site,
        job,
        id,
        worker,
        from,
        rate ?? "0",
        rate ? "site_default" : "none",
      ],
    );
  });
const spent = (job: string, at: string, amount: string, description: string) =>
  past((query) =>
    query(
      `INSERT INTO work_order_other_cost (id, site_id, work_order_id, kind,
         description, amount, category_key, recorded_at, created_by)
       VALUES ($1, $2, $3, 'added', $4, $5, 'other', $6, $7::uuid::text)`,
      [randomUUID(), site, job, description, amount, at, worker],
    ),
  );

before(async () => {
  h = await startSyncHarness({ now: () => NOW });
  for (const who of Object.keys(people) as Who[])
    people[who] = await h.person(`Example Cost ${who}`);
  worker = await h.person(WORKER);
  const made = await h.createSite(
    "Example Cost Plant",
    [people.admin],
    ["Admin"],
    "America/Chicago",
    "USD",
  );
  site = made.id;
  await withActor(h.pool, h.admin, async (tx) => {
    for (const [who, role] of [
      ["manager", "Manager"],
      ["supervisor", "Supervisor"],
    ] as const)
      member[who] = (
        await createRecord(tx, "site_member", {
          site_id: site,
          person_id: people[who],
          roles: [role],
        })
      ).id;
    const hall = await createRecord(tx, "location", {
      site_id: site,
      name: "Example Hall",
    });
    const pump = await createRecord(tx, "asset", {
      site_id: site,
      location_id: hall.id,
      name: "Example Glycol Pump",
    });
    for (const [key, title, work_type] of [
      ["repair", "Example seal change", "corrective"],
      ["service", "Example pump service", "preventive"],
      ["watch", LABOUR_ONLY, "safety"],
    ] as const)
      jobs[key] = (
        await createRecord(tx, "work_order", {
          site_id: site,
          asset_id: pump.id,
          title,
          work_type,
          urgency: "normal",
          priority: 3,
          target_from: "2026-11-01T00:00:00Z",
          finish_by: "2026-12-31T00:00:00Z",
        })
      ).id;
  });
  await past((query) =>
    query(
      "UPDATE audit_entry SET created_at = '2026-10-20T15:00:00Z' WHERE site_id = $1",
      [site],
    ),
  );
  await spent(jobs.repair, "2026-12-08T15:00:00Z", "900.00", "Seal kit");
  await spent(jobs.service, "2026-12-04T15:00:00Z", "1000.00", "Service");
  await spent(jobs.repair, "2026-11-08T15:00:00Z", "1500.00", "Crane hire");
  // The days just outside both periods, at the site.
  await spent(jobs.repair, "2026-12-01T05:59:00Z", "7.00", "Too early");
  await spent(jobs.repair, "2026-12-29T06:00:00Z", "7.00", "Too late");
  for (const who of Object.keys(people) as Who[])
    tokens[who] = (await h.signIn(people[who])).token;
});
after(() => h?.close());

const send = (who: Who, query = DATES) =>
  h.app.request(`/api/sites/${site}/cost-report?${query}`, {
    headers: h.bearer(tokens[who]),
  });
async function text(who: Who, query = DATES) {
  const res = await send(who, query);
  assert.equal(res.status, 200, await res.clone().text());
  assert.equal(res.headers.get("cache-control"), "no-store");
  return res.text();
}
const read = async (who: Who, query = DATES): Promise<CostPageAnswer> =>
  parseCostPageAnswer(JSON.parse(await text(who, query)));
const seen = async (who: Who, query = DATES) =>
  costPage(await read(who, query), openingCostPlace);
const become = (who: keyof typeof member, role: Role) =>
  withActor(h.pool, h.admin, (tx) =>
    updateRecord(tx, "site_member", member[who], { roles: [role] }),
  );

describe("the Cost page's answer", () => {
  it("is the same for a reader without labour, whether or not there is any", async () => {
    const without = await text("supervisor");
    await timed(jobs.repair, "2026-12-08T10:00:00Z", 15, "50.00");
    await timed(jobs.repair, "2026-12-09T10:00:00Z", 15, "50.00");
    await timed(jobs.watch, "2026-12-10T10:00:00Z", 2, "71.00");
    await timed(jobs.watch, "2026-11-10T10:00:00Z", 2, "71.00");
    await timed(jobs.repair, "2026-11-09T10:00:00Z", 3, "50.00");
    const rated = await text("supervisor");
    assert.equal(rated, without);
    assert.equal(
      (await read("admin")).current.postings.filter(
        ({ kind }) => kind === "labour",
      ).length,
      3,
    );
    const { total, change } = await seen("supervisor");
    assert.deepEqual([total, change], ["$1,900", "Excluding labour"]);
  });

  it("gives both periods, each to its own site days", async () => {
    const admin = await seen("admin");
    assert.equal(admin.total, "$3,542");
    assert.equal(admin.change, "$1,750 more than 1 to 28 Nov");
    assert.equal(admin.all.earlier, "$1,792");
    assert.match(admin.foot, /All 32 h have a labour rate\.$/);
    const none = await read("admin", `${DATES}&compare=none`);
    assert.deepEqual([none.previous, none.dates.previous], [null, null]);
  });

  it("names the work types' jobs in the words their reader gets", async () => {
    const { jobs: named } = await read("admin");
    assert.deepEqual(
      named.map(({ title }) => title).sort(),
      [LABOUR_ONLY, "Example pump service", "Example seal change"].sort(),
    );
    assert.deepEqual(
      (await read("supervisor")).jobs.map(({ title }) => title).sort(),
      ["Example pump service", "Example seal change"],
    );
  });

  it("gives the hours with no rate only to someone who may know them", async () => {
    const before = {
      manager: await text("manager"),
      supervisor: await text("supervisor"),
    };
    assert.doesNotMatch(before.manager, /worked_ms|states_missing_rates/);
    await timed(jobs.service, "2026-12-11T10:00:00Z", 8, null);
    assert.deepEqual(
      { manager: await text("manager"), supervisor: await text("supervisor") },
      before,
    );
    const admin = await seen("admin");
    assert.equal(admin.title, "What maintenance cost, known so far");
    assert.equal(admin.missing[0]?.text, "8 h have no rate");
    assert.equal(admin.all.gap, "8 of 40 h");
    assert.deepEqual([admin.change, admin.moves], [null, null]);
    const manager = await seen("manager");
    assert.equal(manager.change, "$1,750 more than 1 to 28 Nov");
    assert.equal(manager.foot, "Both lists add up to $3,542.");
  });

  it("says the same in the file as on the page, for each reader", async () => {
    for (const who of ["admin", "manager", "supervisor"] as const) {
      const answer = await read(who);
      const page = costPage(answer, openingCostPlace);
      const file = JSON.stringify(costPageFile(answer, openingCostPlace).rows);
      for (const said of [page.total, page.change, page.foot, page.withheld])
        if (said) assert.ok(file.includes(said), `${who}: ${said}`);
      if (who === "supervisor")
        assert.doesNotMatch(file, /Fitter|Night Watch|\bh\b|\brate\b/);
    }
  });

  it("drops labour with the role, and everything with the access", async () => {
    await become("manager", "Supervisor");
    const lowered = await text("manager");
    assert.equal(lowered, await text("supervisor"));
    await withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "site_member", member.manager, { roles: [] }),
    );
    const ended = await send("manager");
    const never = await send("outsider");
    assert.deepEqual([ended.status, never.status], [404, 404]);
    assert.equal(await ended.text(), await never.text());
  });

  it("doesn't compare with days before the site's records, and says why", async () => {
    const early = await seen("admin", "from=2026-10-25&to=2026-11-15");
    assert.equal(early.change, null);
    assert.match(early.withheld ?? "", /records here start later/);
  });

  it("refuses dates it can't read and days that haven't come", async () => {
    for (const query of [
      "days=0",
      "days=5&unit=week",
      "from=2026-12-01",
      `${DATES}&compare=custom`,
      "from=2027-01-01&to=2027-01-02",
    ])
      assert.equal((await send("admin", query)).status, 400, query);
    assert.equal((await send("admin", "")).status, 200);
  });
});
