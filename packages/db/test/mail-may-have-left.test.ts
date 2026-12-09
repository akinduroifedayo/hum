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
  type Site,
  withActor,
} from "../src/records.ts";
import { dropDatabase, freshDatabase } from "../src/testing.ts";

const ADMIN = "person:ada-admin";
const FLAG_MIGRATION = "0068_mail_interrupted.sql";

describe("mail sends queued before the may-have-left flag (#705)", () => {
  let pool: pg.Pool;
  let close = async () => {};

  before(async () => {
    ({ pool, close } = await freshDatabase());
  });
  after(() => close());

  it("0068 keeps every earlier attempt uncertain, so turn-off never calls those emails Not sent", async () => {
    const url = new URL(pool.options.connectionString as string);
    const name = `${url.pathname.slice(1)}_mail_flag`;
    await pool.query(`CREATE DATABASE ${name}`);
    url.pathname = `/${name}`;
    const old = new pg.Pool({ connectionString: url.toString() });
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-migrations-"));
    try {
      for (const file of fs.readdirSync(migrationsDir))
        if (file.endsWith(".sql") && file < FLAG_MIGRATION)
          fs.copyFileSync(path.join(migrationsDir, file), path.join(dir, file));
      await migrate(old, dir);
      const ids = await withActor(old, ADMIN, async (tx) => {
        const org = await createRecord<Organisation>(tx, "organisation", {
          name: "Older Works",
        });
        const site = await createRecord<Site>(tx, "site", {
          organisation_id: org.id,
          name: "Older",
          code: "OLD",
          time_zone: "UTC",
          currency: "USD",
        });
        const setting = (
          await tx.client.query(
            `INSERT INTO site_mail_setting (site_id, host, port, security, from_name, from_address)
             VALUES ($1, 'mail.example.test', 587, 'starttls', 'Hum', 'hum@example.test')
             RETURNING id`,
            [site.id],
          )
        ).rows[0].id as string;
        // A queued send in each state the old schema could leave waiting.
        const queued = async (fields: string, values: string) => {
          const id = (
            await tx.client.query(
              `INSERT INTO mail_delivery (id, site_id, event, recipient_address${fields})
               VALUES (gen_random_uuid(), $1, 'work_order_assigned', 'lee@example.test'${values})
               RETURNING id`,
              [site.id],
            )
          ).rows[0].id as string;
          await tx.client.query(
            `INSERT INTO mail_queue (delivery_id, setting_id, payload_ciphertext, next_attempt_at)
             VALUES ($1, $2, 'sealed', now())`,
            [id, setting],
          );
          return id;
        };
        return {
          timedOut: await queued(
            ", outcome, attempt_count, last_attempt_at, failure_reason",
            ", 'failed', 1, now(), 'timeout'",
          ),
          // The old schema overwrote the reason on each attempt, so a refusal
          // now may follow an earlier timeout that the server accepted.
          refusedAfterRetry: await queued(
            ", outcome, attempt_count, last_attempt_at, failure_reason, failure_code",
            ", 'failed', 2, now(), 'send', 550",
          ),
          neverTried: await queued("", ""),
        };
      });

      await migrate(old, migrationsDir);

      const flags = new Map(
        (
          await old.query(
            "SELECT id, may_have_left FROM mail_delivery WHERE id = ANY($1)",
            [Object.values(ids)],
          )
        ).rows.map((r) => [r.id as string, r.may_have_left as boolean]),
      );
      assert.equal(flags.get(ids.timedOut), true);
      assert.equal(flags.get(ids.refusedAfterRetry), true);
      assert.equal(flags.get(ids.neverTried), false);
    } finally {
      await old.end();
      fs.rmSync(dir, { recursive: true, force: true });
      await dropDatabase(pool, name);
    }
  });
});
