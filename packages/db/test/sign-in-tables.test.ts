import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import pg from "pg";
import { migrate, migrationsDir } from "../src/migrate.ts";
import {
  createRecord,
  type Organisation,
  type RecordFields,
  readAuditTrail,
  removeRecord,
  type Site,
  updateRecord,
  withActor,
} from "../src/records.ts";
import { freshDatabase } from "../src/testing.ts";

// Invented sample data only.
const ADMIN = "person:ada-admin";
const HASH = "scrypt$32768$8$3$c2FsdA==$a2V5";
const TOKEN_HASH = "a".repeat(64);

describe("sign-in tables (#64)", () => {
  let pool: pg.Pool;
  let close = async () => {};
  let org: Organisation;
  let personId: string;

  before(async () => {
    ({ pool, close } = await freshDatabase());
    org = await withActor(pool, ADMIN, (tx) =>
      createRecord<Organisation>(tx, "organisation", {
        name: "Example Foods Ltd",
      }),
    );
    personId = (
      await withActor(pool, ADMIN, (tx) =>
        createRecord(tx, "person", {
          organisation_id: org.id,
          name: "Ada Admin",
          company_role: "Admin",
        }),
      )
    ).id;
  });
  after(() => close());

  const site = (code: string) =>
    withActor(pool, ADMIN, (tx) =>
      createRecord<Site>(tx, "site", {
        organisation_id: org.id,
        name: `Plant ${code}`,
        code,
        time_zone: "UTC",
        currency: "EUR",
      }),
    );

  const session = (token = TOKEN_HASH) =>
    withActor(pool, ADMIN, (tx) =>
      createRecord(tx, "auth_session", {
        organisation_id: org.id,
        person_id: personId,
        device_id: "device-1",
        client: "web",
        token_hash: token,
      }),
    );

  describe("site code", () => {
    it("is unique within the organisation among sites that are not removed", async () => {
      const first = await site("D02");
      await assert.rejects(site("D02"), /site_code_once/);
      await withActor(pool, ADMIN, (tx) => removeRecord(tx, "site", first.id));
      assert.equal((await site("D02")).code, "D02");
    });

    it("is short, upper-case letters, digits or '-'", async () => {
      await assert.rejects(site("d02"), /site_code_format/);
      await assert.rejects(site("TOO-LONG-CODE"), /site_code_format/);
      await assert.rejects(site(""), /site_code_format/);
    });

    it("existing sites get a code, and organisations US units, when the migrations run", async () => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-pre-sign-in-"));
      for (const file of ["0001_data_model_base.sql", "0002_sync.sql"])
        fs.copyFileSync(path.join(migrationsDir, file), path.join(dir, file));
      await pool.query("CREATE SCHEMA pre_sign_in");
      const old = new pg.Pool({
        connectionString: (pool.options as { connectionString: string })
          .connectionString,
        options: "-c search_path=pre_sign_in",
      });
      try {
        await migrate(old, dir);
        const [a, b] = await withActor(old, ADMIN, async (tx) => {
          const o = await createRecord(tx, "organisation", { name: "Old Co" });
          const make = (name: string) =>
            createRecord(tx, "site", {
              organisation_id: o.id,
              name,
              time_zone: "UTC",
              currency: "EUR",
            });
          return [await make("First"), await make("Second")];
        });
        assert.deepEqual(await migrate(old), [
          "0003_sign_in.sql",
          "0004_add_only_actor.sql",
          "0005_organisation_units.sql",
          "0006_sync_epoch.sql",
          "0007_location.sql",
          "0007_people.sql",
          "0009_asset_types.sql",
        ]);
        const units = await old.query<{ units: string }>(
          "SELECT units FROM organisation",
        );
        assert.deepEqual(
          units.rows.map((r) => r.units),
          ["us"],
        );
        const codes = await old.query<{ id: string; code: string }>(
          "SELECT id, code FROM site ORDER BY created_at",
        );
        assert.deepEqual(
          codes.rows.map((r) => [r.id, r.code]),
          [
            [a?.id, "S1"],
            [b?.id, "S2"],
          ],
        );
        const trail = await readAuditTrail(old, "site", a?.id ?? "");
        assert.equal(trail.at(-1)?.created_by, "system:migration");
      } finally {
        await old.end();
        fs.rmSync(dir, { recursive: true, force: true });
      }
    });
  });

  describe("organisation units", () => {
    it("default to US, take only US or metric, and a change is audited", async () => {
      const made = await withActor(pool, ADMIN, (tx) =>
        createRecord<Organisation>(tx, "organisation", { name: "Units Co" }),
      );
      assert.equal(made.units, "us");
      await assert.rejects(
        withActor(pool, ADMIN, (tx) =>
          updateRecord(tx, "organisation", made.id, { units: "imperial" }),
        ),
        /organisation_units/,
      );
      await withActor(pool, ADMIN, (tx) =>
        updateRecord(tx, "organisation", made.id, { units: "metric" }),
      );
      const trail = await readAuditTrail(pool, "organisation", made.id);
      assert.deepEqual(
        trail.map((e) => [
          e.action,
          e.created_by,
          e.before_value?.units,
          e.after_value.units,
        ]),
        [
          ["create", ADMIN, undefined, "us"],
          ["update", ADMIN, "us", "metric"],
        ],
      );
    });
  });

  describe("person and login", () => {
    it("a person has at most one company role, from the built-in nine", async () => {
      await assert.rejects(
        withActor(pool, ADMIN, (tx) =>
          createRecord(tx, "person", {
            organisation_id: org.id,
            name: "Nobody",
            company_role: "Owner",
          }),
        ),
        /person_company_role_check/,
      );
    });

    it("an email is stored trimmed and lower-cased, once per organisation, one login per person", async () => {
      const login = (email: string, person = personId) =>
        withActor(pool, ADMIN, (tx) =>
          createRecord(tx, "login", {
            organisation_id: org.id,
            person_id: person,
            email,
            password_hash: HASH,
          }),
        );
      await assert.rejects(login("Ada@Example.test"), /login_email_check/);
      await assert.rejects(login(" ada@example.test"), /login_email_check/);
      await login("ada@example.test");
      const other = await withActor(pool, ADMIN, (tx) =>
        createRecord(tx, "person", { organisation_id: org.id, name: "Ben" }),
      );
      await assert.rejects(
        login("ada@example.test", other.id),
        /login_email_once/,
      );
      await assert.rejects(login("ada2@example.test"), /login_person_once/);
    });
  });

  describe("the audit trail never holds a secret", () => {
    it("a password change shows who and when, with the hash redacted", async () => {
      const person = await withActor(pool, ADMIN, (tx) =>
        createRecord(tx, "person", { organisation_id: org.id, name: "Cara" }),
      );
      const login = await withActor(pool, ADMIN, (tx) =>
        createRecord(tx, "login", {
          organisation_id: org.id,
          person_id: person.id,
          email: "cara@example.test",
          password_hash: HASH,
        }),
      );
      await withActor(pool, person.id, (tx) =>
        updateRecord(tx, "login", login.id, {
          password_hash: `${HASH}changed`,
        }),
      );
      const trail = await readAuditTrail(pool, "login", login.id);
      assert.deepEqual(
        trail.map((e) => [
          e.action,
          e.created_by,
          e.before_value?.password_hash,
          e.after_value.password_hash,
        ]),
        [
          ["create", ADMIN, undefined, "[redacted]"],
          ["update", person.id, "[redacted]", "[redacted]"],
        ],
      );
      assert.equal(trail[1]?.after_value.email, "cara@example.test");
    });

    it("a session's token hash is redacted", async () => {
      const s = await session("b".repeat(64));
      const [entry] = await readAuditTrail(pool, "auth_session", s.id);
      assert.equal(entry?.after_value.token_hash, "[redacted]");
      assert.equal(entry?.after_value.person_id, personId);
    });
  });

  describe("sessions", () => {
    it("touching last_seen_at alone writes no audit entry; other changes still do", async () => {
      const s = await session("c".repeat(64));
      await withActor(pool, ADMIN, (tx) =>
        updateRecord(tx, "auth_session", s.id, {
          last_seen_at: new Date(Date.now() + 60_000),
        }),
      );
      assert.deepEqual(
        (await readAuditTrail(pool, "auth_session", s.id)).map((e) => e.action),
        ["create"],
      );
      await withActor(pool, ADMIN, (tx) =>
        updateRecord(tx, "auth_session", s.id, {
          last_seen_at: new Date(Date.now() + 120_000),
          device_id: "device-2",
        }),
      );
      assert.deepEqual(
        (await readAuditTrail(pool, "auth_session", s.id)).map((e) => e.action),
        ["create", "update"],
      );
    });

    it("ending a session removes it with its reason in one audit entry", async () => {
      const s = await session("d".repeat(64));
      await assert.rejects(
        withActor(pool, ADMIN, (tx) => removeRecord(tx, "auth_session", s.id)),
        /auth_session_ended_with_reason/,
      );
      await withActor(pool, personId, (tx) =>
        removeRecord<RecordFields>(tx, "auth_session", s.id, {
          ended_reason: "signed_out",
        }),
      );
      const trail = await readAuditTrail(pool, "auth_session", s.id);
      assert.deepEqual(
        trail.map((e) => [e.action, e.created_by, e.after_value.ended_reason]),
        [
          ["create", ADMIN, null],
          ["remove", personId, "signed_out"],
        ],
      );
    });

    it("a token hash is used once", async () => {
      await session("e".repeat(64));
      await assert.rejects(session("e".repeat(64)), /auth_session_token_once/);
    });
  });

  describe("failed sign-in tries", () => {
    const fail = (actor: string) =>
      withActor(pool, actor, async (tx) => {
        const res = await tx.client.query<{ id: string }>(
          `INSERT INTO sign_in_failure (organisation_id, email, reason)
           VALUES ($1, 'nobody@example.test', 'wrong_details') RETURNING id`,
          [org.id],
        );
        return res.rows[0]?.id ?? "";
      });

    it("each try is an audit entry naming the system actor", async () => {
      const id = await fail("system:sign-in");
      const [entry, ...rest] = await readAuditTrail(
        pool,
        "sign_in_failure",
        id,
      );
      assert.equal(rest.length, 0);
      assert.equal(entry?.action, "create");
      assert.equal(entry?.created_by, "system:sign-in");
      assert.equal(entry?.organisation_id, org.id);
      assert.equal(entry?.after_value.email, "nobody@example.test");
      assert.equal(entry?.after_value.person_id, null);
    });

    it("is add-only and needs an actor", async () => {
      await fail("system:sign-in");
      await assert.rejects(
        pool.query("UPDATE sign_in_failure SET reason = 'paused'"),
        /add-only/,
      );
      await assert.rejects(
        pool.query("DELETE FROM sign_in_failure"),
        /add-only/,
      );
      await assert.rejects(
        pool.query(
          `INSERT INTO sign_in_failure (organisation_id, email, reason)
           VALUES ($1, 'x@example.test', 'paused')`,
          [org.id],
        ),
        /hum\.actor is not set/,
      );
    });
  });
});
