import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, describe, it } from "node:test";
import { createRecord, withActor } from "@hum/db";
import {
  componentId,
  type FailedComponent,
  type PickValue,
  type Role,
} from "@hum/session";
import {
  createRepeatBreakdownsService,
  type RepeatBreakdowns,
  type RepeatBreakdownsQuery,
} from "../src/repeat-breakdowns.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

// Invented sample: Pump P-204 leaks at its seal on Friday 7 August 2026 and
// at its casing on Monday 10 August.

const SEAL: FailedComponent = { kind: "entry", key: "seal", text: "Seal" };
const LEAK: PickValue = { key: "leaking", text: "Leaking" };
const FRIDAY = "2026-08-07T09:00:00Z";
const MONDAY = "2026-08-10T09:00:00Z";
const ON_MONDAY = { from: "2026-08-10", to: "2026-08-10" };

let h: SyncHarness;
let site = "";
let elsewhere = "";
let pump = "";
let twin = "";
let casing: FailedComponent = SEAL;
const people = new Map<Role, string>();
const places = new Map<string, string>();
let codes = 0;

/** Rows a test needs in a state their own rules would take many steps to reach. */
async function direct(sql: string, values: unknown[] = []) {
  const client = await h.pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL session_replication_role = replica");
    await client.query("SELECT set_config('hum.actor', $1, true)", [h.admin]);
    await client.query(sql, values);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

interface Job {
  at?: string;
  site?: string;
  asset?: string | null;
  type?: string;
  status?: string;
  problem?: PickValue | null;
  component?: FailedComponent | null;
  cause?: PickValue | null;
}

/** A work order raised at an instant, with its close-out. */
async function job({
  at = MONDAY,
  site: where = site,
  asset = pump,
  type = "breakdown",
  status = "closed",
  problem = LEAK,
  component = null,
  cause = null,
}: Job = {}): Promise<string> {
  const id = randomUUID();
  await direct(
    `INSERT INTO work_order (id, site_id, code, asset_id, location_id, title, work_type,
       status, status_since, urgency, priority, target_from, finish_by, created_at)
     VALUES ($1, $2, $3, $4, $5, 'Pump leaking', $6, $7, $8, 'normal', 3, $8, $8, $8)`,
    [id, where, `WO-${++codes}`, asset, places.get(where), type, status, at],
  );
  await direct(
    `INSERT INTO work_order_closeout (id, site_id, problem, cause, component)
     VALUES ($1, $2, $3, $4, $5)`,
    [
      id,
      where,
      ...[problem, cause, component].map((v) => v && JSON.stringify(v)),
    ],
  );
  return id;
}

const event = (id: string, kind: string, from: string | null, to: string) =>
  direct(
    `INSERT INTO work_order_event (site_id, work_order_id, kind, from_status, to_status, actor_name, reason)
     VALUES ($1, $2, $3, $4, $5, 'Sample Technician', $6)`,
    [site, id, kind, from, to, kind === "reopened" ? "Leaking again" : null],
  );

/** Makes a job one that an import brought in, with the old system's days. */
const imported = (
  id: string,
  {
    created = null,
    closed = null,
    at = "2026-12-01T09:00:00Z",
  }: { created?: string | null; closed?: string | null; at?: string } = {},
) =>
  direct(
    `INSERT INTO work_order_import (site_id, work_order_id, batch_id, status, created_on, closed_on, created_at, origins, people, history)
     SELECT site_id, id, $2, 'closed', $3, $4, $5, '[{"source":"a","row":1}]', '[]', '[]'
     FROM work_order WHERE id = $1`,
    [id, randomUUID(), created, closed, at],
  );

const now = () => Date.parse("2026-12-01T12:00:00Z");
const ask = (
  query: RepeatBreakdownsQuery = ON_MONDAY,
  who: Role = "Technician",
  where = site,
) =>
  createRepeatBreakdownsService({ pool: h.appPool, now }).read(
    people.get(who) ?? "",
    where,
    query,
  );

async function answer(query?: RepeatBreakdownsQuery, who?: Role) {
  const found = await ask(query, who);
  assert.ok(!("error" in found), JSON.stringify(found));
  return found;
}
const brief = ({ totals, repeats }: RepeatBreakdowns) => ({
  ...totals,
  found: repeats.map((r) => [r.id, r.earlier.map((e) => e.id)]),
});

before(async () => {
  h = await startSyncHarness();
  for (const role of ["Technician", "Requester"] as const)
    people.set(role, await h.person(`Sample ${role}`));
  site = (await h.createSite("Lakeside Plant", [])).id;
  elsewhere = (await h.createSite("Hillside Plant", [])).id;
  await direct("UPDATE site SET time_zone = 'Europe/Berlin'");
  await withActor(h.pool, h.admin, async (tx) => {
    for (const [role, person_id] of people)
      await createRecord(tx, "site_member", {
        site_id: site,
        person_id,
        roles: [role],
      });
    for (const site_id of [site, elsewhere])
      places.set(
        site_id,
        (await createRecord(tx, "location", { site_id, name: "Line 3" })).id,
      );
    const asset = async (name: string, parent_id: string | null = null) =>
      (
        await createRecord(tx, "asset", {
          site_id: site,
          name,
          location_id: places.get(site),
          parent_id,
        })
      ).id;
    pump = await asset("Pump P-204");
    twin = await asset("Pump P-205");
    casing = {
      kind: "asset",
      asset_id: await asset("Pump casing", pump),
      text: "Pump casing",
    };
  });
});
after(() => h.close());
beforeEach(async () => {
  for (const table of [
    "work_order_import",
    "work_order_event",
    "work_order_closeout",
    "work_order",
  ])
    await direct(`DELETE FROM ${table}`);
  await direct("UPDATE site_member SET deleted_at = NULL");
});

describe("repeat breakdowns (#1699)", () => {
  it("warns about Monday alone after Friday, with both components", async () => {
    const unknown = { key: "unknown", text: "Cause unknown" };
    const friday = await job({ at: FRIDAY, component: SEAL, cause: unknown });
    const monday = await job({ component: casing });
    const found = await answer();
    assert.deepEqual(found.totals, { breakdowns: 1, repeats: 1 });
    const [repeat, ...more] = found.repeats;
    assert.equal(more.length, 0);
    const code = repeat?.asset?.code;
    assert.ok(code);
    const shared = {
      asset: { id: pump, code, name: "Pump P-204" },
      problem: LEAK,
    };
    assert.deepEqual(repeat, {
      ...shared,
      id: monday,
      code: `WO-${codes}`,
      day: "2026-08-10",
      component: casing,
      cause: null,
      earlier: [
        {
          ...shared,
          id: friday,
          code: `WO-${codes - 1}`,
          day: "2026-08-07",
          component: SEAL,
          cause: unknown,
          outside_period: true,
          outside_component: false,
        },
      ],
    });
  });

  it("keeps a match the component filter leaves out, labelled and out of the totals", async () => {
    const friday = await job({ at: FRIDAY, component: SEAL });
    const monday = await job({ component: casing });
    const component = componentId(casing);
    for (const [from, outside_period] of [
      ["2026-08-10", true],
      ["2026-08-01", false],
    ] as const) {
      const found = await answer({ from, to: "2026-08-10", component });
      assert.deepEqual(brief(found), {
        breakdowns: 1,
        repeats: 1,
        found: [[monday, [friday]]],
      });
      const [match] = found.repeats[0]?.earlier ?? [];
      assert.deepEqual(
        [match?.outside_period, match?.outside_component],
        [outside_period, true],
      );
    }
    assert.deepEqual(
      brief(
        await answer({
          from: "2026-08-01",
          to: "2026-08-10",
          component: "entry:seal",
        }),
      ),
      { breakdowns: 1, repeats: 0, found: [] },
    );
  });

  // Berlin put its clocks forward on 29 March 2026 and back on 25 October.
  for (const [what, earlier, later, repeats] of [
    ["29 days", "2026-07-12T09:00:00Z", MONDAY, 1],
    ["30 days", "2026-07-11T09:00:00Z", MONDAY, 1],
    ["31 days", "2026-07-10T09:00:00Z", MONDAY, 0],
    // 00:10 to 23:50, 30 site days on: almost 31 days by the clock.
    ["30 days, long", "2026-07-10T22:10:00Z", "2026-08-10T21:50:00Z", 1],
    // 23:50 to 00:10, 31 site days on: 20 minutes over 30 days by the clock.
    ["31 days, short", "2026-07-10T21:50:00Z", "2026-08-09T22:10:00Z", 0],
    // The same in spring is 29 days 23 hours 20 minutes by the clock.
    ["31 days, spring", "2026-03-15T22:50:00Z", "2026-04-14T22:10:00Z", 0],
    ["30 days, spring", "2026-03-15T23:10:00Z", "2026-04-15T21:50:00Z", 1],
    ["31 days, autumn", "2026-10-10T21:50:00Z", "2026-11-09T23:10:00Z", 0],
    ["30 days, autumn", "2026-10-10T22:10:00Z", "2026-11-10T22:50:00Z", 1],
  ] as const)
    it(`counts the lookback in site days: ${what} apart`, async () => {
      await job({ at: earlier });
      await job({ at: later });
      const { rows } = await h.pool.query<{ day: string }>(
        "SELECT ($1::timestamptz AT TIME ZONE 'Europe/Berlin')::date::text AS day",
        [later],
      );
      const day = rows[0]?.day;
      const { totals } = await answer({ from: day, to: day });
      assert.deepEqual(totals, { breakdowns: 1, repeats });
    });

  it("keeps a reopened job as one job", async () => {
    const id = await job({ at: FRIDAY });
    await event(id, "created", null, "approved");
    await event(id, "moved", "in_progress", "complete");
    await event(id, "reopened", "complete", "in_progress");
    await event(id, "moved", "in_progress", "complete");
    assert.deepEqual(
      brief(await answer({ from: "2026-08-01", to: "2026-08-31" })),
      { breakdowns: 1, repeats: 0, found: [] },
    );
  });

  it("matches neither Other, a missing problem, another problem nor another machine", async () => {
    const other = { key: "other", text: "Seal leak" };
    for (const [was, is] of [
      [{ problem: other }, { problem: other }],
      [{ problem: null }, { problem: null }],
      [{ problem: { key: "noise", text: "Leaking" } }, {}],
      [{ asset: twin }, {}],
      [{ asset: null }, { asset: null }],
    ] satisfies [Job, Job][]) {
      await direct("DELETE FROM work_order_closeout");
      await direct("DELETE FROM work_order");
      await job({ at: FRIDAY, ...was });
      await job(is);
      assert.deepEqual(
        brief(await answer()),
        { breakdowns: 1, repeats: 0, found: [] },
        JSON.stringify(was),
      );
    }
    // A job with no close-out at all still counts as a breakdown.
    await direct("DELETE FROM work_order_closeout");
    assert.deepEqual((await answer()).totals, { breakdowns: 1, repeats: 0 });
  });

  it("leaves no trace of an earlier job the reader can't open", async () => {
    await job();
    const without = await answer();
    assert.deepEqual(without.totals, { breakdowns: 1, repeats: 0 });
    // One whose import was undone, a removed one and another site's.
    for (const column of ["undone_at", "deleted_at"]) {
      const hidden = await job({ at: FRIDAY });
      assert.equal((await answer()).totals.repeats, 1);
      await direct(`UPDATE work_order SET ${column} = now() WHERE id = $1`, [
        hidden,
      ]);
      assert.deepEqual(await answer(), without, column);
    }
    await job({ at: FRIDAY, site: elsewhere });
    assert.deepEqual(await answer(), without, "another site");
  });

  it("asks for access again on every read", async () => {
    await job({ at: FRIDAY });
    await job();
    assert.equal((await answer()).totals.repeats, 1);
    await direct(
      "UPDATE site_member SET deleted_at = now() WHERE person_id = $1",
      [people.get("Technician")],
    );
    const refused = { error: "not_found" };
    assert.deepEqual(await ask(), refused);
    // As for a site that isn't there, or a role that reads no site records.
    assert.deepEqual(await ask(ON_MONDAY, "Technician", randomUUID()), refused);
    assert.deepEqual(await ask(ON_MONDAY, "Technician", elsewhere), refused);
    assert.deepEqual(await ask(ON_MONDAY, "Requester"), refused);
  });

  it("answers nothing when access ends while it reads", async () => {
    await job();
    let ended = false;
    // The last access check is the pool's own query, outside the snapshot.
    const pool = new Proxy(h.appPool, {
      get(target, key) {
        if (key !== "query") {
          const value = Reflect.get(target, key, target);
          return typeof value === "function" ? value.bind(target) : value;
        }
        return async (sql: string, values: unknown[]) => {
          if (!ended) {
            ended = true;
            await direct(
              "UPDATE site_member SET deleted_at = now() WHERE person_id = $1",
              [people.get("Technician")],
            );
          }
          return target.query(sql, values);
        };
      },
    });
    assert.deepEqual(
      await createRepeatBreakdownsService({ pool, now }).read(
        people.get("Technician") ?? "",
        site,
        ON_MONDAY,
      ),
      { error: "not_found" },
    );
    assert.ok(ended);
  });

  it("looks back from each of three in a row", async () => {
    const first = await job({ at: "2026-07-20T09:00:00Z" });
    const second = await job({ at: FRIDAY });
    const third = await job();
    assert.deepEqual(
      brief(await answer({ from: "2026-08-01", to: "2026-08-31" })),
      {
        breakdowns: 2,
        repeats: 2,
        found: [
          [third, [second, first]],
          [second, [first]],
        ],
      },
    );
  });

  it("orders two on one day by when they were raised", async () => {
    const late = await job({ at: "2026-08-10T15:00:00Z" });
    const early = await job({ at: "2026-08-10T06:00:00Z" });
    assert.deepEqual(brief(await answer()), {
      breakdowns: 2,
      repeats: 1,
      found: [[late, [early]]],
    });
  });

  it("counts breakdowns only, less cancelled ones", async () => {
    for (const given of [
      { type: "corrective" },
      { type: "safety" },
      { status: "cancelled" },
    ]) {
      await job({ at: FRIDAY, ...given });
      await job(given);
    }
    assert.deepEqual((await answer()).totals, { breakdowns: 0, repeats: 0 });
    await job({ status: "in_progress" });
    assert.deepEqual((await answer()).totals, { breakdowns: 1, repeats: 0 });
  });

  it("dates work by the phone that raised it, and imports by the old system's day", async () => {
    // Raised offline on Friday, synced on Tuesday.
    const synced = await job({ at: "2026-08-11T09:00:00Z" });
    await event(synced, "created", null, "approved");
    await direct("UPDATE work_order_event SET made_at = $1", [FRIDAY]);
    const monday = await job();
    const found = await answer();
    assert.deepEqual(brief(found).found, [[monday, [synced]]]);
    assert.equal(found.repeats[0]?.earlier[0]?.day, "2026-08-07");

    const old = await job({ at: "2026-11-01T09:00:00Z" });
    const undated = await job();
    await imported(old, { created: "2026-08-05" });
    await imported(undated);
    assert.deepEqual(brief(await answer()), {
      breakdowns: 1,
      repeats: 1,
      found: [[monday, [synced, old]]],
    });
  });

  it("says how far back the history it can show goes", async () => {
    const found = await answer();
    assert.equal(found.time_zone, "Europe/Berlin");
    assert.deepEqual(found.period, ON_MONDAY);
    assert.equal(found.history.basis, "readable_records");
    assert.equal(found.history.from, "2026-07-11");
    assert.ok(found.history.recorded_from);
    // The sample site's own records start today, after this period.
    assert.equal(found.history.complete, false);
  });

  // Havana puts its clocks back from 01:00, so its day starts twice: 00:30 is
  // 04:30 UTC and again 05:30. Some time zone data has no such change in 2026.
  for (const year of [2025, 2026]) {
    const change = year === 2025 ? "2025-11-02" : "2026-11-01";
    const thirtyOn = year === 2025 ? "2025-12-02" : "2026-12-01";
    const before = year === 2025 ? "2025-11-01" : "2026-10-31";
    it(`starts and ends a day at its first midnight, in ${year}`, async () => {
      await direct("UPDATE site SET time_zone = 'America/Havana'");
      try {
        const early = await job({ at: `${change}T04:30:00Z` });
        const late = await job({ at: `${thirtyOn}T15:00:00Z` });
        assert.deepEqual(
          brief(await answer({ from: thirtyOn, to: thirtyOn })),
          { breakdowns: 1, repeats: 1, found: [[late, [early]]] },
        );
        assert.equal(
          (await answer({ from: before, to: before })).totals.breakdowns,
          0,
        );
        const first = await answer({ from: change, to: change });
        assert.equal(first.totals.breakdowns, 1);
      } finally {
        await direct("UPDATE site SET time_zone = 'Europe/Berlin'");
      }
    });
  }

  it("counts imported work on its old day where a day starts late or twice", async () => {
    // Havana has no midnight on 9 March 2025: that day starts at 01:00.
    await direct("UPDATE site SET time_zone = 'America/Havana'");
    try {
      for (const day of ["2025-03-09", "2025-11-02"]) {
        await imported(await job(), { created: day });
        const { totals } = await answer({ from: day, to: day });
        assert.equal(totals.breakdowns, 1, day);
      }
    } finally {
      await direct("UPDATE site SET time_zone = 'Europe/Berlin'");
    }
  });

  describe("imported work with no day of its own", () => {
    /** The sample site's own records start long before the days looked at. */
    const long = <T>(run: () => Promise<T>) =>
      (async () => {
        const { rows } = await h.pool.query<{ id: string; created_at: Date }>(
          "SELECT id, created_at FROM audit_entry WHERE site_id = $1 ORDER BY id LIMIT 1",
          [site],
        );
        const [first] = rows;
        const set = (at: unknown) =>
          direct("UPDATE audit_entry SET created_at = $2 WHERE id = $1", [
            first?.id,
            at,
          ]);
        await set("2020-01-01T00:00:00Z");
        try {
          return await run();
        } finally {
          await set(first?.created_at);
        }
      })();

    it("makes the history incomplete and says how many there are", () =>
      long(async () => {
        await job();
        const without = await answer();
        assert.equal(without.history.complete, true);
        assert.equal(without.history.undated, 0);
        // It counts with no problem too: it can be missing from the totals.
        await imported(await job());
        await imported(await job({ problem: null, asset: null }));
        assert.deepEqual(await answer(), {
          ...without,
          history: { ...without.history, complete: false, undated: 2 },
        });
      }));

    it("takes no notice of work that can't be missing or can't be opened", () =>
      long(async () => {
        await job();
        const without = await answer();
        const undated = async (given: Job = {}, days = {}) => {
          const id = await job(given);
          await imported(id, days);
          return id;
        };
        await undated({ site: elsewhere });
        await undated({ type: "corrective" });
        await undated({ status: "cancelled" });
        for (const column of ["undone_at", "deleted_at"]) {
          const id = await undated();
          assert.equal((await answer()).history.complete, false);
          await direct(
            `UPDATE work_order SET ${column} = now() WHERE id = $1`,
            [id],
          );
        }
        // Dated, and outside the days looked at.
        await undated({}, { created: "2026-01-05" });
        // Over, or already in Hum, before the first of those days.
        await undated({}, { closed: "2026-07-10" });
        await undated({}, { at: "2026-07-10T09:00:00Z" });
        assert.deepEqual(await answer(), without);
        await undated({ component: casing }, { closed: "2026-07-11" });
        assert.equal((await answer()).history.undated, 1);
        // Asked for the seal, a casing job counts only where it could match.
        const seal = { ...ON_MONDAY, component: "entry:seal" };
        assert.equal((await answer(seal)).history.undated, 1);
        await direct("UPDATE work_order_closeout SET problem = NULL");
        assert.equal((await answer(seal)).history.undated, 0);
      }));
  });

  it("says neither came first on one day when one has no time", async () => {
    const day = "2026-08-10";
    await imported(await job(), { created: day });
    await imported(await job(), { created: day });
    assert.deepEqual((await answer()).totals, { breakdowns: 2, repeats: 0 });
    const timed = await job({ at: "2026-08-10T15:00:00Z" });
    assert.deepEqual((await answer()).totals, { breakdowns: 3, repeats: 0 });
    // Two with a time still have an order, and so do two days.
    const later = await job({ at: "2026-08-10T16:00:00Z" });
    const before = await job();
    await imported(before, { created: "2026-08-09" });
    const { totals, repeats } = await answer();
    assert.deepEqual(totals, { breakdowns: 4, repeats: 4 });
    assert.deepEqual(
      repeats.find(({ id }) => id === later)?.earlier.map(({ id }) => id),
      [timed, before],
    );
  });

  it("refuses dates and components it can't use", async () => {
    const bad = (field: string, problem: string) => ({
      error: "bad_request",
      field,
      problem,
    });
    assert.deepEqual(
      await ask({ from: "2026-08-10", to: "2026-08-09" }),
      bad("from", "after_to"),
    );
    for (const component of ["", "seal", "asset:seal", "entry:"])
      assert.deepEqual(
        await ask({ ...ON_MONDAY, component }),
        bad("component", "not_a_component"),
      );
  });
});
