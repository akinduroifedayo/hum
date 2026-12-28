import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { after, before, it } from "node:test";
import {
  type ActorTx,
  createRecord,
  setAuditContext,
  updateRecord,
  withActor,
} from "@hum/db";
import {
  checkPmDraft,
  pmDay,
  readImportCsv,
  startPmSchedule,
  stepPm,
} from "@hum/session";
import {
  pmImportDependents,
  undoPmImport,
  writeImportedMeter,
  writeImportedPm,
} from "../src/import-pm-writes.ts";
import { type MappedPmRecord, mapPmRecord } from "../src/import-pms.ts";
import { createPmsService, runPmSweep } from "../src/pms.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

// #1484: mapped PMs and meters written and undone inside the caller's
// transaction, on a real database. All names are invented.

type Mapped = ReturnType<typeof mapPmRecord>;
type Pm = Extract<Mapped, { kind: "pm" }>;
type Meter = Extract<Mapped, { kind: "meter" }>;

let h: SyncHarness;
let site: string;
let otherSite: string;
let hall: string;
let clock = new Date("2026-09-24T12:00:00Z");

before(async () => {
  h = await startSyncHarness({ now: () => clock.getTime() });
  site = (await h.createSite("Sample Works", [], ["Viewer"], "UTC")).id;
  otherSite = (await h.createSite("Example Mill", [], ["Viewer"], "UTC")).id;
  hall = await place(site);
});
after(() => h?.close());

const place = (at: string) =>
  withActor(
    h.appPool,
    h.admin,
    async (tx) =>
      (await createRecord(tx, "location", { site_id: at, name: "Coil Bay" }))
        .id,
  );

const makeAsset = (name: string, at = site, location = hall) =>
  withActor(
    h.appPool,
    h.admin,
    async (tx) =>
      (
        await createRecord(tx, "asset", {
          site_id: at,
          location_id: location,
          name,
        })
      ).id,
  );

/** What the shared runner does around the routines: the batch and its audit source. */
async function importing<T>(
  work: (tx: ActorTx) => Promise<T>,
  { batch = randomUUID() as string, at = site } = {},
) {
  return withActor(h.appPool, h.admin, async (tx) => {
    await setAuditContext(tx, {
      role: { role: "Admin", company: true },
      source: {
        kind: "import",
        id: batch,
        name: "atlas.csv",
        by: { personId: h.admin, role: { role: "Admin", company: true } },
      },
    });
    const last = await tx.client.query(
      "SELECT coalesce(max(number), 0) + 1 AS n FROM import_batch WHERE site_id = $1",
      [at],
    );
    await createRecord(tx, "import_batch", {
      id: batch,
      site_id: at,
      number: last.rows[0].n,
      // The batch's own check knows no PM kind yet; the runner's lane adds it.
      kind: "pm",
      file_name: "atlas.csv",
      headers: "[]",
      columns: "[]",
      digest: "0".repeat(64),
    });
    return { batch, made: await work(tx) };
  });
}

const undo = (batch: string, at = site) =>
  withActor(h.appPool, h.admin, (tx) => undoPmImport(tx, at, batch));

function map(
  values: MappedPmRecord["values"],
  asset: string,
  meters: { id: string; asset_id: string; reading: number | null }[] = [],
  source_id = "X1",
) {
  return mapPmRecord(
    {
      source_id,
      rows: [2],
      origins: [{ source: "atlas.csv", row: 2 }],
      values,
    },
    {
      now: clock,
      timeZone: "UTC",
      siteShare: 0.1,
      assets: new Map([[values.asset ?? "", [asset]]]),
      meters: new Map([["Run", meters]]),
    },
  );
}
const asPm = (mapped: Mapped): Pm => {
  assert.equal(mapped.kind, "pm", JSON.stringify(mapped));
  return mapped as Pm;
};
const asMeter = (mapped: Mapped): Meter => {
  assert.equal(mapped.kind, "meter", JSON.stringify(mapped));
  return mapped as Meter;
};
const calendar = (asset: string, more = {}) =>
  asPm(
    map(
      {
        kind: "pm",
        asset: "a",
        title: "Oil drive",
        interval_days: "7",
        ...more,
      },
      asset,
    ),
  );
