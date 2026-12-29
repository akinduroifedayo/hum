import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { after, before, beforeEach, it } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";

import {
  type ImportKind,
  type ImportOutcome,
  type ImportPreview,
  type ImportReport,
  type ImportUndo,
  parseImportReport,
} from "@hum/session";
import { mediaDigest, sha256 } from "@hum/sync";
import { refusalOf } from "./answers.ts";
import {
  changedPreview,
  csv,
  type ImportRunner,
  idIn,
  importRunner,
  upload,
  wideSheet,
  xlsx,
} from "./import-runner.ts";
import {
  noCloseOutRequired,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

// #1484: meters and PMs in the guided import, through its routes, against
// real PostgreSQL. All names and steps are invented.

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
  First: "first_due",
  Last: "last_done_on",
  Meter: "meter",
  "Meter every": "meter_interval",
  "Last at": "last_done_reading",
  Steps: "steps",
  Checklist: "checklist",
  Procedure: "procedure",
} as const;

type Fields = Record<string, unknown>;

let h: SyncHarness;
let clock: Date;
let ada: string;
let site: string;
let dock: string;
let imports: ImportRunner;

before(async () => {
  h = await startSyncHarness({ now: () => clock.getTime() });
  clock = new Date(NOW);
  const importer = await h.person("Example Importer", "Admin");
  ada = (await h.signIn(importer)).token;
});
after(() => h?.close());
beforeEach(async () => {
  clock = new Date(NOW);
  site = (await h.createSite("Sample Works", [], ["Viewer"], "UTC")).id;
  await noCloseOutRequired(h.appPool, site);
  dock = await make("location", { name: "Dock" });
  imports = importRunner(h, ada, site);
});

const make = async (table: string, fields: Fields): Promise<string> =>
  (
    await withActor(h.pool, h.admin, (tx) =>
      createRecord(tx, table, { site_id: site, ...fields }),
    )
  ).id;
const change = (table: string, id: string, fields: Fields) =>
  withActor(h.pool, h.admin, (tx) => updateRecord(tx, table, id, fields));
const newAsset = (name: string) => make("asset", { name, location_id: dock });
const addReading = (meter: string, value: number) =>
  withActor(h.pool, h.admin, (tx) =>
    tx.client.query(
      `INSERT INTO meter_reading (id, site_id, meter_id, value, source, recorded_at)
       VALUES ($1, $2, $3, $4, 'typed', $5)`,
      [randomUUID(), site, meter, value, clock],
    ),
  );

const meterFile = (
  rows: string[][],
  more: Partial<Parameters<typeof upload>[1]> = {},
  heads = ["ID", "Name", "Asset", "Kind", "Unit", "Reading"],
) =>
  upload(csv("meters.csv", [heads, ...rows]), {
    kind: "meter",
    heads: METERS,
    ...more,
  });
const PM_HEADS = ["ID", "Title", "Asset", "Every", "Last", "Steps"];
const pmFile = (
  rows: string[][],
  heads = PM_HEADS,
  more: Partial<Parameters<typeof upload>[1]> = {},
) =>
  upload(csv("plans.csv", [heads, ...rows]), {
    kind: "pm",
    heads: PMS,
    ...more,
  });
const assetFile = (...rows: string[][]) =>
  upload(csv("machines.csv", [["ID", "Name", "Place"], ...rows]), {
    kind: "asset",
    heads: ASSETS,
  });

const seen = ({ outcomes }: ImportPreview | ImportReport) =>
  outcomes.map((o) => [
    o.kind,
    o.source_id ?? o.name,
    o.reason?.code ?? o.result,
  ]);
