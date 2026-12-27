import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { type ImportField, readImportCsv } from "@hum/session";
import { planImport, type SiteAsset } from "../src/import-plan.ts";
import { decideRefresh } from "../src/import-refresh.ts";
import { crossFileKeys, fixtures } from "./import-fixtures/cases.ts";
import { type Editor, ImportModel, type Row } from "./import-model.ts";

const site = "Forge";
const bay = {
  id: "L2",
  code: "B2",
  name: "Coil Bay",
  source_ids: ["L2"],
  parent_id: null,
};

function assets(...files: string[]) {
  const tables = files.map((file) => {
    const table = readImportCsv(
      readFileSync(new URL(`./import-fixtures/${file}.csv`, import.meta.url)),
    );
    assert.ok(!("problem" in table));
    return table;
  });
  const [first] = tables;
  assert.ok(first);
  const mapped: Record<string, ImportField> = {
    Name: "name",
    "Location Name": "location",
    "Parent Asset": "parent",
    "Serial Number": "serial_number",
  };
  return planImport(
    { ...first, rows: tables.flatMap((t) => t.rows) },
    {
      kind: "asset",
      identify: first.headers.indexOf("ID"),
      columns: first.headers.map((h) => mapped[h] ?? null),
    },
    { assets: [], locations: [bay] },
  );
}

test("the newer export refreshes A1, preserves A2's edit, adds A6 and leaves A5 alone", () => {
  const first = assets("atlas-asset");
  const records = first.records.map((record) => {
    const id = first.outcomes[record.outcome]?.source_id;
    assert.ok(id && record.location_id);
    const asset: SiteAsset = {
      ...record,
      id,
      code: id,
      source_ids: [id],
      parent_id: null,
      location_id: record.location_id,
      retired: false,
      name: id === "A2" ? "Coil pump with spare motor" : record.name,
    };
    return {
      ...asset,
      site_id: site,
      kind: "asset",
      values: {
        name: asset.name,
        serial_number: asset.serial_number,
        location: asset.location_id,
      },
      editedBy: id === "A2" ? "person" : null,
      undone: false,
    };
  });
  const newer = assets("refresh-assets");
  const rows = newer.records.map((record) => ({
    kind: "asset",
    source_id: newer.outcomes[record.outcome]?.source_id ?? null,
    values: {
      name: record.name,
      serial_number: record.serial_number,
      location: record.location_id,
    },
  }));
  const { outcomes, missing } = decideRefresh(site, rows, records);
  assert.deepEqual(
    outcomes.map((o) => o.kind),
    fixtures["refresh-assets.csv"].rows.map((r) => r.result),
  );
  assert.deepEqual(missing, [crossFileKeys.refreshMissing.id]);
  assert.deepEqual(outcomes[1], {
    kind: "skipped",
    id: "A2",
    by: "person",
    differences: [
      {
        field: "name",
        hum: "Coil pump with spare motor",
        file: "Coil pump spare",
      },
    ],
  });
});

test("the planner folds identical rows across files and keeps both conflicting row references", () => {
  const { outcomes } = assets("atlas-asset", "duplicate-assets");
  const result = decideRefresh(
    site,
    outcomes.map(({ source_id, name, reason }) => ({
      kind: "asset",
      source_id,
      values: { name },
      error: reason?.code,
    })),
    [],
  );
  assert.deepEqual(
    outcomes.slice(0, 2).map((o) => o.rows.length),
    [2, 2],
  );
  assert.equal(result.outcomes.length, 5);
  assert.deepEqual(result.outcomes.slice(0, 2), [
    { kind: "new" },
    { kind: "error", reason: "rows_differ" },
  ]);
});

const asset = (sourceId: string): Row => ({
  sourceId,
  details: { title: sourceId, note: "Bay 4" },
  attributes: { kind: "asset", retired: false },
});
const values = (r: Pick<Row, "details" | "links" | "attributes">) => ({
  ...r.attributes,
  title: r.details.title,
  description: r.details.note,
  links: r.links?.map(String),
});

// Project the model's pre-load snapshot. Only the oracle advances the history.
function compare(model: ImportModel, rows: Row[]) {
  const records = model.all().map((r) => ({
    id: String(r.id),
    site_id: site,
    source_ids: [r.sourceId],
    kind: r.attributes.kind,
    values: values(r),
    editedBy: r.edit?.by ?? null,
    undone: r.undone,
  }));
  const plan = decideRefresh(
    site,
    rows.map((r) => ({
      source_id: r.sourceId,
      kind: r.attributes.kind,
      values: values(r),
      omit: r.omit,
      error: r.error,
    })),
    records,
  );
  const oracle = model.load(site, true, rows, "Admin");
  assert.equal(oracle.kind, "imported");
  assert.deepEqual(plan.missing, oracle.missing.map(String));
  assert.deepEqual(
    plan.outcomes.map((o) => o.kind),
    oracle.outcomes.map((o) => o.kind),
  );
  for (const [i, o] of plan.outcomes.entries()) {
    const expected: (typeof oracle.outcomes)[number] | undefined =
      oracle.outcomes[i];
    if ("id" in o) {
      assert.ok(expected && "id" in expected);
      assert.equal(o.id, String(expected.id));
    }
    if (o.kind === "skipped") {
      assert.equal(expected?.kind, "skipped");
      assert.equal(o.by, expected.by);
      assert.deepEqual(
        o.differences,
        expected.differences.map(({ field, inHum, inFile }) => ({
          field: field === "note" ? "description" : field,
          hum: Array.isArray(inHum) ? inHum.map(String) : inHum,
          file: Array.isArray(inFile) ? inFile.map(String) : inFile,
        })),
      );
    }
  }
  return plan.outcomes;
}

