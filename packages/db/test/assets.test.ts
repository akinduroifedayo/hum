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
  readAuditTrail,
  removeRecord,
  type Site,
  updateRecord,
  withActor,
} from "../src/records.ts";
import { dropDatabase, freshDatabase } from "../src/testing.ts";

const PLANNER = "person:pat-planner";
const STOREKEEPER = "person:sam-storekeeper";

interface Location extends RecordFields {
  site_id: string;
  parent_id: string | null;
  name: string;
  code: string;
}
interface Asset extends RecordFields {
  site_id: string;
  location_id: string;
  parent_id: string | null;
  asset_type_id: string | null;
  name: string;
  code: string;
  state: string;
  make: string | null;
  model: string | null;
  serial_number: string | null;
  installed_on: string | null;
  field_values: Record<string, unknown>;
}

const refused = (promise: Promise<unknown>, message: string) =>
  assert.rejects(promise, (err: Error) => {
    assert.equal(err.message, message);
    return true;
  });

describe("assets in the trees: the database's place rules (#70)", () => {
  let pool: pg.Pool;
  let appPool: pg.Pool;
  let close = async () => {};
  let org: Organisation;
  let north: Site;
  let south: Site;
  let siteCount = 0;

  const write = <T>(fn: (tx: ActorTx) => Promise<T>, actor = PLANNER) =>
    withActor(appPool, actor, fn);
  const place = (on: Site, name: string, parent: string | null = null) =>
    write((tx) =>
      createRecord<Location>(tx, "location", {
        site_id: on.id,
        parent_id: parent,
        name,
      }),
    );
  const addAsset = (
    on: Site,
    location: { id: string },
    fields: Record<string, unknown> = {},
    actor = PLANNER,
  ) =>
    write(
      (tx) =>
        createRecord<Asset>(tx, "asset", {
          site_id: on.id,
          location_id: location.id,
          name: "Sample asset",
          ...fields,
        }),
      actor,
    );
  const change = (id: string, changes: Record<string, unknown>) =>
    write((tx) => updateRecord<Asset>(tx, "asset", id, changes));
  const asJson = async (table: string, id: string) =>
    (
      await appPool.query<{ row: Record<string, unknown> }>(
        `SELECT to_jsonb(t) AS row FROM ${table} t WHERE id = $1`,
        [id],
      )
    ).rows[0]?.row;

  before(async () => {
    ({ pool, appPool, close } = await freshDatabase());
    org = await write((tx) =>
      createRecord<Organisation>(tx, "organisation", {
        name: "Example Foods Ltd",
      }),
    );
    const site = (name: string) =>
      write((tx) =>
        createRecord<Site>(tx, "site", {
          organisation_id: org.id,
          name,
          code: `A${++siteCount}`,
          time_zone: "Europe/Berlin",
          currency: "EUR",
        }),
      );
    north = await site("North Plant");
    south = await site("South Plant");
  });
  after(() => close());

  it("an asset sits in a live location of its own site", async () => {
    const southHall = await place(south, "South Hall");
    await refused(addAsset(north, southHall), "asset_location_other_site");
    await refused(
      addAsset(north, { id: crypto.randomUUID() }),
      "asset_location_missing",
    );
    const gone = await place(north, "Old store");
    await write((tx) => removeRecord(tx, "location", gone.id));
    await refused(addAsset(north, gone), "asset_location_missing");
  });

  it("a parent asset is live, not Retired, at the same site and in the same location", async () => {
    const hall = await place(north, "Hall 2");
    const yard = await place(north, "Yard");
    const southHall = await place(south, "South Hall 2");
    const southPump = await addAsset(south, southHall);
    await refused(
      addAsset(north, hall, { parent_id: southPump.id }),
      "asset_parent_other_site",
    );
    const yardPump = await addAsset(north, yard);
    await refused(
      addAsset(north, hall, { parent_id: yardPump.id }),
      "asset_parent_other_location",
    );
    await refused(
      addAsset(north, hall, { parent_id: crypto.randomUUID() }),
      "asset_parent_missing",
    );
    const old = await addAsset(north, hall);
    await change(old.id, { state: "retired" });
    await refused(
      addAsset(north, hall, { parent_id: old.id }),
      "asset_parent_retired",
    );
    const removed = await addAsset(north, hall);
    await write((tx) => removeRecord(tx, "asset", removed.id));
    await refused(
      addAsset(north, hall, { parent_id: removed.id }),
      "asset_parent_missing",
    );
  });

  it("a tree moves whole: a child stays in its parent's location and never under itself (#71)", async () => {
    const hall = await place(north, "Hall 3");
    const other = await place(north, "Hall 4");
    const motor = await addAsset(north, hall);
    const gearbox = await addAsset(north, hall, { parent_id: motor.id });
    const shaft = await addAsset(north, hall, { parent_id: gearbox.id });
    await refused(
      change(gearbox.id, { location_id: other.id }),
      "asset_parent_other_location",
    );
    await refused(
      change(motor.id, { location_id: other.id }),
      "asset_parent_other_location",
    );
    await refused(
      change(motor.id, { parent_id: shaft.id }),
      "asset_move_cycle",
    );
    await refused(
      change(motor.id, { parent_id: motor.id }),
      "asset_move_cycle",
    );
    const elsewhere = await place(south, "South hall");
    await refused(
      change(motor.id, { location_id: elsewhere.id }),
      "asset_location_other_site",
    );
    const stored = await asJson("asset", gearbox.id);
    assert.equal(stored?.location_id, hall.id);
    assert.equal(stored?.parent_id, motor.id);

    // Moved together in one change, the tree stands.
    await write(async (tx) => {
      for (const id of [motor.id, gearbox.id, shaft.id])
        await updateRecord(tx, "asset", id, { location_id: other.id });
    });
    assert.equal((await asJson("asset", shaft.id))?.location_id, other.id);
    await change(gearbox.id, { parent_id: null });
    assert.equal((await asJson("asset", gearbox.id))?.parent_id, null);
  });

  it("nothing in use sits under a Retired asset; a Retired one only travels with its parent (#71)", async () => {
    const hall = await place(north, "Hall 10");
    const other = await place(north, "Hall 11");
    const press = await addAsset(north, hall);
    const die = await addAsset(north, hall, { parent_id: press.id });
    await refused(
      change(press.id, { state: "retired" }),
      "asset_children_in_use",
    );
    await change(die.id, { state: "retired" });
    await refused(change(die.id, { parent_id: null }), "asset_retired");
    await refused(change(die.id, { state: "in_service" }), "asset_retired");
    // Its parent moves; the Retired child keeps its place in the tree.
    await write(async (tx) => {
      await updateRecord(tx, "asset", press.id, { location_id: other.id });
      await updateRecord(tx, "asset", die.id, { location_id: other.id });
    });
    assert.equal((await asJson("asset", die.id))?.location_id, other.id);
    await change(press.id, { state: "retired" });
    await refused(
      change(die.id, { state: "in_storage" }),
      "asset_parent_retired",
    );
    await refused(
      change(press.id, { state: "in_storage", location_id: hall.id }),
      "asset_retired",
    );
    await change(press.id, { state: "in_storage" });
    await change(die.id, { state: "in_storage" });
    assert.equal((await asJson("asset", die.id))?.state, "in_storage");
  });

  it("never creates a Retired asset; its fields cannot change and it cannot be removed", async () => {
    const hall = await place(north, "Hall 5");
    await refused(
      addAsset(north, hall, { state: "retired" }),
      "asset_created_retired",
    );
    const stored = await addAsset(north, hall, { state: "in_storage" });
    assert.equal(stored.state, "in_storage");
    const old = await addAsset(north, hall, { make: "Acme" });
    await change(old.id, { state: "retired" });
    for (const edit of [
      { name: "Renamed" },
      { make: "Other" },
      { model: "X1" },
      { serial_number: "SN-1" },
      { installed_on: "2024-01-01" },
    ])
      await refused(change(old.id, edit), "asset_retired");
    await refused(
      change(old.id, { state: "in_storage", name: "Renamed on restore" }),
      "asset_retired",
    );
    await refused(
      write((tx) => removeRecord(tx, "asset", old.id)),
      "asset_retired",
    );
  });

  it("assets nest six levels deep in one location", async () => {
    const line = await place(north, "Line 6");
    let parent: Asset | null = null;
    const chain: Asset[] = [];
    for (let level = 1; level <= 6; level++) {
      parent = await addAsset(north, line, {
        name: `Level ${level}`,
        parent_id: parent?.id ?? null,
      });
      chain.push(parent);
    }
    const depth = await appPool.query<{ depth: number }>(
      `WITH RECURSIVE up AS (
         SELECT id, parent_id, 1 AS depth FROM asset WHERE id = $1
         UNION ALL
         SELECT a.id, a.parent_id, up.depth + 1 FROM asset a JOIN up ON a.id = up.parent_id)
       SELECT max(depth)::int AS depth FROM up`,
      [chain[5]?.id],
    );
    assert.equal(depth.rows[0]?.depth, 6);
    assert.ok(chain.every((a) => a.location_id === line.id));
  });

  it("a location holding a live asset is not removed", async () => {
    const room = await place(north, "Room 7");
    const asset = await addAsset(north, room);
    await refused(
      write((tx) => removeRecord(tx, "location", room.id)),
      "location_not_empty",
    );
    await write((tx) => removeRecord(tx, "asset", asset.id));
    await write((tx) => removeRecord(tx, "location", room.id));
  });

  it("assigns the next AST code per site, ignores a sent one, and counts edited codes", async () => {
    const east = await write((tx) =>
      createRecord<Site>(tx, "site", {
        organisation_id: org.id,
        name: "East Plant",
        code: `A${++siteCount}`,
        time_zone: "Europe/Berlin",
        currency: "EUR",
      }),
    );
    const bay = await place(east, "Bay 1");
    const first = await addAsset(east, bay, { code: "MINE-1" });
    const second = await addAsset(east, bay);
    assert.equal(first.code, "AST-0001");
    assert.equal(second.code, "AST-0002");
    await change(first.id, { code: "AST-0042" });
    assert.equal((await addAsset(east, bay)).code, "AST-0043");
    await refused(change(second.id, { code: "AST-0042" }), "code_taken");
    await refused(change(second.id, { code: "ast-0044" }), "code_invalid");
  });

  it("writes the exact before and after, with the actor, for a create and an edit", async () => {
    const hall = await place(north, "Hall 8");
    const made = await addAsset(
      north,
      hall,
      { name: "Feed pump", make: "Acme", installed_on: "2023-05-04" },
      STOREKEEPER,
    );
    const afterCreate = await asJson("asset", made.id);
    await change(made.id, { model: "P-200", make: null });
    const afterEdit = await asJson("asset", made.id);

    const trail = await readAuditTrail(pool, "asset", made.id);
    assert.deepEqual(
      trail.map((e) => [e.action, e.created_by, e.site_id]),
      [
        ["create", STOREKEEPER, north.id],
        ["update", PLANNER, north.id],
      ],
    );
    assert.equal(trail[0]?.before_value, null);
    assert.deepEqual(trail[0]?.after_value, afterCreate);
    assert.deepEqual(trail[1]?.before_value, afterCreate);
    assert.deepEqual(trail[1]?.after_value, afterEdit);
    assert.deepEqual(afterEdit?.field_versions, { make: 2, model: 2 });
    assert.equal(afterEdit?.make, null);
    assert.equal(afterEdit?.model, "P-200");
  });

  it("refuses nameplate text that isn't trimmed, and a blank one: blank is null", async () => {
    const hall = await place(north, "Hall 9");
    for (const make of [" Acme", "", "x".repeat(201)])
      await assert.rejects(addAsset(north, hall, { make }), {
        code: "23514",
      });
    const ok = await addAsset(north, hall, { make: "x".repeat(200) });
    assert.equal(ok.make?.length, 200);
  });
});