const reasons = ({ outcomes }: ImportPreview) => outcomes.map((o) => o.reason);
const count = async (table: string) =>
  (
    await h.pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM ${table} WHERE site_id = $1 AND deleted_at IS NULL`,
      [site],
    )
  ).rows[0]?.n;
const row = async (table: string, id: string) =>
  (await h.pool.query(`SELECT * FROM ${table} WHERE id = $1`, [id])).rows[0];
/** The safety files a PM holds: name, digest and bytes, as stored. */
const filesOf = async (pm: string) =>
  (
    await h.pool.query<{
      version: string;
      file_name: string;
      digest: string;
      data: Buffer;
    }>(
      `SELECT v.id AS version, v.file_name, v.digest, p.data FROM document d
       JOIN document_version v ON v.document_id = d.id
       JOIN document_part p ON p.version_id = v.id
       WHERE d.pm_id = $1 ORDER BY v.file_name`,
      [pm],
    )
  ).rows;
const blockers = (undo: ImportUndo) =>
  undo.state === "blocked"
    ? undo.dependents.map((d) => [d.kind, d.on, d.records.map((r) => r.name)])
    : undo.state;

const fixture = (name: string) => {
  const bytes = readFileSync(
    new URL(`./import-fixtures/${name}`, import.meta.url),
  );
  const headers = `${bytes}`.split(/\r?\n/)[0]?.split(",") ?? [];
  return { name, sheet: null, headers, bytes };
};

it("the Atlas meter and PM files come in on one asset, Switched off, once a person says what the meter counts", async () => {
  await newAsset("Quench fan");
  const meters = (meter_kind?: "hours" | null) =>
    upload(fixture("atlas-meter.csv"), {
      kind: "meter",
      heads: { Name: "name", Unit: "unit", "Asset Name": "asset" },
      ...(meter_kind !== undefined && { meter_kind }),
    });
  const plans = upload(fixture("atlas-preventive-maintenance.csv"), {
    kind: "pm",
    heads: {
      Name: "name",
      "Starts On": "first_due",
      Frequency: "interval_days",
      Title: "title",
      "Asset Name": "asset",
    },
  });
  const asked = await imports.preview(meters(), plans);
  assert.deepEqual(asked.meters, { no_kind: 1 });
  assert.deepEqual(reasons(asked), [
    { code: "blank", field: "meter_kind" },
    null,
  ]);
  assert.deepEqual(seen(await imports.preview(meters(null), plans)), [
    ["meter", "M1", "left_out"],
    ["pm", "PM1", "new"],
  ]);

  const report = await imports.load(meters("hours"), plans);
  assert.deepEqual(
    report.outcomes.map((o) => [o.kind, o.name, o.parent, o.result, o.code]),
    [
      ["meter", "Fan run time", "Quench fan", "new", null],
      ["pm", "Fan review", "Quench fan", "new", "PM-0001"],
    ],
  );
  const meter = await row("meter", idIn(report, "M1"));
  assert.deepEqual(
    [meter.name, meter.kind, meter.unit],
    ["Fan run time", "hours", "hr"],
  );
  const pm = await row("pm", idIn(report, "PM1"));
  assert.deepEqual(
    [pm.title, pm.switched_off, pm.switched_off_reason, pm.schedule],
    ["Inspect fan", true, "import", null],
  );
  assert.equal(await count("work_order"), 0);
});

it("new assets, meters and PMs in several files link to each other, and to Hum's own", async () => {
  await newAsset("Kiln");
  const report = await imports.load(
    pmFile(
      [
        ["P1", "Grease press", "A1", "", "", "M1", "250", "90", ""],
        ["P2", "Check kiln", "Kiln", "30", "2026-09-20", "", "", "", "Stop."],
      ],
      [
        "ID",
        "Title",
        "Asset",
        "Every",
        "Last",
        "Meter",
        "Meter every",
        "Last at",
        "Steps",
      ],
    ),
    meterFile([["M1", "Strokes", "Press", "Count", "strokes", "100"]], {
      words: { Kind: { Count: "counter" } },
    }),
    assetFile(["A1", "Press", "Dock"]),
  );
  assert.deepEqual(seen(report), [
    ["asset", "A1", "new"],
    ["meter", "M1", "new"],
    ["pm", "P1", "new"],
    ["pm", "P2", "new"],
  ]);
  const press = idIn(report, "A1");
  const strokes = idIn(report, "M1");
  const pm = await row("pm", idIn(report, "P1"));
  assert.deepEqual(
    [pm.asset_id, pm.meter_id, Number(pm.meter_interval), pm.interval_days],
    [press, strokes, 250, null],
  );
  assert.equal(Number(pm.start_reading), 90);
  assert.equal((await row("meter", strokes)).asset_id, press);
  const audit = await h.pool.query(
    `SELECT DISTINCT table_name, source, source_id FROM audit_entry
     WHERE record_id = ANY ($1::uuid[]) AND action = 'create' ORDER BY 1`,
    [[press, strokes, pm.id]],
  );
  assert.deepEqual(
    audit.rows,
    ["asset", "meter", "pm"].map((table_name) => ({
      table_name,
      source: "import",
      source_id: report.id,
    })),
  );
  assert.equal(await count("work_order"), 0);
});

it("a row that holds an asset, its meter and its PM links them without repeating a name", async () => {
  const floor = upload(
    csv("floor.csv", [
      ["Machine", "Place", "Dial", "Kind", "Unit", "Reads", "Job", "Per"],
      ["Press", "Dock", "Strokes", "counter", "strokes", "90", "Grease", "250"],
      ["Lathe", "Dock", "Strokes", "counter", "strokes", "10", "Grease", "500"],
      ["Lathe", "Dock", "Strokes", "counter", "strokes", "10", "Grease", "500"],
    ]),
    { kind: "asset", heads: { Machine: "name", Place: "location" }, id: null },
    {
      kind: "meter",
      heads: {
        Dial: "name",
        Kind: "meter_kind",
        Unit: "unit",
        Reads: "latest_reading",
      },
      id: null,
    },
    {
      kind: "pm",
      heads: {
        Job: "title",
        Per: "meter_interval",
        Reads: "last_done_reading",
      },
      id: null,
    },
  );
  const report = await imports.load(floor);
  assert.deepEqual(
    report.outcomes.map((o) => [o.kind, o.name, o.parent, o.rows, o.result]),
    [
      ["asset", "Press", null, [2], "new"],
      ["asset", "Lathe", null, [3, 4], "new"],
      ["meter", "Strokes", "Press", [2], "new"],
      ["meter", "Strokes", "Lathe", [3, 4], "new"],
      ["pm", "Grease", "Press", [2], "new"],
      ["pm", "Grease", "Lathe", [3, 4], "new"],
    ],
  );
  const ids = report.outcomes.map((o) => o.record_id ?? "");
  for (const [pm, meter, asset] of [
    [4, 2, 0],
    [5, 3, 1],
  ] as const) {
    const made = await row("pm", ids[pm] ?? "");
    assert.deepEqual([made.meter_id, made.asset_id], [ids[meter], ids[asset]]);
  }
});

/** The spare parts of the wide sheet, with the stock each opened with. */
const sealStock = async () =>
  (
    await h.pool.query(
      `SELECT b.on_hand::float AS on_hand, c.stock_value::float AS value
       FROM part p
       JOIN part_bin b ON b.part_id = p.id AND b.deleted_at IS NULL
       JOIN part_site_cost c ON c.part_id = p.id AND c.deleted_at IS NULL
       WHERE p.site_id = $1 AND p.name = 'Coil seal' AND p.deleted_at IS NULL
       ORDER BY b.on_hand DESC`,
      [site],
    )
  ).rows.map((r) => [r.on_hand, r.value]);
const rowsMade = ({ outcomes }: ImportPreview | ImportReport) =>
  outcomes.map((o) => [o.kind, o.name, o.parent, o.rows, o.result]);
const MACHINES = [
  ["location", "Bay 2", null, [2, 3, 4], "new"],
  ["asset", "Press", null, [2, 3], "new"],
  ["asset", "Lathe", null, [4], "new"],
];
const UPKEEP = [
  ["meter", "Strokes", "Press", [2, 3], "new"],
  ["meter", "Strokes", "Lathe", [4], "new"],
  ["pm", "Grease", "Press", [2, 3], "new"],
  ["pm", "Grease", "Lathe", [4], "new"],
];

for (const { what, id, spares, stock } of [
  {
    what: "unnumbered parts of one name stay apart",
    id: null,
    spares: [[2], [3], [4]],
    stock: [
      [8, 20],
      [8, 20],
      [3, 12],
    ],
  },
  {
    what: "part rows of one old number are one part",
    id: "Old",
    spares: [[2, 3], [4]],
    stock: [
      [8, 20],
      [3, 12],
    ],
  },
] as const)
  it(`in a sheet of machines, stock, meters and PMs, ${what}, and one undo takes it all back`, async () => {
    const storeroom_id = await make("storeroom", { name: "Main store" });
    await make("storeroom_bin", { storeroom_id, name: "A-01" });
    const sheet = wideSheet(id);
    const expected = [
      ...MACHINES,
      ...spares.map((rows) => ["part", "Coil seal", null, [...rows], "new"]),
      ...UPKEEP,
    ];
    assert.deepEqual(rowsMade(await imports.preview(sheet)), expected);
    const report = await imports.load(sheet);
    assert.deepEqual(rowsMade(report), expected);
    assert.deepEqual(await sealStock(), stock);
    const upkeep = await h.pool.query(
      `SELECT a.name, m.kind, m.unit, p.meter_interval::float AS per,
              m.asset_id = p.asset_id AS linked, p.switched_off,
              p.switched_off_reason AS why
       FROM pm p JOIN meter m ON m.id = p.meter_id JOIN asset a ON a.id = p.asset_id
       WHERE p.site_id = $1 ORDER BY a.name DESC`,
      [site],
    );
    const made = {
      kind: "counter",
      unit: "strokes",
      linked: true,
      switched_off: true,
      why: "import",
    };
    assert.deepEqual(upkeep.rows, [
      { ...made, name: "Press", per: 250 },
      { ...made, name: "Lathe", per: 500 },
    ]);
    const orders = await h.pool.query(
      "SELECT 1 FROM work_order WHERE site_id = $1",
      [site],
    );
    assert.equal(orders.rowCount, 0);

    const undo = await imports.look(report.id);
    assert.ok(undo.state === "ready", JSON.stringify(undo));
    assert.equal(undo.removed, expected.length);
    await imports.undo(report.id);
    assert.deepEqual(await sealStock(), []);
    // The same sheet comes in again as new.
    assert.deepEqual(rowsMade(await imports.load(sheet)), expected);
    assert.deepEqual(await sealStock(), stock);
  });

it("a numbered sheet of every kind refreshes its machine and books no stock twice, and its undo puts only that back", async () => {
  const storeroom_id = await make("storeroom", { name: "Main store" });
  await make("storeroom_bin", { storeroom_id, name: "A-01" });
  const first = await imports.load(wideSheet("Old", true));
  const stock = [
    [8, 20],
    [3, 12],
  ];
  assert.deepEqual(await sealStock(), stock);
  const again = await imports.load(
    saidFrom(wideSheet("Old", true, "Press 2"), first),
  );
  assert.deepEqual(
    again.outcomes
      .filter((o) => o.result !== "no_change")
      .map((o) => [o.kind, o.source_id, o.result]),
    [["asset", "N1", "refreshed"]],
  );
  assert.deepEqual(await sealStock(), stock);
  const press = idIn(first, "N1", "asset");
  assert.equal((await row("asset", press)).name, "Press 2");
  await imports.undo(again.id);
  assert.equal((await row("asset", press)).name, "Press");
  assert.deepEqual(await sealStock(), stock);
  await imports.undo(first.id);
  assert.deepEqual(await sealStock(), []);
});

it("a sheet whose rows name their kind brings in assets, meters and PMs together", async () => {
  const table = csv("mixed.csv", [
    ["Kind of row", "ID", "Name", "Place", "On", "Unit", "Every", "Steps"],
    ["PM", "P1", "Grease", "", "Press", "", "7", "1. Stop."],
    ["Meter", "M1", "Strokes", "", "Press", "strokes", "", ""],
    ["Asset", "A1", "Press", "Dock", "", "", "", ""],
  ]);
  const file = upload(
    table,
    { kind: "asset", heads: { Name: "name", Place: "location" } },
    {
      kind: "meter",
      heads: { Name: "name", On: "asset", Unit: "unit" },
      meter_kind: "counter",
    },
    {
      kind: "pm",
      heads: {
        Name: "title",
        On: "asset",
        Every: "interval_days",
        Steps: "steps",
      },
    },
  );
  const split = {
    column: 0,
    choices: [
      { value: "PM", kind: "pm" },
      { value: "Meter", kind: "meter" },
      { value: "Asset", kind: "asset" },
    ],
  };
  const send = {
    ...file,
    sources: file.sources.map((source) => ({ ...source, split })),
  };
  assert.deepEqual(seen(await imports.load(send)), [
    ["asset", "A1", "new"],
    ["meter", "M1", "new"],
    ["pm", "P1", "new"],
  ]);
});

it("a missing, unclear or refused asset or meter is an error on the row, with the cell as it is", async () => {
  await change("asset", await newAsset("Old mill"), { state: "retired" });
  await newAsset("Pump");
  await newAsset("Pump");
  const kiln = await newAsset("Kiln");
  await make("meter", {
    asset_id: kiln,
    name: "Burner",
    kind: "hours",
    unit: "hr",
  });
  const heads = [
    "ID",
    "Title",
    "Asset",
    "Every",
    "Last",
    "Meter",
    "Meter every",
    "Last at",
  ];
  const preview = await imports.preview(
    assetFile(["A9", "Ghost", "Nowhere"]),
    meterFile([
      ["M1", "Turns", "Ghost", "counter", "turns", ""],
      ["M2", "Flow", "Kiln", "hours", "litres", ""],
      ["M3", "Draw", "", "counter", "kWh", ""],
      ["M4", "Heat", "Kiln", "counter", "", ""],
      ["M5", "Fuel", "Kiln", "counter", "kg", "-4"],
    ]),
    pmFile(
      [
        ["P1", "One", "Nobody", "7", "", "", "", ""],
        ["P2", "Two", "Pump", "7", "", "", "", ""],
        ["P3", "Three", "A9", "7", "", "", "", ""],
        ["P4", "Four", "Old mill", "7", "", "", "", ""],
        ["P5", "Five", "Kiln", "", "", "Dial", "50", "1"],
        ["P6", "Six", "Kiln", "", "", "Flow", "50", "1"],
        ["P7", "Seven", "Kiln", "", "", "", "50", "1"],
        ["P8", "", "Kiln", "0", "", "", "", ""],
        ["P9", "Nine", "Kiln", "", "", "Burner", "50", "x"],
        ["P10", "Ten", "Kiln", "7", "2027-01-01", "", "", ""],
        ["", "Eleven", "Kiln", "7", "", "", "", ""],
      ],
      heads,
    ),
  );
  const at = (...ids: string[]) =>
    ids.map(
      (id) =>
        preview.outcomes.find((o) => (o.source_id ?? "") === id)?.reason ??
        null,
    );
  assert.deepEqual(at("M1", "M2", "M3", "M4", "M5"), [
    {
      code: "link_error",
      field: "asset",
      parent: { by: "source", value: "A9" },
    },
    { code: "invalid", field: "unit", value: "litres" },
    { code: "blank", field: "asset" },
    { code: "blank", field: "unit" },
    { code: "invalid", field: "latest_reading", value: "-4" },
  ]);
  const pumps = await h.pool.query(
    "SELECT code FROM asset WHERE site_id = $1 AND name = 'Pump' ORDER BY code",
    [site],
  );
  assert.deepEqual(at("P1", "P2", "P3", "P4", "P5", "P6", "P7", "P10"), [
    { code: "unknown", field: "asset", value: "Nobody" },
    {
      code: "ambiguous",
      field: "asset",
      value: "Pump",
      matches: pumps.rows.map(({ code }) => ({ by: "code", value: code })),
    },
    {
      code: "link_error",
      field: "asset",
      parent: { by: "source", value: "A9" },
    },
    { code: "asset_retired", value: "Old mill" },
    { code: "unknown", field: "meter", value: "Dial" },
    {
      code: "link_error",
      field: "meter",
      parent: { by: "source", value: "M2" },
    },
    { code: "blank", field: "meter" },
    { code: "invalid", field: "last_done_on", value: "2027-01-01" },
  ]);
  assert.deepEqual(at("P8", "P9", ""), [
    {
      code: "invalid_pm",
      problems: { title: "blank", interval_days: "interval_not_positive" },
      meter_problems: {},
    },
    {
      code: "invalid_pm",
      problems: {},
      meter_problems: { start_reading: "not_a_number" },
    },
    { code: "source_id_missing" },
  ]);
  assert.equal(preview.counts.new, 0);
});

it("a last service past the meter's reading is a conflict, for a meter in Hum or in the file", async () => {
  const kiln = await newAsset("Kiln");
  await imports.load(meterFile([["M1", "Burner", "Kiln", "hours", "h", "40"]]));
  const heads = ["ID", "Title", "Asset", "Meter", "Meter every", "Last at"];
  const preview = await imports.preview(
    meterFile([["M2", "Fan", "Kiln", "hours", "h", "7"]]),
    pmFile(
      [
        ["P1", "One", "Kiln", "Burner", "50", "41"],
        ["P2", "Two", "Kiln", "Fan", "50", "8"],
        ["P3", "Three", "Kiln", "M1", "50", "40"],
        ["P4", "Four", "Kiln", "Fan", "50", ""],
      ],
      heads,
    ),
  );
  assert.deepEqual(reasons(preview), [
    null,
    { code: "conflict", field: "last_done_reading", value: "41" },
    { code: "conflict", field: "last_done_reading", value: "8" },
    null,
    null,
  ]);
  assert.ok(kiln);
});

it("dates are read in the order a person confirms, and an unclear one stays out", async () => {
  await newAsset("Kiln");
  const rows = [
    ["P1", "One", "Kiln", "7", "03/09/2026", ""],
    ["P2", "Two", "Kiln", "7", "2026-09-03", ""],
  ];
  assert.deepEqual(reasons(await imports.preview(pmFile(rows))), [
    { code: "bad_date", value: "03/09/2026" },
    null,
  ]);
  const report = await imports.load(
    pmFile(rows, PM_HEADS, { dates: { Last: "day" } }),
  );
  for (const id of ["P1", "P2"]) {
    const { rows: starts } = await h.pool.query(
      "SELECT start_on::text AS on FROM pm WHERE id = $1",
      [idIn(report, id)],
    );
    assert.deepEqual(starts, [{ on: "2026-09-03" }]);
  }
});

const EXACT = {
  Steps: "  1. Isolate Ω\r\n\t2. 锁定 — “Stop”  \n",
  Checklist: "\tCafe\u0301 guard\u00a0shut ",
  Procedure: "=1+1\rRéviser <b>🛠️</b> &amp; https://example.invalid/",
};
for (const [format, table] of [
  ["CSV", csv],
  ["XLSX", xlsx],
] as const)
  it(`safety cells reach the stored file and its digest byte for byte from ${format}`, async () => {
    await newAsset("Kiln");
    const heads = ["ID", "Title", "Asset", "Every", ...Object.keys(EXACT)];
    const file = await table(`exact.${format.toLowerCase()}`, [
      heads,
      [" P1 ", " Check ", " Kiln ", " 7 ", ...Object.values(EXACT)],
    ]);
    const report = await imports.load(
      upload(file, {
        kind: "pm",
        heads: PMS,
      }),
    );
    const pm = idIn(report, "P1");
    assert.equal((await row("pm", pm)).title, "Check");
    const files = await filesOf(pm);
    const want = [
      ["checklist.txt", EXACT.Checklist],
      ["procedure.txt", EXACT.Procedure],
      ["steps.txt", EXACT.Steps],
    ] as const;
    assert.deepEqual(
      files.map((f) => [f.file_name, `${f.data}`]),
      want,
    );
    for (const [index, [, text]] of want.entries()) {
      const bytes = Buffer.from(text);
      assert.ok(files[index]?.data.equals(bytes));
      assert.equal(files[index]?.digest, mediaDigest([sha256(bytes)]));
      const res = await h.app.request(
        `http://hum.test/api/document-versions/${files[index]?.version}/content`,
        { headers: h.bearer(ada) },
      );
      assert.ok(Buffer.from(await res.arrayBuffer()).equals(bytes));
    }
  });

