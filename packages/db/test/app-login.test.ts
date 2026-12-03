import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type pg from "pg";
import {
  createRecord,
  type Organisation,
  readAuditTrail,
  updateRecord,
  withActor,
} from "../src/records.ts";
import { freshDatabase } from "../src/testing.ts";

const ADMIN = "person:ada-admin";
const INSUFFICIENT_PRIVILEGE = "42501";
const RESTRICT_VIOLATION = "23001";

describe("the app's login cannot switch off the audit trail", () => {
  let pool: pg.Pool;
  let appPool: pg.Pool;
  let close = async () => {};
  let org: Organisation;

  before(async () => {
    ({ pool, appPool, close } = await freshDatabase());
    org = await withActor(appPool, ADMIN, (tx) =>
      createRecord<Organisation>(tx, "organisation", {
        name: "Example Foods Ltd",
      }),
    );
  });
  after(() => close());

  const refused = [
    "ALTER TABLE organisation DISABLE TRIGGER hum_record_audit",
    "ALTER TABLE organisation DISABLE TRIGGER ALL",
    "ALTER TABLE organisation DISABLE TRIGGER USER",
    "ALTER TABLE audit_entry DISABLE TRIGGER hum_add_only_no_change",
    "DROP TRIGGER hum_record_audit ON organisation",
    "DROP TRIGGER hum_add_only_no_change ON audit_entry",
    "DROP FUNCTION hum_record_audit() CASCADE",
    "ALTER TABLE organisation OWNER TO CURRENT_USER",
    "ALTER TABLE audit_entry OWNER TO CURRENT_USER",
    `CREATE OR REPLACE FUNCTION hum_record_audit() RETURNS trigger
       LANGUAGE plpgsql AS $$ BEGIN RETURN NULL; END $$`,
    "SET session_replication_role = replica",
    "BEGIN; SET LOCAL session_replication_role = replica; COMMIT",
    "DELETE FROM audit_entry",
    "TRUNCATE audit_entry",
    "DELETE FROM organisation",
    "TRUNCATE organisation",
  ];
  for (const sql of refused) {
    it(`refuses: ${sql.split("\n")[0]}`, async () => {
      const client = await appPool.connect();
      try {
        await assert.rejects(client.query(sql), {
          code: INSUFFICIENT_PRIVILEGE,
        });
      } finally {
        await client.query("ROLLBACK").catch(() => {});
        client.release();
      }
    });
  }

  it("refuses to change an audit entry", async () => {
    const [entry] = await readAuditTrail(appPool, "organisation", org.id);
    await assert.rejects(
      appPool.query(
        "UPDATE audit_entry SET created_by = 'person:someone-else' WHERE id = $1",
        [entry?.id],
      ),
      { code: RESTRICT_VIOLATION },
    );
    const [again] = await readAuditTrail(appPool, "organisation", org.id);
    assert.equal(again?.created_by, ADMIN);
  });

  it("still writes an audit entry for its own change", async () => {
    await withActor(appPool, ADMIN, (tx) =>
      updateRecord(tx, "organisation", org.id, { name: "Example Foods plc" }),
    );
    const trail = await readAuditTrail(pool, "organisation", org.id);
    assert.deepEqual(
      trail.map((e) => [e.action, e.after_value.name, e.created_by]),
      [
        ["create", "Example Foods Ltd", ADMIN],
        ["update", "Example Foods plc", ADMIN],
      ],
    );
  });
});