describe("assets made before #70 move to an Unplaced assets location", () => {
  let pool: pg.Pool;
  let close = async () => {};

  before(async () => {
    ({ pool, close } = await freshDatabase());
  });
  after(() => close());

  it("an asset made under 0009 survives 0010 in its site's Unplaced assets location, from system:migration", async () => {
    const url = new URL(pool.options.connectionString as string);
    const name = `${url.pathname.slice(1)}_upgrade`;
    await pool.query(`CREATE DATABASE ${name}`);
    url.pathname = `/${name}`;
    const old = new pg.Pool({ connectionString: url.toString() });
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-migrations-"));
    try {
      for (const file of fs.readdirSync(migrationsDir))
        if (file < "0010")
          fs.copyFileSync(path.join(migrationsDir, file), path.join(dir, file));
      await migrate(old, dir);
      const before = await withActor(old, PLANNER, async (tx) => {
        const org = await createRecord<Organisation>(tx, "organisation", {
          name: "Older Works",
        });
        const site = (name: string, code: string) =>
          createRecord<Site>(tx, "site", {
            organisation_id: org.id,
            name,
            code,
            time_zone: "UTC",
            currency: "USD",
          });
        const west = await site("West Plant", "W1");
        const quiet = await site("Quiet Plant", "Q1");
        const east = await site("East Plant", "E1");
        await createRecord<Asset>(tx, "asset", {
          site_id: east.id,
          name: "Old dryer",
        });
        const decoy = await createRecord<Location>(tx, "location", {
          site_id: west.id,
          name: "Unplaced assets",
        });
        const asset = (name: string) =>
          createRecord<Asset>(tx, "asset", { site_id: west.id, name });
        const live = await asset("Old compressor");
        const retired = await asset("Old boiler");
        await updateRecord(tx, "asset", retired.id, { state: "retired" });
        const removed = await asset("Old fan");
        await removeRecord(tx, "asset", removed.id);
        return {
          west,
          quiet,
          east,
          decoy,
          ids: [live.id, retired.id, removed.id],
        };
      });
      const rowsBefore = await old.query<Asset>(
        "SELECT * FROM asset WHERE site_id=$1 ORDER BY code",
        [before.west.id],
      );

      for (const file of fs.readdirSync(migrationsDir))
        if (file >= "0010" && file < "0049")
          fs.copyFileSync(path.join(migrationsDir, file), path.join(dir, file));
      assert.equal((await migrate(old, dir))[0], "0010_assets.sql");
      const renamedBeforeUpgrade = (
        await old.query<Location>("SELECT * FROM location WHERE site_id=$1", [
          before.east.id,
        ])
      ).rows[0];
      assert.ok(renamedBeforeUpgrade);
      await withActor(old, PLANNER, async (tx) => {
        await updateRecord(tx, "location", renamedBeforeUpgrade.id, {
          name: "Unplaced assets",
        });
        await updateRecord(tx, "location", renamedBeforeUpgrade.id, {
          name: "Relocate later",
        });
        await updateRecord(tx, "location", renamedBeforeUpgrade.id, {
          name: "Unplaced assets",
        });
      });
      await migrate(old);
      assert.equal(
        (
          await old.query("SELECT name_message_key FROM location WHERE id=$1", [
            renamedBeforeUpgrade.id,
          ])
        ).rows[0]?.name_message_key,
        null,
      );
      assert.equal(
        (
          await old.query("SELECT id FROM location WHERE site_id=$1", [
            before.quiet.id,
          ])
        ).rowCount,
        0,
      );

      const places = await old.query<
        Location & { by: string; name_message_key: string | null }
      >(
        `SELECT l.*, a.created_by AS by FROM location l
         JOIN audit_entry a ON a.record_id = l.id AND a.action = 'create'
         WHERE l.name = 'Unplaced assets' AND l.id <> $1 AND l.site_id=$2`,
        [before.decoy.id, before.west.id],
      );
      assert.equal(
        places.rows.length,
        1,
        "one location, only where assets were",
      );
      const unplaced = places.rows[0] as Location & {
        by: string;
        name_message_key: string | null;
      };
      assert.equal(unplaced.site_id, before.west.id);
      assert.equal(unplaced.parent_id, null);
      assert.equal(unplaced.by, "system:migration");
      assert.equal(unplaced.name_message_key, "session.records.unplacedAssets");
      const history = await old.query(
        `SELECT hum_legacy_unplaced_key(after_value) AS key FROM audit_entry
         WHERE table_name = 'location' AND record_id = $1 ORDER BY id`,
        [renamedBeforeUpgrade.id],
      );
      assert.deepEqual(
        history.rows.map((entry) => entry.key),
        ["session.records.unplacedAssets", null, null, null],
      );
      const lookalike = await old.query(
        "SELECT name_message_key FROM location WHERE id = $1",
        [before.decoy.id],
      );
      assert.equal(lookalike.rows[0]?.name_message_key, null);
      await withActor(old, PLANNER, async (tx) => {
        await updateRecord(tx, "location", unplaced.id, {
          name: "Awaiting placement",
        });
        await updateRecord(tx, "location", unplaced.id, {
          name: "Unplaced assets",
        });
      });
      const renamed = await old.query(
        "SELECT name_message_key FROM location WHERE id = $1",
        [unplaced.id],
      );
      assert.equal(renamed.rows[0]?.name_message_key, null);
      assert.equal(unplaced.code, "LOC-0002");

      const rowsAfter = await old.query<Asset>(
        "SELECT * FROM asset WHERE site_id=$1 ORDER BY code",
        [before.west.id],
      );
      assert.equal(rowsAfter.rows.length, 3, "nothing deleted");
      for (const [i, row] of rowsAfter.rows.entries()) {
        const was = rowsBefore.rows[i] as Asset;
        assert.equal(row.id, was.id);
        assert.equal(row.location_id, unplaced.id);
        assert.equal(row.parent_id, null);
        assert.deepEqual(
          [row.name, row.code, row.state, row.deleted_at],
          [was.name, was.code, was.state, was.deleted_at],
        );
      }
      for (const id of before.ids) {
        const trail = await readAuditTrail(old, "asset", id);
        const last = trail.at(-1);
        assert.equal(last?.created_by, "system:migration");
        assert.equal(last?.before_value?.location_id, null);
        assert.equal(last?.after_value.location_id, unplaced.id);
      }
    } finally {
      await old.end();
      fs.rmSync(dir, { recursive: true, force: true });
      await dropDatabase(pool, name);
    }
  });
});