const dial = (asset: string, latest_reading?: string) =>
  asMeter(
    map(
      {
        kind: "meter",
        asset: "a",
        name: "Run",
        meter_kind: "counter",
        unit: "cycles",
        latest_reading,
      },
      asset,
    ),
  );
const metered = (
  asset: string,
  meter: string,
  reading: number | null,
  last_done_reading?: string,
) =>
  asPm(
    map(
      {
        kind: "pm",
        asset: "a",
        title: "Service",
        meter: "Run",
        meter_interval: "100",
        last_done_reading,
      },
      asset,
      [{ id: meter, asset_id: asset, reading }],
    ),
  );

async function write(tx: ActorTx, pm: Pm): Promise<string> {
  const made = await writeImportedPm(tx, site, pm, clock);
  assert.ok("id" in made, JSON.stringify(made));
  return made.id;
}
async function writeDial(tx: ActorTx, meter: Meter): Promise<string> {
  const made = await writeImportedMeter(tx, site, meter, clock);
  assert.ok("id" in made, JSON.stringify(made));
  return made.id;
}

const pmRow = async (id: string) =>
  (
    await h.pool.query(
      `SELECT *, start_on::text, next_due_on::text FROM pm WHERE id = $1`,
      [id],
    )
  ).rows[0];

const sideEffects = async () =>
  (
    await h.pool.query(`SELECT
      (SELECT count(*)::int FROM work_order) AS orders,
      (SELECT count(*)::int FROM hum_event) AS events,
      (SELECT count(*)::int FROM notification) AS notifications,
      (SELECT count(*)::int FROM mail_delivery) AS mail,
      (SELECT count(*)::int FROM person) AS people,
      (SELECT count(*)::int FROM login) AS logins,
      (SELECT count(*)::int FROM pm_cycle_outcome) AS outcomes`)
  ).rows[0];

const written = async () =>
  (
    await h.pool.query(`SELECT
      (SELECT count(*)::int FROM pm) AS pms,
      (SELECT count(*)::int FROM meter) AS meters,
      (SELECT count(*)::int FROM meter_reading) AS readings,
      (SELECT count(*)::int FROM document) AS documents`)
  ).rows[0];

const switchOn = async (id: string) => {
  const answer = await createPmsService(h.appPool, () =>
    clock.getTime(),
  ).switchOn(h.admin, site, id);
  assert.ok(!("error" in answer), JSON.stringify(answer));
};

/** The scheduler model alone, from the mapped draft: started off, then switched on. */
function model(pm: Pm, asset: string, reading: number | null, on = true) {
  const { plan } = checkPmDraft(pm.draft, {
    today: clock.toISOString().slice(0, 10),
    siteShare: 0.1,
  });
  assert.ok(plan);
  const day = pmDay(clock.toISOString().slice(0, 10));
  const { state } = startPmSchedule(plan, {
    day,
    assets: { [asset]: "in_service" },
    reading,
    switched_off_reason: "import",
  });
  return on ? stepPm(state, { type: "switch_on", day }).state : state;
}

function atlas(name: string, id: string) {
  const table = readImportCsv(
    readFileSync(new URL(`./import-fixtures/${name}`, import.meta.url)),
  );
  assert.ok("rows" in table);
  const row = table.rows.find(
    (r) => r.cells[table.headers.indexOf("ID")] === id,
  );
  assert.ok(row);
  return (header: string) => row.cells[table.headers.indexOf(header)] ?? "";
}

