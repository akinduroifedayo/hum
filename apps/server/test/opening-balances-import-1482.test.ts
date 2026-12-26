import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { after, before, beforeEach, describe, it } from "node:test";
import {
  type ActorTx,
  createRecord,
  type Site,
  setAuditContext,
  withActor,
} from "@hum/db";
import { readImportCsv } from "@hum/session";
import { type HeldRoles, rolesAt } from "../src/access.ts";
import {
  bookOpeningRows,
  createOpeningBalancesService,
  type OpeningBalanceBatchResult,
  type OpeningBalanceRowInput,
  parseOpeningUnitCost,
} from "../src/opening-balances.ts";
import { fixtures } from "./import-fixtures/cases.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

// #1482: a guided import books opening stock inside its own transaction.

const FILE = "atlas-part.csv";
const ADMIN: HeldRoles = { company: "Admin", site: [] };

function partRows() {
  const table = readImportCsv(
    readFileSync(new URL(`./import-fixtures/${FILE}`, import.meta.url)),
  );
  assert.ok(!("problem" in table));
  const cell = (cells: string[], header: string) =>
    cells[table.headers.indexOf(header)] ?? "";
  return table.rows.map(({ cells }) => ({
    id: cell(cells, "ID"),
    name: cell(cells, "Name"),
    quantity: cell(cells, "Quantity"),
    cost: cell(cells, "Cost"),
  }));
}

