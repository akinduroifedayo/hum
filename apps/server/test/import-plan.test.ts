import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  type ImportField,
  type ImportKind,
  type ImportMapping,
  type ImportOutcome,
  MAX_IMPORT_ROWS,
  readImportCsv,
} from "@hum/session";
import {
  type ImportPlan,
  planImport,
  type SiteAsset,
  type SiteRecord,
  type SiteRecords,
} from "../src/import-plan.ts";
import { fixtures } from "./import-fixtures/cases.ts";

const NOWHERE: SiteRecords = { locations: [], assets: [] };

const HEADS: Record<string, ImportField> = {
  Name: "name",
  "Parent Location": "parent",
  "Parent Asset": "parent",
  "Location Name": "location",
  "Serial Number": "serial_number",
  Make: "make",
  Model: "model",
  Installed: "installed_on",
};

function plan(
  kind: ImportKind,
  file: string | Uint8Array,
  site: SiteRecords = NOWHERE,
  identify: string | null = "ID",
): ImportPlan {
  const table = readImportCsv(
    typeof file === "string" ? new TextEncoder().encode(file) : file,
  );
  assert.ok(!("problem" in table), JSON.stringify(table));
  const mapping: ImportMapping = {
    kind,
    columns: table.headers.map((head) => HEADS[head] ?? null),
    identify: identify === null ? null : table.headers.indexOf(identify),
  };
  return planImport(table, mapping, site);
}

const place = (
  id: string,
  name: string,
  more: Partial<SiteRecord> = {},
): SiteRecord => ({
  id,
  code: `LOC-${id}`,
  name,
  parent_id: null,
  source_ids: [],
  ...more,
});

const machine = (
  id: string,
  name: string,
  more: Partial<SiteAsset> = {},
): SiteAsset => ({
  id,
  code: `AST-${id}`,
  name,
  parent_id: null,
  source_ids: [],
  location_id: "bay",
  retired: false,
  serial_number: null,
  make: null,
  model: null,
  installed_on: null,
  ...more,
});

const BAY: SiteRecords = {
  locations: [place("bay", "Coil Bay", { source_ids: ["L2"] })],
  assets: [],
};

const brief = ({ outcomes }: ImportPlan) =>
  outcomes.map((o) => [
    o.source_id ?? o.rows[0],
    o.result,
    ...(o.reason ? [o.reason.code] : []),
  ]);

const reasonOf = ({ outcomes }: ImportPlan, id: string) =>
  outcomes.find((o) => o.source_id === id)?.reason;

const fixture = (name: string) =>
  new Uint8Array(
    readFileSync(new URL(`./import-fixtures/${name}`, import.meta.url)),
  );

/** An answer key's own words for a reason, so the plan is held to the key as written. */
function keyReason({ name, reason }: ImportOutcome): string {
  const said = (ref: { value: string | number }) => String(ref.value);
  if (reason?.code === "ambiguous")
    return `Parent name ${reason.value} resolves to ${reason.matches.map(said).join(" and ")}`;
  if (reason?.code === "parent_error")
    return `Parent ${said(reason.parent)} is errored`;
  return `${name}: ${reason?.code}`;
}

test("the location file comes in as its answer key says", () => {
  const got = plan("location", fixture("atlas-location.csv"));
  const key = fixtures["atlas-location.csv"].rows;
  assert.deepEqual(
    got.outcomes.map((o) => ({
      kind: "location",
      id: o.source_id,
      result: o.result,
      fields: {
        name: o.name,
        ...(o.parent && {
          parent: got.outcomes.find((p) => p.name === o.parent)?.source_id,
        }),
      },
    })),
    key,
  );
});

test("the asset file comes in as its answer key says, its errors in the key's words", () => {
  const got = plan("asset", fixture("atlas-asset.csv"), BAY);
  assert.deepEqual(
    got.outcomes.map((o) => {
      const { result, source_id: id } = o;
      if (result === "error")
        return { kind: "asset", id, result, reason: keyReason(o) };
      const written = got.records.find(
        (r) => got.outcomes[r.outcome]?.source_id === id,
      );
      return {
        kind: "asset",
        id,
        result,
        fields: {
          name: o.name,
          location: written?.location_id === "bay" ? "L2" : null,
          ...(written?.serial_number && { serial: written.serial_number }),
        },
      };
    }),
    fixtures["atlas-asset.csv"].rows,
  );
});