it("the Atlas PM and meter come in switched off, audited to the import, with no side effect, and the first sweep after switch-on matches the model", async () => {
  clock = new Date("2026-09-24T12:00:00Z");
  const p = atlas("atlas-preventive-maintenance.csv", "PM1");
  const m = atlas("atlas-meter.csv", "M1");
  const fan = await makeAsset(atlas("atlas-asset.csv", "A5")("Name"));
  const meter = asMeter(
    map(
      {
        kind: "meter",
        asset: m("Asset Name"),
        name: m("Name"),
        unit: m("Unit"),
        meter_kind: "hours",
      },
      fan,
      [],
      m("ID"),
    ),
  );
  const pm = asPm(
    map(
      {
        kind: "pm",
        asset: p("Asset Name"),
        name: p("Name"),
        title: p("Title"),
        first_due: p("Starts On"),
        interval_days: p("Frequency"),
      },
      fan,
      [],
      p("ID"),
    ),
  );
  const before = await sideEffects();
  const { batch, made } = await importing(async (tx) => ({
    meter: await writeDial(tx, meter),
    pm: await write(tx, pm),
  }));
  assert.deepEqual(await sideEffects(), before);

  const row = await pmRow(made.pm);
  assert.deepEqual(
    [row.asset_id, row.title, row.interval_days, row.start_on, row.lead_days],
    [fan, "Inspect fan", 7, "2026-09-24", 0],
  );
  assert.equal(row.switched_off, true);
  assert.equal(row.switched_off_reason, "import");
  assert.equal(row.switched_off_by_import, true);
  assert.equal(row.not_switched_on_yet, false);
  assert.equal(row.schedule, null);
  assert.equal(row.next_due_on, null);
  const audit = await h.pool.query(
    `SELECT table_name, action, source, source_id, source_by_id, actor_role
     FROM audit_entry WHERE record_id = ANY($1::uuid[]) ORDER BY table_name`,
    [[made.meter, made.pm]],
  );
  const entry = {
    action: "create",
    source: "import",
    source_id: batch,
    source_by_id: h.admin,
    actor_role: "Admin",
  };
  assert.deepEqual(audit.rows, [
    { table_name: "meter", ...entry },
    { table_name: "pm", ...entry },
  ]);

  // Its first sweep starts the schedule, still switched off.
  await runPmSweep(h.appPool, clock);
  assert.deepEqual(
    (await pmRow(made.pm)).schedule,
    model(pm, fan, null, false),
  );
  assert.deepEqual(await sideEffects(), before);

  await switchOn(made.pm);
  const on = await pmRow(made.pm);
  assert.deepEqual(on.schedule, model(pm, fan, null));
  assert.equal(on.next_due_on, "2026-10-01");
  assert.equal((await sideEffects()).orders, before.orders);

  clock = new Date("2026-10-01T12:00:00Z");
  await runPmSweep(h.appPool, clock);
  const orders = await h.pool.query(
    "SELECT pm_due_on::text, pm_cycle_index FROM work_order WHERE pm_id = $1",
    [made.pm],
  );
  assert.deepEqual(orders.rows, [
    { pm_due_on: "2026-10-01", pm_cycle_index: 1 },
  ]);
});

it("old service dates and readings leave no due point behind, whether switched on before or after the first sweep", async () => {
  clock = new Date("2026-11-02T12:00:00Z");
  const asset = await makeAsset("Quench pump");
  const { made } = await importing(async (tx) => {
    const old = calendar(asset, { last_done_on: "2026-01-01" });
    // The runner maps a file's PMs to its meters before either is written.
    const run = randomUUID();
    assert.deepEqual(
      await writeImportedMeter(tx, site, dial(asset, "1,250"), clock, run),
      { id: run },
    );
    const service = metered(asset, run, 1250, "25");
    return {
      old,
      run,
      service,
      ids: [
        await write(tx, old),
        await write(tx, old),
        await write(tx, service),
        await write(tx, service),
      ] as const,
    };
  });
  const [oldEarly, oldLate, meterEarly, meterLate] = made.ids;
  await switchOn(oldEarly);
  await switchOn(meterEarly);
  await runPmSweep(h.appPool, clock);
  await switchOn(oldLate);
  await switchOn(meterLate);
  for (const id of [oldEarly, oldLate]) {
    const row = await pmRow(id);
    assert.deepEqual(row.schedule, model(made.old, asset, null));
    assert.ok(row.next_due_on >= "2026-11-02", row.next_due_on);
    assert.equal(row.start_on, "2026-01-01");
  }
  for (const id of [meterEarly, meterLate]) {
    const row = await pmRow(id);
    assert.deepEqual(row.schedule, model(made.service, asset, 1250));
    assert.equal(row.next_due_reading, 1325);
  }
  const { rows } = await h.pool.query(
    `SELECT (SELECT count(*)::int FROM pm_cycle_outcome WHERE pm_id = ANY($1)) AS outcomes,
      (SELECT count(*)::int FROM work_order WHERE pm_id = ANY($1)) AS orders`,
    [made.ids],
  );
  assert.deepEqual(rows[0], { outcomes: 0, orders: 0 });
});