describe("opening stock inside one guided import (#1482)", () => {
  let h: SyncHarness;
  let importer: string;
  let organisation: string;
  let site: Site;
  let bin: string;

  const inSite = async (sql: string, id = site.id) =>
    (await h.pool.query(sql, [id])).rows;

  /** Everything booking opening stock could write, anywhere. */
  const written = async () =>
    (
      await h.pool.query(`SELECT
        (SELECT count(*) FROM part) AS parts,
        (SELECT count(*) FROM part_bin) AS bins,
        (SELECT count(*) FROM part_site_cost) AS costs,
        (SELECT count(*) FROM part_opening_balance) AS openings,
        (SELECT count(*) FROM hum_event) AS events,
        (SELECT count(*) FROM audit_entry) AS audit`)
    ).rows[0];

  const newPart = (tx: ActorTx, name: string, siteId: string) =>
    createRecord(tx, "part", {
      organisation_id: organisation,
      site_id: siteId,
      name,
      stock_unit: "each",
    });

  async function newBin(siteId: string) {
    return withActor(h.pool, h.admin, async (tx) => {
      const storeroom = await createRecord(tx, "storeroom", {
        site_id: siteId,
        name: "Main store",
      });
      const made = await createRecord(tx, "storeroom_bin", {
        site_id: siteId,
        storeroom_id: storeroom.id,
        name: "A-01",
      });
      return made.id;
    });
  }

  /** The parts file, written as `writeImport` writes: named source first, then records. */
  async function importParts(tx: ActorTx, batchId: string) {
    await setAuditContext(tx, {
      role: { role: "Admin", company: true },
      source: {
        kind: "import",
        id: batchId,
        name: FILE,
        by: { personId: tx.actor, role: { role: "Admin", company: true } },
      },
    });
    const rows: OpeningBalanceRowInput[] = [];
    for (const row of partRows())
      rows.push({
        source_ref: row.id,
        part_id: parseOpeningUnitCost(row.cost).ok
          ? (await newPart(tx, row.name, site.id)).id
          : "",
        bin_id: bin,
        quantity: row.quantity,
        unit_cost: row.cost,
      });
    return bookOpeningRows(tx, ADMIN, site.id, {
      batchId,
      source: "import",
      rows,
    });
  }

  before(async () => {
    h = await startSyncHarness();
    importer = await h.person("Example Importer", "Admin");
  });
  after(() => h.close());
  beforeEach(async () => {
    // Also a Storekeeper here: the import still acts in the Admin role.
    site = await h.createSite("North Mill", [importer], ["Storekeeper"]);
    organisation = (
      await inSite("SELECT organisation_id AS id FROM site WHERE id = $1")
    )[0].id;
    bin = await newBin(site.id);
  });

  it("books the parts file with the parts it creates, and holds the blank cost", async () => {
    const batchId = randomUUID();
    const before = await written();
    const result = await withActor(h.pool, importer, (tx) =>
      importParts(tx, batchId),
    );
    assert.ok(!("error" in result));

    const expected = fixtures[FILE].rows;
    assert.deepEqual(
      result.rows.map((r) => [r.source_ref, r.status, r.reason, r.total_value]),
      expected.map((r) =>
        r.result === "new"
          ? [r.id, "posted", null, r.fields.openingValue]
          : [r.id, "withheld", "missing_cost", null],
      ),
    );
    assert.equal(result.batch_id, batchId);
    assert.equal(result.reconciliation.reconciled, true);
    assert.equal(result.reconciliation.posted_value, 20);

    assert.deepEqual(
      await inSite(
        `SELECT p.name, o.source_ref, o.batch_id, b.on_hand::float AS on_hand,
                c.stock_value::float AS stock_value, c.average_cost::float AS average,
                c.opening_value::float AS opening_value, c.has_cost_basis
         FROM part_opening_balance o JOIN part p ON p.id = o.part_id
         JOIN part_bin b ON b.id = o.part_bin_id
         JOIN part_site_cost c ON c.part_id = p.id AND c.site_id = o.site_id
         WHERE o.site_id = $1 ORDER BY o.source_ref`,
      ),
      [
        {
          name: "Coil seal",
          source_ref: "P1",
          batch_id: batchId,
          on_hand: 8,
          stock_value: 20,
          average: 2.5,
          opening_value: 20,
          has_cost_basis: true,
        },
        {
          name: "Shim ring",
          source_ref: "P2",
          batch_id: batchId,
          on_hand: 4,
          stock_value: 0,
          average: 0,
          opening_value: 0,
          has_cost_basis: true,
        },
      ],
    );
    assert.equal((await written()).events, before.events);
    assert.deepEqual(
      await inSite(
        `SELECT DISTINCT table_name, source, source_id::text, source_name,
                source_by_id, actor_role, actor_company_role
         FROM audit_entry
         WHERE site_id = $1 AND created_by = '${importer}' ORDER BY table_name`,
      ),
      ["part", "part_bin", "part_opening_balance", "part_site_cost"].map(
        (table_name) => ({
          table_name,
          source: "import",
          source_id: batchId,
          source_name: FILE,
          source_by_id: importer,
          actor_role: "Admin",
          actor_company_role: true,
        }),
      ),
    );
  });

  it("leaves nothing behind when the import fails after booking", async () => {
    const before = await written();
    await assert.rejects(
      withActor(h.pool, importer, async (tx) => {
        const result = await importParts(tx, randomUUID());
        assert.ok(!("error" in result));
        assert.equal(result.reconciliation.posted_count, 2);
        const open = await tx.client.query(
          "SELECT 1 FROM part_opening_balance WHERE batch_id = $1",
          [result.batch_id],
        );
        assert.equal(open.rowCount, 2);
        throw new Error("failed after booking");
      }),
      /failed after booking/,
    );
    assert.deepEqual(await written(), before);
  });

  it("reports the part first booked under a source ID, and leaves the new part without stock", async () => {
    const earlier = await withActor(h.pool, h.admin, (tx) =>
      newPart(tx, "Drive belt", site.id),
    );
    const posted = await createOpeningBalancesService({
      pool: h.pool,
    }).postBatch(importer, site.id, {
      rows: [
        {
          source_ref: "P1",
          part_id: earlier.id,
          bin_id: bin,
          quantity: 3,
          unit_cost: 10,
        },
      ],
    });
    assert.ok(!("error" in posted));

    const result = await withActor(h.pool, importer, (tx) =>
      importParts(tx, randomUUID()),
    );
    assert.ok(!("error" in result));
    const [first] = result.rows;
    assert.deepEqual(
      [first?.status, first?.reason, first?.part_id, first?.entry_id],
      ["skipped", "already_posted", earlier.id, posted.rows[0]?.entry_id],
    );
    assert.deepEqual(
      await inSite(
        `SELECT p.name, b.on_hand::float AS on_hand FROM part p
         LEFT JOIN part_bin b ON b.part_id = p.id
         WHERE p.site_id = $1 ORDER BY p.name`,
      ),
      [
        { name: "Coil seal", on_hand: null },
        { name: "Drive belt", on_hand: 3 },
        { name: "Shim ring", on_hand: 4 },
      ],
    );
  });

  it("never books another site's part or bin", async () => {
    const other = await h.createSite("South Mill", []);
    const otherBin = await newBin(other.id);
    const [here, there] = await withActor(h.pool, h.admin, async (tx) => [
      (await newPart(tx, "Coil seal", site.id)).id,
      (await newPart(tx, "Shim ring", other.id)).id,
    ]);
    const row = { quantity: 1, unit_cost: 1 };
    const result = await withActor(h.pool, importer, (tx) =>
      bookOpeningRows(tx, ADMIN, site.id, {
        batchId: randomUUID(),
        source: "import",
        rows: [
          { ...row, source_ref: "X1", part_id: here ?? "", bin_id: otherBin },
          { ...row, source_ref: "X2", part_id: there ?? "", bin_id: bin },
        ],
      }),
    );
    assert.ok(!("error" in result));
    assert.deepEqual(
      result.rows.map((r) => r.reason),
      ["bin_not_found", "part_not_found"],
    );
    for (const id of [site.id, other.id])
      assert.deepEqual(
        await inSite("SELECT 1 FROM part_bin WHERE site_id = $1", id),
        [],
      );
  });

  it("refuses a role without the grant, and a site the person can't see", async () => {
    const planner = await h.person(`Example Planner ${randomUUID()}`);
    const other = await h.createSite("South Mill", []);
    await withActor(h.pool, h.admin, (tx) =>
      createRecord(tx, "site_member", {
        site_id: site.id,
        person_id: planner,
        roles: ["Planner"],
      }),
    );
    const before = await written();
    const book = (siteId: string, held?: HeldRoles) =>
      withActor(h.pool, planner, async (tx) =>
        bookOpeningRows(
          tx,
          held ?? (await rolesAt(tx.client, planner, siteId)),
          siteId,
          { batchId: randomUUID(), source: "import", rows: [] },
        ),
      );
    assert.deepEqual(await book(site.id), { error: "role_refused" });
    assert.deepEqual(await book(other.id, ADMIN), { error: "not_found" });
    assert.deepEqual(await written(), before);
  });

  it("still withholds a posted import row with no source ID, and books nothing", async () => {
    const part = await withActor(h.pool, h.admin, (tx) =>
      newPart(tx, "Coil seal", site.id),
    );
    const row = { part_id: part.id, bin_id: bin, quantity: 8, unit_cost: 2.5 };
    const before = await written();
    const result = await createOpeningBalancesService({
      pool: h.pool,
    }).postBatch(importer, site.id, {
      source: "import",
      rows: [row, { ...row, source_ref: null }, { ...row, source_ref: " " }],
    });
    assert.ok(!("error" in result));
    assert.deepEqual(
      result.rows.map((r) => [r.status, r.reason]),
      Array.from({ length: 3 }, () => ["withheld", "invalid_source_ref"]),
    );
    assert.deepEqual(await written(), before);
  });

  it("keeps a posted batch as it was: its own transaction, a bare import source and 1,000 rows at most", async () => {
    const service = createOpeningBalancesService({ pool: h.pool });
    const part = await withActor(h.pool, h.admin, (tx) =>
      newPart(tx, "Coil seal", site.id),
    );
    const row = {
      source_ref: "P1",
      part_id: part.id,
      bin_id: bin,
      quantity: 8,
      unit_cost: 2.5,
    };
    assert.deepEqual(
      await service.postBatch(importer, site.id, {
        rows: Array.from({ length: 1001 }, () => row),
      }),
      { error: "bad_request", field: "rows", problem: "too_many" },
    );
    const result = (await service.postBatch(importer, site.id, {
      rows: [row],
    })) as OpeningBalanceBatchResult;
    assert.equal(result.reconciliation.posted_value, 20);
    assert.deepEqual(
      await inSite(
        `SELECT source, source_id, source_name, actor_role, actor_company_role
         FROM audit_entry
         WHERE site_id = $1 AND table_name = 'part_opening_balance'`,
      ),
      [
        {
          source: "import",
          source_id: null,
          source_name: null,
          actor_role: "Storekeeper",
          actor_company_role: false,
        },
      ],
    );
  });
});