test("a parent can stand below its children, and is written before them", () => {
  const got = plan(
    "location",
    "ID,Name,Parent Location\n3,Bay,2\n2,Line,Hall\n1,Hall,\n",
  );
  assert.deepEqual(
    got.records.map((r) => r.name),
    ["Hall", "Line", "Bay"],
  );
  assert.deepEqual(
    got.records.map((r) => r.parent),
    [null, { outcome: 2 }, { outcome: 1 }],
  );
});

test("a parent is found by old number, Hum code or name, in the file or in Hum", () => {
  const site = {
    ...BAY,
    assets: [machine("9", "Conveyor", { source_ids: ["C9"] })],
  };
  for (const parent of ["C9", "AST-9", "Conveyor"]) {
    const got = plan("asset", `ID,Name,Parent Asset\n1,Belt,${parent}\n`, site);
    assert.deepEqual(got.records[0]?.parent, { id: "9" });
    assert.equal(
      got.records[0]?.location_id,
      "bay",
      "it is where its parent is",
    );
  }
});

test("a name one new and one existing asset share is never settled for the Admin", () => {
  const site = { ...BAY, assets: [machine("9", "Conveyor")] };
  const got = plan(
    "asset",
    "ID,Name,Parent Asset,Location Name\n1,Conveyor,,Coil Bay\n2,Belt,Conveyor,Coil Bay\n",
    site,
  );
  assert.deepEqual(reasonOf(got, "2"), {
    code: "ambiguous",
    field: "parent",
    value: "Conveyor",
    matches: [
      { by: "code", value: "AST-9" },
      { by: "source", value: "1" },
    ],
  });
});

test("an errored record still holds its name, so its children don't move to a namesake", () => {
  const got = plan(
    "location",
    "ID,Name,Parent Location\n,Hall,\n2,Hall,\n3,Bay,Hall\n",
  );
  assert.deepEqual(brief(got), [
    [2, "error", "source_id_missing"],
    ["2", "new"],
    ["3", "error", "ambiguous"],
  ]);
});

test("a loop errors every record in it and everything under it", () => {
  const got = plan(
    "location",
    "ID,Name,Parent Location\n1,A,3\n2,B,1\n3,C,2\n4,D,1\n5,E,D\n6,F,F\n7,G,\n",
  );
  assert.deepEqual(brief(got), [
    ["1", "error", "parent_loop"],
    ["2", "error", "parent_loop"],
    ["3", "error", "parent_loop"],
    ["4", "error", "parent_error"],
    ["5", "error", "parent_error"],
    ["6", "error", "parent_loop"],
    ["7", "new"],
  ]);
  assert.deepEqual(
    got.records.map((r) => r.name),
    ["G"],
  );
});

test("a value Hum can't place errors its row and names the value", () => {
  const got = plan(
    "asset",
    [
      "ID,Name,Location Name,Parent Asset,Installed",
      "1,,Coil Bay,,",
      "2,B,Nowhere,,",
      "3,C,,,",
      "4,D,Coil Bay,Ghost,",
      "5,E,Coil Bay,,03/04/2026",
      `6,${"x".repeat(201)},Coil Bay,,`,
      "7,G,Coil Bay,,2026-04-03,stray",
      "8,H,Coil Bay,,2026-04-03",
    ].join("\n"),
    BAY,
  );
  assert.deepEqual(
    got.outcomes.map((o) => o.reason),
    [
      { code: "name_missing" },
      { code: "unknown", field: "location", value: "Nowhere" },
      { code: "location_missing" },
      { code: "unknown", field: "parent", value: "Ghost" },
      { code: "bad_date", value: "03/04/2026" },
      { code: "too_long", field: "name" },
      { code: "extra_cells" },
      null,
    ],
  );
  assert.equal(got.records[0]?.installed_on, "2026-04-03");
});