it("a safety cell with nothing readable in it is an error that keeps it, and an empty one means no text", async () => {
  await newAsset("Kiln");
  const cells = [" \t ", "\r\n\u00a0", "\u200b\u2060", "\u0007", ""];
  const file = pmFile(
    cells.map((steps, i) => [`P${i}`, `Job ${i}`, "Kiln", "7", "", steps]),
  );
  assert.deepEqual(reasons(await imports.preview(file)), [
    ...cells
      .slice(0, 4)
      .map((value) => ({ code: "invalid", field: "steps", value })),
    null,
  ]);
  const report = await imports.load(file);
  assert.deepEqual(await filesOf(idIn(report, "P4")), []);
  assert.deepEqual(
    report.outcomes.slice(0, 4).map((o) => o.cells?.[0]?.[5]),
    cells.slice(0, 4),
  );
});

// Unicode calls these blank glyphs symbols, letters or formats, not white space.
const BLANK_GLYPHS = [
  "\u2800",
  " \u2800\r\n\u2800\u200b",
  "\ufff9\ufffa\ufffb",
  "\u{13441}\u{13442}",
  "\u{1d159}",
];
const READABLE = [
  "⠠⠇⠕⠉⠅\u2800⠕⠥⠞",
  "\u2800\u2800Lock out\u2800\r\n",
  "\u2800⠁\u2800",
  " 锁定\u3000电源 ",
  "أوقف المضخة\u200f",
  "पंप बंद करें\u200d",
  "펌프를 잠그세요\u3164",
  "𓀀\u{13441}𓀁",
  "\u{1d158}\u{1d159}",
  "🔒\ufe0f",
  "\u2800.",
];
for (const [format, table] of [
  ["CSV", csv],
  ["XLSX", xlsx],
] as const)
  it(`${format} safety cells of blank glyphs alone are errors, and readable text in any script comes in byte for byte`, async () => {
    await newAsset("Kiln");
    const cells = [...BLANK_GLYPHS, ...READABLE];
    const file = upload(
      await table(`scripts.${format.toLowerCase()}`, [
        PM_HEADS,
        ...cells.map((steps, i) => [
          `P${i}`,
          `Job ${i}`,
          "Kiln",
          "7",
          "",
          steps,
        ]),
      ]),
      { kind: "pm", heads: PMS },
    );
    assert.deepEqual(reasons(await imports.preview(file)), [
      ...BLANK_GLYPHS.map((value) => ({
        code: "invalid",
        field: "steps",
        value,
      })),
      ...READABLE.map(() => null),
    ]);
    const report = await imports.load(file);
    assert.equal(await count("pm"), READABLE.length);
    for (const [i, text] of READABLE.entries()) {
      const [stored, ...others] = await filesOf(
        idIn(report, `P${BLANK_GLYPHS.length + i}`),
      );
      assert.deepEqual(others, []);
      assert.equal(
        stored?.data.toString("hex"),
        Buffer.from(text).toString("hex"),
      );
      assert.equal(stored?.digest, mediaDigest([sha256(Buffer.from(text))]));
    }
  });

