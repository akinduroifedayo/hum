import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type pg from "pg";
import {
  createRecord,
  type Organisation,
  readAuditTrail,
  removeRecord,
  restoreRecord,
  type Site,
  updateRecord,
  withActor,
} from "../src/records.ts";
import { freshDatabase } from "../src/testing.ts";

// Invented sample data only.
const ADMIN = "person:ada-admin";
const PLANNER = "person:pat-planner";

describe("records: one write path with an audit entry", () => {
  let pool: pg.Pool;
  let appPool: pg.Pool;
  let close = async () => {};
  let org: Organisation;

  before(async () => {
    ({ pool, appPool, close } = await freshDatabase());
    org = await withActor(pool, ADMIN, (tx) =>
      createRecord<Organisation>(tx, "organisation", {
        name: "Example Foods Ltd",
      }),
    );
  });
  after(() => close());

  it("an organisation carries itself in place of a site", () => {
    assert.equal(org.organisation_id, org.id);
    assert.equal(org.version, 1);
    assert.equal(org.created_by, ADMIN);
    assert.equal(org.updated_by, ADMIN);
    assert.equal(org.deleted_at, null);
  });

  it("a site has its own time zone and currency", async () => {
    const site = await withActor(pool, ADMIN, (tx) =>
      createRecord<Site>(tx, "site", {
        organisation_id: org.id,
        name: "North Plant",
        code: "NP",
        time_zone: "Europe/Berlin",
        currency: "EUR",
      }),
    );
    assert.equal(site.time_zone, "Europe/Berlin");
    assert.equal(site.currency, "EUR");
    assert.equal(site.organisation_id, org.id);
  });

  it("refuses an unknown time zone or a malformed currency", async () => {
    await assert.rejects(
      withActor(pool, ADMIN, (tx) =>
        createRecord(tx, "site", {
          organisation_id: org.id,
          name: "Nowhere",
          code: "NW1",
          time_zone: "Mars/Olympus",
          currency: "EUR",
        }),
      ),
      /not a known time zone/,
    );
    await assert.rejects(
      withActor(pool, ADMIN, (tx) =>
        createRecord(tx, "site", {
          organisation_id: org.id,
          name: "Nowhere",
          code: "NW2",
          time_zone: "UTC",
          currency: "eu",
        }),
      ),
      /site_currency_check/,
    );
  });

  it("changing a record writes who, when, and the value before and after", async () => {
    const site = await withActor(pool, ADMIN, (tx) =>
      createRecord<Site>(tx, "site", {
        organisation_id: org.id,
        name: "South Plant",
        code: "SP",
        time_zone: "America/Chicago",
        currency: "USD",
      }),
    );
    const changed = await withActor(pool, PLANNER, (tx) =>
      updateRecord<Site>(tx, "site", site.id, { name: "South Plant 2" }),
    );

    const trail = await readAuditTrail(pool, "site", site.id);
    assert.deepEqual(
      trail.map((e) => [e.action, e.created_by]),
      [
        ["create", ADMIN],
        ["update", PLANNER],
      ],
    );
    const entry = trail[1];
    assert.ok(entry);
    assert.equal(entry.before_value?.name, "South Plant");
    assert.equal(entry.after_value.name, "South Plant 2");
    assert.equal(entry.organisation_id, org.id);
    assert.equal(entry.created_at.getTime(), changed.updated_at.getTime());
    assert.equal(entry.sync_seq, changed.sync_seq);
  });

  it("stamps sync fields: version, per-field versions and a rising sync_seq", async () => {
    const site = await withActor(pool, ADMIN, (tx) =>
      createRecord<Site>(tx, "site", {
        organisation_id: org.id,
        name: "East Plant",
        code: "EP",
        time_zone: "Asia/Tokyo",
        currency: "JPY",
      }),
    );
    const v2 = await withActor(pool, PLANNER, (tx) =>
      updateRecord<Site>(tx, "site", site.id, { name: "East Plant A" }),
    );
    const v3 = await withActor(pool, PLANNER, (tx) =>
      updateRecord<Site>(tx, "site", site.id, { currency: "USD" }),
    );
    assert.equal(v2.version, 2);
    assert.equal(v3.version, 3);
    assert.deepEqual(v3.field_versions, { name: 2, currency: 3 });
    assert.ok(BigInt(site.sync_seq) < BigInt(v2.sync_seq));
    assert.ok(BigInt(v2.sync_seq) < BigInt(v3.sync_seq));
    assert.equal(v3.created_by, ADMIN);
    assert.equal(v3.updated_by, PLANNER);
  });

  it("clears a site's cost target with its currency, in the same audit entry", async () => {
    type Targets = Site & {
      cost_target_monthly: string | null;
      downtime_target_hours: string | null;
    };
    const site = await withActor(pool, ADMIN, (tx) =>
      createRecord<Targets>(tx, "site", {
        organisation_id: org.id,
        name: "Target Plant",
        code: "TP",
        time_zone: "UTC",
        currency: "EUR",
        cost_target_monthly: "4200.50",
        downtime_target_hours: "8",
      }),
    );
    const change = (changes: Record<string, unknown>) =>
      withActor(pool, PLANNER, (tx) =>
        updateRecord<Targets>(tx, "site", site.id, changes),
      );
    const kept = await change({ name: "Target Plant A", currency: "EUR" });
    assert.equal(kept.cost_target_monthly, "4200.50");

    const cleared = await change({ currency: "JPY" });
    assert.equal(cleared.cost_target_monthly, null);
    assert.equal(cleared.downtime_target_hours, "8");
    assert.deepEqual(cleared.field_versions, {
      name: 2,
      currency: 3,
      cost_target_monthly: 3,
    });
    const trail = await readAuditTrail(pool, "site", site.id);
    assert.equal(trail.length, 3);
    const entry = trail[2];
    assert.ok(entry);
    assert.equal(entry.created_by, PLANNER);
    assert.equal(entry.before_value?.cost_target_monthly, 4200.5);
    assert.equal(entry.after_value.cost_target_monthly, null);
  });

  it("stamps the writing transaction in sync_txid, and the audit entry too", async () => {
    const { site, txid } = await withActor(pool, ADMIN, async (tx) => {
      const site = await createRecord<Site>(tx, "site", {
        organisation_id: org.id,
        name: "Harbour Plant",
        code: "HP",
        time_zone: "Europe/Lisbon",
        currency: "EUR",
      });
      const res = await tx.client.query<{ txid: string }>(
        "SELECT pg_current_xact_id()::text AS txid",
      );
      return { site, txid: res.rows[0]?.txid };
    });
    assert.equal(site.sync_txid, txid);
    const [entry] = await readAuditTrail(pool, "site", site.id);
    assert.equal(entry?.sync_txid, txid);
  });

  it("removing marks the record; it is never hard-deleted", async () => {
    const site = await withActor(pool, ADMIN, (tx) =>
      createRecord<Site>(tx, "site", {
        organisation_id: org.id,
        name: "West Plant",
        code: "WP",
        time_zone: "UTC",
        currency: "GBP",
      }),
    );
    const removed = await withActor(pool, ADMIN, (tx) =>
      removeRecord<Site>(tx, "site", site.id),
    );
    assert.ok(removed.deleted_at instanceof Date);
    assert.ok(BigInt(removed.sync_seq) > BigInt(site.sync_seq));

    const still = await pool.query("SELECT 1 FROM site WHERE id = $1", [
      site.id,
    ]);
    assert.equal(still.rowCount, 1, "the row is still there for sync");

    const restored = await withActor(pool, ADMIN, (tx) =>
      restoreRecord<Site>(tx, "site", site.id),
    );
    assert.equal(restored.deleted_at, null);

    const trail = await readAuditTrail(pool, "site", site.id);
    assert.deepEqual(
      trail.map((e) => e.action),
      ["create", "remove", "restore"],
    );
  });

  it("refuses a hard delete or truncate, even inside the write path", async () => {
    const site = await withActor(pool, ADMIN, (tx) =>
      createRecord<Site>(tx, "site", {
        organisation_id: org.id,
        name: "Spare Plant",
        code: "XP",
        time_zone: "UTC",
        currency: "GBP",
      }),
    );
    await assert.rejects(
      withActor(pool, ADMIN, (tx) =>
        tx.client.query("DELETE FROM site WHERE id = $1", [site.id]),
      ),
      /never hard-deleted/,
    );
    await assert.rejects(
      withActor(pool, ADMIN, (tx) => tx.client.query("TRUNCATE site CASCADE")),
      /never hard-deleted/,
    );
  });

  it("refuses a change that skips the write path (no actor)", async () => {
    await assert.rejects(
      pool.query("UPDATE organisation SET name = 'Sneaky' WHERE id = $1", [
        org.id,
      ]),
      /hum\.actor is not set/,
    );
    await assert.rejects(
      pool.query("INSERT INTO organisation (name) VALUES ('Sneaky')"),
      /hum\.actor is not set/,
    );
  });

  it("the audit trail itself cannot be changed or deleted", async () => {
    await assert.rejects(
      pool.query("UPDATE audit_entry SET created_by = 'someone-else'"),
      /add-only/,
    );
    await assert.rejects(pool.query("DELETE FROM audit_entry"), /add-only/);
  });

  describe("add-only tables take created_by from the actor", () => {
    const inserts: Record<string, () => [string, unknown[]]> = {
      audit_entry: () => [
        `INSERT INTO audit_entry (organisation_id, table_name, record_id, action,
                                  after_value, sync_seq, created_at, created_by)
         VALUES ($1, 'organisation', $1, 'update', '{}', 0, now(), 'forged:actor')`,
        [org.id],
      ],
      sync_change: () => [
        `INSERT INTO sync_change (change_id, site_id, device_id, person_id, table_name,
                                  record_id, outcome, response, payload, created_by)
         VALUES (gen_random_uuid()::text, $1, 'device-1', 'person-1', 'site', $1,
                 'refused', '{}', '{}', 'forged:actor')`,
        [org.id],
      ],
      sign_in_failure: () => [
        `INSERT INTO sign_in_failure (organisation_id, email, reason, created_by)
         VALUES ($1, 'nobody@example.test', 'wrong_details', 'forged:actor')`,
        [org.id],
      ],
    };

    for (const [table, insert] of Object.entries(inserts)) {
      it(`${table}: an insert with no actor is refused`, async () => {
        await assert.rejects(
          appPool.query(...insert()),
          /hum\.actor is not set/,
        );
      });

      it(`${table}: a supplied created_by is replaced by the actor`, async () => {
        const [sql, params] = insert();
        const res = await withActor(appPool, ADMIN, (tx) =>
          tx.client.query<{ created_by: string }>(
            `${sql} RETURNING created_by`,
            params,
          ),
        );
        assert.deepEqual(res.rows, [{ created_by: ADMIN }]);
        const forged = await pool.query(
          "SELECT 1 FROM audit_entry WHERE created_by = 'forged:actor'",
        );
        assert.equal(forged.rowCount, 0);
      });
    }
  });

  it("callers cannot set the system fields", async () => {
    await assert.rejects(
      withActor(pool, ADMIN, (tx) =>
        updateRecord(tx, "organisation", org.id, { version: 99 }),
      ),
      /set by the database/,
    );
    const raw = await withActor(pool, ADMIN, async (tx) => {
      await tx.client.query(
        "UPDATE organisation SET version = 99, created_by = 'forged' WHERE id = $1",
        [org.id],
      );
      return (
        await tx.client.query<Organisation>(
          "SELECT * FROM organisation WHERE id = $1",
          [org.id],
        )
      ).rows[0];
    });
    assert.ok(raw);
    assert.equal(raw.version, 2, "the database owns version");
    assert.equal(raw.created_by, ADMIN, "the database owns created_by");
  });

  it("rolls back the change and its audit entry together", async () => {
    const before = await readAuditTrail(pool, "organisation", org.id);
    await assert.rejects(
      withActor(pool, PLANNER, async (tx) => {
        await updateRecord(tx, "organisation", org.id, { name: "Renamed" });
        throw new Error("boom");
      }),
      /boom/,
    );
    const afterTrail = await readAuditTrail(pool, "organisation", org.id);
    assert.equal(afterTrail.length, before.length);
  });
});
