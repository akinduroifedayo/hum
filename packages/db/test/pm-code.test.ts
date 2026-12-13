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
  type Site,
  updateRecord,
  withActor,
} from "../src/records.ts";
import { dropDatabase, freshDatabase } from "../src/testing.ts";

const PLANNER = "person:pat-planner";
const PM_CODE_MIGRATION = "0074_pm_code.sql";

interface Pm extends RecordFields {
  code: string;
  title: string;
  site_id: string;
}

describe("PM numbers (#518)", () => {
  let pool: pg.Pool;
  let close = async () => {};

  before(async () => {
    ({ pool, close } = await freshDatabase());
  });
  after(() => close());

  it("0074 numbers existing PMs per site in the order they were made, without audit entries", async () => {
    const url = new URL(pool.options.connectionString as string);
    const name = `${url.pathname.slice(1)}_pm_code`;
    await pool.query(`CREATE DATABASE ${name}`);
    url.pathname = `/${name}`;
    const old = new pg.Pool({ connectionString: url.toString() });
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-migrations-"));
    try {
      for (const file of fs.readdirSync(migrationsDir))
        if (file.endsWith(".sql") && file < PM_CODE_MIGRATION)
          fs.copyFileSync(path.join(migrationsDir, file), path.join(dir, file));
      await migrate(old, dir);
      const made = await withActor(old, PLANNER, async (tx) => {
        const org = await createRecord<Organisation>(tx, "organisation", {
          name: "Older Works",
        });
        const plant = async (siteName: string, code: string) => {
          const site = await createRecord<Site>(tx, "site", {
            organisation_id: org.id,
            name: siteName,
            code,
            time_zone: "UTC",
            currency: "USD",
          });
          const hall = await createRecord<RecordFields>(tx, "location", {
            site_id: site.id,
            name: "Hall 1",
          });
          const asset = await createRecord<RecordFields>(tx, "asset", {
            site_id: site.id,
            location_id: hall.id,
            name: "Feed pump",
          });
          return { site: site.id, asset: asset.id };
        };
        const west = await plant("West Plant", "W1");
        const east = await plant("East Plant", "E1");
        const pm = (at: { site: string; asset: string }, title: string) =>
          createRecord<Pm>(tx, "pm", {
            site_id: at.site,
            asset_id: at.asset,
            title,
            interval_days: 30,
            start_on: "2026-11-14",
            lead_days: 7,
          });
        return {
          west,
          east,
          pms: [
            await pm(west, "Check seals"),
            await pm(east, "Check belts"),
            await pm(west, "Grease bearings"),
          ],
        };
      });
      const audited = async () =>
        (await old.query("SELECT count(*)::int AS n FROM audit_entry")).rows[0]
          ?.n as number;
      const before = await audited();

      assert.equal((await migrate(old))[0], PM_CODE_MIGRATION);
      const read = async (id: string) =>
        (await old.query<Pm>("SELECT * FROM pm WHERE id=$1", [id]))
          .rows[0] as Pm;
      const [seals, belts, grease] = await Promise.all(
        made.pms.map((p) => read(p.id)),
      );
      assert.equal(seals?.code, "PM-0001");
      assert.equal(grease?.code, "PM-0002");
      assert.equal(belts?.code, "PM-0001");
      assert.ok(Number(seals?.sync_seq) > Number(made.pms[0]?.sync_seq));
      assert.equal(await audited(), before);

      const next = await withActor(old, PLANNER, (tx) =>
        createRecord<Pm>(tx, "pm", {
          site_id: made.west.site,
          asset_id: made.west.asset,
          title: "Check guards",
          interval_days: 30,
          start_on: "2026-11-14",
          lead_days: 7,
          code: "PM-0500",
        }),
      );
      assert.equal(next.code, "PM-0003");
      await assert.rejects(
        withActor(old, PLANNER, (tx) =>
          updateRecord(tx, "pm", next.id, { code: "PM-0009" }),
        ),
        /pm_code_fixed/,
      );
    } finally {
      await old.end();
      await dropDatabase(pool, name);
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
