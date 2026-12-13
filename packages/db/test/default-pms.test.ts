import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import pg from "pg";
import { migrate, migrationsDir } from "../src/migrate.ts";
import {
  type ActorTx,
  createRecord,
  type Organisation,
  type RecordFields,
  removeRecord,
  type Site,
  updateRecord,
  withActor,
} from "../src/records.ts";
import { dropDatabase, freshDatabase } from "../src/testing.ts";

// Invented sample data only.
const MANAGER = "person:mo-manager";
const MIGRATION = "0083_default_pms.sql";

interface DefaultPm {
  id: string;
  title: string;
  interval_days: number;
  lead_days: number;
  steps: string[];
}
interface AssetType extends RecordFields {
  name: string;
  starter_key: string | null;
  default_pms: DefaultPm[];
}
interface Pm extends RecordFields {
  switched_off: boolean;
  switched_off_by: string | null;
  switched_off_by_name: string | null;
  switched_off_by_import: boolean;
  not_switched_on_yet: boolean;
  start_on_chosen: boolean;
}

/** specs/starter-asset-types.md, *Default PMs*, as data. */
function readSpec() {
  const spec = fs.readFileSync(
    new URL("../../../specs/starter-asset-types.md", import.meta.url),
    "utf8",
  );
  const section = spec.slice(spec.indexOf("## Default PMs"));
  return [
    ...section.matchAll(
      /^\| (\d{2}) \| `([^`]+)` \| ([^|]+?) \| (\d+) days \| (.+) \|$/gm,
    ),
  ].map(([, key, type, title, days, steps]) => ({
    key: key as string,
    type: type as string,
    title: title as string,
    interval_days: Number(days),
    // 3 days before a 30-day PM, 7 before a longer one; † is for the spec's readers.
    lead_days: Number(days) === 30 ? 3 : 7,
    steps: (steps ?? "").split("; ").map((s) => s.replace(/ †$/, "")),
  }));
}

const withoutIds = (pms: DefaultPm[]) => pms.map(({ id: _, ...pm }) => pm);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

describe("default PMs on asset types (#527): the database", () => {
  let pool: pg.Pool;
  let close = async () => {};
  const write = <T>(fn: (tx: ActorTx) => Promise<T>, actor = MANAGER) =>
    withActor(pool, actor, fn);

  before(async () => {
    ({ pool, close } = await freshDatabase());
  });
  after(() => close());

  const organisation = (name: string, on = pool) =>
    withActor(on, MANAGER, async (tx) => {
      const org = await createRecord<Organisation>(tx, "organisation", {
        name,
      });
      await tx.client.query("SELECT hum_provision_starter_asset_types($1)", [
        org.id,
      ]);
      return org;
    });
  const typesOf = async (org: Organisation, on = pool) =>
    (
      await on.query<AssetType>(
        "SELECT * FROM asset_type WHERE organisation_id=$1 ORDER BY starter_key",
        [org.id],
      )
    ).rows;

  it("gives a new organisation's 34 starter types the spec's 58 default PMs, with new ids", async () => {
    const spec = readSpec();
    assert.equal(spec.length, 58);
    const first = await typesOf(await organisation("Sample Mill"));
    const second = await typesOf(await organisation("Sample Bakery"));
    assert.equal(first.length, 34);
    for (const type of first) {
      const rows = spec.filter((row) => row.key === type.starter_key);
      assert.ok(rows.length >= 1 && rows.length <= 2, `${type.starter_key}`);
      assert.equal(type.name, rows[0]?.type);
      assert.deepEqual(
        withoutIds(type.default_pms),
        rows.map(({ key: _, type: __, ...pm }) => pm),
      );
      for (const pm of type.default_pms) assert.match(pm.id, UUID);
    }
    const ids = [...first, ...second].flatMap((t) =>
      t.default_pms.map((pm) => pm.id),
    );
    assert.equal(new Set(ids).size, 116);
  });

  it("refuses a malformed list and changes to an archived type's list", async () => {
    const org = await organisation("Sample Foundry");
    const custom = await write((tx) =>
      createRecord<AssetType>(tx, "asset_type", {
        organisation_id: org.id,
        name: "Sample sorter",
      }),
    );
    assert.deepEqual(custom.default_pms, []);
    const pm = (over: Partial<DefaultPm> & Record<string, unknown> = {}) => ({
      id: crypto.randomUUID(),
      title: "Sorter inspection",
      interval_days: 30,
      lead_days: 3,
      steps: ["Check the belt"],
      ...over,
    });
    const save = (list: unknown[]) =>
      write((tx) =>
        updateRecord<AssetType>(tx, "asset_type", custom.id, {
          default_pms: JSON.stringify(list),
        }),
      );
    for (const list of [
      [pm(), pm({ title: "SORTER INSPECTION" })],
      [pm({ lead_days: 30 })],
      [pm({ interval_days: 0, lead_days: 0 })],
      [pm({ interval_days: 36_501 })],
      [pm({ interval_days: 1.5 })],
      [pm({ lead_days: -1 })],
      [pm({ title: " Sorter inspection" })],
      [pm({ title: "" })],
      [pm({ steps: [""] })],
      [pm({ steps: [7] })],
      [pm({ id: "d-1" })],
      [pm({ crew: null })],
    ])
      await assert.rejects(save(list), /asset_type_default_pms_malformed/);
    const saved = await save([pm(), pm({ title: "Sorter yearly", steps: [] })]);
    assert.equal(saved.default_pms.length, 2);

    await write((tx) => removeRecord(tx, "asset_type", custom.id));
    await assert.rejects(
      write((tx) =>
        tx.client.query("UPDATE asset_type SET default_pms='[]' WHERE id=$1", [
          custom.id,
        ]),
      ),
      /asset_type_archived/,
    );
  });

  it("keeps a copy Hum's: no person named, not an import, its origin fixed, and 'not yet' ended for good by the first switch-on", async () => {
    const org = await organisation("Sample Dairy");
    const [motor] = await typesOf(org);
    const at = await write(async (tx) => {
      const site = await createRecord<Site>(tx, "site", {
        organisation_id: org.id,
        name: "Sample Plant",
        code: "SP1",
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
        name: "Feed motor",
        asset_type_id: motor?.id,
      });
      return { site: site.id, asset: asset.id };
    });
    const copy = (extra: Record<string, unknown> = {}) =>
      write(async (tx) => {
        await tx.client.query("SELECT set_config('hum.source','import',true)");
        return createRecord<Pm>(tx, "pm", {
          site_id: at.site,
          asset_id: at.asset,
          title: "Motor inspection",
          interval_days: 90,
          start_on: "2026-12-12",
          lead_days: 7,
          switched_off: true,
          switched_off_reason:
            "Copied from Motor defaults · not switched on yet",
          copied_from_type_id: motor?.id,
          copied_from_type_name: "Motor",
          copied_position: 1,
          not_switched_on_yet: true,
          start_on_chosen: false,
          ...extra,
        });
      }, "system:pm");

    const made = await copy();
    assert.equal(made.switched_off_by, "system:pm");
    assert.equal(made.switched_off_by_name, null);
    assert.equal(made.switched_off_by_import, false);
    assert.equal(
      (made as unknown as { switched_off_reason: string }).switched_off_reason,
      "Copied from Motor defaults · not switched on yet",
    );
    await assert.rejects(
      copy({ copied_from_type_name: null }),
      /pm_copied_from/,
    );
    await assert.rejects(
      copy({
        copied_from_type_id: null,
        copied_from_type_name: null,
        copied_position: null,
      }),
      /pm_not_switched_on_yet/,
    );

    const change = (values: Record<string, unknown>) =>
      write((tx) => updateRecord<Pm>(tx, "pm", made.id, values));
    await assert.rejects(change({ copied_position: 2 }), /pm_copy_fixed/);
    await assert.rejects(
      change({ copied_from_type_name: "Pump" }),
      /pm_copy_fixed/,
    );
    const on = await change({ switched_off: false, switched_off_reason: null });
    assert.equal(on.not_switched_on_yet, false);
    await assert.rejects(
      change({ not_switched_on_yet: true }),
      /pm_copy_fixed/,
    );
    const off = await change({
      switched_off: true,
      switched_off_reason: "Line stopped for the season",
    });
    assert.equal(off.not_switched_on_yet, false);
    assert.equal(off.switched_off_by, MANAGER);
    assert.equal(off.switched_off_by_name, MANAGER);
  });

  it("0083 fills existing starter types, renamed ones too, and leaves custom types, assets and PMs alone, without audit entries", async () => {
    const url = new URL(pool.options.connectionString as string);
    const name = `${url.pathname.slice(1)}_default_pms`;
    await pool.query(`CREATE DATABASE ${name}`);
    url.pathname = `/${name}`;
    const old = new pg.Pool({ connectionString: url.toString() });
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-migrations-"));
    try {
      for (const file of fs.readdirSync(migrationsDir))
        if (file.endsWith(".sql") && file < MIGRATION)
          fs.copyFileSync(path.join(migrationsDir, file), path.join(dir, file));
      await migrate(old, dir);
      const org = await organisation("Older Works", old);
      const made = await withActor(old, MANAGER, async (tx) => {
        const pump = (
          await tx.client.query<{ id: string }>(
            "SELECT id FROM asset_type WHERE organisation_id=$1 AND starter_key='02'",
            [org.id],
          )
        ).rows[0]?.id;
        await updateRecord(tx, "asset_type", pump as string, {
          name: "Transfer pump",
        });
        const custom = await createRecord<RecordFields>(tx, "asset_type", {
          organisation_id: org.id,
          name: "Sample sorter",
        });
        const site = await createRecord<Site>(tx, "site", {
          organisation_id: org.id,
          name: "Older Plant",
          code: "OP1",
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
          asset_type_id: pump,
        });
        const pm = await createRecord<RecordFields>(tx, "pm", {
          site_id: site.id,
          asset_id: asset.id,
          title: "Check seals",
          interval_days: 30,
          start_on: "2026-11-14",
          lead_days: 7,
        });
        return { custom, asset, pm };
      });
      const snapshot = async (table: string, id: string) =>
        (await old.query(`SELECT * FROM ${table} WHERE id=$1`, [id])).rows[0];
      const asset = await snapshot("asset", made.asset.id);
      const pm = await snapshot("pm", made.pm.id);
      const audited = async () =>
        (await old.query("SELECT count(*)::int AS n FROM audit_entry")).rows[0]
          ?.n as number;
      const before = await audited();

      assert.equal((await migrate(old))[0], MIGRATION);
      const types = await typesOf(org, old);
      const spec = readSpec();
      for (const type of types.filter((t) => t.starter_key))
        assert.deepEqual(
          withoutIds(type.default_pms).map((d) => d.title),
          spec.filter((r) => r.key === type.starter_key).map((r) => r.title),
        );
      const renamed = types.find((t) => t.starter_key === "02");
      assert.equal(renamed?.name, "Transfer pump");
      assert.deepEqual(
        renamed?.default_pms.map((d) => d.title),
        ["Pump inspection", "Pump yearly service"],
      );
      const custom = types.find((t) => t.id === made.custom.id);
      assert.deepEqual(custom?.default_pms, []);
      assert.equal(custom?.version, made.custom.version);
      assert.deepEqual(await snapshot("asset", made.asset.id), asset);
      const after = await snapshot("pm", made.pm.id);
      assert.equal(after.version, pm.version);
      assert.equal(after.copied_from_type_id, null);
      assert.equal(after.not_switched_on_yet, false);
      assert.equal(after.start_on_chosen, true);
      assert.equal(await audited(), before);
    } finally {
      await old.end();
      await dropDatabase(pool, name);
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