it("two rows of one old number differ by a trailing space in safety text, and only there", async () => {
  await newAsset("Kiln");
  const line = (steps: string, title = "Job") => [
    "P1",
    title,
    "Kiln",
    "7",
    "",
    steps,
  ];
  const preview = await imports.preview(
    pmFile([line("Stop."), line("Stop. ")]),
  );
  assert.deepEqual(
    reasons(preview).map((r) => r?.code),
    ["rows_differ"],
  );
  const same = await imports.preview(
    pmFile([line("Stop. "), line("Stop. ", " Job ")]),
  );
  assert.deepEqual(
    same.outcomes.map((o) => [o.rows, o.result]),
    [[[2, 3], "new"]],
  );
});

it("no rule, saved match or older request can touch safety text", async () => {
  await newAsset("Kiln");
  const rows = [["P1", "Job", "Kiln", "7", "", "Stop."]];
  const ruled = pmFile(rows, PM_HEADS, {
    words: { Steps: { "Stop.": "Carry on." } },
  });
  const answer = await imports.call(
    "POST",
    `/api/sites/${site}/imports/preview`,
    { files: [ruled] },
  );
  assert.equal(answer.status, 400);
  const [{ mappings: [mapping] = [] } = {}] = pmFile(rows).sources;
  const { file, file_name } = pmFile(rows);
  const old = await imports.call("POST", `/api/sites/${site}/imports/preview`, {
    file,
    file_name,
    mapping: { ...mapping, rules: undefined },
  });
  assert.equal(old.status, 400);
});

