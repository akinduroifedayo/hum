import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { after, before, beforeEach, describe, it } from "node:test";
import {
  type ActorTx,
  createRecord,
  removeRecord,
  type Site,
  setAuditContext,
  updateRecord,
  withActor,
} from "@hum/db";
import { type ImportTable, readImportCsv } from "@hum/session";
import type { Pool } from "pg";
import { type HeldRoles, rolesAt } from "../src/access.ts";
import {
  type Place,
  type PlannedPart,
  placeKey,
  planPartImport,
} from "../src/import-parts.ts";
import {
  PART_DEPENDENTS,
  type PartImportRefusal,
  PartImportRefused,
  previewPartImportUndo,
  type RemovedRecord,
  readPartSite,
  undoPartImport,
  writePartImport,
} from "../src/import-parts-store.ts";
import { createOpeningBalancesService } from "../src/opening-balances.ts";
import { parsePartMovement } from "../src/part-movement-input.ts";
import {
  applyPartMovement,
  createPartMovementsService,
} from "../src/part-movements.ts";
import { createPmsService } from "../src/pms.ts";
import { stockLedger } from "../src/stock-ledger.ts";
import { cancelWorkOrder, insertWorkOrder } from "../src/work-orders.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

// #1482: a planned parts import, written and undone against real PostgreSQL.

const FILE = "atlas-part.csv";
const ADMIN: HeldRoles = { company: "Admin", site: [] };

const atlas = readImportCsv(
  readFileSync(new URL(`./import-fixtures/${FILE}`, import.meta.url)),
) as ImportTable;
const FIELDS = {
  Name: "name",
  Quantity: "quantity",
  Cost: "unit_cost",
} as const;

const refusedWith = (code: PartImportRefusal["code"]) => (err: unknown) =>
  err instanceof PartImportRefused && err.refusal.code === code;

const refusal = (expected: PartImportRefusal) => (err: unknown) => {
  if (!(err instanceof PartImportRefused)) throw err;
  assert.deepEqual(err.refusal, expected);
  return true;
};

