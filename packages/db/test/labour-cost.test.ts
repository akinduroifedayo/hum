import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type pg from "pg";
import {
  type ActorTx,
  createRecord,
  type Organisation,
  type Site,
  setAuditContext,
  withActor,
} from "../src/records.ts";
import { freshDatabase } from "../src/testing.ts";

// Labour cost in the database (#416; Labour and other cost rules 1, 2 and 8).

const SETUP = "system:test-setup";
const ANA = "00000000-0000-4000-8000-0000000000b1";
const DANA = "00000000-0000-4000-8000-0000000000b2";
const AHMED = "00000000-0000-4000-8000-0000000000b3";

describe("labour cost in the database (#416)", () => {
  let pool: pg.Pool;
  let close = async () => {};
  let siteId = "";

  before(async () => {
    ({ pool, close } = await freshDatabase());
    await withActor(pool, SETUP, async (tx) => {
      const org = await createRecord<Organisation>(tx, "organisation", {
        name: "Rate Works",
      });
      for (const [id, name] of [
        [ANA, "Ana Admin"],
        [DANA, "Dana Reyes"],
        [AHMED, "Ahmed Siddiqui"],
      ])
        await createRecord(tx, "person", { id, organisation_id: org.id, name });
      const site = await createRecord<Site>(tx, "site", {
        organisation_id: org.id,
        name: "Lakeside Plant",
        code: "LAK",
        time_zone: "UTC",
        currency: "USD",
      });
      siteId = site.id;
      for (const [person, role] of [
        [ANA, "Admin"],
        [DANA, "Technician"],
      ])
        await createRecord(tx, "site_member", {
          site_id: site.id,
          person_id: person,
          roles: [role],
        });
    });
  });
  after(() => close());

  const as = <T>(
    actor: string,
    role: string | null,
    fn: (tx: ActorTx) => Promise<T>,
  ) =>
    withActor(pool, actor, async (tx) => {
      if (role) await setAuditContext(tx, { role: { role, company: false } });
      return fn(tx);
    });

  const day = (offset: number) =>
    new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

  const setRate = (
    tx: ActorTx,
    kind: string,
    person: string | null,
    rate: string | null,
    from: string,
  ) =>
    tx.client.query(
      `INSERT INTO labour_rate (site_id, kind, person_id, rate, effective_from)
       VALUES ($1, $2, $3, $4, $5)`,
      [siteId, kind, person, rate, from],
    );

  const rateAt = async (person: string, at: string) =>
    (
      await pool.query(
        "SELECT rate::text AS rate, source FROM hum_labour_rate_at($1, $2, $3)",
        [siteId, person, at],
      )
    ).rows[0];

  it("costs zero, flagged none, before any rate", async () => {
    assert.deepEqual(await rateAt(DANA, new Date().toISOString()), {
      rate: "0",
      source: "none",
    });
  });

  it("takes rates only from an Admin, from today, for people at the site (rules 1 and 4)", async () => {
    for (const role of [null, "Manager", "Supervisor"])
      await assert.rejects(
        as(ANA, role, (tx) => setRate(tx, "site_default", null, "40", day(0))),
        /labour_rate_role_refused/,
        String(role),
      );
    await assert.rejects(
      as(ANA, "Admin", (tx) =>
        setRate(tx, "site_default", null, "40", day(-1)),
      ),
      /labour_rate_backdated/,
    );
    await assert.rejects(
      as(ANA, "Admin", (tx) => setRate(tx, "person", AHMED, "50", day(0))),
      /labour_rate_person_invalid/,
    );
    await as(ANA, "Admin", async (tx) => {
      await setRate(tx, "site_default", null, "40", day(0));
      await setRate(tx, "person", DANA, "60", day(2));
    });
    const row = await pool.query(
      "SELECT set_by_name, created_by FROM labour_rate WHERE person_id = $1",
      [DANA],
    );
    assert.deepEqual(row.rows[0], {
      set_by_name: "Ana Admin",
      created_by: ANA,
    });
    await assert.rejects(
      pool.query("UPDATE labour_rate SET rate = 1"),
      /add-only|refused|not allowed/i,
    );
  });

  it("prices time with the person's rate in force that day, else the site default", async () => {
    assert.deepEqual(await rateAt(DANA, `${day(0)}T12:00:00Z`), {
      rate: "40.00",
      source: "site_default",
    });
    // Dana's own rate starts in two days; time worked then uses it.
    assert.deepEqual(await rateAt(DANA, `${day(2)}T12:00:00Z`), {
      rate: "60.00",
      source: "person",
    });
  });

  it("keeps Normal live, never drops a category and keeps each multiplier's history (rule 2)", async () => {
    const save = (categories: unknown[]) =>
      as(ANA, "Admin", (tx) =>
        createRecord(tx, "site_labour_setting", {
          site_id: siteId,
          labour_cost_open: false,
          categories: JSON.stringify(categories),
        }),
      );
    const cat = (
      key: string,
      name: string,
      multiplier: string,
      retired = false,
    ) => ({
      key,
      name,
      multiplier,
      retired_at: retired ? new Date().toISOString() : null,
      retired_by: retired ? ANA : null,
    });
    const travel = cat("travel", "Travel", "1", true);
    await assert.rejects(
      save([
        cat("normal", "Normal", "1", true),
        cat("overtime", "Overtime", "1.5"),
        travel,
      ]),
      /site_labour_setting_categories_check|check constraint/,
    );
    await assert.rejects(
      save([cat("normal", "Normal", "1"), cat("overtime", "Overtime", "1.5")]),
      /time_category_kept/,
    );
    await save([
      cat("normal", "Normal", "1"),
      cat("overtime", "Overtime", "2"),
      travel,
    ]);
    const live = await pool.query(
      "SELECT hum_time_category_live($1, 'overtime') AS overtime, hum_time_category_live($1, 'travel') AS travel",
      [siteId],
    );
    assert.deepEqual(live.rows[0], { overtime: true, travel: false });
    const multiplier = await pool.query(
      "SELECT hum_time_multiplier_at($1, 'overtime', clock_timestamp())::text AS m",
      [siteId],
    );
    assert.equal(multiplier.rows[0].m, "2.00");
  });
});
