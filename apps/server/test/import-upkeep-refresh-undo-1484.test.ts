import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, it } from "node:test";
import { createRecord, removeRecord, updateRecord, withActor } from "@hum/db";
import type { ImportPreview, ImportReport, ImportUndo } from "@hum/session";
import { commandAsset } from "../../mobile/src/assets/store.ts";
import { runPmSweep } from "../src/pms.ts";
import { refusalOf } from "./answers.ts";
import { ImportModel, type Row } from "./import-model.ts";
import {
  csv,
  type ImportRunner,
  idIn,
  importRunner,
  type Upload,
  upload,
} from "./import-runner.ts";
import {
  noCloseOutRequired,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

// One undo that puts refreshed assets back (#1506) and takes out the PMs and
// meters the same import added, with the safety text and approvals around them
// (#1484). Against real PostgreSQL. All names and steps are invented.

const NOW = "2026-10-05T12:00:00Z";
const ASSETS = { Name: "name", Place: "location" } as const;
const METERS = {
  Name: "name",
  Asset: "asset",
  Kind: "meter_kind",
  Unit: "unit",
  Reading: "latest_reading",
} as const;
const PMS = {
  Title: "title",
  Asset: "asset",
  Every: "interval_days",
  Last: "last_done_on",
  Meter: "meter",
  "Meter every": "meter_interval",
  Steps: "steps",
} as const;

let h: SyncHarness;
let clock: Date;
let ada: string;
let site: string;
let dock: string;
let bay: string;
let imports: ImportRunner;

before(async () => {
  h = await startSyncHarness({ now: () => clock.getTime() });
  clock = new Date(NOW);
  ada = (await h.signIn(await h.person("Example Importer", "Admin"))).token;
});
after(() => h?.close());
beforeEach(async () => {
  site = (await h.createSite("Sample Works", [], ["Viewer"], "UTC")).id;
  await noCloseOutRequired(h.appPool, site);
  dock = await place("Dock");
  bay = await place("Bay");
  imports = importRunner(h, ada, site);
});

const place = async (name: string): Promise<string> =>
  (
    await withActor(h.pool, h.admin, (tx) =>
      createRecord(tx, "location", { site_id: site, name }),
    )
  ).id;
const change = (table: string, id: string, fields: Record<string, unknown>) =>
  withActor(h.pool, h.admin, (tx) => updateRecord(tx, table, id, fields));
const row = async (table: string, id: string) =>
  (await h.pool.query(`SELECT * FROM ${table} WHERE id = $1`, [id])).rows[0];

const assets = (...rows: string[][]) =>
  upload(csv("machines.csv", [["ID", "Name", "Place"], ...rows]), {
    kind: "asset",
    heads: ASSETS,
  });
const meters = (...rows: string[][]) =>
  upload(
    csv("meters.csv", [
      ["ID", "Name", "Asset", "Kind", "Unit", "Reading"],
      ...rows,
    ]),
    { kind: "meter", heads: METERS },
  );
const pms = (...rows: string[][]) =>
  upload(
    csv("plans.csv", [
      [
        "ID",
        "Title",
        "Asset",
        "Every",
        "Last",
        "Meter",
        "Meter every",
        "Steps",
      ],
      ...rows,
    ]),
    { kind: "pm", heads: PMS },
  );
/** The files as newer ones of the system the first import read. */
const newer = (first: ImportReport, ...files: Upload[]): Upload[] =>
  files.map((file) => ({
    ...file,
    sources: file.sources.map((source) => ({ ...source, continues: first.id })),
  }));

const seen = ({ outcomes }: ImportPreview | ImportReport) =>
  outcomes.map((o) => [o.kind, o.source_id, o.reason?.code ?? o.result]);
const blockers = (undo: ImportUndo) =>
  undo.state === "blocked"
    ? undo.dependents.map((d) => [d.kind, d.records.map((r) => r.name)])
    : undo.state;

const procedures = async (pm: string) =>
  (
    await h.pool.query<{
      version: string;
      digest: string;
      text: string;
      approved: boolean;
      archived: boolean;
    }>(
      `SELECT v.id AS version, v.digest, convert_from(p.data, 'UTF8') AS text,
              v.approved_at IS NOT NULL AS approved, d.archived_at IS NOT NULL AS archived
       FROM document d JOIN document_version v ON v.document_id = d.id
       JOIN document_part p ON p.version_id = v.id
       WHERE d.pm_id = $1 ORDER BY v.id`,
      [pm],
    )
  ).rows;
const approve = async (pm: string) => {
  const [file] = await procedures(pm);
  assert.ok(file);
  const { status, body } = await imports.call(
    "POST",
    `/api/document-versions/${file.version}/approve`,
    { digest: file.digest },
  );
  assert.equal(status, 200, JSON.stringify(body));
};
const switchOn = (pm: string) =>
  imports.call("POST", `/api/sites/${site}/pms/${pm}/switch-on`);
/** What Hum's own database says a work order from this PM may carry. */
const gate = async (pm: string) =>
  (
    await h.pool.query<{ state: string }>(
      "SELECT state FROM hum_pm_import_procedures($1)",
      [pm],
    )
  ).rows.map(({ state }) => state);

/** Every row an undo could write, for proving that it wrote none. */
const everything = async () =>
  (
    await h.pool.query(
      `${[
        "asset",
        "meter",
        "pm",
        "document",
        "import_batch",
        "import_batch_kept",
        "asset_event",
      ]
        .map(
          (table) =>
            `SELECT to_jsonb(x) AS row FROM ${table} x WHERE site_id = $1`,
        )
        .join(" UNION ALL ")}
       UNION ALL SELECT jsonb_build_object('audit', count(*)) FROM audit_entry WHERE site_id = $1
       ORDER BY 1`,
      [site],
    )
  ).rows;
const noise = async () =>
  (
    await h.pool.query(
      `SELECT (SELECT count(*) FROM hum_event) AS events,
              (SELECT count(*) FROM notification) AS notes,
              (SELECT count(*) FROM mail_queue) AS mail`,
    )
  ).rows[0];
/** An asset's import writes and moves by this batch, in order. */
const trail = async (asset: string, batch: string) => ({
  writes: (
    await h.pool.query(
      `SELECT action, actor_name, after_value ->> 'name' AS name FROM audit_entry
       WHERE table_name = 'asset' AND record_id = $1 AND source = 'import' AND source_id = $2
       ORDER BY id`,
      [asset, batch],
    )
  ).rows,
  moves: (
    await h.pool.query(
      `SELECT from_location_id AS "from", to_location_id AS "to" FROM asset_event
       WHERE asset_id = $1 AND kind = 'move' ORDER BY sync_seq`,
      [asset],
    )
  ).rows,
});

const OLD_PM = [
  "P0",
  "Check seal",
  "A1",
  "30",
  "2026-10-01",
  "",
  "",
  "Lock it.",
];

/** An earlier import: three assets, and a meter and a PM with safety text on the first. */
async function earlier() {
  const first = await imports.load(
    assets(
      ["A1", "Kiln", "Dock"],
      ["A2", "Fan", "Dock"],
      ["A3", "Press", "Dock"],
    ),
    meters(["M0", "Hours", "A1", "hours", "h", "40"]),
    pms(OLD_PM),
  );
  return {
    first,
    kiln: idIn(first, "A1"),
    fan: idIn(first, "A2"),
    press: idIn(first, "A3"),
    meter: idIn(first, "M0"),
    pm: idIn(first, "P0"),
  };
}

/** Newer files: A1 moves and is renamed, and gets a meter and a PM. P0 differs and P2 names nothing. */
const later = (first: ImportReport) =>
  newer(
    first,
    assets(
      ["A1", "Kiln 2", "Bay"],
      ["A2", "Fan 2", "Dock"],
      ["A3", "Press", "Dock"],
      ["A4", "Crane", "Bay"],
    ),
    meters(["M1", "Strokes", "A1", "counter", "strokes", "4"]),
    pms(
      ["P1", "Grease", "A1", "", "", "M1", "100", " Stop.\n\tTag it. "],
      ["P2", "Test", "A9", "30", "2026-10-01", "", "", ""],
      ["P0", "Check seal", "A1", "60", "2026-10-01", "", "", "Skip it."],
    ),
  );
const LATER = [
  ["asset", "A1", "refreshed"],
  ["asset", "A2", "refreshed"],
  ["asset", "A3", "no_change"],
  ["asset", "A4", "new"],
  ["meter", "M1", "new"],
  ["pm", "P1", "new"],
  ["pm", "P2", "unknown"],
  ["pm", "P0", "edited"],
];

it("one undo puts refreshed assets back, keeps a later edit and takes out the import's own meter and PM, but not refused rows or earlier PMs", async () => {
  const had = await earlier();
  await approve(had.pm);
  assert.equal((await switchOn(had.pm)).status, 200);
  const steady = async () => ({
    pm: await row("pm", had.pm),
    meter: await row("meter", had.meter),
    press: await row("asset", had.press),
    procedures: await procedures(had.pm),
    gate: await gate(had.pm),
  });
  const kept = await steady();
  assert.equal(kept.pm.switched_off, false);
  assert.deepEqual(kept.gate, ["approved"]);

  const report = await imports.load(...later(had.first));
  assert.deepEqual(seen(report), LATER);
  assert.deepEqual(await steady(), kept);
  await change("asset", had.fan, { name: "Fan by the door" });

  const plan = await imports.look(report.id);
  assert.ok(plan.state === "ready", JSON.stringify(plan));
  assert.deepEqual(plan.by_kind, {
    location: 0,
    asset: 1,
    part: 0,
    person: 0,
    meter: 1,
    pm: 1,
    work_order: 0,
    kept_locations: 0,
  });
  assert.equal(plan.refreshes?.restored, 1);
  assert.deepEqual(
    plan.refreshes?.edited.map(({ id, name }) => [id, name]),
    [[had.fan, "Fan by the door"]],
  );

  const quiet = await noise();
  const undone = await imports.undo(report.id);
  assert.deepEqual(await noise(), quiet);
  assert.equal(undone.refreshes?.restored, 1);
  assert.deepEqual(
    undone.refreshes?.edited.map(({ id }) => id),
    [had.fan],
  );
  const kiln = await row("asset", had.kiln);
  assert.deepEqual([kiln.name, kiln.location_id], ["Kiln", dock]);
  assert.equal((await row("asset", had.fan)).name, "Fan by the door");
  assert.deepEqual(await steady(), kept);
  for (const [table, id] of [
    ["asset", "A4"],
    ["meter", "M1"],
    ["pm", "P1"],
  ] as const)
    assert.ok((await row(table, idIn(report, id))).deleted_at, id);
  // Its safety text is put away as it came, and nobody approved it on the way.
  assert.deepEqual(
    (await procedures(idIn(report, "P1"))).map(
      ({ text, approved, archived }) => ({ text, approved, archived }),
    ),
    [{ text: " Stop.\n\tTag it. ", approved: false, archived: true }],
  );
  assert.deepEqual(await trail(had.kiln, report.id), {
    writes: [
      { action: "update", actor_name: "Example Importer", name: "Kiln 2" },
      { action: "update", actor_name: "Example Importer", name: "Kiln" },
    ],
    moves: [
      { from: dock, to: bay },
      { from: bay, to: dock },
    ],
  });

  // The same files do the same again, but for the asset a person has changed.
  const again = await imports.load(...later(had.first));
  assert.deepEqual(
    seen(again),
    LATER.map((line) => (line[1] === "A2" ? ["asset", "A2", "edited"] : line)),
  );
  assert.notEqual(idIn(again, "P1"), idIn(report, "P1"));
  assert.equal((await row("pm", idIn(again, "P1"))).switched_off, true);
  assert.deepEqual(await gate(idIn(again, "P1")), ["unapproved"]);
});

for (const [what, make, blocked] of [
  [
    "an approval of the PM's safety text",
    ({ pm }: { pm: string }) => approve(pm),
    [["document", ["Grease"]]],
  ],
  [
    "a reading on the meter",
    ({ meter }: { meter: string }) =>
      withActor(h.pool, h.admin, (tx) =>
        tx.client.query(
          `INSERT INTO meter_reading (id, site_id, meter_id, value, source, recorded_at)
           VALUES ($1, $2, $3, 9, 'typed', $4)`,
          [randomUUID(), site, meter, clock],
        ),
      ),
    [["meter_reading", ["Strokes"]]],
  ],
] as const)
  it(`${what} since stops the whole undo, so refreshed assets keep their new values too`, async () => {
    const had = await earlier();
    const report = await imports.load(...later(had.first));
    const ready = await imports.look(report.id);
    assert.ok(ready.state === "ready");
    await make({ pm: idIn(report, "P1"), meter: idIn(report, "M1") });
    assert.deepEqual(blockers(await imports.look(report.id)), blocked);
    const all = await everything();
    const answer = await imports.undoWith(report.id, ready.digest);
    assert.equal(answer.status, 409);
    assert.equal(refusalOf(answer.body), "undo_changed");
    assert.deepEqual(await everything(), all);
    assert.equal((await row("asset", had.kiln)).name, "Kiln 2");
  });

it("an asset the import brought back is hidden again once its meter is out, and a meter made since on it stops that", async () => {
  const first = await imports.load(assets(["A1", "Kiln", "Dock"]));
  const kiln = idIn(first, "A1");
  await change("asset", kiln, { state: "retired" });
  await imports.undo(first.id);
  const { undone_at } = await row("asset", kiln);
  assert.ok(undone_at);
  const report = await imports.load(
    ...newer(
      first,
      assets(["A1", "Kiln", "Dock"]),
      meters(["M1", "Hours", "A1", "hours", "h", "5"]),
    ),
  );
  assert.equal((await row("asset", kiln)).undone_at, null);
  const made = await withActor(h.pool, h.admin, (tx) =>
    createRecord(tx, "meter", {
      site_id: site,
      asset_id: kiln,
      name: "By hand",
      kind: "hours",
      unit: "hr",
    }),
  );
  // The import's own meter goes with it, so only the other one is named.
  assert.deepEqual(blockers(await imports.look(report.id)), [
    ["meter", ["By hand"]],
  ]);
  await withActor(h.pool, h.admin, (tx) => removeRecord(tx, "meter", made.id));
  await imports.undo(report.id);
  assert.deepEqual((await row("asset", kiln)).undone_at, undone_at);
  assert.ok((await row("meter", idIn(report, "M1"))).deleted_at);
});

it("a phone's offline move across the refresh and its undo waits for a person, and the phone keeps only the earlier PM and meter", async () => {
  const had = await earlier();
  const tess = await h.person("Example Manager");
  await withActor(h.pool, h.admin, (tx) =>
    createRecord(tx, "site_member", {
      site_id: site,
      person_id: tess,
      roles: ["Manager"],
    }),
  );
  const yard = await place("Yard");
  const phone = await h.device(tess, randomUUID());
  await phone.engine.syncUntilDrained();
  assert.deepEqual(
    commandAsset(phone.store, site, had.kiln, {
      kind: "move",
      from: { location_id: dock, parent_id: null },
      to: { location_id: yard, parent_id: null },
    }),
    { ok: true },
  );
  const report = await imports.load(...later(had.first));
  await imports.undo(report.id);

  // Kiln is at the Dock again, as the phone saw it, but it has been moved since.
  await phone.engine.syncUntilDrained();
  assert.equal((await row("asset", had.kiln)).location_id, dock);
  assert.deepEqual(
    phone.store
      .notApplied()
      .map((r) => [r.change.record_id, r.reason, r.detail]),
    [[had.kiln, "invalid", "asset_moved"]],
  );
  const live = (table: string) =>
    phone.store
      .records(table)
      .filter((r) => !r.data.deleted_at)
      .map((r) => r.id);
  assert.deepEqual(live("pm"), [had.pm]);
  assert.deepEqual(live("meter"), [had.meter]);
});

it("refreshes equipment by ID, lists missing rows and keeps phone and later edits", async () => {
  const first = await imports.load(
    assets(["A1", "Fan", "Dock"]),
    meters(
      ["M1", "Fan run time", "A1", "hours", "h", "40"],
      ["M3", "Other", "A1", "hours", "h", "7"],
    ),
    pms(
      ["PM1", "Inspect fan", "A1", "7", "", "", "", ""],
      ["PM3", "Other", "A1", "7", "", "", "", ""],
    ),
  );
  const meter = idIn(first, "M1"),
    pm = idIn(first, "PM1"),
    fan = idIn(first, "A1");
  const phone = await h.device(h.admin, randomUUID());
  await phone.engine.syncUntilDrained();
  phone.store.update("asset", fan, { name: "Phone fan" });
  const readings = async () =>
    (
      await h.pool.query("SELECT * FROM meter_reading WHERE meter_id=$1", [
        meter,
      ])
    ).rows;
  const before = await readings();
  const files = newer(
    first,
    assets(["A1", "West fan", "Dock"]),
    meters(["M1", "Fan run time revised", "A1", "hours", "h", "99"]),
    pms(["PM1", "Inspect fan", "A1", "14", "", "", "", ""]),
  );
  const preview = await imports.preview(...files);
  assert.equal(preview.counts.refreshed, 3);
  assert.deepEqual(preview.missing.map((r) => r.source_id).sort(), [
    "M3",
    "PM3",
  ]);
  assert.equal((await row("pm", pm)).interval_days, 7);
  const quiet = await noise();
  const report = await imports.load(...files);
  assert.equal(idIn(report, "M1"), meter);
  assert.equal(idIn(report, "PM1"), pm);
  assert.deepEqual(
    report.missing.map((r) => r.id).sort(),
    [idIn(first, "M3"), idIn(first, "PM3")].sort(),
  );
  assert.equal((await row("meter", meter)).name, "Fan run time revised");
  assert.equal((await row("pm", pm)).interval_days, 14);
  assert.equal((await row("pm", pm)).switched_off, true);
  assert.deepEqual(await readings(), before);
  assert.deepEqual(await noise(), quiet);
  assert.notEqual((await imports.look(first.id)).state, "ready");
  await phone.engine.syncUntilDrained();
  assert.deepEqual(
    (
      await h.pool.query(
        "SELECT client_value,status FROM sync_conflict WHERE record_id=$1 AND field='name'",
        [fan],
      )
    ).rows,
    [{ client_value: "Phone fan", status: "open" }],
  );
  assert.equal((await row("asset", fan)).name, "West fan");
  await change("meter", meter, { name: "Manual" });
  const undo = await imports.undo(report.id);
  assert.equal(undo.refreshes?.restored, 2);
  assert.deepEqual(
    undo.refreshes?.edited.map((r) => r.id),
    [meter],
  );
  assert.equal((await row("pm", pm)).interval_days, 7);
  assert.equal((await row("meter", meter)).name, "Manual");
  assert.deepEqual(await readings(), before);
  assert.deepEqual(
    (
      await h.pool.query(
        "SELECT table_name,count(*)::int AS n FROM audit_entry WHERE source='import' AND source_id=$1 AND actor_name='Example Importer' AND table_name IN ('meter','pm') GROUP BY 1 ORDER BY 1",
        [report.id],
      )
    ).rows,
    [
      { table_name: "meter", n: 1 },
      { table_name: "pm", n: 2 },
    ],
  );
});

it("a manual edit put back still protects the whole record even with equal cells", async () => {
  const { first, meter, pm } = await earlier();
  await change("pm", pm, { title: "Reviewed" });
  await change("pm", pm, { title: OLD_PM[1] });
  await change("meter", meter, { name: "Dial" });
  await change("meter", meter, { name: "Hours" });
  const preview = await imports.preview(
    ...newer(
      first,
      meters(["M0", "Hours", "A1", "hours", "h", "40"]),
      pms(OLD_PM),
    ),
  );
  assert.deepEqual(seen(preview), [
    ["meter", "M0", "edited"],
    ["pm", "P0", "edited"],
  ]);
});

it("a sweep is not a manual edit, and Undo recalculates the off schedule without replacing approvals", async () => {
  const { first, pm, meter } = await earlier();
  await approve(pm);
  const safety = await procedures(pm);
  await runPmSweep(h.appPool, clock);
  const before = await row("pm", pm);
  assert.equal(before.schedule.plan.time.interval_days, 30);
  const files = newer(
    first,
    meters(["M0", "Hours revised", "A1", "hours", "h", "75"]),
    pms(["P0", "Check seals", "A1", "14", "2026-10-01", "", "", "Lock it."]),
  );
  const quiet = await noise();
  const next = await imports.load(...files);
  assert.equal(next.counts.refreshed, 2);
  assert.deepEqual(await imports.look(first.id), {
    state: "later",
    first: { id: next.id, number: next.number },
  });
  const revised = await row("pm", pm);
  assert.equal(revised.schedule.plan.time.interval_days, 14);
  assert.equal(revised.title, "Check seals");
  assert.equal(revised.switched_off, true);
  assert.deepEqual(revised.start_on, before.start_on);
  assert.equal((await imports.preview(...files)).counts.no_change, 2);
  assert.equal((await imports.undo(next.id)).refreshes?.restored, 2);
  assert.equal((await row("pm", pm)).schedule.plan.time.interval_days, 30);
  assert.equal((await row("meter", meter)).name, "Hours");
  assert.deepEqual(await procedures(pm), safety);
  assert.deepEqual(await gate(pm), ["approved"]);
  assert.deepEqual(await noise(), quiet);
});

it("leaves a changed dial, service date or safety cell for manual review and protects a subsequent PM amendment", async () => {
  const { first, pm, meter } = await earlier();
  const preview = await imports.preview(
    ...newer(
      first,
      meters(["M0", "Renamed", "A1", "counter", "cycles", "80"]),
      pms(["P0", "Review", "A1", "7", "2026-10-02", "", "", "Changed"]),
    ),
  );
  assert.deepEqual(seen(preview), [
    ["meter", "M0", "differs"],
    ["pm", "P0", "differs"],
  ]);
  assert.equal((await row("meter", meter)).name, "Hours");
  const files = newer(
    first,
    pms(["P0", "Review", "A1", "7", "2026-10-01", "", "", "Lock it."]),
  );
  const report = await imports.load(...files);
  const amended = await imports.call("PATCH", `/api/sites/${site}/pms/${pm}`, {
    version: (await row("pm", pm)).version,
    interval_days: 21,
  });
  assert.equal(amended.status, 200, JSON.stringify(amended.body));
  assert.deepEqual(seen(await imports.preview(...files)), [
    ["pm", "P0", "edited"],
  ]);
  const undone = await imports.undo(report.id);
  assert.deepEqual(
    undone.refreshes?.edited.map((r) => r.id),
    [pm],
  );
  assert.equal((await row("pm", pm)).interval_days, 21);
  assert.equal((await row("pm", pm)).title, "Review");
});

it("PM refresh, missing and newest-first Undo follow the import model", async () => {
  const oracle = new ImportModel();
  const batch = async (rows: string[][], source?: ImportReport) => {
    // Project the calendar interval onto the model's second detail.
    const inputs = rows.map(
      ([sourceId = "", title = "", days = ""]): Row => ({
        sourceId,
        details: { title, note: days },
        attributes: { kind: "PM", switchedOn: false },
      }),
    );
    const expected = oracle.load("Plans", true, inputs, "Admin");
    assert.equal(expected.kind, "imported");
    const file = pms(
      ...inputs.map(({ sourceId, details }) => [
        sourceId,
        details.title,
        "Fan",
        details.note,
        "",
        "",
        "",
        "",
      ]),
    );
    const actual = await imports.load(
      ...(source ? newer(source, file) : [file]),
    );
    assert.deepEqual(
      actual.outcomes.map((r) => r.result),
      expected.outcomes.map((r) => r.kind),
    );
    assert.deepEqual(
      actual.missing.map((r) => r.source_id),
      expected.missing.map((id) => oracle.get(id).sourceId),
    );
    return { actual, batch: expected.batch };
  };
  await withActor(h.pool, h.admin, (tx) =>
    createRecord(tx, "asset", {
      site_id: site,
      name: "Fan",
      location_id: dock,
    }),
  );
  const first = await batch([
    ["P1", "Oil", "7"],
    ["P2", "Oil", "7"],
    ["P3", "Clean", "7"],
  ]);
  const id = idIn(first.actual, "P2");
  await change("pm", id, { title: "Clean by hand" });
  oracle.edit(2, "person", { title: "Clean by hand" });
  const second = await batch(
    [
      ["P1", "Oil", "14"],
      ["P2", "Oil", "14"],
      ["P4", "Oil", "14"],
    ],
    first.actual,
  );
  assert.equal(oracle.undo(first.batch, "Admin").kind, "out of order");
  assert.equal((await imports.look(first.actual.id)).state, "later");
  const expected = oracle.undo(second.batch, "Admin");
  assert.equal(expected.kind, "undone");
  const undone = await imports.undo(second.actual.id);
  assert.equal(undone.refreshes?.restored, expected.restored.length);
  assert.ok((await row("pm", idIn(second.actual, "P4"))).deleted_at);
  for (const entry of oracle.all()) {
    const saved = await row("pm", idIn(first.actual, entry.sourceId));
    assert.deepEqual(
      [saved.title, String(saved.interval_days), saved.switched_off],
      [entry.details.title, entry.details.note, true],
    );
  }
});