const changes: [
  string,
  "reading" | "date" | { table: string; fields: Fields },
][] = [
  ["the asset's name", { table: "asset", fields: { name: "Kiln 2" } }],
  ["the asset's state", { table: "asset", fields: { state: "retired" } }],
  ["the site's window", { table: "site", fields: { pm_tolerance_share: 0.2 } }],
  [
    "the site's time zone",
    { table: "site", fields: { time_zone: "Asia/Tokyo" } },
  ],
  ["the meter's name", { table: "meter", fields: { name: "Burner 2" } }],
  ["the date", "date"],
  ["a new reading", "reading"],
];
for (const [what, changed] of changes)
  it(`${what} changing after the preview gives a new preview and imports nothing`, async () => {
    const kiln = await newAsset("Kiln");
    const meter = idIn(
      await imports.load(
        meterFile([["M1", "Burner", "Kiln", "hours", "h", "40"]]),
      ),
      "M1",
    );
    const files = [
      pmFile(
        [["P1", "Check", "Kiln", "Burner", "50"]],
        ["ID", "Title", "Asset", "Meter", "Meter every"],
      ),
    ];
    const { digest } = await imports.preview(...files);
    if (changed === "date") clock = new Date("2026-10-06T12:00:00Z");
    else if (changed === "reading") await addReading(meter, 41);
    else {
      const { table, fields } = changed;
      await change(
        table,
        table === "asset" ? kiln : table === "site" ? site : meter,
        fields,
      );
    }
    const answer = await imports.confirm(files, digest);
    assert.notEqual(changedPreview(answer).digest, digest);
    assert.equal(await count("pm"), 0);
  });