test("a retired parent, or one at another location, is refused", () => {
  const site: SiteRecords = {
    locations: [place("bay", "Coil Bay"), place("yard", "Yard")],
    assets: [
      machine("1", "Old press", { retired: true }),
      machine("2", "Press", { location_id: "yard" }),
    ],
  };
  const got = plan(
    "asset",
    "ID,Name,Location Name,Parent Asset\nA,Ram,Coil Bay,Old press\nB,Die,Coil Bay,Press\n",
    site,
  );
  assert.deepEqual(brief(got), [
    ["A", "error", "parent_retired"],
    ["B", "error", "parent_elsewhere"],
  ]);
});

test("rows with one old number are one record when they say the same, and one error when they don't", () => {
  const got = plan(
    "location",
    "ID,Name,Note\n1,Hall,x\n1, Hall ,y\n2,Bay,\n2,Dock,\n",
  );
  assert.deepEqual(
    got.outcomes.map(({ rows, result, reason }) => [rows, result, reason]),
    [
      [[2, 3], "new", null],
      [[4, 5], "error", { code: "rows_differ", rows: [4, 5] }],
    ],
  );
});

test("with no identifying column, rows that look the same stay separate records", () => {
  const got = plan("location", "Name\nHall\nHall\n", NOWHERE, null);
  assert.deepEqual(brief(got), [
    [2, "new"],
    [3, "new"],
  ]);
});

test("leading zeroes tell old numbers apart", () => {
  const got = plan("location", "ID,Name\n007,Hall\n7,Bay\n");
  assert.deepEqual(brief(got), [
    ["007", "new"],
    ["7", "new"],
  ]);
});

const EDIT = {
  by: "person",
  name: "Ada Admin",
  at: "2026-12-20T09:00:00.000Z",
} as const;

test("a record that came in before is refreshed when nobody changed it, and otherwise stays whole", () => {
  const site: SiteRecords = {
    locations: [place("bay", "Coil Bay")],
    assets: [
      machine("1", "Coil pump", {
        source_ids: ["A1"],
        serial_number: "GL-001",
      }),
      machine("2", "Coil pump spare", {
        source_ids: ["A2"],
        serial_number: "GL-000",
        edited: EDIT,
      }),
    ],
  };
  const got = plan("asset", fixture("refresh-assets.csv"), site);
  assert.deepEqual(brief(got), [
    ["A1", "refreshed", "refreshed"],
    ["A2", "skipped", "edited"],
    ["A6", "new"],
  ]);
  assert.deepEqual(reasonOf(got, "A1"), {
    code: "refreshed",
    revived: false,
    differences: [
      { field: "name", hum: "Coil pump", file: "Coil pump rebuilt" },
    ],
  });
  assert.deepEqual(reasonOf(got, "A2"), {
    code: "edited",
    ...EDIT,
    differences: [{ field: "serial_number", hum: "GL-000", file: "GL-002" }],
  });
  assert.deepEqual(got.existing, ["1", "2", null]);
  assert.deepEqual(
    got.records.map((r) => [r.name, r.refresh?.id, r.refresh?.fields]),
    [
      ["Coil pump rebuilt", "1", ["name"]],
      ["Coil guide", undefined, undefined],
    ],
  );
});

test("a new record goes under one that came in before, whatever Hum calls it now", () => {
  const site: SiteRecords = {
    locations: [
      place("hall", "Main hall", { source_ids: ["L1"], edited: EDIT }),
    ],
    assets: [],
  };
  const got = plan(
    "location",
    "ID,Name,Parent Location\nL1,Glintkiln Hall,\nL2,Coil Bay,Glintkiln Hall\n",
    site,
  );
  assert.deepEqual(brief(got), [
    ["L1", "skipped", "edited"],
    ["L2", "new"],
  ]);
  assert.deepEqual(got.records[0]?.parent, { id: "hall" });
});

