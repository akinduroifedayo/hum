import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { after, before, beforeEach, describe, it } from "node:test";
import {
  type ActorTx,
  createRecord,
  type RecordFields,
  removeRecord,
  type Site,
  setAuditContext,
  updateRecord,
  withActor,
} from "@hum/db";
import {
  type BinWords,
  type ImportBinChoice,
  type ImportDependentKind,
  type ImportField,
  type ImportKind,
  type ImportPreview,
  type ImportReport,
  type ImportUndo,
  parseImportPreview,
  parseImportReport,
  parseImportUndo,
} from "@hum/session";
import type { Pool } from "pg";
import {
  lockUndo,
  planUndo,
  type RemovedRecord,
  UndoRefused,
  writeUndo,
} from "../src/import-undo.ts";
import { createOpeningBalancesService } from "../src/opening-balances.ts";
import { assignedGuestCount } from "../src/part-count-posting.ts";
import { parsePartMovement } from "../src/part-movement-input.ts";
import {
  applyPartMovement,
  createPartMovementsService,
} from "../src/part-movements.ts";
import { createPmsService } from "../src/pms.ts";
import { stockLedger } from "../src/stock-ledger.ts";
import {
  cancelWorkOrder,
  createWorkOrdersService,
  insertWorkOrder,
} from "../src/work-orders.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

// #1482: parts in the guided import, through its routes, against real PostgreSQL.

type Headers = Record<string, string>;
type Sent = Record<string, unknown>;
type Answered = { status: number; body: unknown };
type Bins = readonly ImportBinChoice[];

const FILE = "atlas-part.csv";
const ATLAS = readFileSync(
  new URL(`./import-fixtures/${FILE}`, import.meta.url),
  "utf8",
);
const BLANK: BinWords = { storeroom: "", bin: "" };
const HEADS: Partial<Record<string, ImportField>> = {
  Name: "name",
  Parent: "parent",
  Location: "location",
  Description: "description",
  Maker: "manufacturer",
  Unit: "stock_unit",
  Storeroom: "storeroom",
  Bin: "bin",
  Quantity: "quantity",
  Cost: "unit_cost",
};

const errorOf = ({ body }: Answered) => {
  assert.ok(typeof body === "object" && body !== null && "error" in body);
  return body.error;
};

/** The new preview a refused import brings. */
function changed(answer: Answered): ImportPreview {
  assert.equal(answer.status, 409, JSON.stringify(answer.body));
  assert.equal(errorOf(answer), "preview_changed");
  return parseImportPreview((answer.body as Sent).preview);
}

const why = ({ outcomes }: ImportPreview | ImportReport) =>
  outcomes.map((o) => o.reason?.code ?? o.result);

/** What stops an undo: each kind and its records. */
function blockers(undo: ImportUndo) {
  assert.equal(undo.state, "blocked", JSON.stringify(undo));
  return undo.state === "blocked"
    ? undo.dependents.map((d) => [d.kind, d.records.map((r) => r.id)])
    : [];
}

const refusal =
  (expected: (refusal: UndoRefused["refusal"]) => void) => (err: unknown) => {
    if (!(err instanceof UndoRefused)) throw err;
    expected(err.refusal);
    return true;
  };
const notFromBatch = (...records: RemovedRecord[]) =>
  refusal((r) => assert.deepEqual(r, { code: "not_from_batch", records }));