describe("writing and undoing a parts import (#1482)", () => {
  let h: SyncHarness;
  let importer: string;
  let site: Site;
  let place: Place;

  /** Every row and count an import or its undo could change here. */
  const state = async () =>
    (
      await h.pool.query(
        `SELECT
          (SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM part t WHERE site_id = $1) AS parts,
          (SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM part_bin t WHERE site_id = $1) AS bins,
          (SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM part_site_cost t WHERE site_id = $1) AS books,
          (SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM part_opening_balance t WHERE site_id = $1) AS openings,
          (SELECT count(*) FROM hum_event) AS events,
          (SELECT count(*) FROM audit_entry WHERE site_id = $1) AS audit`,
        [site.id],
      )
    ).rows[0];

  /** The live stock at the site, as a storekeeper would list it. */
  const stock = async () =>
    (
      await h.pool.query(
        `SELECT p.name, p.stock_unit, b.on_hand::float AS on_hand,
                c.stock_value::float AS value, o.source_ref, o.batch_id
         FROM part p
         LEFT JOIN part_bin b ON b.part_id = p.id AND b.deleted_at IS NULL
         LEFT JOIN part_site_cost c ON c.part_id = p.id AND c.deleted_at IS NULL
         LEFT JOIN part_opening_balance o ON o.part_id = p.id AND o.deleted_at IS NULL
         WHERE p.site_id = $1 AND p.deleted_at IS NULL ORDER BY p.name`,
        [site.id],
      )
    ).rows;

  const newBin = (siteId: string) =>
    withActor(h.pool, h.admin, async (tx): Promise<Place> => {
      const room = await createRecord(tx, "storeroom", {
        site_id: siteId,
        name: "Main store",
      });
      const bin = await createRecord(tx, "storeroom_bin", {
        site_id: siteId,
        storeroom_id: room.id,
        name: "A-01",
      });
      return { storeroom_id: room.id, bin_id: bin.id };
    });

  const plan = async (choice: Place | null, table = atlas) =>
    planPartImport(
      [
        {
          name: FILE,
          table,
          mapping: {
            columns: table.headers.map(
              (header) => FIELDS[header as keyof typeof FIELDS] ?? null,
            ),
            identify: table.headers.includes("ID")
              ? table.headers.indexOf("ID")
              : null,
          },
        },
      ],
      await readPartSite(h.appPool, site.id),
      {
        places: new Map(
          choice ? [[placeKey({ storeroom: "", bin: "" }), choice]] : [],
        ),
        stock_unit: choice && "each",
      },
    );

  /** Runs one step of the import as the Admin, attributed to its batch. */
  const asImport = <T>(
    batchId: string,
    step: (tx: ActorTx) => Promise<T>,
    pool: Pool = h.appPool,
  ) =>
    withActor(pool, importer, async (tx) => {
      const role = { role: "Admin", company: true };
      await setAuditContext(tx, {
        role,
        source: {
          kind: "import",
          id: batchId,
          name: FILE,
          by: { personId: importer, role },
        },
      });
      return step(tx);
    });

  const write = (batchId: string, records: readonly PlannedPart[]) =>
    asImport(batchId, (tx) =>
      writePartImport(tx, ADMIN, site.id, batchId, records),
    );

  /** Stands in for the import's common writer: removes what is still there. */
  async function removeListed(tx: ActorTx, listed: readonly RemovedRecord[]) {
    for (const { table, id } of listed) {
      const live = await tx.client.query(
        `SELECT 1 FROM ${table} WHERE id = $1 AND deleted_at IS NULL`,
        [id],
      );
      if (!live.rowCount) continue;
      // Hum refuses to remove any work order today, so the trigger steps aside.
      const rule = "TRIGGER hum_a_work_order_rules";
      if (table === "work_order")
        await tx.client.query(`ALTER TABLE work_order DISABLE ${rule}`);
      await removeRecord(tx, table, id);
      if (table === "work_order")
        await tx.client.query(`ALTER TABLE work_order ENABLE ${rule}`);
    }
  }
  const undo = (
    batchId: string,
    partIds: readonly string[],
    removing: readonly RemovedRecord[] = [],
    removeOthers = (tx: ActorTx) => removeListed(tx, removing),
  ) =>
    asImport(
      batchId,
      (tx) =>
        undoPartImport(tx, ADMIN, site.id, { batchId, partIds, removing }, () =>
          removeOthers(tx),
        ),
      removing.length ? h.pool : h.appPool,
    );
  const neverCalled = async () => assert.fail("removeOthers was called");
  const nothingElse = async () => {};

  /** A digest of every table, so nothing can change unseen. */
  async function everything() {
    const tables = await h.pool.query<{ name: string }>(
      "SELECT quote_ident(tablename) AS name FROM pg_tables WHERE schemaname = 'public'",
    );
    const { rows } = await h.pool.query<{ name: string; digest: string }>(
      tables.rows
        .map(
          ({ name }) =>
            `SELECT '${name}' AS name, md5(coalesce(string_agg(t::text, '|' ORDER BY t::text), '')) AS digest FROM ${name} t`,
        )
        .join(" UNION ALL "),
    );
    return Object.fromEntries(rows.map(({ name, digest }) => [name, digest]));
  }

  const linkTo = async (tx: ActorTx, partIds: readonly string[]) =>
    JSON.stringify(
      (
        await tx.client.query(
          `SELECT id AS part_id, code AS part_code, name, stock_unit, 1 AS quantity
           FROM part WHERE id = ANY ($1::uuid[]) ORDER BY id`,
          [partIds],
        )
      ).rows,
    );

  async function newAsset(tx: ActorTx) {
    const location = await createRecord(tx, "location", {
      site_id: site.id,
      name: "Sample line",
    });
    return createRecord(tx, "asset", {
      site_id: site.id,
      location_id: location.id,
      name: "Sample pump",
    });
  }

  const newPm = async (
    tx: ActorTx,
    assetId: string,
    partIds: readonly string[],
  ): Promise<RemovedRecord> => {
    const { id } = await createRecord(tx, "pm", {
      site_id: site.id,
      asset_id: assetId,
      title: "Check the seal",
      interval_days: 10,
      start_on: "2028-02-20",
      lead_days: 4,
      parts: await linkTo(tx, partIds),
    });
    return { table: "pm", id };
  };

  /** An open order of the PM, planning a part, some of it with no bin. */
  async function newOrder(
    tx: ActorTx,
    assetId: string,
    pmId: string,
    partIds: readonly string[],
  ): Promise<RemovedRecord> {
    const found = await tx.client.query<{ version: string; location: string }>(
      `SELECT v.id AS version, a.location_id AS location
       FROM pm_version v, asset a WHERE v.pm_id = $1 AND a.id = $2`,
      [pmId, assetId],
    );
    const { version = "", location = "" } = found.rows[0] ?? {};
    const parts = await linkTo(tx, partIds);
    const { id } = await insertWorkOrder(
      tx,
      tx.actor,
      site.id,
      {
        asset_id: assetId,
        location_id: location,
        title: "Check the seal",
        work_type: "preventive",
        sub_type_id: null,
        description: null,
        estimated_hours: null,
        urgency: "normal",
      },
      null,
      {
        pm_id: pmId,
        pm_cycle_index: 1,
        pm_due_on: "2028-02-20",
        pm_version: 1,
        pm_version_id: version,
        pm_tolerance_days: 1,
        planned_parts: parts,
        crew_id: null,
      },
    );
    await updateRecord(tx, "work_order", id, { pm_unplaced_parts: parts });
    return { table: "work_order", id };
  }

  /** One batch with two parts, a PM listing the first and an order planning it. */
  async function mixed() {
    const batch = await imported();
    const made = await asImport(batch.batchId, async (tx) => {
      const asset = await newAsset(tx);
      const pm = await newPm(tx, asset.id, [batch.first]);
      return {
        asset: asset.id,
        pm,
        order: await newOrder(tx, asset.id, pm.id, [batch.first]),
      };
    });
    return { ...batch, ...made, removing: [made.pm, made.order] };
  }

  /** A PM the Admin makes on the PM screen. */
  const personsPm = async (
    assetId: string,
    partId: string,
    within?: { tx: ActorTx; id: string },
  ) => {
    const saved = await createPmsService(h.appPool).save(
      importer,
      site.id,
      null,
      {
        asset_id: assetId,
        title: "Replace the seal",
        interval_days: 30,
        start_on: "2028-03-01",
        lead_days: 4,
        parts: [{ part_id: partId, quantity: 1 }],
      },
      within,
    );
    return saved;
  };
  const savedPm = async (assetId: string, partId: string) => {
    const saved = await personsPm(assetId, partId);
    assert.ok("pm" in saved, JSON.stringify(saved));
    return { table: "pm" as const, id: saved.pm.id };
  };

  const link = (part_id: string, { table, id }: RemovedRecord) => ({
    part_id,
    kind: table,
    table,
    record_ids: [id],
  });

  async function imported(sourceIds?: readonly string[]) {
    const batchId = randomUUID();
    const table = sourceIds && {
      ...atlas,
      rows: atlas.rows.slice(0, sourceIds.length).map((row, i) => ({
        ...row,
        cells: row.cells.with(atlas.headers.indexOf("ID"), sourceIds[i] ?? ""),
      })),
    };
    const written = await write(batchId, (await plan(place, table)).records);
    const ids = written.map(({ part_id }) => part_id);
    const [first = "", second = ""] = ids;
    const bins = await h.pool.query<{ id: string }>(
      "SELECT id FROM part_bin WHERE part_id = $1",
      [first],
    );
    return {
      siteId: site.id,
      batchId,
      written,
      ids,
      first,
      second,
      bin: bins.rows[0]?.id ?? "",
    };
  }

  const issueFrom = (bin: string) => {
    const input = parsePartMovement(randomUUID(), {
      part_bin_id: bin,
      quantity: 1,
      cost_centre: "Bench",
      reason: "Install",
    });
    assert.ok(input);
    return input;
  };

  /** Waits until a connection queues for a site's stock lock, or `work` ends without queueing. */
  async function queuedForStockLock(work: Promise<unknown>) {
    let ended = false;
    const end = () => {
      ended = true;
    };
    work.then(end, end);
    for (let tries = 0; tries < 200 && !ended; tries++) {
      const waiting = await h.pool.query(
        `SELECT 1 FROM pg_locks WHERE locktype = 'advisory' AND NOT granted
           AND database = (SELECT oid FROM pg_database WHERE datname = current_database())`,
      );
      if (waiting.rowCount) return;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    assert.fail("never waited for the site's stock lock");
  }

  before(async () => {
    h = await startSyncHarness();
    importer = await h.person("Example Importer", "Admin");
  });
  after(() => h.close());
  beforeEach(async () => {
    site = await h.createSite("North Mill", [importer], ["Storekeeper"]);
    place = await newBin(site.id);
  });

  it("writes nothing from the parts file until someone decides, even with exactly one bin", async () => {
    const untouched = await state();
    const { outcomes, records } = await plan(null);
    assert.deepEqual(
      outcomes.map(({ result }) => result),
      ["undecided", "undecided", "error"],
    );
    assert.deepEqual(await write(randomUUID(), records), []);
    assert.deepEqual(await state(), untouched);
  });

  it("creates the parts with their stock in the reviewed bin, quietly and as the import", async () => {
    const { events } = await state();
    const { batchId, written } = await imported();
    const entries = await h.pool.query(
      "SELECT id, part_id, source_ref FROM part_opening_balance WHERE site_id = $1 ORDER BY source_ref",
      [site.id],
    );
    assert.deepEqual(
      written,
      entries.rows.map((e, outcome) => ({
        outcome,
        source_id: e.source_ref,
        part_id: e.part_id,
        entry_id: e.id,
      })),
    );
    const row = { stock_unit: "each", batch_id: batchId };
    assert.deepEqual(await stock(), [
      { ...row, name: "Coil seal", on_hand: 8, value: 20, source_ref: "P1" },
      { ...row, name: "Shim ring", on_hand: 4, value: 0, source_ref: "P2" },
    ]);
    assert.equal((await state()).events, events);
    const audit = await h.pool.query(
      `SELECT DISTINCT source, source_id::text, actor_role FROM audit_entry
       WHERE site_id = $1 AND created_by = $2`,
      [site.id, importer],
    );
    assert.deepEqual(audit.rows, [
      { source: "import", source_id: batchId, actor_role: "Admin" },
    ]);
  });

  it("creates a part with no opening stock and no entry", async () => {
    const batchId = randomUUID();
    const table: ImportTable = {
      headers: ["ID", "Name", "Quantity", "Cost"],
      header_row: 1,
      rows: [
        { row: 2, cells: ["S1", "Sample gasket", "0", ""] },
        // The largest value one row can book.
        { row: 3, cells: ["S2", "Sample washer", "999999999", "999.9999"] },
        { row: 4, cells: ["S3", "Sample spring", "100000000", "10000"] },
      ],
    };
    const { outcomes, records } = await plan(place, table);
    assert.deepEqual(
      outcomes.map(({ result }) => result),
      ["new", "new", "error"],
    );
    const written = await write(batchId, records);
    assert.equal(written[0]?.entry_id, null);
    assert.ok(written[1]?.entry_id);
    assert.deepEqual(
      (await stock()).map(({ name, on_hand }) => [name, on_hand]),
      [
        ["Sample gasket", null],
        ["Sample washer", 999999999],
      ],
    );
    const ids = written.map(({ part_id }) => part_id);
    assert.equal((await undo(batchId, ids)).result, "undone");
    assert.deepEqual(await stock(), []);
  });

  it("books each stocked row of a file with no IDs, and undoes them", async () => {
    const batchId = randomUUID();
    const row = ["Sample gasket", "8", "2.50"];
    const { records } = await plan(place, {
      headers: ["Name", "Quantity", "Cost"],
      header_row: 1,
      rows: [
        { row: 2, cells: row },
        { row: 3, cells: row },
      ],
    });
    const written = await write(batchId, records);
    assert.ok(written.every((w) => w.source_id === null && w.entry_id));
    const booked = {
      name: "Sample gasket",
      stock_unit: "each",
      on_hand: 8,
      value: 20,
      source_ref: null,
      batch_id: batchId,
    };
    assert.deepEqual(await stock(), [booked, booked]);
    const undone = await undo(
      batchId,
      written.map(({ part_id }) => part_id),
    );
    assert.equal(undone.result === "undone" && undone.part_ids.length, 2);
    assert.deepEqual(await stock(), []);
  });

  it("refuses a chosen bin that is deleted, or on another site", async () => {
    const elsewhere = await newBin((await h.createSite("South Mill", [])).id);
    const { records } = await plan(place);
    await withActor(h.pool, h.admin, (tx) =>
      removeRecord(tx, "storeroom_bin", place.bin_id),
    );
    const untouched = await state();
    for (const choice of [place, elsewhere]) {
      const planned = await plan(choice);
      assert.deepEqual(planned.records, []);
      assert.deepEqual(
        planned.places.map((g) => g.state === "undecided" && g.problem),
        ["choice_refused"],
      );
    }
    for (const chosen of [place, elsewhere])
      await assert.rejects(
        write(
          randomUUID(),
          records.map((r) =>
            r.stock ? { ...r, stock: { ...r.stock, ...chosen } } : r,
          ),
        ),
        refusedWith("bin_gone"),
      );
    assert.deepEqual(await state(), untouched);
  });

  it("checks the plan only once it holds the site's stock lock", async () => {
    const { records } = await plan(place);
    const untouched = await state();
    let writing: Promise<unknown> = Promise.resolve();
    await withActor(h.pool, h.admin, async (tx) => {
      await stockLedger(tx).lockSites([site.id]);
      await removeRecord(tx, "storeroom_bin", place.bin_id);
      writing = write(randomUUID(), records);
      await queuedForStockLock(writing);
    });
    await assert.rejects(writing, refusedWith("bin_gone"));
    assert.deepEqual(
      { ...(await state()), audit: 0 },
      { ...untouched, audit: 0 },
    );
  });

  it("leaves no part behind when an ID is booked between the plan and the write", async () => {
    const { records } = await plan(place);
    const earlier = await withActor(h.pool, h.admin, (tx) =>
      createRecord(tx, "part", {
        organisation_id: site.organisation_id,
        site_id: site.id,
        name: "Drive belt",
        stock_unit: "each",
      }),
    );
    const posted = await createOpeningBalancesService({
      pool: h.appPool,
    }).postBatch(importer, site.id, {
      rows: [
        {
          source_ref: "P2",
          part_id: earlier.id,
          bin_id: place.bin_id,
          quantity: 3,
          unit_cost: 10,
        },
      ],
    });
    assert.ok(!("error" in posted));
    const untouched = await state();
    await assert.rejects(
      write(randomUUID(), records),
      (err) =>
        err instanceof PartImportRefused &&
        assert.deepEqual(err.refusal, {
          code: "source_id_taken",
          source_ids: ["P2"],
        }) === undefined,
    );
    assert.deepEqual(await state(), untouched);

    // Planned again, the booking alone doesn't prove the file means that part.
    const again = await plan(place);
    assert.deepEqual(
      again.outcomes.map((o) => (o.result === "error" ? o.reason : o.result)),
      [
        "new",
        { code: "source_id_booked", part_id: earlier.id },
        { code: "missing_cost" },
      ],
    );
    assert.deepEqual(
      again.records.map((r) => r.source_id),
      ["P1"],
    );
  });

  it("knows a part by the ID an earlier import gave it, and won't write that ID again", async () => {
    const fresh = await plan(place);
    const { first, second } = await imported();
    // Stands in for a batch: it can't hold the part kind before the wiring adds it.
    await withActor(h.pool, h.admin, async (tx) => {
      const batch = await createRecord(tx, "import_batch", {
        site_id: site.id,
        number: 1,
        kind: "location",
        file_name: FILE,
        headers: "[]",
        columns: "[]",
        digest: "0".repeat(64),
      });
      await tx.client.query(
        `INSERT INTO import_batch_row (site_id, batch_id, position, rows, source_id, name, result, record_id)
         VALUES ($1, $2, 0, '[2]', 'OLD-1', 'Coil seal', 'new', $3),
                ($1, $2, 1, '[3]', 'P1', 'Coil seal', 'new', $3)`,
        [site.id, batch.id, first],
      );
    });
    const { taken } = await readPartSite(h.appPool, site.id);
    assert.deepEqual(taken, [
      { source_id: "OLD-1", part_id: first, origin: "import" },
      { source_id: "P1", part_id: first, origin: "import" },
      { source_id: "P1", part_id: first, origin: "opening" },
      { source_id: "P2", part_id: second, origin: "opening" },
    ]);
    const [again] = (await plan(place)).outcomes;
    assert.equal(again?.result === "already_here" && again.part_id, first);

    const untouched = await state();
    await assert.rejects(
      write(
        randomUUID(),
        fresh.records.map((r) => ({ ...r, source_id: "OLD-1" })),
      ),
      refusedWith("source_id_taken"),
    );
    assert.deepEqual(await state(), untouched);
  });

  it("throws when a row's stock isn't booked for the part just created", async () => {
    const { records } = await plan(place);
    const untouched = await state();
    await assert.rejects(
      write(randomUUID(), [...records, ...records]),
      refusedWith("stock_not_booked"),
    );
    assert.deepEqual(await state(), untouched);
  });

  it("leaves nothing when the import fails after booking", async () => {
    const { records } = await plan(place);
    const untouched = await state();
    const batchId = randomUUID();
    await assert.rejects(
      asImport(batchId, async (tx) => {
        const written = await writePartImport(
          tx,
          ADMIN,
          site.id,
          batchId,
          records,
        );
        assert.equal(written.length, 2);
        throw new Error("failed after booking");
      }),
      /failed after booking/,
    );
    assert.deepEqual(await state(), untouched);
  });

  it("undoes untouched stock, keeps what the ledger recorded, and lets the file in again", async () => {
    const { batchId, ids } = await imported();
    const { events } = await state();
    const undone = await undo(batchId, ids);
    assert.deepEqual(undone, { result: "undone", part_ids: [...ids].sort() });
    assert.deepEqual(await stock(), []);
    const kept = await h.pool.query(
      `SELECT o.quantity::float, o.unit_cost::float, o.total_value::float,
              o.deleted_at IS NOT NULL AND b.deleted_at IS NOT NULL
                AND c.deleted_at IS NOT NULL AND p.deleted_at IS NOT NULL AS removed
       FROM part_opening_balance o JOIN part p ON p.id = o.part_id
       JOIN part_bin b ON b.id = o.part_bin_id JOIN part_site_cost c ON c.part_id = p.id
       WHERE o.batch_id = $1 ORDER BY o.source_ref`,
      [batchId],
    );
    assert.deepEqual(kept.rows, [
      { quantity: 8, unit_cost: 2.5, total_value: 20, removed: true },
      { quantity: 4, unit_cost: 0, total_value: 0, removed: true },
    ]);

    const settled = await state();
    assert.equal(settled.events, events);
    assert.deepEqual(await undo(batchId, ids), {
      result: "undone",
      part_ids: [],
    });
    assert.deepEqual(await state(), settled);

    const again = await imported();
    assert.deepEqual(
      (await stock()).map((s) => [s.source_ref, s.on_hand, s.batch_id]),
      [
        ["P1", 8, again.batchId],
        ["P2", 4, again.batchId],
      ],
    );
  });

  it("won't undo stock a movement used, names the movement and changes nothing", async () => {
    const { batchId, ids, first, bin } = await imported();
    const moved = await createPartMovementsService(h.appPool).write(
      importer,
      site.id,
      issueFrom(bin),
    );
    assert.ok(!("error" in moved));
    const untouched = await state();
    assert.deepEqual(await undo(batchId, ids), {
      result: "blocked",
      dependents: [
        {
          part_id: first,
          kind: "movement",
          table: "part_movement",
          record_ids: [moved.movement.id],
        },
      ],
    });
    assert.deepEqual(await state(), untouched);
  });

  it("lets exactly one of a movement and an undo win, whichever comes first", async () => {
    const issue = (tx: ActorTx, bin: string) =>
      applyPartMovement(tx, site.id, issueFrom(bin));

    const moved = await imported();
    let undoing = Promise.resolve() as Promise<unknown>;
    await withActor(h.appPool, importer, async (tx) => {
      assert.ok(!("error" in (await issue(tx, moved.bin))));
      undoing = undo(moved.batchId, moved.ids);
      await queuedForStockLock(undoing);
    });
    assert.equal(((await undoing) as { result: string }).result, "blocked");
    assert.deepEqual(
      (await stock()).map(({ on_hand }) => on_hand),
      [7, 4],
    );

    site = await h.createSite("East Mill", [importer], ["Storekeeper"]);
    place = await newBin(site.id);
    const undone = await imported();
    let issuing = Promise.resolve() as Promise<unknown>;
    await asImport(undone.batchId, async (tx) => {
      const result = await undoPartImport(
        tx,
        ADMIN,
        site.id,
        { batchId: undone.batchId, partIds: undone.ids, removing: [] },
        nothingElse,
      );
      assert.equal(result.result, "undone");
      issuing = withActor(h.appPool, importer, (other) =>
        issue(other, undone.bin),
      );
      await queuedForStockLock(issuing);
    });
    assert.deepEqual(await issuing, { error: "not_found" });
    assert.deepEqual(await stock(), []);
  });

  it("takes the stock lock before it locks a part to undo", async () => {
    const { batchId, ids } = await imported();
    let undoing: Promise<unknown> = Promise.resolve();
    await withActor(h.appPool, importer, async (tx) => {
      await stockLedger(tx).lockSites([site.id]);
      undoing = undo(batchId, ids);
      await queuedForStockLock(undoing);
      await tx.client.query(
        "SELECT 1 FROM part WHERE id = ANY ($1::uuid[]) FOR UPDATE NOWAIT",
        [ids],
      );
    });
    assert.deepEqual(await undoing, {
      result: "undone",
      part_ids: [...ids].sort(),
    });
  });

  it("covers every table and column that refers to a part or its bin", async () => {
    const { rows } = await h.pool.query<{ table: string; columns: string }>(
      `SELECT DISTINCT c.conrelid::regclass::text AS "table",
              (SELECT string_agg(a.attname, ',' ORDER BY k.at)
               FROM unnest(c.conkey) WITH ORDINALITY k (num, at)
               JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.num) AS columns
       FROM pg_constraint c
       WHERE c.contype = 'f' AND c.confrelid IN ('part'::regclass, 'part_bin'::regclass)
       ORDER BY 1, 2`,
    );
    // A reference missing here needs an answer: does it stop an undo? If so it
    // goes in PART_DEPENDENTS too.
    assert.deepEqual(
      rows.map(({ table, columns }) => `${table}(${columns})`),
      [
        "asset_part(part_id)",
        "asset_type_part(part_id)",
        "document(part_id)",
        "part_bin(part_id)",
        "part_bin_count(part_bin_id)",
        "part_bin_count_movement(part_bin_id)",
        "part_issue_hole(part_id)",
        "part_movement(part_bin_id)",
        "part_movement(part_id)",
        "part_opening_balance(part_bin_id)",
        "part_opening_balance(part_id)",
        "part_site_cost(part_id)",
        "part_stock_target(part_id)",
        "part_transfer(destination_part_bin_id)",
        "part_transfer(part_id)",
        "part_transfer(source_part_bin_id)",
        "part_transfer_site(part_id)",
        "part_vendor(part_id)",
        "purchase_request(site_id,part_bin_id,part_id)",
        "purchase_terms(part_id)",
        "serial_spare_repair_cycle(part_bin_id)",
        "serial_spare_repair_cycle(part_id)",
        "work_order_bin_count_assignment(part_bin_id)",
        "work_order_part_pick(part_bin_id)",
        "work_order_part_reservation(part_bin_id)",
      ],
    );
    // These two extend a movement row by row, so the movement stands for them.
    const extensions = await h.pool.query<{ table: string }>(
      `SELECT f.conrelid::regclass::text AS "table" FROM pg_constraint f
       JOIN pg_constraint k ON k.conrelid = f.conrelid AND k.contype = 'p' AND k.conkey = f.conkey
       WHERE f.contype = 'f' AND f.confrelid = 'part_movement'::regclass ORDER BY 1`,
    );
    const extending = extensions.rows.map(({ table }) => table);
    assert.deepEqual(extending, ["part_bin_count_movement", "part_issue_hole"]);
    const own = ["part_bin", "part_opening_balance", "part_site_cost"];
    assert.deepEqual(
      [...new Set(rows.map(({ table }) => table))]
        .filter((table) => ![...own, ...extending].includes(table))
        .sort(),
      Object.keys(PART_DEPENDENTS).sort(),
    );
  });

  it("finds a dependent in each of those tables, and ignores one that was removed", async () => {
    const { batchId, ids, first, bin } = await imported();
    const linked = JSON.stringify([{ part_id: first }]);
    const id = randomUUID();
    const cases: [string, string, Record<string, unknown>][] = [
      ...Object.entries(PART_DEPENDENTS).map(
        ([table, { kind, via }]): [string, string, Record<string, unknown>] => [
          table,
          kind,
          { id, [via]: via === "part_id" ? first : bin },
        ],
      ),
      ["pm", "pm", { id, site_id: site.id, parts: linked }],
      ...["planned_parts", "pm_unplaced_parts"].map(
        (column): [string, string, Record<string, unknown>] => [
          "work_order",
          "work_order",
          {
            id,
            site_id: site.id,
            planned_parts: "[]",
            pm_unplaced_parts: "[]",
            [column]: linked,
          },
        ],
      ),
    ];
    const rolledBack = new Error("rolled back");
    for (const [table, kind, values] of cases)
      await assert.rejects(
        asImport(
          batchId,
          async (tx) => {
            // An unconstrained stand-in with the real columns, which shadows the table.
            await tx.client.query(
              `CREATE TEMP TABLE ${table} ON COMMIT DROP AS SELECT * FROM ${table} WITH NO DATA`,
            );
            const columns = Object.keys(values);
            await tx.client.query(
              `INSERT INTO ${table} (${columns.join(", ")})
               VALUES (${columns.map((_, i) => `$${i + 1}`).join(", ")})`,
              Object.values(values),
            );
            const again = () =>
              undoPartImport(
                tx,
                ADMIN,
                site.id,
                { batchId, partIds: ids, removing: [] },
                nothingElse,
              );
            assert.deepEqual(
              await again(),
              {
                result: "blocked",
                dependents: [{ part_id: first, kind, table, record_ids: [id] }],
              },
              table,
            );
            await tx.client.query(`UPDATE ${table} SET deleted_at = now()`);
            assert.equal((await again()).result, "undone", table);
            throw rolledBack;
          },
          h.pool,
        ),
        (err) => {
          if (err !== rolledBack) throw err;
          return true;
        },
      );
  });

  it("is blocked by a receipt, by stock from elsewhere and by a bin someone added", async () => {
    const { batchId, ids, first, second } = await imported();
    const spare = await withActor(h.pool, h.admin, async (tx) => {
      const bin = await createRecord(tx, "storeroom_bin", {
        site_id: site.id,
        storeroom_id: place.storeroom_id,
        name: "A-02",
      });
      return createRecord(tx, "part_bin", {
        site_id: site.id,
        storeroom_id: place.storeroom_id,
        bin_id: bin.id,
        part_id: second,
      });
    });
    const more = await createOpeningBalancesService({
      pool: h.appPool,
    }).postBatch(importer, site.id, {
      source: "person",
      rows: [
        { part_id: first, bin_id: place.bin_id, quantity: 1, unit_cost: 1 },
      ],
    });
    assert.ok(!("error" in more));
    const receipt = randomUUID();
    const request = randomUUID();
    const result = await asImport(
      batchId,
      async (tx) => {
        for (const table of ["purchase_request", "purchase_receipt"])
          await tx.client.query(
            `CREATE TEMP TABLE ${table} ON COMMIT DROP AS SELECT * FROM ${table} WITH NO DATA`,
          );
        await tx.client.query(
          "INSERT INTO purchase_request (id, part_id) VALUES ($1, $2)",
          [request, first],
        );
        await tx.client.query(
          "INSERT INTO purchase_receipt (id, request_id) VALUES ($1, $2)",
          [receipt, request],
        );
        return undoPartImport(
          tx,
          ADMIN,
          site.id,
          { batchId, partIds: ids, removing: [] },
          neverCalled,
        );
      },
      h.pool,
    );
    assert.ok(result.result === "blocked");
    const found = result.dependents.map((d) => [
      d.part_id,
      d.kind,
      d.table,
      d.record_ids,
    ]);
    const expected = [
      [
        first,
        "opening_stock",
        "part_opening_balance",
        [more.rows[0]?.entry_id],
      ],
      [first, "purchase", "purchase_receipt", [receipt]],
      [first, "purchase", "purchase_request", [request]],
      [second, "placement", "part_bin", [spare.id]],
    ];
    assert.deepEqual(
      found,
      expected.sort((a, b) => (String(a[0]) < String(b[0]) ? -1 : 1)),
    );
  });

  it("never touches another site's part, or acts for someone who may not import", async () => {
    const { batchId, ids } = await imported();
    const records = (await plan(place)).records;
    const home = site;
    const homePlace = place;
    site = await h.createSite("South Mill", [importer], ["Storekeeper"]);
    place = await newBin(site.id);
    const there = await imported();
    const theirs = await state();
    site = home;
    place = homePlace;
    // A Storekeeper may make parts and book opening stock, but not import.
    const keeper = await h.person(`Example Keeper ${randomUUID()}`);
    await withActor(h.pool, h.admin, (tx) =>
      createRecord(tx, "site_member", {
        site_id: site.id,
        person_id: keeper,
        roles: ["Storekeeper"],
      }),
    );
    const untouched = await state();
    await assert.rejects(
      undo(batchId, [...ids, ...there.ids]),
      refusedWith("not_from_batch"),
    );
    for (const [at, code] of [
      [site.id, "role_refused"],
      [there.siteId, "not_found"],
    ] as const)
      for (const run of [
        (tx: ActorTx, held: HeldRoles) =>
          writePartImport(tx, held, at, randomUUID(), records),
        (tx: ActorTx, held: HeldRoles) =>
          undoPartImport(
            tx,
            held,
            at,
            { batchId, partIds: ids, removing: [] },
            neverCalled,
          ),
      ])
        await assert.rejects(
          withActor(h.appPool, keeper, async (tx) =>
            run(tx, await rolesAt(tx.client, keeper, at)),
          ),
          refusedWith(code),
        );
    assert.deepEqual(await state(), untouched);
    site = { ...site, id: there.siteId };
    assert.deepEqual(await state(), theirs);
  });

  it("undoes a batch whose own PM and work order use its part, and nothing else", async () => {
    const other = await imported(["U1", "U2"]);
    const moved = await createPartMovementsService(h.appPool).write(
      importer,
      site.id,
      issueFrom(other.bin),
    );
    assert.ok(!("error" in moved));
    await withActor(h.pool, h.admin, (tx) =>
      createRecord(tx, "part_bin_count", {
        site_id: site.id,
        part_bin_id: other.bin,
        id: randomUUID(),
        counted_at: new Date(),
        observed_balance_version: 1,
        previous_on_hand: 7,
        counted_on_hand: 7,
        unit_cost: 2.5,
        variance: 0,
        reason: "Shelf check",
      }),
    );
    const unrelated = async () =>
      (
        await h.pool.query(
          `SELECT (SELECT jsonb_agg(to_jsonb(p) ORDER BY id) FROM part p WHERE id = ANY ($1)) AS parts,
                  (SELECT jsonb_agg(to_jsonb(b) ORDER BY id) FROM part_bin b WHERE part_id = ANY ($1)) AS bins,
                  (SELECT jsonb_agg(to_jsonb(c) ORDER BY id) FROM part_site_cost c WHERE part_id = ANY ($1)) AS books,
                  (SELECT jsonb_agg(to_jsonb(c) ORDER BY id) FROM part_bin_count c WHERE site_id = $2) AS counts`,
          [other.ids, site.id],
        )
      ).rows[0];
    const { batchId, ids, first, removing } = await mixed();
    const before = await unrelated();
    assert.ok(before.counts.length);

    assert.deepEqual(await undo(batchId, ids, removing), {
      result: "undone",
      part_ids: [...ids].sort(),
    });
    assert.deepEqual(await unrelated(), before);
    const left = await h.pool.query(
      `SELECT id FROM part WHERE id = ANY ($1) AND deleted_at IS NULL
       UNION ALL SELECT id FROM pm WHERE id = ANY ($2) AND deleted_at IS NULL
       UNION ALL SELECT id FROM work_order WHERE id = ANY ($2) AND deleted_at IS NULL`,
      [ids, removing.map(({ id }) => id)],
    );
    assert.deepEqual(left.rows, []);
    const opening = await h.pool.query(
      `SELECT quantity::float, unit_cost::float, total_value::float, deleted_at IS NOT NULL AS removed
       FROM part_opening_balance WHERE part_id = $1`,
      [first],
    );
    assert.deepEqual(opening.rows, [
      { quantity: 8, unit_cost: 2.5, total_value: 20, removed: true },
    ]);

    const settled = await everything();
    assert.deepEqual(await undo(batchId, ids, removing), {
      result: "undone",
      part_ids: [],
    });
    assert.deepEqual(await everything(), settled);
  });

  it("is blocked by a person's PM on the part, and names only that", async () => {
    const { batchId, ids, first, asset, removing } = await mixed();
    const theirs = await savedPm(asset, first);
    const untouched = await everything();
    assert.deepEqual(await undo(batchId, ids, removing, neverCalled), {
      result: "blocked",
      dependents: [link(first, theirs)],
    });
    assert.deepEqual(await everything(), untouched);
  });

  it("refuses a listed record the batch didn't create at this site", async () => {
    const { batchId, ids, first, asset, removing } = await mixed();
    const theirs = await savedPm(asset, first);
    const otherBatch = await asImport(randomUUID(), (tx) =>
      newPm(tx, asset, [first]),
    );
    const home = site;
    site = await h.createSite("South Mill", [importer]);
    // The same batch ID, but at another site.
    const elsewhere = await asImport(batchId, async (tx) =>
      newPm(tx, (await newAsset(tx)).id, []),
    );
    site = home;
    const untouched = await everything();
    for (const listed of [theirs, otherBatch, elsewhere])
      await assert.rejects(
        undo(batchId, ids, [...removing, listed], neverCalled),
        refusal({ code: "not_from_batch", records: [listed] }),
      );
    assert.deepEqual(await everything(), untouched);
  });

  it("never treats a PM the batch only refreshed as its own", async () => {
    const { batchId, ids, first, asset, removing } = await mixed();
    const existing = await withActor(h.appPool, importer, (tx) =>
      newPm(tx, asset, []),
    );
    await asImport(batchId, async (tx) =>
      updateRecord(tx, "pm", existing.id, { parts: await linkTo(tx, [first]) }),
    );
    const untouched = await everything();
    await assert.rejects(
      undo(batchId, ids, [...removing, existing], neverCalled),
      refusal({ code: "not_from_batch", records: [existing] }),
    );
    assert.deepEqual(await undo(batchId, ids, removing, neverCalled), {
      result: "blocked",
      dependents: [link(first, existing)],
    });
    assert.deepEqual(await everything(), untouched);
  });

  it("rolls everything back when a listed record is still there, or a new link appeared", async () => {
    const { batchId, ids, first, second, asset, pm, order, removing } =
      await mixed();
    const untouched = await everything();
    await assert.rejects(
      undo(batchId, ids, removing, (tx) => removeListed(tx, [order])),
      refusal({ code: "still_used", dependents: [link(first, pm)] }),
    );
    assert.deepEqual(await everything(), untouched);

    let added: RemovedRecord | undefined;
    await assert.rejects(
      undo(batchId, ids, removing, async (tx) => {
        await removeListed(tx, removing);
        added = await newPm(tx, asset, [second]);
      }),
      (err) =>
        refusal({
          code: "still_used",
          dependents: added ? [link(second, added)] : [],
        })(err),
    );
    assert.deepEqual(await everything(), untouched);
  });

  it("is blocked by the batch's own Cancelled work order, listed or not", async () => {
    const { batchId, ids, first, pm, order, removing } = await mixed();
    await asImport(batchId, (tx) =>
      cancelWorkOrder(tx, site.id, order.id, "approved", "No longer needed"),
    );
    const untouched = await everything();
    for (const listed of [removing, [pm]])
      assert.deepEqual(await undo(batchId, ids, listed, neverCalled), {
        result: "blocked",
        dependents: [link(first, order)],
      });
    assert.deepEqual(await everything(), untouched);
  });

  it("is blocked by a stock movement, even one the batch made", async () => {
    const { batchId, ids, first, bin, removing } = await mixed();
    const moved = await asImport(batchId, (tx) =>
      applyPartMovement(tx, site.id, issueFrom(bin)),
    );
    assert.ok(!("error" in moved));
    const untouched = await everything();
    const result = await undo(batchId, ids, removing, neverCalled);
    assert.deepEqual(
      result.result === "blocked" &&
        result.dependents.map((d) => [d.part_id, d.kind]),
      [[first, "movement"]],
    );
    assert.deepEqual(await everything(), untouched);
  });

  it("never removes a part that was here before the batch refreshed it", async () => {
    const earlier = await imported(["U1", "U2"]);
    const { batchId, ids, removing } = await mixed();
    await asImport(batchId, (tx) =>
      updateRecord(tx, "part", earlier.first, { description: "Refreshed" }),
    );
    const untouched = await everything();
    await assert.rejects(
      undo(batchId, [...ids, earlier.first], removing, neverCalled),
      refusal({
        code: "not_from_batch",
        records: [{ table: "part", id: earlier.first }],
      }),
    );
    assert.deepEqual(await everything(), untouched);
  });

  it("removes neither part, nor the PM, when one of two parts is used", async () => {
    const { batchId, ids, second, asset, removing } = await mixed();
    const theirs = await savedPm(asset, second);
    const untouched = await everything();
    assert.deepEqual(await undo(batchId, ids, removing, neverCalled), {
      result: "blocked",
      dependents: [link(second, theirs)],
    });
    assert.deepEqual(await everything(), untouched);
  });

  it("previews exactly what the undo would answer, and can't write", async () => {
    const { batchId, ids, first, asset, removing } = await mixed();
    const preview = (listed: readonly RemovedRecord[]) =>
      withActor(h.appPool, importer, async (tx) => {
        await tx.client.query("SET TRANSACTION READ ONLY");
        return previewPartImportUndo(tx, ADMIN, site.id, {
          batchId,
          partIds: ids,
          removing: listed,
        });
      });
    const theirs = await savedPm(asset, first);
    const untouched = await everything();
    for (const listed of [removing, []])
      assert.deepEqual(
        await preview(listed),
        await undo(batchId, ids, listed, neverCalled),
      );
    await assert.rejects(
      preview([theirs]),
      refusal({ code: "not_from_batch", records: [theirs] }),
    );
    await withActor(h.pool, h.admin, (tx) => removeListed(tx, [theirs]));
    const clear = await everything();
    const answer = await preview(removing);
    assert.deepEqual(await everything(), clear);
    assert.notDeepEqual(clear, untouched);
    const undone = await undo(batchId, ids, removing);
    assert.deepEqual(answer, { ...undone, result: "clear" });
  });

  it("lets exactly one of a person's PM save and an undo win, whichever comes first", async () => {
    const saved = await mixed();
    const pmId = randomUUID();
    let undoing = Promise.resolve() as Promise<unknown>;
    await withActor(h.appPool, importer, async (tx) => {
      const made = await personsPm(saved.asset, saved.first, { tx, id: pmId });
      assert.ok("pm" in made, JSON.stringify(made));
      undoing = undo(saved.batchId, saved.ids, saved.removing, neverCalled);
      await queuedForStockLock(undoing);
    });
    assert.deepEqual(await undoing, {
      result: "blocked",
      dependents: [link(saved.first, { table: "pm", id: pmId })],
    });

    site = await h.createSite("East Mill", [importer], ["Storekeeper"]);
    place = await newBin(site.id);
    const undone = await imported();
    const asset = await withActor(h.appPool, importer, newAsset);
    let saving = Promise.resolve() as Promise<unknown>;
    await asImport(undone.batchId, async (tx) => {
      const { result } = await undoPartImport(
        tx,
        ADMIN,
        site.id,
        { batchId: undone.batchId, partIds: undone.ids, removing: [] },
        nothingElse,
      );
      assert.equal(result, "undone");
      saving = personsPm(asset.id, undone.first);
      await queuedForStockLock(saving);
    });
    assert.equal(
      ((await saving) as { problem?: string }).problem,
      "part_not_found",
    );
  });
});