test("each editor skips the entire record even after reverting, and counts reconcile", () => {
  const model = new ImportModel();
  const editors: Editor[] = [
    "person",
    "accepted proposal",
    "agent",
    "integration",
    "automation",
  ];
  const rows = editors.map(asset);
  compare(model, [...rows, asset("steady"), asset("missing")]);
  for (const [i, by] of editors.entries()) {
    model.edit(i + 1, by, { note: "Bay 8" });
    model.edit(i + 1, by, { note: "Bay 4" });
  }
  compare(model, [
    ...rows,
    asset("steady"),
    asset("new"),
    { ...asset("excluded"), omit: true },
    { ...asset("invalid"), error: "unmapped value" },
  ]);
  compare(
    model,
    rows.map((r) => ({
      ...r,
      details: { title: "Changed", note: "Bay 5" },
      links: [6],
    })),
  );
});

test("an older pump moves to a new location, and a kept pump revives even with no differences", () => {
  const model = new ImportModel();
  const location = {
    ...asset("Old bay"),
    attributes: { kind: "location" },
  } as const;
  const pump = {
    ...asset("Old bay"),
    details: { title: "Pump", note: "" },
    links: [1],
  };
  const first = model.load(site, true, [location, pump], "Admin");
  assert.equal(first.kind, "imported");
  model.edit(2, "person", {}, { kind: "asset", retired: true });
  assert.equal(model.undo(first.batch, "Admin").kind, "undone");
  assert.deepEqual(compare(model, [location, pump])[1], {
    kind: "refreshed",
    id: "2",
    revive: true,
    differences: [],
  });
  const next = {
    ...location,
    sourceId: "New bay",
    details: { title: "New bay", note: "" },
  };
  assert.deepEqual(compare(model, [next, { ...pump, links: [3] }])[1], {
    kind: "refreshed",
    id: "2",
    revive: false,
    differences: [{ field: "links", hum: ["1"], file: ["3"] }],
  });
});

test("stock movements and related work leave details eligible, enabling a PM protects it", () => {
  const model = new ImportModel();
  const part: Row = {
    ...asset("Seal"),
    attributes: { kind: "part", quantity: 5, cost: 10 },
  };
  const pm: Row = {
    ...asset("Inspect"),
    attributes: { kind: "PM", switchedOn: false },
  };
  compare(model, [part, pm]);
  model.stockMovement(1, 2, 90);
  model.add(site, {
    ...asset("Repair"),
    attributes: { kind: "work order", cancelled: false },
    links: [1],
  });
  model.edit(2, "person", {}, { kind: "PM", switchedOn: true });
  const changed = { ...part, details: { ...part.details, title: "Seal kit" } };
  assert.deepEqual(compare(model, [changed, pm])[0], {
    kind: "refreshed",
    id: "1",
    revive: false,
    differences: [{ field: "title", hum: "Seal", file: "Seal kit" }],
  });
});

test("an ambiguous ID or missing value errors and a different site cannot supply a match", () => {
  const model = new ImportModel();
  model.add(site, asset("A"));
  model.add(site, asset("A"));
  assert.deepEqual(compare(model, [asset("A"), asset("")]), [
    { kind: "error", reason: "source_id_ambiguous" },
    { kind: "error", reason: "source_id_missing" },
  ]);
  const record = {
    site_id: "Other",
    kind: "asset",
    id: "1",
    source_ids: ["A"],
    values: { name: "Pump" },
    editedBy: null,
    undone: false,
  };
  assert.deepEqual(
    decideRefresh(
      site,
      [{ kind: "asset", source_id: "A", values: { name: "Drive" } }],
      [record],
    ),
    { outcomes: [{ kind: "new" }], missing: [] },
  );
});

test("only mapped details and resolved links differ, even with extra columns on a normalized record", () => {
  const values = {
    name: "Pump",
    parent: "frame",
    location: "old",
    make: "Forge",
    model: "D",
    status: "closed",
    quantity: 1,
    cost: 4,
    access: "Invited",
    switchedOn: true,
  };
  const incoming = {
    name: "Pump",
    parent: null,
    location: "new",
    model: null,
    status: "open",
    quantity: 10,
    cost: 5,
    access: "Signed in",
    switchedOn: false,
  };
  const record = {
    ...bay,
    site_id: site,
    kind: "asset",
    values,
    editedBy: null,
    undone: false,
  };
  const row = { kind: "asset", source_id: bay.id, values: incoming };
  const { outcomes } = decideRefresh(site, [row], [record]);
  assert.deepEqual(outcomes, [
    {
      kind: "refreshed",
      id: bay.id,
      revive: false,
      differences: [
        { field: "parent", hum: "frame", file: null },
        { field: "location", hum: "old", file: "new" },
        { field: "model", hum: "D", file: null },
      ],
    },
  ]);
});