describe("parts in the guided import (#1482)", () => {
  let h: SyncHarness;
  let importer: string;
  let ada: Headers;
  let site: Site;
  let bin: string;

  async function call(
    method: string,
    path: string,
    body?: Sent,
    who = ada,
  ): Promise<Answered> {
    const res = await h.app.request(`http://hum.test/api/sites/${path}`, {
      method,
      headers: { "content-type": "application/json", ...who },
      ...(body && { body: JSON.stringify(body) }),
    });
    const text = await res.text();
    return {
      status: res.status,
      body: res.headers.get("content-type")?.includes("json")
        ? JSON.parse(text)
        : text,
    };
  }

  /** One CSV file as one kind, every known heading mapped. */
  function file(
    kind: ImportKind,
    csv: string,
    {
      name = `${kind}s.csv`,
      unit,
      bins,
      identify = "ID",
      continues,
    }: {
      name?: string;
      unit?: string | null;
      bins?: Bins;
      identify?: string | null;
      continues?: string | null;
    } = {},
  ) {
    const heads = csv.split(/\r?\n/)[0]?.split(",") ?? [];
    // Only what this kind can hold: every kind has a name.
    const takes = (field: ImportField | undefined) =>
      kind === "part"
        ? field !== "parent" && field !== "location"
        : kind === "asset"
          ? ["name", "parent", "location"].includes(field ?? "")
          : ["name", "parent"].includes(field ?? "");
    return {
      file_name: name,
      file: Buffer.from(csv).toString("base64"),
      sources: [
        {
          sheet: null,
          header_row: 1,
          mappings: [
            {
              kind,
              columns: heads.map((head) =>
                takes(HEADS[head]) ? (HEADS[head] ?? null) : null,
              ),
              identify: identify === null ? null : heads.indexOf(identify),
              ...(unit === undefined ? {} : { stock_unit: unit }),
            },
          ],
          ...(bins && { bins }),
          ...(continues === null
            ? { continues, system: "plant" }
            : continues
              ? { continues, continues_file: name }
              : {}),
        },
      ],
    };
  }

  const inBin = (id = bin, words = BLANK): Bins => [
    { ...words, target: { id } },
  ];
  /** The parts file with both questions answered. */
  const answered = (csv = ATLAS, more: Parameters<typeof file>[2] = {}) => ({
    files: [
      file("part", csv, { name: FILE, unit: "each", bins: inBin(), ...more }),
    ],
  });

  const preview = async (send: Sent, at = site.id): Promise<ImportPreview> => {
    const res = await call("POST", `${at}/imports/preview`, send);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    return parseImportPreview(res.body);
  };
  const confirm = (
    send: Sent,
    digest: string,
    { id = randomUUID() as string, who = ada, at = site.id } = {},
  ) => call("POST", `${at}/imports`, { ...send, id, digest }, who);

  async function load(send: Sent): Promise<ImportReport> {
    const res = await confirm(send, (await preview(send)).digest);
    assert.equal(res.status, 201, JSON.stringify(res.body));
    return parseImportReport(res.body);
  }

  const undoPath = (id: string, at = site.id) => `${at}/imports/${id}/undo`;
  const look = async (id: string): Promise<ImportUndo> => {
    const res = await call("GET", undoPath(id));
    assert.equal(res.status, 200, JSON.stringify(res.body));
    return parseImportUndo(res.body);
  };
  const digestOf = (undo: ImportUndo) => {
    assert.equal(undo.state, "ready", JSON.stringify(undo));
    return undo.state === "ready" ? undo.digest : "";
  };
  const sendUndo = (id: string, digest: string, who = ada) =>
    call("POST", undoPath(id), { digest }, who);
  /** What a refused undo answers: what undoing it would do now. */
  const refusedUndo = (answer: Answered): ImportUndo => {
    assert.equal(answer.status, 409, JSON.stringify(answer.body));
    assert.equal(errorOf(answer), "undo_changed");
    return parseImportUndo((answer.body as Sent).undo);
  };
  async function undone(id: string): Promise<ImportReport> {
    const res = await sendUndo(id, digestOf(await look(id)));
    assert.equal(res.status, 200, JSON.stringify(res.body));
    return parseImportReport(res.body);
  }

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

  const newBin = (siteId: string, name = "A-01", room?: string) =>
    withActor(h.pool, h.admin, async (tx) => {
      const storeroom_id =
        room ??
        (
          await createRecord(tx, "storeroom", {
            site_id: siteId,
            name: "Main store",
          })
        ).id;
      const made = await createRecord(tx, "storeroom_bin", {
        site_id: siteId,
        storeroom_id,
        name,
      });
      return { id: made.id, room: storeroom_id };
    });

  /** Runs one step as the Admin, attributed to an import's batch. */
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
    const { id } = await createRecord(tx, "asset", {
      site_id: site.id,
      location_id: location.id,
      name: "Sample pump",
    });
    return { id, location_id: location.id };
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

  /** A PM the Admin makes on the PM screen. */
  const personsPm = (
    assetId: string,
    partId: string,
    within?: { tx: ActorTx; id: string },
  ) =>
    createPmsService(h.appPool).save(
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
  const savedPm = async (assetId: string, partId: string) => {
    const saved = await personsPm(assetId, partId);
    assert.ok("pm" in saved, JSON.stringify(saved));
    return { table: "pm" as const, id: saved.pm.id };
  };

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

  /** Waits until `work` queues for a lock of this `kind`, and fails if it ends first. */
  async function queued(
    work: Promise<unknown>,
    kind: string | null = "advisory",
  ) {
    let ended = false;
    const end = () => {
      ended = true;
    };
    work.then(end, end);
    for (let tries = 0; tries < 200 && !ended; tries++) {
      const waiting = await h.pool.query(
        `SELECT 1 FROM pg_stat_activity
         WHERE wait_event_type = 'Lock' AND datname = current_database()
           AND ($1::text IS NULL OR wait_event = $1)`,
        [kind],
      );
      if (waiting.rowCount) return;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    assert.fail("never waited for the lock");
  }

  /** The atlas file imported, and what its first part is. */
  async function imported(csv = ATLAS, continues?: string | null) {
    const report = await load(answered(csv, { continues }));
    const ids = report.outcomes.flatMap((o) => o.record_id ?? []);
    const [first = "", second = ""] = ids;
    const found = await h.pool.query<{ id: string }>(
      "SELECT id FROM part_bin WHERE part_id = $1",
      [first],
    );
    return {
      batch: report.id,
      report,
      ids,
      first,
      second,
      shelf: found.rows[0]?.id ?? "",
    };
  }

  /**
   * One batch with two parts, a PM listing the first and an order planning it.
   * PMs and orders can't be imported yet, so the test makes them as the batch.
   */
  async function mixed(continues?: string | null) {
    const batch = await imported(ATLAS, continues);
    const made = await asImport(batch.batch, async (tx) => {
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

  /** The undo's own steps, inside a transaction the test holds open. */
  async function undoIn(tx: ActorTx, batch: string) {
    await lockUndo(tx, site.id, batch);
    const plan = await planUndo(tx.client, site.id, batch);
    assert.ok(plan?.undo.state === "ready");
    await writeUndo(tx, site.id, batch, plan, { role: "Admin", company: true });
  }

  /** The undo as the owner of PMs or work orders calls it. */
  const undoWith = (
    batch: string,
    removing: readonly RemovedRecord[],
    removeOthers = (tx: ActorTx) => removeListed(tx, removing),
  ) =>
    asImport(
      batch,
      async (tx) => {
        await lockUndo(tx, site.id, batch, removing);
        const plan = await planUndo(tx.client, site.id, batch, removing);
        assert.ok(plan);
        if (plan.undo.state === "ready")
          await writeUndo(
            tx,
            site.id,
            batch,
            plan,
            { role: "Admin", company: true },
            () => removeOthers(tx),
          );
        return plan.undo;
      },
      h.pool,
    );
  const neverCalled = async () => assert.fail("removeOthers was called");

  const ledger = async (at = site.id) => {
    const list = await createOpeningBalancesService({ pool: h.appPool }).list(
      importer,
      at,
    );
    assert.ok(!("error" in list));
    return list;
  };

  before(async () => {
    h = await startSyncHarness();
    importer = await h.person("Example Importer", "Admin");
    const session = await h.signIn(importer);
    ada = h.bearer(session.token);
    // Keep active requests from refreshing this shared session during whole-table comparisons.
    await withActor(h.pool, importer, (tx) =>
      tx.client.query(
        "UPDATE auth_session SET last_seen_at = now() + interval '1 day' WHERE device_id = $1",
        [session.device_id],
      ),
    );
  });
  after(() => h.close());
  beforeEach(async () => {
    site = await h.createSite("North Mill", [importer], ["Storekeeper"]);
    bin = (await newBin(site.id)).id;
  });

  it("asks for the unit and the bin once each, even with exactly one bin, and saves nothing until told", async () => {
    const untouched = await everything();
    const seen = await preview({ files: [file("part", ATLAS)] });
    assert.deepEqual(why(seen), [
      "unit_missing",
      "unit_missing",
      "missing_cost",
    ]);
    assert.deepEqual(seen.parts, {
      places: [{ ...BLANK, source: "parts.csv", records: 3, target: null }],
      bins: [{ id: bin, name: "A-01", storeroom: "Main store" }],
      no_unit: 3,
    });
    const withUnit = { files: [file("part", ATLAS, { unit: "each" })] };
    const half = await preview(withUnit);
    assert.deepEqual(why(half), [
      "bin_unplaced",
      "bin_unplaced",
      "missing_cost",
    ]);
    const sent = await confirm(withUnit, half.digest);
    assert.deepEqual([sent.status, errorOf(sent)], [409, "nothing_new"]);
    assert.deepEqual(await everything(), untouched);
  });

  it("says there is nowhere to put stock at a site with no bins, and lets it be left out", async () => {
    await withActor(h.pool, h.admin, (tx) =>
      removeRecord(tx, "storeroom_bin", bin),
    );
    const csv = `${ATLAS}P4,Sample gasket\n`;
    assert.deepEqual(
      (await preview({ files: [file("part", csv)] })).parts?.bins,
      [],
    );
    const report = await load(
      answered(csv, { bins: [{ ...BLANK, target: "left_out" }] }),
    );
    assert.deepEqual(why(report), ["left_out", "left_out", "left_out", "new"]);
    assert.deepEqual(
      (await stock()).map(({ name, on_hand }) => [name, on_hand]),
      [["Sample gasket", null]],
    );
  });

  it("brings the parts file in: 8 at 2.50, 4 at 0, and the blank cost held", async () => {
    const events = async () =>
      (await h.pool.query("SELECT count(*) FROM hum_event")).rows[0];
    const quiet = await events();
    const send = answered();
    const report = await load(send);
    const row = { stock_unit: "each", batch_id: report.id };
    assert.deepEqual(await stock(), [
      { ...row, name: "Coil seal", on_hand: 8, value: 20, source_ref: "P1" },
      { ...row, name: "Shim ring", on_hand: 4, value: 0, source_ref: "P2" },
    ]);
    assert.deepEqual(why(report), ["new", "new", "missing_cost"]);
    assert.deepEqual(report.counts, {
      new: 2,
      refreshed: 0,
      no_change: 0,
      skipped: 0,
      left_out: 0,
      error: 1,
    });
    assert.deepEqual(
      report.outcomes.map((o) => [o.kind, !!o.record_id, !!o.code]),
      [
        ["part", true, true],
        ["part", true, true],
        ["part", false, false],
      ],
    );
    assert.match(report.outcomes[0]?.code ?? "", /^PRT-\d+$/);
    assert.deepEqual(report.outcomes[2]?.cells?.[0]?.slice(0, 3), [
      "P3",
      "Baffle clip",
      "",
    ]);
    assert.deepEqual(report.sources?.[0]?.bins, inBin());
    assert.equal(report.sources?.[0]?.mapping?.stock_unit, "each");
    const again = await call("GET", `${site.id}/imports/${report.id}`);
    assert.deepEqual(parseImportReport(again.body), report);

    assert.deepEqual(await events(), quiet);
    const audit = await h.pool.query(
      `SELECT DISTINCT source, source_id::text, source_name, actor_role, source_by_role
       FROM audit_entry WHERE site_id = $1 AND created_by = $2`,
      [site.id, importer],
    );
    assert.deepEqual(audit.rows, [
      {
        source: "import",
        source_id: report.id,
        source_name: FILE,
        actor_role: "Admin",
        source_by_role: "Admin",
      },
    ]);
  });

  it("tells a zero cost from none, and reads quantities up to what one row can book", async () => {
    const report = await load(
      answered(
        "ID,Name,Quantity,Cost\nS1,Sample gasket,0,\nS2,Sample washer,999999999,999.9999\nS3,Sample spring,100000000,100000000\nS4,Sample pin,3,\nS5,Sample clip,-1,2\nS6,Sample nut,1,free\n",
      ),
    );
    assert.deepEqual(why(report), [
      "new",
      "new",
      "balance_out_of_range",
      "missing_cost",
      "invalid_quantity",
      "invalid_cost",
    ]);
    assert.deepEqual(
      (await stock()).map(({ name, on_hand }) => [name, on_hand]),
      [
        ["Sample gasket", null],
        ["Sample washer", 999999999],
      ],
    );
    await undone(report.id);
    assert.deepEqual(await stock(), []);
  });

  it("imports stock with no old number once, however often and at once it is sent", async () => {
    const csv =
      "Name,Quantity,Cost\nSample gasket,8,2.50\nSample gasket,8,2.50\n";
    const send = answered(csv, { identify: null });
    const { digest } = await preview(send);
    const id = randomUUID();
    const sent = await Promise.all(
      [1, 2, 3].map(() => confirm(send, digest, { id })),
    );
    sent.push(await confirm(send, digest, { id }));
    assert.deepEqual(
      sent.map(({ status }) => status),
      [201, 201, 201, 201],
    );
    for (const { body } of sent) assert.deepEqual(body, sent[0]?.body);
    const booked = {
      name: "Sample gasket",
      stock_unit: "each",
      on_hand: 8,
      value: 20,
      source_ref: null,
      batch_id: id,
    };
    assert.deepEqual(await stock(), [booked, booked]);
    const later = await confirm(send, digest);
    assert.equal(errorOf(later), "needs_identifying_column");
    await undone(id);
    assert.deepEqual(await stock(), []);
  });

  it("two different imports of one file at once bring it in once", async () => {
    const send = answered();
    const { digest } = await preview(send);
    const both = await Promise.all([
      confirm(send, digest),
      confirm(send, digest),
    ]);
    assert.deepEqual(both.map(({ status }) => status).sort(), [201, 409]);
    const lost = both.find(({ status }) => status === 409);
    assert.ok(lost);
    assert.equal(errorOf(lost), "sources_needed");
    const won = both.find((r) => r.status === 201);
    const continues = parseImportReport(won?.body).id;
    assert.deepEqual(why(await preview(answered(ATLAS, { continues }))), [
      "no_change",
      "no_change",
      "missing_cost",
    ]);
    assert.equal((await stock()).length, 2);
  });

  it("refuses a bin choice that isn't exact, repeats, fits no row or isn't this site's", async () => {
    const elsewhere = await newBin((await h.createSite("South Mill", [])).id);
    const target = { id: bin };
    const cases: [string, unknown][] = [
      ["another site's bin", [{ ...BLANK, target: { id: elsewhere.id } }]],
      ["no bin at all", [{ ...BLANK, target: { id: randomUUID() } }]],
      ["words no row has", [{ ...BLANK, bin: "Z", target }]],
      ["a repeated group", [...inBin(), ...inBin()]],
      ["an unknown key", [{ ...BLANK, target, name: "A-01" }]],
      [
        "an unknown key of the target",
        [{ ...BLANK, target: { id: bin, row: 2 } }],
      ],
      ["a missing word", [{ storeroom: "", target }]],
      ["untrimmed words", [{ storeroom: " ", bin: "", target }]],
      ["not a list", { ...BLANK, target }],
    ];
    const untouched = await everything();
    const first = file("part", ATLAS, { unit: "each" });
    const [source] = first.sources;
    const files = (more: Sent) => ({
      files: [{ ...first, sources: [{ ...source, ...more }] }],
    });
    const { digest } = await preview(files({}));
    const refusedSet = async (label: string, send: Sent) => {
      for (const res of [
        await call("POST", `${site.id}/imports/preview`, send),
        await confirm(send, digest),
      ])
        assert.deepEqual(
          [res.status, errorOf(res)],
          [400, "bad_request"],
          label,
        );
    };
    for (const [label, bins] of cases) await refusedSet(label, files({ bins }));
    await refusedSet("an unknown key of the source", files({ bin: target }));
    // Repeated across two files, and with no parts file to belong to.
    const other = file("part", ATLAS.replace(/^P/gm, "Q"), {
      name: "more.csv",
      unit: "each",
      bins: inBin(),
    });
    await refusedSet("two files", { files: [...answered().files, other] });
    const place = file("location", "ID,Name\nL1,Kiln Hall\n");
    await refusedSet("no parts", {
      files: [{ ...place, sources: [{ ...place.sources[0], bins: inBin() }] }],
    });
    for (const stock_unit of ["", " box", "x".repeat(61), 1])
      await refusedSet(
        `unit ${stock_unit}`,
        files({ mappings: [{ ...source?.mappings[0], stock_unit }] }),
      );
    await refusedSet("a unit for assets", {
      files: [
        {
          ...place,
          sources: [
            {
              ...place.sources[0],
              mappings: [
                { ...place.sources[0]?.mappings[0], stock_unit: "each" },
              ],
            },
          ],
        },
      ],
    });
    // The one-file request came before parts.
    await refusedSet("one file", {
      file_name: FILE,
      file: first.file,
      mapping: source?.mappings[0],
    });
    assert.deepEqual(await everything(), untouched);
  });

  it("asks again when the chosen bin went, and checks only once it holds the stock lock", async () => {
    const send = answered();
    const { digest } = await preview(send);
    let writing: Promise<Answered> | undefined;
    await withActor(h.pool, h.admin, async (tx) => {
      await stockLedger(tx).lockSites([site.id]);
      await removeRecord(tx, "storeroom_bin", bin);
      writing = confirm(send, digest);
      await queued(writing);
      const written = await h.pool.query(
        `SELECT w.relation::regclass::text AS name FROM pg_locks q
         JOIN pg_locks w ON w.pid = q.pid AND w.mode = 'RowExclusiveLock'
         WHERE q.locktype = 'advisory' AND NOT q.granted
           AND w.relation IN ('part'::regclass, 'import_batch'::regclass)
           AND w.database = (SELECT oid FROM pg_database WHERE datname = current_database())`,
      );
      assert.deepEqual(written.rows, [], "wrote before it held the stock lock");
    });
    assert.ok(writing);
    const now = changed(await writing);
    assert.deepEqual(why(now), [
      "bin_unplaced",
      "bin_unplaced",
      "missing_cost",
    ]);
    assert.equal(now.parts?.places[0]?.target, null);
    assert.deepEqual(await stock(), []);
    assert.deepEqual(why(await preview(send)), why(now));
  });

  it("leaves no part behind when an old number is booked between the preview and the import", async () => {
    const send = answered();
    const { digest } = await preview(send);
    const earlier = await withActor(h.pool, h.admin, (tx) =>
      createRecord<RecordFields & { code: string }>(tx, "part", {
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
          bin_id: bin,
          quantity: 3,
          unit_cost: 10,
        },
      ],
    });
    assert.ok(!("error" in posted));
    const untouched = await everything();
    const now = changed(await confirm(send, digest));
    assert.deepEqual(await everything(), untouched);
    assert.deepEqual(why(now), ["new", "source_id_booked", "missing_cost"]);
    assert.deepEqual(now.outcomes[1]?.reason, {
      code: "source_id_booked",
      matches: [{ by: "code", value: earlier.code }],
    });
    // Changing the number in the file settles it.
    assert.deepEqual(why(await load(answered(ATLAS.replace("P2", "P2-B")))), [
      "new",
      "new",
      "missing_cost",
    ]);
  });

  it("books both systems' opening stock when their old numbers coincide", async () => {
    const files = ["Seal", "Ring"].map((name) => {
      const upload = file(
        "part",
        `ID,Name,Unit,Quantity,Cost\nP1,${name},each,1,2\n`,
        {
          name: `${name}.csv`,
          continues: null,
          ...(name === "Seal" ? { bins: inBin() } : {}),
        },
      );
      return {
        ...upload,
        sources: upload.sources.map((source) => ({ ...source, system: name })),
      };
    });
    const report = await load({ files });
    assert.deepEqual(
      report.outcomes.map((o) => o.source_id),
      ["P1", "P1"],
    );
    assert.equal(new Set(report.outcomes.map((o) => o.record_id)).size, 2);
    assert.equal((await stock()).length, 2);
  });

  it("matches a part number only in the system the Admin chose", async () => {
    const parts = (name: string, continues: string | null) => ({
      files: [
        file("part", `ID,Name,Unit,Quantity,Cost\nP1,${name},each,1,2\n`, {
          bins: inBin(),
          name: FILE,
          continues,
        }),
      ],
    });
    const first = await load(parts("Shim ring", null));
    const second = await load(parts("Coil seal", null));
    assert.notEqual(
      first.outcomes[0]?.record_id,
      second.outcomes[0]?.record_id,
    );
    assert.equal((await stock()).length, 2);
    assert.equal(second.outcomes[0]?.source_id, "P1");
    for (const batch of [first, second]) {
      const seen = await preview(parts("Shim ring", batch.id));
      assert.deepEqual(why(seen), [
        batch === first ? "no_change" : "refreshed",
      ]);
    }
  });

  it("refreshes the same part by old number without touching stock or cost", async () => {
    const { first, batch, shelf } = await imported();
    const moved = await createPartMovementsService(h.appPool).write(
      importer,
      site.id,
      issueFrom(shelf),
    );
    assert.ok(!("error" in moved));
    const held = await stock();
    const events = async () =>
      (await h.pool.query("SELECT count(*) FROM hum_event")).rows[0];
    const quiet = await events();
    const csv = ATLAS.replace("Coil seal,2.50,,,,,8", "Coil ring,9,,,,,80");
    const later = await load(
      answered(`${csv}P4,Sample gasket,1,,,,,2\n`, { continues: batch }),
    );
    assert.deepEqual(why(later), [
      "refreshed",
      "no_change",
      "missing_cost",
      "new",
    ]);
    assert.equal(later.outcomes[0]?.record_id, first);
    assert.deepEqual(later.outcomes[0]?.reason, {
      code: "refreshed",
      revived: false,
      differences: [{ field: "name", hum: "Coil seal", file: "Coil ring" }],
    });
    assert.deepEqual(
      (await stock()).filter(({ batch_id }) => batch_id !== later.id),
      held.map((row) =>
        row.name === "Coil seal" ? { ...row, name: "Coil ring" } : row,
      ),
    );
    assert.deepEqual(await events(), quiet);
    assert.equal((await undone(later.id)).refreshes?.restored, 1);
    assert.deepEqual(await stock(), held);
    assert.deepEqual(await events(), quiet);
    const audit = await h.pool.query(
      `SELECT after_value ->> 'name' AS name FROM audit_entry
       WHERE table_name = 'part' AND record_id = $1 AND source = 'import'
         AND source_id = $2 AND created_by = $3 ORDER BY id`,
      [first, later.id, importer],
    );
    assert.deepEqual(audit.rows, [
      { name: "Coil ring" },
      { name: "Coil seal" },
    ]);
  });

  it("lists missing parts and protects a later edit from stale Undo and the next refresh", async () => {
    const { batch, first, second } = await imported();
    const send = answered(
      ATLAS.replace(/P2,.*\n/, "").replace("Coil seal", "Seal II"),
      { continues: batch },
    );
    const next = await load(send);
    assert.equal(next.outcomes[0]?.record_id, first);
    assert.deepEqual(
      next.missing.map((r) => r.id),
      [second],
    );
    const digest = digestOf(await look(next.id));
    await withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "part", first, { description: "Hand edit" }),
    );
    const stale = refusedUndo(await sendUndo(next.id, digest));
    assert.equal(stale.state, "ready");
    const result = await undone(next.id);
    assert.deepEqual(
      result.refreshes?.edited.map((r) => r.id),
      [first],
    );
    const previewed = await preview(answered(ATLAS, { continues: batch }));
    const row = previewed.outcomes[0];
    assert.equal(row?.result, "skipped");
    assert.equal(row?.reason?.code, "edited");
    assert.deepEqual(row.reason.differences, [
      { field: "name", hum: "Seal II", file: "Coil seal" },
      { field: "description", hum: "Hand edit", file: null },
    ]);
  });

  it("leaves nothing when it fails after booking: no parts, stock, batch, matches or audit", async () => {
    const send = answered();
    const { digest } = await preview(send);
    await h.pool.query(`
      CREATE FUNCTION test_fail() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF (SELECT count(*) FROM part_opening_balance WHERE site_id = NEW.site_id) = 2
        THEN RAISE EXCEPTION 'failed after booking'; END IF;
        RETURN NEW;
      END $$;
      CREATE TRIGGER test_fail BEFORE INSERT ON import_batch_row
        FOR EACH ROW EXECUTE FUNCTION test_fail()`);
    const body = { ...send, save: [{ sources: [FILE], name: "Atlas" }] };
    try {
      const untouched = await everything();
      const res = await confirm(body, digest);
      assert.equal(res.status, 500);
      assert.deepEqual(await everything(), untouched);
    } finally {
      await h.pool.query(
        "DROP TRIGGER test_fail ON import_batch_row; DROP FUNCTION test_fail()",
      );
    }
    assert.equal((await confirm(body, digest)).status, 201);
  });

  it("reports an old number too long to book as its row's error, and takes the same number without stock", async () => {
    // Two UTF-16 units each: 101 characters, 202 units.
    const long = "🔩".repeat(101);
    const send = answered(
      `ID,Name,Quantity,Cost\n${long},Sample bolt,2,1\n${long}🔧,Sample nut,,\n`,
    );
    const seen = await preview(send);
    const res = await confirm(send, seen.digest);
    assert.equal(res.status, 201, JSON.stringify(res.body).slice(0, 80));
    assert.deepEqual(why(seen), ["too_long", "new"]);
    assert.deepEqual(why(parseImportReport(res.body)), ["too_long", "new"]);
  });

  it("answers a write refused with nothing changed as a failure, not a new preview, keeps nothing, and works once the cause is gone", async (t) => {
    const send = {
      ...answered(),
      save: [{ sources: [FILE], name: `Refused ${randomUUID()}` }],
    };
    const { digest } = await preview(answered());
    const id = randomUUID();
    // Every part starts tracking serial numbers, which an import never has.
    await h.pool.query(`
      CREATE FUNCTION test_refuse() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN NEW.tracks_serial_spares := true; RETURN NEW; END $$;
      CREATE TRIGGER test_refuse BEFORE INSERT ON part
        FOR EACH ROW EXECUTE FUNCTION test_refuse()`);
    const logged = t.mock.method(console, "error", () => {});
    try {
      const untouched = await everything();
      const res = await confirm(send, digest, { id });
      assert.deepEqual(res, { status: 500, body: "Internal Server Error" });
      assert.deepEqual(await everything(), untouched);
      assert.equal((await preview(answered())).digest, digest);
    } finally {
      await h.pool.query(
        "DROP TRIGGER test_refuse ON part; DROP FUNCTION test_refuse()",
      );
    }
    assert.deepEqual(
      logged.mock.calls.map(({ arguments: [err] }) => String(err)),
      [
        "Error: import refused at record 1: opening stock withheld, invalid_serial_number",
      ],
    );
    const done = await confirm(send, digest, { id });
    assert.equal(done.status, 201, JSON.stringify(done.body));
    assert.deepEqual(await confirm(send, digest, { id }), done);
    assert.equal((await stock()).length, 2);
  });

  for (const kind of ["part", "asset", "location"] as const)
    for (const when of ["before", "while"] as const)
      it(`gives a new preview when what a ${kind} file needs is removed ${when} it writes`, async () => {
        const hall = await withActor(h.pool, h.admin, (tx) =>
          createRecord(tx, "location", { site_id: site.id, name: "Kiln Hall" }),
        );
        const send = {
          part: answered(),
          asset: { files: [file("asset", PLANT.asset)] },
          location: {
            files: [file("location", "ID,Name,Parent\nL2,Bay,Kiln Hall\n")],
          },
        }[kind];
        const seen = await preview(send);
        assert.ok(seen.counts.new > 0);
        const remove = (tx: ActorTx) =>
          kind === "part"
            ? removeRecord(tx, "storeroom_bin", bin)
            : removeRecord(tx, "location", hall.id);
        // Held here, the first record it writes waits, with the plan made.
        const held = {
          part: `code:${site.organisation_id}:part`,
          asset: `asset:${site.id}`,
          location: `location:${site.id}`,
        }[kind];
        let sent: Promise<Answered> | undefined;
        await withActor(h.pool, h.admin, async (tx) => {
          if (when === "while") {
            await tx.client.query(
              "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
              [held],
            );
            sent = confirm(send, seen.digest);
            await queued(sent);
          }
          await remove(tx);
        });
        const again = changed(await (sent ?? confirm(send, seen.digest)));
        assert.notEqual(again.digest, seen.digest);
        assert.equal(again.counts.new, 0);
        const left = await h.pool.query(
          `SELECT id FROM import_batch WHERE site_id = $1
           UNION ALL SELECT id FROM part WHERE site_id = $1
           UNION ALL SELECT id FROM asset WHERE site_id = $1`,
          [site.id],
        );
        assert.deepEqual(left.rows, []);
      });

  it("lets a company or site Admin import and undo, and nobody else, whoever can book stock by hand", async () => {
    const send = answered();
    const { digest } = await preview(send);
    const signedIn = async (roles: string[] | null) => {
      const person = await h.person(`Example ${randomUUID()}`);
      if (roles)
        await withActor(h.pool, h.admin, (tx) =>
          createRecord(tx, "site_member", {
            site_id: site.id,
            person_id: person,
            roles,
          }),
        );
      return h.bearer((await h.signIn(person)).token);
    };
    const own = await signedIn(["Technician", "Admin"]);
    const keeper = await signedIn(["Storekeeper", "Manager"]);
    const stranger = await signedIn(null);
    const batch = await load(
      answered("ID,Name\nZ1,Sample gasket\n", { bins: [] }),
    );
    const undoing = digestOf(await look(batch.id));
    const settled = await stock();
    for (const [who, status, error] of [
      [keeper, 403, "role_refused"],
      [stranger, 404, "not_found"],
    ] as const)
      for (const res of [
        await call("POST", `${site.id}/imports/preview`, send, who),
        await confirm(send, digest, { who }),
        await call("GET", undoPath(batch.id), undefined, who),
        await sendUndo(batch.id, undoing, who),
      ])
        assert.deepEqual([res.status, errorOf(res)], [status, error]);
    assert.deepEqual(await stock(), settled);
    await undone(batch.id);
    const made = await confirm(send, (await preview(send)).digest, {
      who: own,
    });
    assert.equal(made.status, 201, JSON.stringify(made.body));
    const { id } = parseImportReport(made.body);
    const gone = await sendUndo(id, digestOf(await look(id)), own);
    assert.equal(gone.status, 200, JSON.stringify(gone.body));
    const roles = await h.pool.query(
      `SELECT DISTINCT actor_role, actor_company_role, source_by_role
       FROM audit_entry WHERE source_id = $1`,
      [id],
    );
    assert.deepEqual(roles.rows, [
      {
        actor_role: "Admin",
        actor_company_role: false,
        source_by_role: "Admin",
      },
    ]);
  });

  it("saves the unit for the company, and never a bin, a storeroom or a choice of one", async () => {
    const csv =
      "ID,Name,Unit,Storeroom,Bin,Quantity,Cost\nP1,Coil seal,EA,Secret store,Secret bin,8,2\nP2,Shim ring,,Hidden room,H9,4,1\n";
    const send = file("part", csv, {
      name: FILE,
      unit: "box",
      bins: inBin(bin, { storeroom: "Hidden room", bin: "H9" }),
    });
    const rule = (column: number, from: string, to: string) => ({
      column,
      matches: [{ from, to }],
    });
    const mapping = {
      ...send.sources[0]?.mappings[0],
      rules: [
        rule(2, "EA", "each"),
        {
          column: 3,
          matches: [
            { from: "Secret store", to: "Main store" },
            { from: "Hidden room", to: "Hidden room" },
          ],
        },
        {
          column: 4,
          matches: [
            { from: "Secret bin", to: "A-01" },
            { from: "H9", to: "H9" },
          ],
        },
      ],
    };
    const files = [
      { ...send, sources: [{ ...send.sources[0], mappings: [mapping] }] },
    ];
    const save = [{ sources: [FILE], name: "Parts layout" }];
    const { digest } = await preview({ files });
    const made = await confirm({ files, save }, digest);
    assert.equal(made.status, 201, JSON.stringify(made.body));
    assert.deepEqual(
      (await stock()).map((s) => [s.name, s.stock_unit, s.on_hand]),
      [
        ["Coil seal", "each", 8],
        ["Shim ring", "box", 4],
      ],
    );

    const south = await h.createSite("South Mill", [importer]);
    const theirs = await newBin(south.id, "S-77");
    const listed = await call("GET", `${south.id}/import-matches`);
    const [set] = listed.body as { name: string; mappings: unknown[] }[];
    assert.equal(set?.name, "Parts layout");
    assert.deepEqual(set?.mappings, [
      {
        kind: "part",
        columns: mapping.columns,
        identify: 0,
        stock_unit: "box",
        rules: [rule(2, "EA", "each")],
      },
    ]);
    const stored = await h.pool.query(
      "SELECT to_jsonb(m)::text AS row FROM import_matches m WHERE name = 'Parts layout'",
    );
    for (const text of [JSON.stringify(listed.body), stored.rows[0]?.row])
      for (const word of [bin, "Secret", "Hidden", "Main store", "A-01", "H9"])
        assert.ok(!text.includes(word), word);
    // The other site sees its own bins alone, and is asked for each.
    const there = await preview(
      { files: [file("part", csv, { unit: "box" })] },
      south.id,
    );
    assert.deepEqual(there.parts?.bins, [
      { id: theirs.id, name: "S-77", storeroom: "Main store" },
    ]);
    assert.deepEqual(why(there), ["bin_unplaced", "bin_unplaced"]);
  });

  const PLANT = {
    location: "ID,Name\nL1,Kiln Hall\n",
    asset: "ID,Name,Location\nA1,Coil pump,Kiln Hall\n",
  };
  /** Three files, parts first, each its own source. */
  const plant = (continues: string | null = null) => ({
    files: [
      ...answered(ATLAS, { continues }).files,
      file("asset", PLANT.asset, { continues }),
      file("location", PLANT.location, { continues }),
      file("part", "ID,Name,Unit\nP8,Sample gasket,box\n", {
        name: "more.csv",
        continues,
      }),
    ],
  });

  it("brings locations, assets and two parts files in as one, names each file, and undoes them as one", async () => {
    const report = await load(plant());
    assert.equal(report.counts.new, 5);
    const audit = await h.pool.query(
      `SELECT DISTINCT table_name, source_name FROM audit_entry
       WHERE source_id = $1 AND action = 'create'
         AND table_name IN ('location', 'asset', 'part', 'part_opening_balance')
       ORDER BY 1, 2`,
      [report.id],
    );
    assert.deepEqual(
      audit.rows.map((r) => [r.table_name, r.source_name]),
      [
        ["asset", "assets.csv"],
        ["location", "locations.csv"],
        ["part", FILE],
        ["part", "more.csv"],
        ["part_opening_balance", FILE],
      ],
    );
    const named = await h.pool.query(
      `SELECT e.source_name FROM audit_entry e JOIN part p ON p.id = e.record_id
       WHERE e.action = 'create' AND p.name = 'Sample gasket' AND e.source_id = $1`,
      [report.id],
    );
    assert.deepEqual(named.rows, [{ source_name: "more.csv" }]);

    const ready = await look(report.id);
    assert.ok(ready.state === "ready");
    assert.equal(ready.removed, 5);
    assert.deepEqual(ready.by_kind, {
      asset: 1,
      location: 1,
      part: 3,
      person: 0,
      work_order: 0,
      kept_locations: 0,
    });
    // Something on the asset holds the parts and their stock too.
    const asset = report.outcomes.find((o) => o.kind === "asset")?.record_id;
    const pm = await savedPm(
      asset ?? "",
      report.outcomes.find((o) => o.source_id === "P8")?.record_id ?? "",
    );
    const held = await stock();
    assert.deepEqual(
      blockers(refusedUndo(await sendUndo(report.id, ready.digest))),
      [["pm", [pm.id]]],
    );
    assert.deepEqual(await stock(), held);
    await withActor(h.pool, h.admin, (tx) => removeListed(tx, [pm]));

    await undone(report.id);
    assert.deepEqual(await stock(), []);
    const left = await h.pool.query(
      `SELECT id FROM location WHERE site_id = $1 AND deleted_at IS NULL
       UNION ALL SELECT id FROM asset WHERE site_id = $1 AND deleted_at IS NULL`,
      [site.id],
    );
    assert.deepEqual(left.rows, []);
    assert.equal((await load(plant())).counts.new, 5);
  });

  it("keeps a Retired asset with its location, and still takes the parts back out", async () => {
    const report = await load(plant());
    const asset = report.outcomes.find((o) => o.kind === "asset")?.record_id;
    const res = await h.app.request(
      `http://hum.test/api/assets/${asset}/retire`,
      {
        method: "POST",
        headers: { "content-type": "application/json", ...ada },
        body: JSON.stringify({
          reason: "Scrapped",
          children: "move_up",
          child_ids: [],
        }),
      },
    );
    assert.equal(res.status, 200, await res.text());
    const done = await undone(report.id);
    assert.deepEqual(done.kept.map((k) => k.name).sort(), [
      "Coil pump",
      "Kiln Hall",
    ]);
    assert.deepEqual(await stock(), []);
    const again = await preview(plant(report.id));
    assert.deepEqual(
      again.outcomes.map((o) => [o.kind, o.reason?.code ?? o.result]).sort(),
      [
        ["asset", "refreshed"],
        ["location", "refreshed"],
        ["part", "missing_cost"],
        ["part", "new"],
        ["part", "new"],
        ["part", "new"],
      ],
    );
  });

  it("splits one mixed sheet into locations, assets and parts", async () => {
    const csv =
      "Type,ID,Name,Location,Unit,Quantity,Cost\nPlace,L1,Kiln Hall,,,,\nMachine,A1,Coil pump,Kiln Hall,,,\nSpare,P1,Coil seal,,each,8,2.5\nSpare,P2,Shim ring,,each,,\nNote,N1,Ignore,,,,\n";
    const heads = csv.split("\n")[0]?.split(",") ?? [];
    const mapped = (kind: ImportKind, ...fields: string[]) => ({
      kind,
      columns: heads.map((head) =>
        fields.includes(head) ? (HEADS[head] ?? null) : null,
      ),
      identify: 1,
    });
    const files = [
      {
        file_name: "mixed.csv",
        file: Buffer.from(csv).toString("base64"),
        sources: [
          {
            sheet: null,
            header_row: 1,
            mappings: [
              mapped("location", "Name"),
              mapped("asset", "Name", "Location"),
              mapped("part", "Name", "Unit", "Quantity", "Cost"),
            ],
            split: {
              column: 0,
              choices: [
                { value: "Place", kind: "location" },
                { value: "Machine", kind: "asset" },
                { value: "Spare", kind: "part" },
                { value: "Note", kind: "left_out" },
              ],
            },
            bins: inBin(),
          },
        ],
      },
    ];
    const report = await load({ files });
    assert.deepEqual(
      report.outcomes.map((o) => [o.kind, o.source_id, o.result]).sort(),
      [
        ["asset", "A1", "new"],
        ["location", "L1", "new"],
        ["part", "P1", "new"],
        ["part", "P2", "new"],
        [undefined, null, "left_out"],
      ].sort(),
    );
    assert.deepEqual(
      (await stock()).map((s) => [s.name, s.on_hand]),
      [
        ["Coil seal", 8],
        ["Shim ring", null],
      ],
    );
    await undone(report.id);
  });

  it("takes one sheet's rows as places, machines and parts at once", async () => {
    const csv =
      "Name,Spare,Unit\nKiln Hall,Coil seal,each\nCoil Bay,Shim ring,each\n";
    const files = [
      {
        file_name: "wide.csv",
        file: Buffer.from(csv).toString("base64"),
        sources: [
          {
            sheet: null,
            header_row: 1,
            mappings: [
              { kind: "location", columns: ["name", null, null], identify: 0 },
              {
                kind: "part",
                columns: [null, "name", "stock_unit"],
                identify: 1,
              },
            ],
          },
        ],
      },
    ];
    const report = await load({ files });
    assert.deepEqual(
      report.outcomes.map((o) => [o.kind, o.name, o.result]),
      [
        ["location", "Kiln Hall", "new"],
        ["location", "Coil Bay", "new"],
        ["part", "Coil seal", "new"],
        ["part", "Shim ring", "new"],
      ],
    );
    await undone(report.id);
  });

  it("books every unnumbered part row of a sheet that also holds locations, and undoes all or nothing", async () => {
    const csv =
      "Place,Spare,Unit,Quantity,Cost\nKiln Hall,Coil seal,each,8,2.5\nKiln Hall,Coil seal,each,8,2.5\n";
    const files = [
      {
        file_name: "wide.csv",
        file: Buffer.from(csv).toString("base64"),
        sources: [
          {
            sheet: null,
            header_row: 1,
            mappings: [
              {
                kind: "location",
                columns: ["name", null, null, null, null],
                identify: null,
              },
              {
                kind: "part",
                columns: [null, "name", "stock_unit", "quantity", "unit_cost"],
                identify: null,
              },
            ],
            bins: inBin(),
          },
        ],
      },
    ];
    const expected = [
      ["location", "Kiln Hall", [2, 3], "new"],
      ["part", "Coil seal", [2], "new"],
      ["part", "Coil seal", [3], "new"],
    ];
    const listed = ({ outcomes }: ImportPreview | ImportReport) =>
      outcomes.map((o) => [o.kind, o.name, o.rows, o.result]);
    const seen = await preview({ files });
    assert.deepEqual(listed(seen), expected);
    assert.equal(seen.counts.new, 3);

    const report = await load({ files });
    assert.deepEqual(listed(report), expected);
    assert.equal(report.counts.new, 3);
    const booked = {
      name: "Coil seal",
      stock_unit: "each",
      on_hand: 8,
      value: 20,
      source_ref: null,
      batch_id: report.id,
    };
    assert.deepEqual(await stock(), [booked, booked]);
    assert.equal((await ledger()).site_summary.total_opening_value, 40);
    await undone(report.id);
    assert.deepEqual(await stock(), []);

    // Stock moved on one of the two parts keeps the whole batch.
    const again = await load({ files });
    const [, , second] = again.outcomes.map((o) => o.record_id ?? "");
    const shelf = await h.pool.query<{ id: string }>(
      "SELECT id FROM part_bin WHERE part_id = $1",
      [second],
    );
    const digest = digestOf(await look(again.id));
    const moved = await createPartMovementsService(h.appPool).write(
      importer,
      site.id,
      issueFrom(shelf.rows[0]?.id ?? ""),
    );
    assert.ok(!("error" in moved));
    const untouched = await everything();
    for (const undo of [
      await look(again.id),
      refusedUndo(await sendUndo(again.id, digest)),
    ])
      assert.deepEqual(blockers(undo), [
        ["part_movement", [moved.movement.id]],
      ]);
    assert.deepEqual(await everything(), untouched);
    assert.deepEqual((await stock()).map((s) => s.on_hand).sort(), [7, 8]);
  });

  it("reads parts from a workbook's sheet", async () => {
    const book = readFileSync(
      new URL("./import-fixtures/plant-review.xlsx", import.meta.url),
    ).toString("base64");
    const upload = { file_name: "plant.xlsx", file: book };
    const read = await call("POST", `${site.id}/imports/read`, upload);
    const sheets = (
      read.body as { sources: { sheet: string; rows: { cells: string[] }[] }[] }
    ).sources;
    const sheet = sheets.find((s) => s.sheet === "Mixed");
    const width = Math.max(...(sheet?.rows ?? []).map((r) => r.cells.length));
    const name = sheet?.rows[0]?.cells.indexOf("Name") ?? -1;
    assert.ok(name >= 0, JSON.stringify(sheet?.rows[0]));
    const report = await load({
      files: [
        {
          ...upload,
          sources: [
            {
              sheet: "Mixed",
              header_row: 1,
              mappings: [
                {
                  kind: "part",
                  columns: Array.from({ length: width }, (_, i) =>
                    i === name ? "name" : null,
                  ),
                  identify: null,
                  stock_unit: "each",
                },
              ],
            },
          ],
        },
      ],
    });
    assert.ok(report.counts.new > 0);
    assert.equal(report.counts.new, (await stock()).length);
    assert.deepEqual(report.outcomes[0]?.origins, [
      { source: "plant.xlsx › Mixed", row: 2 },
    ]);
  });

  it("imports and undoes 2,000 stocked parts in one transaction", async (t) => {
    const rows = Array.from(
      { length: 2000 },
      (_, i) => `Q${i},Sample part ${i},3,1.25`,
    );
    const send = answered(`ID,Name,Quantity,Cost\n${rows.join("\n")}\n`);
    const timed = async <T>(what: string, run: () => Promise<T>) => {
      const from = performance.now();
      const result = await run();
      t.diagnostic(`${what}: ${Math.round(performance.now() - from)} ms`);
      return result;
    };
    const { digest } = await timed("preview", () => preview(send));
    const made = await timed("import", () => confirm(send, digest));
    assert.equal(made.status, 201);
    const report = parseImportReport(made.body);
    assert.equal(report.counts.new, 2000);
    assert.equal((await ledger()).site_summary.total_opening_value, 7500);
    const plan = await timed("undo preview", () => look(report.id));
    const gone = await timed("undo", () => sendUndo(report.id, digestOf(plan)));
    assert.equal(gone.status, 200);
    assert.deepEqual(await stock(), []);
  });

  it("undoes untouched stock, leaves no value in the stock reports, keeps the ledger's rows and lets the file in again", async () => {
    const earlier = await load(
      answered("ID,Name,Quantity,Cost\nK1,Sample keeper,5,3\n"),
    );
    const reports = async () => ({
      opening: await ledger(),
      parts: (await call("GET", `${site.id}/parts`)).body,
    });
    const before = await reports();
    const kept = await stock();
    const { batch, ids } = await imported(ATLAS, null);
    assert.equal((await ledger()).site_summary.total_opening_value, 35);
    const done = await undone(batch);
    assert.ok(done.undone);
    assert.deepEqual(why(done), ["new", "new", "missing_cost"]);
    // Another import's stock, value and average cost are as they were.
    assert.deepEqual(await reports(), before);
    assert.deepEqual(await stock(), kept);
    const rows = await h.pool.query(
      `SELECT o.quantity::float, o.unit_cost::float, o.total_value::float, c.stock_value::float,
              o.deleted_at IS NOT NULL AND b.deleted_at IS NOT NULL
                AND c.deleted_at IS NOT NULL AND p.deleted_at IS NOT NULL AS removed
       FROM part_opening_balance o JOIN part p ON p.id = o.part_id
       JOIN part_bin b ON b.id = o.part_bin_id JOIN part_site_cost c ON c.part_id = p.id
       WHERE o.part_id = ANY ($1) ORDER BY o.source_ref`,
      [ids],
    );
    assert.deepEqual(rows.rows, [
      {
        quantity: 8,
        unit_cost: 2.5,
        total_value: 20,
        stock_value: 20,
        removed: true,
      },
      {
        quantity: 4,
        unit_cost: 0,
        total_value: 0,
        stock_value: 0,
        removed: true,
      },
    ]);
    const settled = await everything();
    const twice = await sendUndo(batch, "0".repeat(64));
    assert.deepEqual(
      [twice.status, parseImportReport(twice.body)],
      [200, done],
    );
    assert.deepEqual(await everything(), settled);

    const again = await imported(ATLAS, null);
    assert.deepEqual(
      (await stock()).map((s) => [s.source_ref, s.on_hand, s.batch_id]),
      [
        ["P1", 8, again.batch],
        ["K1", 5, earlier.id],
        ["P2", 4, again.batch],
      ],
    );
  });

  it("two people undoing at once undo it once", async () => {
    const { batch, ids } = await imported();
    const digest = digestOf(await look(batch));
    const both = await Promise.all([
      sendUndo(batch, digest),
      sendUndo(batch, digest),
    ]);
    assert.deepEqual(
      both.map(({ status }) => status),
      [200, 200],
    );
    assert.deepEqual(both[0]?.body, both[1]?.body);
    const removals = await h.pool.query(
      "SELECT count(*)::int AS n FROM audit_entry WHERE record_id = ANY ($1) AND action = 'remove'",
      [ids],
    );
    assert.equal(removals.rows[0]?.n, ids.length);
  });

  it("an undo and an import at once end as if one came first", async () => {
    const { batch } = await imported();
    const undoing = digestOf(await look(batch));
    const next = answered(`${ATLAS}P4,Sample gasket,1,,,,,2\n`, {
      continues: batch,
    });
    const { digest } = await preview(next);
    const [gone, came] = await Promise.all([
      sendUndo(batch, undoing),
      confirm(next, digest),
    ]);
    if (gone.status === 200) {
      assert.equal(came.status, 409);
      assert.equal(errorOf(came), "sources_needed");
      assert.deepEqual(
        why(
          await preview(
            answered(`${ATLAS}P4,Sample gasket,1,,,,,2\n`, { continues: null }),
          ),
        ),
        ["new", "new", "missing_cost", "new"],
      );
      assert.deepEqual(await stock(), []);
    } else {
      assert.equal(refusedUndo(gone).state, "later");
      assert.equal(came.status, 201);
      assert.equal((await stock()).length, 3);
    }
  });

  it("won't undo stock a movement used, names the movement and changes nothing", async () => {
    const { batch, shelf } = await imported();
    const digest = digestOf(await look(batch));
    const moved = await createPartMovementsService(h.appPool).write(
      importer,
      site.id,
      issueFrom(shelf),
    );
    assert.ok(!("error" in moved));
    const untouched = await everything();
    for (const undo of [
      await look(batch),
      refusedUndo(await sendUndo(batch, digest)),
    ])
      assert.deepEqual(blockers(undo), [
        ["part_movement", [moved.movement.id]],
      ]);
    assert.deepEqual(await everything(), untouched);
  });

  it("lets exactly one of a movement and an undo win, whichever comes first", async () => {
    const issue = (tx: ActorTx, from: string) =>
      applyPartMovement(tx, site.id, issueFrom(from));

    const moved = await imported();
    const digest = digestOf(await look(moved.batch));
    let undoing: Promise<Answered> | undefined;
    await withActor(h.appPool, importer, async (tx) => {
      assert.ok(!("error" in (await issue(tx, moved.shelf))));
      undoing = sendUndo(moved.batch, digest);
      await queued(undoing);
    });
    assert.ok(undoing);
    assert.equal(refusedUndo(await undoing).state, "blocked");
    assert.deepEqual(
      (await stock()).map(({ on_hand }) => on_hand),
      [7, 4],
    );

    site = await h.createSite("East Mill", [importer], ["Storekeeper"]);
    bin = (await newBin(site.id)).id;
    const gone = await imported();
    let issuing = Promise.resolve() as Promise<unknown>;
    await asImport(gone.batch, async (tx) => {
      await undoIn(tx, gone.batch);
      issuing = withActor(h.appPool, importer, (other) =>
        issue(other, gone.shelf),
      );
      await queued(issuing);
    });
    assert.deepEqual(await issuing, { error: "not_found" });
    assert.deepEqual(await stock(), []);
  });

  it("lets exactly one of a guest bin count assignment and an undo win", async () => {
    const invited = await call("POST", `${site.id}/guests`, {
      name: "Sample Counter",
      email: "counter@example.test",
      ends_on: "2099-12-31",
    });
    assert.equal(invited.status, 201);
    const guest = (invited.body as { guest: { id: string } }).guest.id;
    const order = await withActor(h.pool, h.admin, async (tx) => {
      const asset = await newAsset(tx);
      const { id } = await insertWorkOrder(tx, tx.actor, site.id, {
        asset_id: asset.id,
        location_id: asset.location_id,
        title: "Check the shelf",
        work_type: "corrective",
        sub_type_id: null,
        description: null,
        estimated_hours: null,
        urgency: "normal",
      });
      await updateRecord(tx, "work_order", id, {
        assignee_ids: JSON.stringify([guest]),
      });
      return id;
    });
    const orders = createWorkOrdersService({ pool: h.appPool });
    const assign = (bin_id: string, actor = importer) =>
      orders.changeBinCountAssignment(actor, order, {
        kind: "assign",
        guest_id: guest,
        bin_id,
      });
    const assignments = async () =>
      (
        await h.pool.query(
          `SELECT id, part_bin_id FROM work_order_bin_count_assignment
           WHERE work_order_id = $1 AND deleted_at IS NULL`,
          [order],
        )
      ).rows;

    const gone = await imported();
    assert.deepEqual(await assign(gone.shelf, guest), { error: "not_found" });
    const { waiting } = await asImport(gone.batch, async (tx) => {
      await undoIn(tx, gone.batch);
      const waiting = assign(gone.shelf);
      await queued(waiting, null);
      return { waiting };
    });
    const refused = await waiting;
    assert.deepEqual(await stock(), []);
    assert.deepEqual(await assignments(), []);
    assert.deepEqual(refused, { error: "not_found" });
    assert.deepEqual(await assign(gone.shelf), { error: "not_found" });

    const kept = await imported(
      "ID,Name,Quantity,Cost\nU1,Sample gasket,1,1\n",
    );
    const before = await stock();
    const digest = digestOf(await look(kept.batch));
    // Pause the assignment after it takes stock but before it locks the order.
    const { assigning, undoing } = await withActor(
      h.pool,
      h.admin,
      async (tx) => {
        await tx.client.query(
          "SELECT 1 FROM work_order WHERE id = $1 FOR UPDATE",
          [order],
        );
        const assigning = assign(kept.shelf);
        await queued(assigning, "transactionid");
        const undoing = sendUndo(kept.batch, digest);
        await queued(undoing);
        return { assigning, undoing };
      },
    );
    const saved = await assigning;
    assert.ok("id" in saved);
    assert.deepEqual(blockers(refusedUndo(await undoing)), [
      ["work_order", [order]],
    ]);
    // A guest posting a count holds the assignment while waiting for stock.
    await withActor(h.appPool, guest, async (tx) => {
      assert.ok(
        await assignedGuestCount(
          tx,
          site.id,
          {
            id: saved.id,
            bin: kept.shelf,
            countedAt: new Date(),
          },
          true,
        ),
      );
      const retry = await Promise.race([
        assign(kept.shelf),
        new Promise<null>((done) => setTimeout(done, 5000, null).unref()),
      ]);
      assert.deepEqual(retry, saved);
    });
    assert.deepEqual(await assignments(), [
      { id: saved.id, part_bin_id: kept.shelf },
    ]);
    assert.deepEqual(await stock(), before);
  });

  it("a stock target, asset link or bin that waits for an undo never lands on the removed part", async () => {
    const { batch, first } = await imported();
    const asset = await withActor(h.appPool, importer, newAsset);
    const { id: spare, room } = await newBin(
      site.id,
      "B-02",
      (
        await h.pool.query(
          "SELECT storeroom_id AS id FROM storeroom_bin WHERE id = $1",
          [bin],
        )
      ).rows[0].id,
    );
    let waiting: Promise<Answered[]> | undefined;
    await asImport(batch, async (tx) => {
      await undoIn(tx, batch);
      waiting = Promise.all([
        call(
          "PUT",
          `${site.id}/parts/${first}/storerooms/${room}/stock-targets`,
          {
            minimum: 1,
            maximum: 5,
            version: 0,
          },
        ),
        call("POST", `${site.id}/assets/${asset.id}/parts`, { part_id: first }),
        call("POST", `${site.id}/parts/${first}/bins`, { bin_id: spare }),
        call("PATCH", `${site.id}/parts/${first}`, { name: "Renamed" }),
      ]);
      await queued(waiting);
      await new Promise((resolve) => setTimeout(resolve, 300));
    });
    assert.deepEqual(
      (await waiting)?.map(({ status }) => status),
      [404, 404, 404, 404],
    );
    const left = await h.pool.query(
      `SELECT id FROM part_stock_target WHERE part_id = $1
       UNION ALL SELECT id FROM asset_part WHERE part_id = $1
       UNION ALL SELECT id FROM part_bin WHERE part_id = $1 AND deleted_at IS NULL`,
      [first],
    );
    assert.deepEqual(left.rows, []);
  });

  it("takes the stock lock before it locks a part to undo", async () => {
    const { batch, ids } = await imported();
    const digest = digestOf(await look(batch));
    let undoing: Promise<Answered> | undefined;
    await withActor(h.appPool, importer, async (tx) => {
      await stockLedger(tx).lockSites([site.id]);
      undoing = sendUndo(batch, digest);
      await queued(undoing);
      await tx.client.query(
        "SELECT 1 FROM part WHERE id = ANY ($1::uuid[]) FOR UPDATE NOWAIT",
        [ids],
      );
    });
    assert.equal((await undoing)?.status, 200);
  });

  it("takes the assets' lock before the stock lock when the batch has both, as an asset's own change does", async () => {
    const report = await load(plant());
    const digest = digestOf(await look(report.id));
    const next = {
      files: [
        ...answered("ID,Name,Quantity,Cost\nN1,Sample gasket,1,1\n", {
          continues: null,
        }).files,
        file("location", "ID,Name\nL2,Sample yard\n", { continues: null }),
      ],
    };
    const seen = (await preview(next)).digest;
    for (const start of [
      () => confirm(next, seen),
      () => sendUndo(report.id, digest),
    ]) {
      let waiting: Promise<Answered> | undefined;
      await withActor(h.appPool, importer, async (tx) => {
        await tx.client.query(
          "SELECT pg_advisory_xact_lock(hashtextextended('asset:' || $1::text, 0))",
          [site.id],
        );
        waiting = start();
        await queued(waiting);
        const free = await tx.client.query<{ held: boolean }>(
          "SELECT pg_try_advisory_xact_lock(hashtextextended('part-reservations:' || $1::text, 0)) AS held",
          [site.id],
        );
        assert.equal(free.rows[0]?.held, true);
      });
      assert.notEqual((await waiting)?.status, 500);
    }
  });

  it("holds only its own site's stock when it has parts alone, so assets, locations and other sites carry on", async () => {
    const [asset, elsewhere] = await withActor(h.pool, h.admin, async (tx) => [
      await newAsset(tx),
      await createRecord(tx, "location", { site_id: site.id, name: "Yard" }),
    ]);
    const other = await h.createSite("South Mill", [importer]);
    const { batch, first } = await imported();
    const digest = digestOf(await look(batch));
    const next = answered("ID,Name,Quantity,Cost\nN1,Sample gasket,1,1\n");
    const lockOf = (tx: ActorTx, key: string) =>
      tx.client.query<{ free: boolean }>(
        "SELECT pg_try_advisory_xact_lock(hashtextextended($1, 0)) AS free",
        [key],
      );
    // Retiring it or changing its state would wait: its PMs hold parts.
    let [from, to] = [asset.location_id, elsewhere.id].map((location_id) => ({
      location_id,
      parent_id: null,
    }));
    for (const { start, stop, kind } of [
      {
        start: () => sendUndo(batch, digest),
        stop: `SELECT 1 FROM part WHERE id = '${first}' FOR UPDATE`,
        kind: "transactionid",
      },
      {
        start: async () => confirm(next, (await preview(next)).digest),
        stop: `SELECT pg_advisory_xact_lock(hashtextextended('code:${site.organisation_id}:part', 0))`,
        kind: "advisory",
      },
    ]) {
      let waiting: Promise<Answered> | undefined;
      await withActor(h.pool, h.admin, async (tx) => {
        await tx.client.query(stop);
        waiting = start();
        await queued(waiting, kind);
        for (const [key, free] of [
          [`import:${site.id}`, false],
          [`part-reservations:${site.id}`, false],
          [`import:${other.id}`, true],
          [`part-reservations:${other.id}`, true],
          [`asset:${other.id}`, true],
        ] as const)
          assert.equal((await lockOf(tx, key)).rows[0]?.free, free, key);
        await withActor(h.pool, h.admin, async (edit) => {
          await edit.client.query("SET LOCAL lock_timeout = '2s'");
          await newAsset(edit);
        });
        const moved = await Promise.race([
          h.app.request(`/api/assets/${asset.id}/move`, {
            method: "POST",
            headers: { "content-type": "application/json", ...ada },
            body: JSON.stringify({ from, to }),
          }),
          new Promise<null>((done) => setTimeout(done, 5000, null).unref()),
        ]);
        assert.equal(moved?.status, 200, await moved?.text());
        [from, to] = [to, from];
      });
      const done = await waiting;
      assert.ok(done && done.status < 300, JSON.stringify(done?.body));
    }
  });

  /** Each table with a link to a part or its bin, and what an undo calls its rows. */
  const LINKS: Record<
    string,
    ImportDependentKind | "own" | "extends" | "shared"
  > = {
    part_bin: "part_bin",
    part_opening_balance: "part_opening_balance",
    part_site_cost: "own",
    // These two extend a movement row by row, so the movement stands for them.
    part_bin_count_movement: "extends",
    part_issue_hole: "extends",
    // Holds parts shared by the company only, and an import makes a site's own.
    asset_type_part: "shared",
    asset_part: "asset_part",
    document: "document",
    part_bin_count: "part_count",
    part_movement: "part_movement",
    part_stock_target: "part_stock_target",
    part_transfer: "part_transfer",
    part_transfer_site: "part_transfer",
    part_vendor: "part_vendor",
    purchase_request: "purchase",
    purchase_terms: "purchase",
    serial_spare_repair_cycle: "serial_spare_repair",
    work_order_bin_count_assignment: "work_order",
    work_order_part_pick: "work_order",
    work_order_part_reservation: "work_order",
  };

  it("covers every table that refers to a part or its bin", async () => {
    // A table missing here needs an answer: does it stop an undo?
    const { rows } = await h.pool.query<{ table: string }>(
      `SELECT DISTINCT conrelid::regclass::text AS "table" FROM pg_constraint
       WHERE contype = 'f' AND confrelid IN ('part'::regclass, 'part_bin'::regclass)`,
    );
    assert.deepEqual(
      rows.map(({ table }) => table).sort(),
      Object.keys(LINKS).sort(),
    );
    const extensions = await h.pool.query<{ table: string }>(
      `SELECT f.conrelid::regclass::text AS "table" FROM pg_constraint f
       JOIN pg_constraint k ON k.conrelid = f.conrelid AND k.contype = 'p' AND k.conkey = f.conkey
       WHERE f.contype = 'f' AND f.confrelid = 'part_movement'::regclass ORDER BY 1`,
    );
    assert.deepEqual(
      extensions.rows.map(({ table }) => table),
      ["part_bin_count_movement", "part_issue_hole"],
    );
    await assert.rejects(
      withActor(h.pool, h.admin, async (tx) => {
        const type = await createRecord(tx, "asset_type", {
          organisation_id: site.organisation_id,
          name: `Sample type ${randomUUID()}`,
        });
        const part = await createRecord(tx, "part", {
          organisation_id: site.organisation_id,
          site_id: site.id,
          name: "Sample gasket",
          stock_unit: "each",
        });
        await createRecord(tx, "asset_type_part", {
          organisation_id: site.organisation_id,
          asset_type_id: type.id,
          part_id: part.id,
        });
      }),
      /part_not_shared/,
    );
  });

  it("finds a dependent in each of those tables, and ignores one that was removed", async () => {
    const { batch, first, shelf } = await imported();
    const other = await withActor(h.pool, h.admin, async (tx) => {
      const asset = await newAsset(tx);
      const pm = await newPm(tx, asset.id, []);
      return {
        asset: asset.id,
        order: (await newOrder(tx, asset.id, pm.id, [])).id,
      };
    });
    const linked = JSON.stringify([{ part_id: first }]);
    const id = randomUUID();
    const row: Record<string, unknown> = {
      id,
      site_id: site.id,
      part_id: first,
      part_bin_id: shelf,
      asset_id: other.asset,
      work_order_id: other.order,
      transfer_id: id,
      batch_id: randomUUID(),
      name: "Sample",
      title: "Sample",
    };
    const none = {
      planned_parts: "[]",
      pm_unplaced_parts: "[]",
      checkpoints: "[]",
    };
    const cases: [string, string, Record<string, unknown>][] = [
      ...Object.entries(LINKS).flatMap(([table, kind]): typeof cases =>
        [
          "own",
          "extends",
          "shared",
          "part_bin",
          "part_opening_balance",
        ].includes(kind)
          ? []
          : [[table, kind, row]],
      ),
      ["pm", "pm", { ...row, ...none, parts: linked }],
      ["work_order", "work_order", { ...row, ...none, planned_parts: linked }],
      [
        "work_order",
        "work_order",
        { ...row, ...none, pm_unplaced_parts: linked },
      ],
    ];
    const rolledBack = new Error("rolled back");
    for (const [table, kind, values] of cases)
      await assert.rejects(
        withActor(h.pool, h.admin, async (tx) => {
          // An unconstrained stand-in with the real columns, which shadows the table.
          await tx.client.query(
            `CREATE TEMP TABLE ${table} ON COMMIT DROP AS SELECT * FROM ${table} WITH NO DATA`,
          );
          const has = await tx.client.query<{ name: string }>(
            `SELECT attname AS name FROM pg_attribute
             WHERE attrelid = 'pg_temp.${table}'::regclass AND attnum > 0`,
          );
          const columns = has.rows
            .map(({ name }) => name)
            .filter((n) => n in values);
          await tx.client.query(
            `INSERT INTO ${table} (${columns.join(", ")})
             VALUES (${columns.map((_, i) => `$${i + 1}`).join(", ")})`,
            columns.map((c) => values[c]),
          );
          const plan = async () =>
            (await planUndo(tx.client, site.id, batch))?.undo ?? assert.fail();
          const counted =
            columns.includes("work_order_id") && kind === "work_order"
              ? other.order
              : id;
          assert.deepEqual(blockers(await plan()), [[kind, [counted]]], table);
          await tx.client.query(`UPDATE ${table} SET deleted_at = now()`);
          assert.equal((await plan()).state, "ready", table);
          throw rolledBack;
        }),
        (err) => {
          if (err !== rolledBack) throw err;
          return true;
        },
      );
  });

  it("is blocked by a receipt, by stock from elsewhere and by a bin someone added", async () => {
    const { batch, first, second } = await imported();
    const spare = await withActor(h.pool, h.admin, async (tx) => {
      const { rows } = await tx.client.query(
        "SELECT storeroom_id FROM storeroom_bin WHERE id = $1",
        [bin],
      );
      const { storeroom_id } = rows[0];
      const extra = await createRecord(tx, "storeroom_bin", {
        site_id: site.id,
        storeroom_id,
        name: "A-02",
      });
      return createRecord(tx, "part_bin", {
        site_id: site.id,
        storeroom_id,
        bin_id: extra.id,
        part_id: second,
      });
    });
    const more = await createOpeningBalancesService({
      pool: h.appPool,
    }).postBatch(importer, site.id, {
      source: "person",
      rows: [{ part_id: first, bin_id: bin, quantity: 1, unit_cost: 1 }],
    });
    assert.ok(!("error" in more));
    const receipt = randomUUID();
    const request = randomUUID();
    const found = await withActor(h.pool, h.admin, async (tx) => {
      for (const table of ["purchase_request", "purchase_receipt"])
        await tx.client.query(
          `CREATE TEMP TABLE ${table} ON COMMIT DROP AS SELECT * FROM ${table} WITH NO DATA`,
        );
      await tx.client.query(
        "INSERT INTO purchase_request (id, site_id, part_id, deleted_at) VALUES ($1, $2, $3, now())",
        [request, site.id, first],
      );
      await tx.client.query(
        "INSERT INTO purchase_receipt (id, site_id, request_id) VALUES ($1, $2, $3)",
        [receipt, site.id, request],
      );
      return planUndo(tx.client, site.id, batch);
    });
    assert.ok(found);
    assert.deepEqual(blockers(found.undo), [
      ["part_opening_balance", [more.rows[0]?.entry_id]],
      ["part_bin", [spare.id]],
      ["purchase", [receipt]],
    ]);
  });

  it("never touches another site's parts or batches", async () => {
    const { batch } = await imported();
    const home = site;
    const homeBin = bin;
    const held = await stock();
    site = await h.createSite("South Mill", [importer], ["Storekeeper"]);
    bin = (await newBin(site.id)).id;
    const there = await imported();
    const theirs = await stock();
    assert.equal(theirs.length, 2);
    const wrong = await call("POST", undoPath(batch), {
      digest: "0".repeat(64),
    });
    assert.equal(wrong.status, 404);
    await undone(there.batch);
    site = home;
    bin = homeBin;
    assert.deepEqual(await stock(), held);
  });

  describe("undone with the PMs and work orders of its batch", () => {
    it("removes them and its parts together, and nothing else", async () => {
      const other = await imported(
        "ID,Name,Quantity,Cost\nU1,Sample keeper,8,2.5\n",
      );
      const moved = await createPartMovementsService(h.appPool).write(
        importer,
        site.id,
        issueFrom(other.shelf),
      );
      assert.ok(!("error" in moved));
      const { batch, ids, removing } = await mixed(null);
      assert.deepEqual(
        blockers(await look(batch)).map(([kind]) => kind),
        ["work_order", "pm"],
      );
      const kept = (await stock()).filter((s) => s.batch_id === other.batch);
      assert.equal((await undoWith(batch, removing)).state, "ready");
      assert.deepEqual(await stock(), kept);
      const left = await h.pool.query(
        `SELECT id FROM part WHERE id = ANY ($1) AND deleted_at IS NULL
         UNION ALL SELECT id FROM pm WHERE id = ANY ($2) AND deleted_at IS NULL
         UNION ALL SELECT id FROM work_order WHERE id = ANY ($2) AND deleted_at IS NULL`,
        [ids, removing.map(({ id }) => id)],
      );
      assert.deepEqual(left.rows, []);
      const settled = await everything();
      assert.equal(
        (await undoWith(batch, removing, neverCalled)).state,
        "undone",
      );
      assert.deepEqual(await everything(), settled);
    });

    it("is blocked by a person's PM on either part, names only that and removes nothing", async () => {
      for (const which of ["first", "second"] as const) {
        const made = await mixed();
        const theirs = await savedPm(made.asset, made[which]);
        const untouched = await everything();
        assert.deepEqual(
          blockers(await undoWith(made.batch, made.removing, neverCalled)),
          [["pm", [theirs.id]]],
        );
        assert.deepEqual(await everything(), untouched);
        await withActor(h.pool, h.admin, (tx) => removeListed(tx, [theirs]));
        await undoWith(made.batch, made.removing);
      }
    });

    it("refuses a listed record the batch didn't create at this site, or only refreshed", async () => {
      const { batch, first, asset, removing } = await mixed();
      const theirs = await savedPm(asset, first);
      const otherBatch = await asImport(randomUUID(), (tx) =>
        newPm(tx, asset, [first]),
      );
      const refreshed = await withActor(h.appPool, importer, (tx) =>
        newPm(tx, asset, []),
      );
      await asImport(batch, async (tx) =>
        updateRecord(tx, "pm", refreshed.id, {
          parts: await linkTo(tx, [first]),
        }),
      );
      const home = site;
      site = await h.createSite("South Mill", [importer]);
      // The same batch ID, but at another site.
      const elsewhere = await asImport(batch, async (tx) =>
        newPm(tx, (await newAsset(tx)).id, []),
      );
      site = home;
      const untouched = await everything();
      for (const listed of [theirs, otherBatch, refreshed, elsewhere])
        await assert.rejects(
          undoWith(batch, [...removing, listed], neverCalled),
          notFromBatch(listed),
        );
      const [blocked] = blockers(await undoWith(batch, removing, neverCalled));
      assert.deepEqual(
        [blocked?.[0], [...(blocked?.[1] ?? [])].sort()],
        ["pm", [theirs.id, otherBatch.id, refreshed.id].sort()],
      );
      assert.deepEqual(await everything(), untouched);
    });

    it("rolls everything back when a listed record is still there, or a new link appeared", async () => {
      const { batch, second, asset, pm, order, removing } = await mixed();
      const untouched = await everything();
      const stillUsed = (id: () => string | undefined) =>
        refusal((r) =>
          assert.deepEqual(
            r.code === "still_used" &&
              r.dependents.map((d) => [d.kind, d.records.map((x) => x.id)]),
            [["pm", [id()]]],
          ),
        );
      await assert.rejects(
        undoWith(batch, removing, (tx) => removeListed(tx, [order])),
        stillUsed(() => pm.id),
      );
      assert.deepEqual(await everything(), untouched);
      let added: RemovedRecord | undefined;
      await assert.rejects(
        undoWith(batch, removing, async (tx) => {
          await removeListed(tx, removing);
          added = await newPm(tx, asset, [second]);
        }),
        stillUsed(() => added?.id),
      );
      assert.deepEqual(await everything(), untouched);
    });

    it("is blocked by the batch's own Cancelled work order, listed or not", async () => {
      const { batch, pm, order, removing } = await mixed();
      await asImport(batch, (tx) =>
        cancelWorkOrder(tx, site.id, order.id, "approved", "No longer needed"),
      );
      const untouched = await everything();
      for (const listed of [removing, [pm]])
        assert.deepEqual(blockers(await undoWith(batch, listed, neverCalled)), [
          ["work_order", [order.id]],
        ]);
      assert.deepEqual(await everything(), untouched);
    });

    it("is blocked by a stock movement, even one the batch made", async () => {
      const { batch, shelf, removing } = await mixed();
      const moved = await asImport(batch, (tx) =>
        applyPartMovement(tx, site.id, issueFrom(shelf)),
      );
      assert.ok(!("error" in moved));
      const untouched = await everything();
      assert.deepEqual(
        blockers(await undoWith(batch, removing, neverCalled)).map(
          ([kind]) => kind,
        ),
        ["part_movement"],
      );
      assert.deepEqual(await everything(), untouched);
    });

    it("lets exactly one of a person's PM save and an undo win, whichever comes first", async () => {
      const saved = await mixed();
      const pmId = randomUUID();
      let undoing: Promise<ImportUndo> | undefined;
      await withActor(h.appPool, importer, async (tx) => {
        const made = await personsPm(saved.asset, saved.first, {
          tx,
          id: pmId,
        });
        assert.ok("pm" in made, JSON.stringify(made));
        undoing = undoWith(saved.batch, saved.removing, neverCalled);
        await queued(undoing);
      });
      assert.ok(undoing);
      assert.deepEqual(blockers(await undoing), [["pm", [pmId]]]);

      site = await h.createSite("East Mill", [importer], ["Storekeeper"]);
      bin = (await newBin(site.id)).id;
      const gone = await imported();
      const asset = await withActor(h.appPool, importer, newAsset);
      let saving = Promise.resolve() as Promise<unknown>;
      await asImport(gone.batch, async (tx) => {
        await undoIn(tx, gone.batch);
        saving = personsPm(asset.id, gone.first);
        await queued(saving);
      });
      assert.equal(
        ((await saving) as { problem?: string }).problem,
        "part_not_found",
      );
    });
  });
});