it("the same import sent twice, even at once, runs once", async () => {
  await newAsset("Kiln");
  const files = [
    meterFile([["M1", "Burner", "Kiln", "hours", "h", "40"]]),
    pmFile([["P1", "Check", "Kiln", "7", "", "Stop."]]),
  ];
  const { digest } = await imports.preview(...files);
  const id = randomUUID();
  const answers = await Promise.all([
    imports.confirm(files, digest, id),
    imports.confirm(files, digest, id),
  ]);
  answers.push(await imports.confirm(files, digest, id));
  const reports = answers.map(({ body }) => parseImportReport(body));
  assert.deepEqual(reports[1], reports[0]);
  assert.deepEqual(reports[2], reports[0]);
  assert.deepEqual(
    await Promise.all(["meter", "pm", "document"].map(count)),
    [1, 1, 1],
  );

  const again = await imports.preview(...files);
  assert.deepEqual(seen(again), [
    ["meter", "M1", "no_change"],
    ["pm", "P1", "no_change"],
  ]);
  const twice = await imports.confirm(files, again.digest);
  assert.equal(refusalOf(twice.body), "nothing_new");
});

it("a later file refreshes a name but leaves changed safety text for review, and safety text is never quoted in part", async () => {
  await newAsset("Kiln");
  await imports.load(
    meterFile([["M1", "Burner", "Kiln", "hours", "h", "40"]]),
    pmFile([["P1", "Check", "Kiln", "7", "2026-10-01", "Stop."]]),
  );
  const preview = await imports.preview(
    meterFile([["M1", "Burner two", "Kiln", "hours", "h", "90"]]),
    pmFile([["P1", "Check", "Kiln", "14", "2026-10-01", "Stop. "]]),
  );
  assert.deepEqual(reasons(preview), [
    {
      code: "refreshed",
      revived: false,
      differences: [{ field: "name", hum: "Burner", file: "Burner two" }],
    },
    {
      code: "differs",
      differences: [
        { field: "interval_days", hum: "7", file: "14" },
        { field: "steps", hum: null, file: null, text: true },
      ],
    },
  ]);
});

it("a failure while a PM is written leaves nothing of the import", async (t) => {
  await h.pool.query(
    `CREATE FUNCTION sample_failure() RETURNS trigger LANGUAGE plpgsql AS $$
     BEGIN IF NEW.title = 'Fails' THEN RAISE EXCEPTION 'sample_failure'; END IF; RETURN NEW; END $$;
     CREATE TRIGGER sample_failure BEFORE INSERT ON pm FOR EACH ROW EXECUTE FUNCTION sample_failure()`,
  );
  t.after(() =>
    h.pool.query(
      "DROP TRIGGER sample_failure ON pm; DROP FUNCTION sample_failure()",
    ),
  );
  const files = [
    assetFile(["A1", "Press", "Dock"]),
    meterFile([["M1", "Strokes", "A1", "counter", "strokes", "4"]]),
    pmFile([
      ["P1", "Works", "A1", "7", "", "Stop."],
      ["P2", "Fails", "A1", "7", "", "Stop."],
    ]),
  ];
  const { digest } = await imports.preview(...files);
  t.mock.method(console, "error", () => {});
  assert.equal((await imports.confirm(files, digest)).status, 500);
  const tables = ["asset", "meter", "pm", "document", "import_batch"];
  assert.deepEqual(
    await Promise.all(tables.map(count)),
    tables.map(() => 0),
  );
});

/** An import of one asset, its meter and its PM with safety text. */
async function several() {
  const report = await imports.load(
    assetFile(["A1", "Press", "Dock"]),
    meterFile([["M1", "Strokes", "A1", "counter", "strokes", "4"]]),
    pmFile(
      [["P1", "Grease", "A1", "7", "Strokes", "100", "Stop."]],
      ["ID", "Title", "Asset", "Every", "Meter", "Meter every", "Steps"],
    ),
  );
  return {
    id: report.id,
    asset: idIn(report, "A1"),
    meter: idIn(report, "M1"),
    pm: idIn(report, "P1"),
  };
}

it("undo takes back an import's own assets, meters and PMs, and the same files come in again", async () => {
  const batch = await several();
  const undo = await imports.look(batch.id);
  assert.ok(undo.state === "ready");
  assert.deepEqual(
    [undo.removed, undo.by_kind],
    [
      3,
      {
        location: 0,
        asset: 1,
        part: 0,
        person: 0,
        meter: 1,
        pm: 1,
        work_order: 0,
        kept_locations: 0,
      },
    ],
  );
  const report = await imports.undo(batch.id);
  assert.ok(report.undone);
  for (const kind of ["asset", "meter", "pm"] satisfies ImportKind[])
    assert.ok((await row(kind, batch[kind])).deleted_at, kind);
  const again = await several();
  assert.notEqual(again.pm, batch.pm);
});

