import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import type { Role } from "@hum/session";
import {
  type CostPageAnswer,
  costCharges,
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
const WHY =
  "Not compared with 1 to 28 Nov, because only an Admin can see whether every hour has a rate.";
/** Only labour was ever charged to this one. */
const LABOUR_ONLY = "Example Night Watch";

let h: SyncHarness;
let site = "";
let worker = "";
const member = { manager: "", supervisor: "", keeper: "" };
const people = {
  admin: "",
  manager: "",
  supervisor: "",
  keeper: "",
  outsider: "",
};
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

const timed = async (
  job: string,
  from: string,
  hours: number,
  rate: string | null,
) => {
  const id = randomUUID();
  await past(async (query) => {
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
  return id;
};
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
  await plant("Example Cost Plant");
  for (const who of Object.keys(people) as Who[])
    tokens[who] = (await h.signIn(people[who])).token;
});
after(() => h?.close());

/** Makes the site the calls here use, with the same people and charges. */
async function plant(name: string) {
  const made = await h.createSite(
    name,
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
      ["keeper", "Storekeeper"],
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
}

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
    assert.equal(manager.total, "$3,542");
    assert.equal(manager.change, WHY);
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

/** Calls Hum as someone here does, at the site. */
async function call<T>(who: Who, path: string, body: object, method = "POST") {
  const res = await h.app.request(`/api/sites/${site}${path}`, {
    method,
    headers: {
      ...h.bearer(tokens[who]),
      "content-type": "application/json",
      origin: "https://hum.example.test",
    },
    body: JSON.stringify(body),
  });
  const said = await res.text();
  assert.ok(res.ok, `${path}: ${said}`);
  return (said ? JSON.parse(said) : null) as T;
}

describe("a reader who sees labour but may not know which hours have no rate", () => {
  before(() => plant("Example Steady Plant"));

  const READS = {
    compared: DATES,
    "no comparison": `${DATES}&compare=none`,
    "before the records": "from=2026-10-25&to=2026-11-15",
  };
  /** All they can be shown or save: the answer, page, charges and file. */
  const everything = async (who: Who) =>
    Object.fromEntries(
      await Promise.all(
        Object.entries(READS).map(async ([name, query]) => {
          const sent = JSON.parse(await text(who, query));
          const answer = parseCostPageAnswer(sent);
          const shown = (["spend", "change"] as const).flatMap((view) =>
            [false, true].map((earlier) => {
              const at = { ...openingCostPlace, view, earlier };
              return [
                costPage(answer, at),
                costPageFile(answer, at),
                ...[
                  { by: "all" } as const,
                  { by: "left_out" } as const,
                  { by: "unpriced" } as const,
                  { by: "work_type", key: "corrective" } as const,
                  ...costPage(answer, at).assets.flatMap(({ open }) =>
                    open ? [open] : [],
                  ),
                ].map((open) => costCharges(answer, at, open)),
              ];
            }),
          );
          return [name, { sent, shown }];
        }),
      ),
    );
  const erase = (id: string) =>
    past(async (query) => {
      await query("DELETE FROM work_order_time_cost WHERE time_id = $1", [id]);
      await query("DELETE FROM work_order_time WHERE id = $1", [id]);
    });
  const openLabour = async (labour_cost_open: boolean) => {
    const res = await h.app.request(`/api/sites/${site}/labour`, {
      headers: h.bearer(tokens.admin),
    });
    const { setting } = (await res.json()) as {
      setting: {
        version: number;
        categories: Record<"key" | "name" | "multiplier", string>[];
      };
    };
    await call(
      "admin",
      "/labour",
      {
        version: setting.version,
        labour_cost_open,
        categories: setting.categories.map(({ key, name, multiplier }) => ({
          key,
          name,
          multiplier,
          retired: false,
        })),
      },
      "PUT",
    );
  };
  const unchanged = async (who: Who, then: () => Promise<void>) => {
    const was = await everything(who);
    const now = [
      await timed(jobs.service, "2026-12-11T10:00:00Z", 8, null),
      // A job with nothing else on it, and days before the records start.
      await timed(jobs.watch, "2026-12-12T10:00:00Z", 1, null),
    ];
    assert.deepEqual(await everything(who), was, "hours in these dates");
    const before = [
      await timed(jobs.service, "2026-11-11T10:00:00Z", 5, null),
      await timed(jobs.watch, "2026-10-26T10:00:00Z", 2, null),
    ];
    assert.deepEqual(await everything(who), was, "hours in both");
    await then();
    for (const id of now) await erase(id);
    assert.deepEqual(await everything(who), was, "hours in the earlier dates");
    for (const id of before) await erase(id);
    return was;
  };
  const reason = async (who: Who, query: string) => {
    const answer = await read(who, query);
    const page = costPage(answer, openingCostPlace);
    return [answer.withheld, answer.previous, page.change, page.moves];
  };
  const never = async (who: Who) => {
    assert.deepEqual(await reason(who, READS.compared), [
      "rates",
      null,
      WHY,
      null,
    ]);
    assert.deepEqual(await reason(who, READS["before the records"]), [
      "rates",
      null,
      WHY.replace("1 to 28 Nov", "3 to 24 Oct"),
      null,
    ]);
    assert.deepEqual(await reason(who, READS["no comparison"]), [
      null,
      null,
      null,
      null,
    ]);
  };

  it("gives a Manager one answer, whatever has no rate", async () => {
    await timed(jobs.repair, "2026-12-08T10:00:00Z", 15, "50.00");
    await timed(jobs.repair, "2026-12-09T10:00:00Z", 15, "50.00");
    await timed(jobs.repair, "2026-11-09T10:00:00Z", 3, "50.00");
    const admin = { change: "$1,750 more than 1 to 28 Nov" };
    assert.equal((await seen("admin")).change, admin.change);
    await unchanged("manager", async () => {
      await never("manager");
      const { change, withheld } = await seen("admin");
      assert.deepEqual(
        [change, withheld],
        [null, "Not compared with 1 to 28 Nov while hours have no rate."],
      );
    });
    await never("manager");
    assert.equal((await seen("admin")).change, admin.change);
    assert.equal((await seen("manager")).total, "$3,400");
  });

  it("gives a reader without labour the answer they always had", async () => {
    await unchanged("supervisor", async () => {
      assert.deepEqual(await reason("supervisor", DATES), [
        "labour",
        null,
        "Excluding labour",
        null,
      ]);
    });
  });

  it("goes by what someone may see, and not by their role", async () => {
    await openLabour(true);
    await unchanged("supervisor", () => never("supervisor"));
    assert.equal(
      (await text("supervisor")).replace(/"as_of":"[^"]*"/g, ""),
      (await text("manager")).replace(/"as_of":"[^"]*"/g, ""),
    );
    await become("manager", "Admin");
    assert.equal((await read("manager")).withheld, null);
    assert.equal(await text("manager"), await text("admin"));
    await become("manager", "Manager");
    await openLabour(false);
    assert.equal((await read("supervisor")).withheld, "labour");
  });

  it("keeps that reason beside a part with no price and another currency", async () => {
    const { storeroom } = await call<{ storeroom: { id: string } }>(
      "keeper",
      "/storerooms",
      { name: "Example Stores" },
    );
    const { bin } = await call<{ bin: { id: string } }>(
      "keeper",
      `/storerooms/${storeroom.id}/bins`,
      { name: "A1" },
    );
    const { part } = await call<{ part: { id: string } }>("keeper", "/parts", {
      name: "Example Coupling",
      stock_unit: "each",
    });
    await call("keeper", `/parts/${part.id}/bins`, { bin_id: bin.id });
    const { rows } = await h.pool.query<{ id: string }>(
      "SELECT id FROM part_bin WHERE part_id = $1",
      [part.id],
    );
    // Hum says when stock moved, so it is dated here afterwards.
    const issued = async (at: string, set: string) => {
      const id = randomUUID();
      await call("keeper", "/part-issues", {
        id,
        part_bin_id: rows[0]?.id,
        quantity: 1,
        work_order_id: jobs.repair,
      });
      await past((query) =>
        query(
          `UPDATE part_movement SET made_at = $2, currency = '${set}'
           WHERE id = $1`,
          [id, at],
        ),
      );
    };
    await issued("2026-11-10T15:00:00Z", "USD");
    await unchanged("manager", () => never("manager"));
    assert.match(
      (await seen("admin")).withheld ?? "",
      /while (a part has no price|hours have no rate)/,
    );
    await issued("2026-12-10T15:00:00Z", "USD");
    await issued("2026-12-11T15:00:00Z", "EUR");
    await issued("2026-11-12T15:00:00Z", "EUR");
    await past((query) =>
      query(
        `UPDATE part_movement SET no_cost = false, amount = 40
         WHERE site_id = $1 AND currency = 'EUR'`,
        [site],
      ),
    );
    await unchanged("manager", () => never("manager"));
    assert.equal(
      (await seen("manager")).missing[0]?.text,
      "1 part charge has no price",
    );
    assert.deepEqual(
      (await seen("manager")).leftOut.map(({ text }) => text),
      ["€40 Example Coupling is not in this total."],
    );
  });
});