it("a starting reading is one confirmed reading of the import, and a last service that can't be on this dial is refused", async () => {
  clock = new Date("2026-11-03T12:00:00Z");
  const asset = await makeAsset("Cooling fan");
  const { made } = await importing(async (tx) => {
    const run = await writeDial(tx, dial(asset, "450"));
    const ahead = metered(asset, run, 450, "900");
    assert.deepEqual(await writeImportedPm(tx, site, ahead, clock), {
      kind: "error",
      field: "last_done_reading",
      code: "conflict",
    });
    return run;
  });
  const readings = await h.pool.query(
    `SELECT value, source, flag, held, recorded_at, created_by
     FROM meter_reading WHERE meter_id = $1`,
    [made],
  );
  assert.deepEqual(readings.rows, [
    {
      value: 450,
      source: "typed",
      flag: null,
      held: false,
      recorded_at: clock,
      created_by: h.admin,
    },
  ]);

  // Replaced dial: 25 could be on the old one or the new one.
  await withActor(h.appPool, h.admin, (tx) =>
    tx.client.query(
      `INSERT INTO meter_decision (site_id, meter_id, kind, effective_at, old_final, new_start)
       VALUES ($1, $2, 'replacement', $3, 500, 40)`,
      [site, made, clock],
    ),
  );
  const { made: after } = await importing(async (tx) => {
    assert.deepEqual(
      await writeImportedPm(tx, site, metered(asset, made, 40, "25"), clock),
      { kind: "error", field: "last_done_reading", code: "conflict" },
    );
    return write(tx, metered(asset, made, 40));
  });
  await switchOn(after);
  const row = await pmRow(after);
  assert.equal(row.next_due_reading, 140);
  assert.equal(row.meter_adjustment, -460);
});

it("another site's asset or meter, a removed, hidden or Retired asset and a meter on another asset are refused before anything is written", async () => {
  const mine = await makeAsset("Coil pump");
  const second = await makeAsset("Coil pump two");
  const theirs = await makeAsset(
    "Mill pump",
    otherSite,
    await place(otherSite),
  );
  const retired = await makeAsset("Old pump");
  await withActor(h.appPool, h.admin, (tx) =>
    updateRecord(tx, "asset", retired, { state: "retired" }),
  );
  // Kept by an undone import, out of everyday lists.
  const hidden = await makeAsset("Hidden pump");
  await withActor(h.appPool, h.admin, (tx) =>
    updateRecord(tx, "asset", hidden, { undone_at: clock }),
  );
  const { made: theirMeter } = await importing(
    async (tx) => {
      const made = await writeImportedMeter(tx, otherSite, dial(theirs), clock);
      assert.ok("id" in made);
      return made.id;
    },
    { at: otherSite },
  );
  await importing(async (tx) => {
    const run = await writeDial(tx, dial(second, "5"));
    const refused = async (pm: Pm, field: string, code: string) =>
      assert.deepEqual(await writeImportedPm(tx, site, pm, clock), {
        kind: "error",
        field,
        code,
      });
    const before = await tx.client.query("SELECT count(*) FROM pm");
    await refused(calendar(theirs), "asset", "unknown");
    await refused(calendar(randomUUID()), "asset", "unknown");
    await refused(calendar(hidden), "asset", "unknown");
    await refused(calendar(retired), "asset", "invalid");
    await refused(metered(mine, theirMeter, 0), "meter", "unknown");
    await refused(metered(mine, run, 5), "meter", "unknown");
    assert.deepEqual(await writeImportedMeter(tx, site, dial(theirs), clock), {
      kind: "error",
      field: "asset",
      code: "unknown",
    });
    assert.deepEqual(
      (await tx.client.query("SELECT count(*) FROM pm")).rows,
      before.rows,
    );
    // The transaction is still usable, so the good rows go in.
    await write(tx, calendar(mine));
  });

  // Only inside an import that belongs to this site.
  const counts = await written();
  await assert.rejects(
    withActor(h.appPool, h.admin, (tx) =>
      writeImportedPm(tx, site, calendar(mine), clock),
    ),
    /not inside an import/,
  );
  await assert.rejects(
    importing((tx) => writeImportedPm(tx, site, calendar(mine), clock), {
      at: otherSite,
    }),
    /not inside an import/,
  );
  assert.deepEqual(await written(), counts);
});

