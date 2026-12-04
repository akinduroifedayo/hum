import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type pg from "pg";
import {
  type ActorTx,
  createRecord,
  type Organisation,
  type RecordFields,
  removeRecord,
  restoreRecord,
  type Site,
  updateRecord,
  withActor,
} from "../src/records.ts";
import { freshDatabase } from "../src/testing.ts";

// Invented sample data only.
const PLANNER = "person:pat-planner";

interface Location extends RecordFields {
  site_id: string;
  parent_id: string | null;
  name: string;
  code: string;
}

describe("location tree rules hold for every writer", () => {
  let pool: pg.Pool;
  let appPool: pg.Pool;
  let close = async () => {};
  let north: Site;
  let south: Site;

  const write = <T>(fn: (tx: ActorTx) => Promise<T>) =>
    withActor(appPool, PLANNER, fn);
  const add = (site: Site, name: string, parent: string | null = null) =>
    write((tx) =>
      createRecord<Location>(tx, "location", {
        site_id: site.id,
        parent_id: parent,
        name,
      }),
    );
  const move = (id: string, parent: string | null) =>
    write((tx) =>
      updateRecord<Location>(tx, "location", id, { parent_id: parent }),
    );
  const parentOf = async (id: string) =>
    (
      await appPool.query<{ parent_id: string | null }>(
        "SELECT parent_id FROM location WHERE id = $1",
        [id],
      )
    ).rows[0]?.parent_id;

  let org: Organisation;
  let siteCount = 0;
  const site = (name: string) =>
    withActor(pool, PLANNER, (tx) =>
      createRecord<Site>(tx, "site", {
        organisation_id: org.id,
        name,
        code: `S${++siteCount}`,
        time_zone: "Europe/Berlin",
        currency: "EUR",
      }),
    );

  before(async () => {
    ({ pool, appPool, close } = await freshDatabase());
    org = await withActor(pool, PLANNER, (tx) =>
      createRecord<Organisation>(tx, "organisation", {
        name: "Example Foods Ltd",
      }),
    );
    north = await site("North Plant");
    south = await site("South Plant");
  });
  after(() => close());

  it("refuses moving a location under itself or under its own descendant", async () => {
    const hall = await add(north, "Hall 1");
    const line = await add(north, "Line 1", hall.id);
    const cell = await add(north, "Cell 1", line.id);
    await assert.rejects(move(hall.id, hall.id), {
      code: "P0001",
      message: "location_cycle",
    });
    await assert.rejects(move(hall.id, cell.id), {
      code: "P0001",
      message: "location_cycle",
    });
    assert.equal(await parentOf(hall.id), null);
    await move(cell.id, null);
    await move(hall.id, cell.id);
    assert.equal(await parentOf(hall.id), cell.id);
  });

  it("refuses a parent in another site, a missing parent and a removed one", async () => {
    const southHall = await add(south, "South Hall");
    await assert.rejects(add(north, "Stray", southHall.id), {
      message: "location_parent_other_site",
    });
    const room = await add(north, "Room 1");
    await assert.rejects(move(room.id, southHall.id), {
      message: "location_parent_other_site",
    });
    await assert.rejects(
      add(north, "Orphan", "00000000-0000-4000-8000-000000000000"),
      {
        message: "location_parent_missing",
      },
    );
    const gone = await add(north, "Old store");
    await write((tx) => removeRecord(tx, "location", gone.id));
    await assert.rejects(move(room.id, gone.id), {
      message: "location_parent_missing",
    });
    assert.equal(await parentOf(room.id), null);
  });

  it("keeps a location in its site", async () => {
    const room = await add(north, "Room 2");
    await assert.rejects(
      write((tx) =>
        updateRecord(tx, "location", room.id, { site_id: south.id }),
      ),
      { message: "location_site_fixed" },
    );
  });

  it("refuses removing a location with a live child, and allows it once empty", async () => {
    const area = await add(north, "Packing");
    const line = await add(north, "Packing line", area.id);
    await assert.rejects(
      write((tx) => removeRecord(tx, "location", area.id)),
      { message: "location_not_empty" },
    );
    await write((tx) => removeRecord(tx, "location", line.id));
    const removed = await write((tx) =>
      removeRecord<Location>(tx, "location", area.id),
    );
    assert.notEqual(removed.deleted_at, null);
    await assert.rejects(
      write((tx) => restoreRecord(tx, "location", line.id)),
      { message: "location_parent_missing" },
    );
  });

  it("refuses a blank or untrimmed name, and one past 200 characters", async () => {
    const nameAtLimit = "🔧".repeat(200);
    for (const name of [
      "",
      " Hall",
      "\t",
      "\tHall",
      "\u00a0",
      "Hall\u2003",
      "\ufeffHall",
      "🔧".repeat(201),
    ])
      await assert.rejects(add(north, name), { code: "23514" });
    assert.equal((await add(north, nameAtLimit)).name, nameAtLimit);
    const nameWithInternalWhitespace = "Hall\tA\u00a0West";
    assert.equal(
      (await add(north, nameWithInternalWhitespace)).name,
      nameWithInternalWhitespace,
    );
  });

  it("judges concurrent crossing moves one at a time, so no cycle forms", async () => {
    for (let round = 0; round < 20; round++) {
      const a = await add(north, `A${round}`);
      const b = await add(north, `B${round}`);
      const results = await Promise.allSettled([
        move(a.id, b.id),
        move(b.id, a.id),
      ]);
      assert.deepEqual(
        results.map((r) => r.status).sort(),
        ["fulfilled", "rejected"],
        `round ${round}`,
      );
      const parents = [await parentOf(a.id), await parentOf(b.id)];
      assert.ok(
        parents.includes(null),
        `round ${round}: one stays at the site`,
      );
    }
  });

  it("gives each new location the next code in its own site", async () => {
    const east = await site("East Plant");
    const west = await site("West Plant");
    const codes: string[] = [];
    for (const [where, name] of [
      [east, "E1"],
      [east, "E2"],
      [west, "W1"],
      [east, "E3"],
    ] as const)
      codes.push((await add(where, name)).code);
    assert.deepEqual(codes, ["LOC-0001", "LOC-0002", "LOC-0001", "LOC-0003"]);
  });

  it("replaces a code sent with an insert", async () => {
    const plant = await site("Code Plant");
    const made = await write((tx) =>
      createRecord<Location>(tx, "location", {
        site_id: plant.id,
        parent_id: null,
        name: "Dock",
        code: "LOC-0500",
      }),
    );
    assert.equal(made.code, "LOC-0001");
  });

  it("keeps the code through renames and moves; an edited one stays unique in the site", async () => {
    const plant = await site("Keep Plant");
    const hall = await add(plant, "Hall");
    const room = await add(plant, "Room");
    await write((tx) =>
      updateRecord(tx, "location", room.id, {
        name: "Room A",
        parent_id: hall.id,
      }),
    );
    let row = await appPool.query<{ code: string }>(
      "SELECT code FROM location WHERE id = $1",
      [room.id],
    );
    assert.equal(row.rows[0]?.code, "LOC-0002");
    await write((tx) =>
      updateRecord(tx, "location", room.id, { code: "LOC-0009" }),
    );
    await assert.rejects(
      write((tx) =>
        updateRecord(tx, "location", hall.id, { code: "LOC-0009" }),
      ),
      { code: "P0001", message: "code_taken" },
    );
    await assert.rejects(
      write((tx) =>
        updateRecord(tx, "location", hall.id, { code: "AST-0001" }),
      ),
      { code: "P0001", message: "code_invalid" },
    );
    assert.equal((await add(plant, "Yard")).code, "LOC-0010");
    row = await appPool.query<{ code: string }>(
      "SELECT code FROM location WHERE id = $1",
      [room.id],
    );
    assert.equal(row.rows[0]?.code, "LOC-0009");
  });

  it("counts past 9999 and skips codes that aren't LOC-<number>", async () => {
    const plant = await site("Big Plant");
    // Codes a person's edit (#73) could leave, written past the triggers.
    const client = await pool.connect();
    try {
      await client.query("SET session_replication_role = replica");
      for (const code of ["LOC-9999", "LOC-20000X", "DOCK-50000", "loc-30000"])
        await client.query(
          "INSERT INTO location (site_id, name, code) VALUES ($1, $2, $2)",
          [plant.id, code],
        );
    } finally {
      await client.query("RESET session_replication_role");
      client.release();
    }
    assert.equal((await add(plant, "Next")).code, "LOC-10000");
    assert.equal((await add(plant, "After")).code, "LOC-10001");
  });
});