it("anything made since on an imported meter or PM blocks the whole undo and is named, and the undo changes nothing", async () => {
  const batch = await several();
  const ready = await imports.look(batch.id);
  assert.ok(ready.state === "ready");
  await addReading(batch.meter, 9);
  await make("pm", {
    asset_id: batch.asset,
    title: "Hand made",
    mode: "fixed",
    meter_id: batch.meter,
    meter_interval: 50,
    start_reading: 4,
    meter_lead_percent: 10,
    switched_off: true,
    switched_off_reason: "Waiting",
  });
  const [file] = await filesOf(batch.pm);
  assert.ok(file);
  const approved = await imports.call(
    "POST",
    `/api/document-versions/${file.version}/approve`,
    { digest: file.digest },
  );
  assert.equal(approved.status, 200, JSON.stringify(approved.body));
  const blocked = await imports.look(batch.id);
  assert.deepEqual(blockers(blocked), [
    ["pm", 2, ["Hand made"]],
    ["document", 1, ["Grease"]],
    ["meter_reading", 1, ["Strokes"]],
  ]);
  const answer = await imports.undoWith(batch.id, ready.digest);
  assert.equal(answer.status, 409);
  assert.equal(refusalOf(answer.body), "undo_changed");
  for (const kind of ["asset", "meter", "pm"] as const)
    assert.equal((await row(kind, batch[kind])).deleted_at, null);
});

it("a meter imported onto an earlier asset is undone alone", async () => {
  const kiln = await newAsset("Kiln");
  const report = await imports.load(
    meterFile([["M1", "Burner", "Kiln", "hours", "h", "40"]]),
  );
  await imports.undo(report.id);
  assert.equal(await count("meter"), 0);
  assert.equal((await row("asset", kiln)).deleted_at, null);
});

it("an undo and a sweep of the same imported PM end one after the other", async () => {
  const batch = await several();
  const { runPmSweep } = await import("../src/pms.ts");
  const ready = await imports.look(batch.id);
  assert.ok(ready.state === "ready");
  const [answer] = await Promise.all([
    imports.undoWith(batch.id, ready.digest),
    runPmSweep(h.appPool, clock),
  ]);
  assert.equal(answer.status, 200, JSON.stringify(answer.body));
  assert.equal(await count("pm"), 0);
});

it("only an outcome that failed keeps the file's cells", async () => {
  await newAsset("Kiln");
  const report = await imports.load(
    pmFile([
      ["P1", "Check", "Kiln", "7", "", " Stop. "],
      ["P2", " Check ", "Nobody", " 7", "", "\tStop.\n "],
    ]),
  );
  const cells = (o: ImportOutcome & { cells: unknown }) => o.cells;
  assert.deepEqual(report.outcomes.map(cells), [
    null,
    [["P2", " Check ", "Nobody", " 7", "", "\tStop.\n "]],
  ]);
});

// Import rules 14 to 17 (#1497): which system a file is from decides what its
// old numbers and names mean, for meters and PMs as for assets.

/** The file as its Admin says where it is from: an earlier import, or null for a new system. */
const saidFrom = <U extends { sources: object[] }>(
  file: U,
  from: ImportReport | null,
  name?: string,
): U => ({
  ...file,
  sources: file.sources.map((source) => ({
    ...source,
    continues: from?.id ?? null,
    ...(from && name ? { continues_file: name } : {}),
  })),
});

it("another system's old number is never this file's asset or meter, and its Hum code or name still is", async () => {
  const machines = await imports.load(assetFile(["A1", "Kiln", "Dock"]));
  const kiln = idIn(machines, "A1");
  const meters = await imports.load(
    saidFrom(meterFile([["M1", "Hours", "A1", "hours", "h", "120"]]), machines),
  );
  const { code } = await row("asset", kiln);
  const heads = ["ID", "Title", "Asset", "Meter", "Meter every", "Last at"];
  const plans = saidFrom(
    pmFile(
      [
        ["P1", "By number", "A1", "Hours", "50", "100"],
        ["P2", "By meter number", code, "M1", "50", "100"],
        ["P3", "By code and name", code, "Hours", "50", "100"],
      ],
      heads,
    ),
    null,
  );
  const preview = await imports.preview(plans);
  assert.deepEqual(reasons(preview), [
    {
      code: "ambiguous",
      field: "asset",
      value: "A1",
      matches: [{ by: "code", value: code }],
    },
    {
      code: "ambiguous",
      field: "meter",
      value: "M1",
      matches: [{ by: "code", value: "Hours" }],
    },
    null,
  ]);
  const report = await imports.load(plans);
  const pm = await row("pm", idIn(report, "P3"));
  assert.equal(pm.asset_id, kiln);
  assert.equal(pm.meter_id, idIn(meters, "M1"));
  assert.equal(pm.switched_off, true);

  // A file of the machines' own system says A1 and M1, and means them.
  const own = await imports.preview(
    saidFrom(
      pmFile([["Q1", "By number", "A1", "M1", "50", "100"]], heads),
      machines,
    ),
  );
  assert.deepEqual(reasons(own), [null]);
});

it("a PM with another system's old number is a new PM, and the same system's is the one here", async () => {
  await newAsset("Kiln");
  const plan = ["P1", "Check seal", "Kiln", "30", "2026-10-01", ""];
  const first = await imports.load(pmFile([plan]));
  const [here, elsewhere] = [
    await imports.preview(saidFrom(pmFile([plan]), first)),
    await imports.preview(saidFrom(pmFile([plan]), null)),
  ];
  assert.deepEqual(seen(here), [["pm", "P1", "no_change"]]);
  assert.deepEqual(seen(elsewhere), [["pm", "P1", "new"]]);
  const changed = await imports.preview(
    saidFrom(
      pmFile([["P1", "Check seal", "Kiln", "60", "2026-10-01", ""]]),
      first,
    ),
  );
  assert.deepEqual(seen(changed), [["pm", "P1", "refreshed"]]);
  const again = await imports.load(saidFrom(pmFile([plan]), null));
  assert.notEqual(idIn(again, "P1"), idIn(first, "P1"));
  assert.equal(await count("pm"), 2);
});