it("safety cells come in byte for byte as unapproved safety procedures, which keep the PM off", async () => {
  clock = new Date("2026-11-04T12:00:00Z");
  const asset = await makeAsset("Press");
  const safety = {
    steps: "  Ω\r\n\t锁定  ",
    procedure: "\ufeff\n  Réviser 🛠️\n",
    checklist: "\u00a0- Guard shut\t\r",
  };
  const { batch, made } = await importing((tx) =>
    write(tx, calendar(asset, { last_done_on: "2026-10-29", ...safety })),
  );
  const { rows } = await h.pool.query(
    `SELECT v.file_name, d.title, d.kind, d.safety, v.number, v.approved_at,
       v.mime_type, p.data, v.id
     FROM document d JOIN document_version v ON v.document_id = d.id
     JOIN document_part p ON p.version_id = v.id
     WHERE d.pm_id = $1 ORDER BY v.file_name`,
    [made],
  );
  assert.deepEqual(
    rows.map((r) => [r.file_name, r.data.toString("hex")]),
    [
      ["checklist.txt", Buffer.from(safety.checklist).toString("hex")],
      ["procedure.txt", Buffer.from(safety.procedure).toString("hex")],
      ["steps.txt", Buffer.from(safety.steps).toString("hex")],
    ],
  );
  for (const row of rows) {
    assert.deepEqual(
      [row.title, row.kind, row.safety, row.number, row.approved_at],
      ["Oil drive", "instruction", true, 1, null],
    );
    // An import can't approve what it brought in.
    await assert.rejects(
      withActor(h.appPool, h.admin, async (tx) => {
        await setAuditContext(tx, {
          role: { role: "Admin", company: true },
          source: "import",
        });
        await updateRecord(tx, "document_version", row.id, {
          approved_at: clock,
        });
      }),
      /document_approval_needs_person/,
    );
  }
  assert.deepEqual((await pmRow(made)).checklist, []);

  // Only a cell that is absent or holds no bytes leaves nothing to keep.
  const { made: empty } = await importing((tx) =>
    write(tx, calendar(asset, { steps: "", checklist: undefined })),
  );
  const none = await h.pool.query("SELECT 1 FROM document WHERE pm_id = $1", [
    empty,
  ]);
  assert.equal(none.rowCount, 0);

  // Unapproved, they keep the PM off, so an undo finds nothing in its way.
  assert.deepEqual(
    await createPmsService(h.appPool, () => clock.getTime()).switchOn(
      h.admin,
      site,
      made,
    ),
    { error: "pm_procedures_unapproved" },
  );
  assert.deepEqual(await undo(batch), { pms: [made], meters: [] });
});

it("a safety cell with nothing readable in it is refused with its value, before anything is written", async () => {
  const asset = await makeAsset("Guard");
  const pm = calendar(asset, { steps: "1. Lock out", procedure: "2. Try" });
  await importing(async (tx) => {
    const rows = async () =>
      (
        await tx.client.query(
          `SELECT (SELECT count(*) FROM pm) AS pms, (SELECT count(*) FROM document) AS documents,
             (SELECT count(*) FROM audit_entry) AS entries`,
        )
      ).rows;
    const before = await rows();
    for (const field of ["steps", "checklist", "procedure"] as const)
      for (const value of [" \t\r\n ", "\ufeff", "\u00a0", "\u200b", "\u2800"])
        assert.deepEqual(
          await writeImportedPm(
            tx,
            site,
            { ...pm, safety: { ...pm.safety, [field]: value } },
            clock,
          ),
          { kind: "error", field, code: "invalid", value },
        );
    assert.deepEqual(await rows(), before);
    await write(tx, pm);
  });
});

