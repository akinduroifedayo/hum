import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import pg from "pg";
import { migrate, migrationsDir } from "../src/migrate.ts";
import {
  type AuditEntry,
  createRecord,
  type Organisation,
  readAuditTrail,
  removeRecord,
  type Site,
  setAuditContext,
  updateRecord,
  withActor,
} from "../src/records.ts";
import { checkSchemaContract } from "../src/schema-contract.ts";
import { freshDatabase } from "../src/testing.ts";

// Invented sample data only.
const ADMIN = randomUUID();

describe("audit trail metadata (#74, Foundation rule 13)", () => {
  let pool: pg.Pool;
  let appPool: pg.Pool;
  let close = async () => {};
  let org: Organisation;
  let site: Site;

  before(async () => {
    ({ pool, appPool, close } = await freshDatabase());
    org = await withActor(pool, ADMIN, (tx) =>
      createRecord<Organisation>(tx, "organisation", {
        name: "Example Foods Ltd",
      }),
    );
    await withActor(pool, ADMIN, (tx) =>
      createRecord(tx, "person", {
        id: ADMIN,
        organisation_id: org.id,
        name: "Ada Admin",
        company_role: "Admin",
      }),
    );
    site = await withActor(pool, ADMIN, (tx) =>
      createRecord<Site>(tx, "site", {
        organisation_id: org.id,
        name: "North Plant",
        code: "NP",
        time_zone: "Europe/Berlin",
        currency: "EUR",
      }),
    );
  });
  after(() => close());

  it("gives a site's own entries the site, so they belong to its trail", async () => {
    await withActor(appPool, ADMIN, (tx) =>
      updateRecord(tx, "site", site.id, { name: "North Plant 1" }),
    );
    const trail = await readAuditTrail(pool, "site", site.id);
    assert.deepEqual(
      trail.map((e) => e.site_id),
      [site.id, site.id],
    );
  });

  it("stamps the name then, the role acted in and the device's time from the transaction", async () => {
    const made = new Date(Date.now() - 3 * 60 * 60 * 1000);
    await withActor(appPool, ADMIN, async (tx) => {
      await setAuditContext(tx, {
        role: { role: "Manager", company: false },
        device: { id: "phone-1", changeId: "change-1", madeAt: made },
      });
      await updateRecord(tx, "site", site.id, { name: "North Plant 2" });
    });
    // The name changes later; the entry keeps the name it had.
    await withActor(appPool, ADMIN, (tx) =>
      updateRecord(tx, "person", ADMIN, { name: "Ada Renamed" }),
    );
    const entry = (await readAuditTrail(pool, "site", site.id)).at(-1);
    assert.ok(entry);
    assert.equal(entry.actor_name, "Ada Admin");
    assert.equal(entry.actor_role, "Manager");
    assert.equal(entry.actor_company_role, false);
    assert.equal(entry.device_id, "phone-1");
    assert.equal(entry.change_id, "change-1");
    assert.equal(entry.made_at?.toISOString(), made.toISOString());
    assert.equal(entry.source, "person");
  });

  it("leaves the role unknown when the server did not say, never a guess", async () => {
    await withActor(appPool, ADMIN, (tx) =>
      updateRecord(tx, "site", site.id, { name: "North Plant 3" }),
    );
    const entry = (await readAuditTrail(pool, "site", site.id)).at(-1);
    assert.equal(entry?.actor_role, null);
    assert.equal(entry?.actor_company_role, null);
    assert.equal(entry?.made_at, null);
  });

  it("ignores metadata an insert supplies, and never changes an entry", async () => {
    const forged = await withActor(appPool, ADMIN, async (tx) => {
      const res = await tx.client.query<AuditEntry>(
        `INSERT INTO audit_entry (organisation_id, site_id, table_name, record_id,
           action, after_value, sync_seq, created_at, created_by, actor_role,
           actor_company_role, actor_name, device_id, made_at)
         VALUES ($1, $2, 'site', $2, 'update', '{}', 0, now(), 'someone', 'Admin',
           true, 'Forged Name', 'forged-device', now() - interval '1 day')
         RETURNING *`,
        [org.id, site.id],
      );
      return res.rows[0];
    });
    assert.equal(forged?.actor_role, null);
    assert.equal(forged?.actor_name, "Ada Renamed");
    assert.equal(forged?.device_id, null);
    assert.equal(forged?.made_at, null);
    await assert.rejects(
      appPool.query(
        "UPDATE audit_entry SET actor_role = 'Admin' WHERE id = $1",
        [forged?.id],
      ),
      /add-only/,
    );
  });

  it("keeps an export's file out of the audit trail", async () => {
    const id = await withActor(appPool, ADMIN, async (tx) => {
      const job = await createRecord(tx, "audit_export", {
        site_id: site.id,
        person_id: ADMIN,
        filter: "{}",
        with_emails: true,
        entry_count: 1,
      });
      await updateRecord(tx, "audit_export", job.id, {
        state: "ready",
        finished_at: new Date(),
        expires_at: new Date(Date.now() + 1000),
        content: "secret,file\r\n",
      });
      await removeRecord(tx, "audit_export", job.id, { content: null });
      return job.id;
    });
    const trail = await readAuditTrail(pool, "audit_export", id);
    assert.equal(trail.length, 3);
    for (const e of trail) assert.equal(e.after_value.content, "[redacted]");
  });

  it("allows one preparing export per person", async () => {
    const start = () =>
      withActor(appPool, ADMIN, (tx) =>
        createRecord(tx, "audit_export", {
          site_id: site.id,
          person_id: ADMIN,
          filter: "{}",
          with_emails: false,
          entry_count: 6000,
        }),
      );
    await start();
    await assert.rejects(start(), /audit_export_one_running/);
  });

  it("keeps the schema contract", async () => {
    assert.deepEqual(await checkSchemaContract(pool), []);
  });
});