it("one import refreshes an asset, puts a PM on it and names both after the file", async () => {
  const first = await imports.load(assetFile(["A1", "Kiln", "Dock"]));
  const kiln = idIn(first, "A1");
  const files = [
    saidFrom(assetFile(["A1", "Kiln 2", "Dock"]), first),
    saidFrom(
      pmFile([["P1", "Check seal", "A1", "30", "2026-10-01", " Lock it "]]),
      first,
    ),
  ];
  const report = await imports.load(...files);
  assert.deepEqual(seen(report), [
    ["asset", "A1", "refreshed"],
    ["pm", "P1", "new"],
  ]);
  assert.equal((await row("asset", kiln)).name, "Kiln 2");
  const pm = idIn(report, "P1");
  assert.equal((await row("pm", pm)).asset_id, kiln);
  assert.deepEqual(
    (await filesOf(pm)).map(({ data }) => `${data}`),
    [" Lock it "],
  );
  const { rows } = await h.pool.query(
    `SELECT table_name, source, source_id, source_name FROM audit_entry
     WHERE source_id = $1 AND record_id = ANY ($2::uuid[]) ORDER BY table_name`,
    [report.id, [kiln, pm]],
  );
  assert.deepEqual(rows, [
    {
      table_name: "asset",
      source: "import",
      source_id: report.id,
      source_name: "machines.csv",
    },
    {
      table_name: "pm",
      source: "import",
      source_id: report.id,
      source_name: "plans.csv",
    },
  ]);
  // One undo takes the PM out and puts the asset back (#1506).
  await imports.undo(report.id);
  assert.equal((await row("asset", kiln)).name, "Kiln");
  assert.ok((await row("pm", pm)).deleted_at);
});

it("a refresh that adds nothing still runs beside PMs that don't change", async () => {
  const first = await imports.load(
    assetFile(["A1", "Kiln", "Dock"]),
    pmFile([["P1", "Check seal", "A1", "30", "2026-10-01", ""]]),
  );
  const same = pmFile([["P1", "Check seal", "A1", "30", "2026-10-01", ""]]);
  const report = await imports.load(
    saidFrom(assetFile(["A1", "Kiln 2", "Dock"]), first),
    saidFrom(same, first),
  );
  assert.deepEqual(seen(report), [
    ["asset", "A1", "refreshed"],
    ["pm", "P1", "no_change"],
  ]);
  const only = saidFrom(same, first);
  const { digest } = await imports.preview(only);
  assert.equal(
    refusalOf((await imports.confirm([only], digest)).body),
    "nothing_new",
  );
});

it("a PM goes on an asset an undo hid only when the same import brings it back", async () => {
  const first = await imports.load(assetFile(["A1", "Kiln", "Dock"]));
  const kiln = idIn(first, "A1");
  await change("asset", kiln, { state: "retired" });
  await imports.undo(first.id);
  const { code, undone_at } = await row("asset", kiln);
  assert.ok(undone_at);
  const plan = (asset: string) =>
    saidFrom(
      pmFile([["P1", "Check seal", asset, "30", "2026-10-01", ""]]),
      first,
    );
  assert.deepEqual(reasons(await imports.preview(plan("A1"))), [
    { code: "unknown", field: "asset", value: "A1" },
  ]);
  const meters = saidFrom(
    meterFile([["M1", "Hours", "A1", "hours", "h", "5"]]),
    first,
  );
  // It says what the kept asset does, so it brings it back: a meter can go on
  // it, and a PM can't, as it is still Retired.
  const back = saidFrom(assetFile(["A1", "Kiln", "Dock"]), first);
  const preview = await imports.preview(back, meters, plan("A1"));
  assert.deepEqual(seen(preview), [
    ["asset", "A1", "refreshed"],
    ["meter", "M1", "new"],
    ["pm", "P1", "asset_retired"],
  ]);
  const report = await imports.load(back, meters, plan("A1"));
  assert.equal((await row("asset", kiln)).undone_at, null);
  assert.equal((await row("meter", idIn(report, "M1"))).asset_id, kiln);
  assert.ok(code);
});

it("refreshing a meter interval counts from the same service and never replaces readings", async () => {
  await newAsset("Fan");
  const plan = (every: string, last: string) =>
    pmFile(
      [["P1", "Oil", "Fan", "M1", every, last]],
      ["ID", "Title", "Asset", "Meter", "Meter every", "Last at"],
    );
  const first = await imports.load(
    meterFile([["M1", "Hours", "Fan", "hours", "h", "40"]]),
    plan("100", "25"),
  );
  const pm = idIn(first, "P1"),
    meter = idIn(first, "M1");
  clock = new Date(clock.getTime() + 60000);
  await addReading(meter, 60);
  const changed = await imports.preview(saidFrom(plan("110", "30"), first));
  assert.deepEqual(seen(changed), [["pm", "P1", "differs"]]);
  const next = await imports.load(saidFrom(plan("110", "25"), first));
  assert.equal(next.counts.refreshed, 1);
  assert.equal((await row("pm", pm)).meter_interval, 110);
  assert.equal((await row("pm", pm)).start_reading, 25);
  assert.equal((await imports.undo(next.id)).refreshes?.restored, 1);
  assert.equal((await row("pm", pm)).meter_interval, 100);
  assert.deepEqual(
    (
      await h.pool.query(
        "SELECT value FROM meter_reading WHERE meter_id=$1 ORDER BY recorded_at",
        [meter],
      )
    ).rows,
    [{ value: 40 }, { value: 60 }],
  );
});

it("a meter name gives no identity and another system's numbers are never missing", async () => {
  await newAsset("Fan");
  const file = (...ids: string[]) =>
    meterFile(ids.map((id) => [id, "Runtime", "Fan", "hours", "h", "10"]));
  const own = await imports.load(file("M1", "M2"));
  const other = await imports.load(saidFrom(file("M1", "M3"), null));
  const preview = await imports.preview(saidFrom(file("M1", "M4"), own));
  assert.deepEqual(seen(preview), [
    ["meter", "M1", "no_change"],
    ["meter", "M4", "new"],
  ]);
  assert.deepEqual(
    preview.missing.map((r) => r.id),
    [idIn(own, "M2")],
  );
  assert.notEqual(idIn(own, "M1"), idIn(other, "M1"));
});