test("a matched record the file puts under a new record moves there, written after it", () => {
  const site: SiteRecords = {
    locations: [place("bay", "Bay", { source_ids: ["1"] })],
    assets: [],
  };
  const got = plan(
    "location",
    "ID,Name,Parent Location\n1,Bay,2\n2,Hall,\n",
    site,
  );
  assert.deepEqual(reasonOf(got, "1"), {
    code: "refreshed",
    revived: false,
    differences: [{ field: "parent", hum: null, file: "Hall" }],
  });
  assert.deepEqual(
    got.records.map((r) => [r.name, r.parent]),
    [
      ["Hall", null],
      ["Bay", { outcome: 1 }],
    ],
  );
});

test("an old number two Hum records carry is an error that names both", () => {
  const site: SiteRecords = {
    locations: [
      place("1", "Hall", { source_ids: ["L1"] }),
      place("2", "Bay", { source_ids: ["L1"] }),
    ],
    assets: [],
  };
  assert.deepEqual(
    reasonOf(plan("location", "ID,Name\nL1,Hall\n", site), "L1"),
    {
      code: "source_id_ambiguous",
      matches: [
        { by: "code", value: "LOC-1" },
        { by: "code", value: "LOC-2" },
      ],
    },
  );
});

test("a chain as long as a file can be is settled without running out of stack", () => {
  const rows = Array.from(
    { length: MAX_IMPORT_ROWS },
    (_, i) => `${i},N${i},${i + 1}`,
  );
  const last = MAX_IMPORT_ROWS - 1;
  rows[last] = `${last},N${last},`;
  const got = plan("location", `ID,Name,Parent Location\n${rows.join("\n")}`);
  assert.equal(got.records.length, MAX_IMPORT_ROWS);
  assert.equal(got.records[0]?.name, `N${last}`);
});

test("an import set has one plan across file orders and resolves dependencies across files", async () => {
  const { planImportSet } = await import("../src/import-plan.ts");
  const source = (
    name: string,
    kind: ImportKind,
    csv: string,
    columns: ImportMapping["columns"],
  ) => {
    const table = readImportCsv(Buffer.from(csv));
    if ("problem" in table) throw Error();
    return { name, table, mapping: { kind, identify: 0, columns } };
  };
  const files = [
    source("a.csv", "asset", "ID,Name,Parent\nA,Arm,P", [
      null,
      "name",
      "parent",
    ]),
    source("p.csv", "asset", "ID,Name,Bay\nP,Press,L", [
      null,
      "name",
      "location",
    ]),
    source("z.csv", "location", "ID,Name\nL,Bay", [null, "name"]),
  ];
  const site = { locations: [], assets: [] };
  const plan = planImportSet(files, site);
  assert.deepEqual(
    plan.records.map((r) => r.name),
    ["Bay", "Press", "Arm"],
  );
  for (const order of [files, files.toReversed()])
    for (let i = 0; i < 3; i++)
      assert.deepEqual(
        planImportSet([...order.slice(i), ...order.slice(0, i)], site),
        plan,
      );
});

test("a loop across sources errors the dependent asset with a source-qualified reference", async () => {
  const { planImportSet } = await import("../src/import-plan.ts");
  const place = (name: string, child: string, parent: string) => ({
    name,
    table: {
      header_row: 1,
      headers: ["Name", "Parent"],
      rows: [{ row: 2, cells: [child, parent] }],
    },
    mapping: {
      kind: "location",
      columns: ["name", "parent"],
      identify: null,
    } satisfies ImportMapping,
  });
  const asset = {
    name: "press.csv",
    table: {
      header_row: 2,
      headers: ["Name", "Place"],
      rows: [{ row: 3, cells: ["Punch", "Dock"] }],
    },
    mapping: {
      kind: "asset",
      identify: null,
      columns: ["name", "location"],
    } satisfies ImportMapping,
  };
  const plan = planImportSet(
    [asset, place("a.csv", "Dock", "Hall"), place("b.csv", "Hall", "Dock")],
    { locations: [], assets: [] },
  );
  assert.deepEqual(plan.records, []);
  assert.deepEqual(
    plan.outcomes.map((o) => o.reason?.code),
    ["parent_loop", "parent_loop", "parent_error"],
  );
  assert.deepEqual(plan.outcomes[2]?.reason, {
    code: "parent_error",
    value: "Dock",
    parent: { by: "row", source: "a.csv", value: 2 },
  });
});