describe("migration 0012 on a database with entries from before it", () => {
  let pool: pg.Pool;
  let close = async () => {};
  let older: pg.Pool;
  let name: string;
  let dir: string;

  before(async () => {
    ({ pool, close } = await freshDatabase());
    name = `hum_db_test_old_${randomBytes(6).toString("hex")}`;
    await pool.query(`CREATE DATABASE ${name}`);
    const url = new URL(
      (pool as unknown as { options: { connectionString: string } }).options
        .connectionString,
    );
    url.pathname = `/${name}`;
    older = new pg.Pool({ connectionString: url.toString() });
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-migrations-"));
    for (const file of fs.readdirSync(migrationsDir))
      if (file.endsWith(".sql") && file < "0012")
        fs.copyFileSync(path.join(migrationsDir, file), path.join(dir, file));
    await migrate(older, dir);
  });
  after(async () => {
    await older.end();
    for (let waited = 0; waited < 5000; waited += 10) {
      const { rowCount } = await pool.query(
        "SELECT 1 FROM pg_stat_activity WHERE datname = $1",
        [name],
      );
      if (rowCount === 0) break;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    await pool.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    fs.rmSync(dir, { recursive: true, force: true });
    await close();
  });

  it("leaves old site entries as they were and scopes new ones to the site", async () => {
    const org = await withActor(older, ADMIN, (tx) =>
      createRecord<Organisation>(tx, "organisation", { name: "Example Foods" }),
    );
    const site = await withActor(older, ADMIN, (tx) =>
      createRecord<Site>(tx, "site", {
        organisation_id: org.id,
        name: "Old Plant",
        code: "OP",
        time_zone: "Europe/Berlin",
        currency: "EUR",
      }),
    );
    const beforeRows = await older.query(
      "SELECT to_jsonb(e) AS row FROM audit_entry e WHERE record_id = $1",
      [site.id],
    );
    assert.equal(beforeRows.rows[0]?.row.site_id, null);

    await migrate(older);
    const kept = await older.query(
      "SELECT to_jsonb(e) AS row FROM audit_entry e WHERE record_id = $1 ORDER BY id",
      [site.id],
    );
    const old = kept.rows[0]?.row;
    for (const [key, value] of Object.entries(beforeRows.rows[0]?.row ?? {}))
      assert.deepEqual(old[key], value, key);
    assert.equal(old.actor_role, null);
    assert.equal(old.made_at, null);

    await withActor(older, ADMIN, (tx) =>
      updateRecord(tx, "site", site.id, { name: "Old Plant 2" }),
    );
    const trail = await readAuditTrail(older, "site", site.id);
    assert.deepEqual(
      trail.map((e) => e.site_id),
      [null, site.id],
    );
  });
});