it("undo takes back only the batch's own PMs, meters and procedures, in the caller's transaction", async () => {
  clock = new Date("2026-11-06T12:00:00Z");
  const asset = await makeAsset("Mixer");
  const mine = await importing((tx) => write(tx, calendar(asset)));
  const { batch, made } = await importing(async (tx) => {
    const run = await writeDial(tx, dial(asset, "450"));
    return {
      run,
      pms: [
        await write(tx, metered(asset, run, 450)),
        await write(tx, calendar(asset, { steps: "Lock out first" })),
      ],
    };
  });
  // A sweep starts the schedules, and weeks later records switched-off cycles.
  // Nobody made those: they don't hold the import in place.
  await runPmSweep(h.appPool, clock);
  clock = new Date("2026-11-27T12:00:00Z");
  await runPmSweep(h.appPool, clock);
  const passed = await h.pool.query(
    "SELECT DISTINCT outcome FROM pm_cycle_outcome WHERE pm_id = ANY($1)",
    [made.pms],
  );
  assert.deepEqual(passed.rows, [{ outcome: "switched_off" }]);

  assert.deepEqual(await undo(batch, otherSite), { pms: [], meters: [] });
  const gone = async () =>
    (
      await h.pool.query(
        `SELECT (SELECT count(*)::int FROM pm WHERE id = ANY($1) AND deleted_at IS NOT NULL) AS pms,
          (SELECT count(*)::int FROM meter WHERE id = $2 AND deleted_at IS NOT NULL) AS meters,
          (SELECT count(*)::int FROM document WHERE pm_id = ANY($1) AND archived_at IS NOT NULL) AS documents`,
        [made.pms, made.run],
      )
    ).rows[0];
  await assert.rejects(
    withActor(h.appPool, h.admin, async (tx) => {
      await undoPmImport(tx, site, batch);
      throw new Error("the caller's own step failed");
    }),
    /own step failed/,
  );
  assert.deepEqual(await gone(), { pms: 0, meters: 0, documents: 0 });

  const before = await sideEffects();
  const undone = await undo(batch);
  assert.ok("pms" in undone);
  assert.deepEqual([...undone.pms].sort(), [...made.pms].sort());
  assert.deepEqual(undone.meters, [made.run]);
  assert.deepEqual(await gone(), { pms: 2, meters: 1, documents: 1 });
  assert.deepEqual(await sideEffects(), before);
  assert.equal((await pmRow(mine.made)).deleted_at, null);
  assert.deepEqual(await undo(batch), { pms: [], meters: [] });

  clock = new Date("2026-12-24T12:00:00Z");
  await runPmSweep(h.appPool, clock);
  assert.equal(
    (
      await h.pool.query(
        "SELECT count(*)::int AS n FROM work_order WHERE pm_id = ANY($1)",
        [made.pms],
      )
    ).rows[0].n,
    0,
  );
});

it("undo is blocked, and changes nothing, by whatever was made on the batch's records since", async () => {
  clock = new Date("2026-11-10T12:00:00Z");
  const cases: Record<
    string,
    (
      tx: ActorTx,
      made: { asset: string; run: string; pm: string },
    ) => Promise<string>
  > = {
    pm: async (tx, { asset, run }) =>
      (
        await createRecord(tx, "pm", {
          site_id: site,
          asset_id: asset,
          title: "Added later",
          meter_id: run,
          meter_interval: 50,
          start_reading: 450,
        })
      ).id,
    route: async (tx, { asset, run }) =>
      (
        await createRecord(tx, "pm", {
          site_id: site,
          kind: "route",
          location_id: hall,
          title: "Later route",
          interval_days: 7,
          lead_days: 0,
          start_on: "2026-11-10",
          checkpoints: JSON.stringify([
            {
              asset_id: asset,
              checklist: [],
              readings: [{ meter_id: run, required: false }],
            },
          ]),
        })
      ).id,
    meter_reading: async (tx, { run }) => {
      const id = randomUUID();
      await tx.client.query(
        `INSERT INTO meter_reading (id, site_id, meter_id, value, source, recorded_at)
         VALUES ($1, $2, $3, 460, 'typed', $4)`,
        [id, site, run, clock],
      );
      return id;
    },
    meter_decision: async (tx, { run }) =>
      (
        await tx.client.query(
          `INSERT INTO meter_decision (site_id, meter_id, kind, effective_at, old_final, new_start)
           VALUES ($1, $2, 'rollover', $3, 460, 0) RETURNING id`,
          [site, run, clock],
        )
      ).rows[0].id,
    document: async (tx, { pm }) =>
      (
        await createRecord(tx, "document", {
          id: randomUUID(),
          organisation_id: (
            await tx.client.query(
              "SELECT organisation_id AS id FROM site WHERE id = $1",
              [site],
            )
          ).rows[0].id,
          site_id: site,
          pm_id: pm,
          kind: "instruction",
          title: "Added later",
        })
      ).id,
    approved: async (tx, { pm }) => {
      await setAuditContext(tx, { role: { role: "Admin", company: true } });
      const { rows } = await tx.client.query(
        `SELECT v.id, d.id AS document FROM document_version v
         JOIN document d ON d.id = v.document_id WHERE d.pm_id = $1`,
        [pm],
      );
      await updateRecord(tx, "document_version", rows[0].id, {
        approved_at: clock,
      });
      return rows[0].document;
    },
  };
  const kinds: Record<string, string> = { route: "pm", approved: "document" };
  for (const [name, make] of Object.entries(cases)) {
    const asset = await makeAsset(`Blocked by ${name}`);
    const { batch, made } = await importing(async (tx) => {
      const run = await writeDial(tx, dial(asset, "450"));
      const pm = await write(tx, calendar(asset, { steps: "Lock out first" }));
      return { asset, run, pm };
    });
    assert.deepEqual(await pmImportDependents(h.appPool, site, batch), []);
    const id = await withActor(h.appPool, h.admin, (tx) => make(tx, made));
    const kind = kinds[name] ?? name;
    const on = kind === "document" ? made.pm : made.run;
    assert.deepEqual(await undo(batch), { blocked: [{ kind, id, on }] }, name);
    assert.equal((await pmRow(made.pm)).deleted_at, null, name);
    const meter = await h.pool.query(
      "SELECT deleted_at FROM meter WHERE id = $1",
      [made.run],
    );
    assert.equal(meter.rows[0].deleted_at, null, name);
  }
});

it("an undo waits for a reading already under way, then is blocked by it", async () => {
  clock = new Date("2026-11-11T12:00:00Z");
  const asset = await makeAsset("Raced pump");
  const { batch, made } = await importing((tx) =>
    writeDial(tx, dial(asset, "10")),
  );
  const id = randomUUID();
  let undoing: ReturnType<typeof undo> | undefined;
  await withActor(h.appPool, h.admin, async (tx) => {
    await tx.client.query(
      "SELECT 1 FROM meter WHERE id = $1 FOR NO KEY UPDATE",
      [made],
    );
    await tx.client.query(
      `INSERT INTO meter_reading (id, site_id, meter_id, value, source, recorded_at)
       VALUES ($1, $2, $3, 12, 'typed', $4)`,
      [id, site, made, clock],
    );
    undoing = undo(batch);
    for (;;) {
      const waiting = await h.pool.query(
        `SELECT 1 FROM pg_stat_activity WHERE datname = current_database()
          AND wait_event_type = 'Lock'`,
      );
      if (waiting.rowCount) break;
    }
  });
  assert.deepEqual(await undoing, {
    blocked: [{ kind: "meter_reading", id, on: made }],
  });
});
