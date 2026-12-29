import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  type BinWords,
  binKey,
  type ImportBinChoice,
  type ImportMapping,
  type ImportOutcome,
  type ImportTable,
  readImportCsv,
} from "@hum/session";
import type { PartSite, SitePart } from "../src/import-parts.ts";
import { type PlanSource, planImportSet } from "../src/import-plan.ts";

// #1482: what importing a parts file would do, worked out without a database.

const bin = (id: string, name: string, storeroom = "Main store") => ({
  id,
  name,
  storeroom,
});

const EMPTY: PartSite = { parts: [], bins: [], booked: [] };
const ONE_BIN: PartSite = { ...EMPTY, bins: [bin("bin-a", "A-01")] };
const BLANK = { storeroom: "", bin: "" };

type Target = ImportBinChoice["target"];
const choose = (target: Target, words: BinWords = BLANK) =>
  new Map([[binKey(words), target]]);
const IN_A: Target = { id: "bin-a" };

const planFiles = (
  files: PlanSource[],
  stock: PartSite,
  bins?: ReadonlyMap<string, Target>,
) =>
  planImportSet(files, { locations: [], assets: [], stock }, undefined, bins);

const sitePart = (id: string, more: Partial<SitePart> = {}): SitePart => ({
  id,
  code: `PRT-${id}`,
  name: "Coil seal",
  description: null,
  manufacturer: null,
  manufacturer_part_number: null,
  stock_unit: "each",
  source_ids: [],
  ...more,
});

const HEADERS = [
  "ID",
  "Name",
  "Description",
  "Maker",
  "Maker number",
  "Unit",
  "Storeroom",
  "Bin",
  "Quantity",
  "Cost",
];
const MAPPING: ImportMapping = {
  kind: "part",
  columns: [
    null,
    "name",
    "description",
    "manufacturer",
    "manufacturer_part_number",
    "stock_unit",
    "storeroom",
    "bin",
    "quantity",
    "unit_cost",
  ],
  identify: 0,
};

/** One good, placed row; each test changes the cells it is about. */
const GOOD = {
  ID: "P1",
  Name: "Coil seal",
  Unit: "each",
  Storeroom: "Main store",
  Bin: "A-01",
  Quantity: "8",
  Cost: "2.50",
};
type Row = Partial<Record<(typeof HEADERS)[number], string>>;

const source = (
  rows: Row[],
  name = "",
  firstRow = 2,
  stock_unit?: string | null,
): PlanSource => ({
  name,
  mapping: stock_unit === undefined ? MAPPING : { ...MAPPING, stock_unit },
  table: {
    headers: HEADERS,
    header_row: 1,
    rows: rows.map((row, i) => ({
      row: firstRow + i,
      cells: HEADERS.map((header) => row[header] ?? ""),
    })),
  },
});

const planRows = (rows: Row[], site: PartSite = ONE_BIN) =>
  planFiles([source(rows)], site);

/** What a test reads first: the reason, or the result when there is none. */
const why = (outcome: ImportOutcome | undefined) =>
  outcome?.reason ?? outcome?.result;

function atlas(stock_unit?: string | null): PlanSource {
  const table = readImportCsv(
    readFileSync(new URL("./import-fixtures/atlas-part.csv", import.meta.url)),
  ) as ImportTable;
  const at = (header: string) => table.headers.indexOf(header);
  const columns: ImportMapping["columns"] = table.headers.map(() => null);
  columns[at("Name")] = "name";
  columns[at("Description")] = "description";
  columns[at("Quantity")] = "quantity";
  columns[at("Cost")] = "unit_cost";
  return {
    name: "atlas-part.csv",
    table,
    mapping: {
      kind: "part",
      columns,
      identify: at("ID"),
      ...(stock_unit === undefined ? {} : { stock_unit }),
    },
  };
}

describe("a parts file with no decisions (#1482)", () => {
  for (const [label, site] of [
    ["no bins", EMPTY],
    ["exactly one bin", ONE_BIN],
  ] as const)
    it(`places nothing and defaults no stock unit at a site with ${label}`, () => {
      const unplaced = { code: "bin_unplaced", ...BLANK };
      const cost = { code: "missing_cost" };
      const nothing = planFiles([atlas()], site);
      assert.deepEqual(nothing.outcomes.map(why), [
        { code: "unit_missing" },
        { code: "unit_missing" },
        cost,
      ]);
      const plan = planFiles([atlas("each")], site);
      assert.deepEqual(plan.outcomes.map(why), [unplaced, unplaced, cost]);
      assert.deepEqual(plan.outcomes[0], {
        kind: "part",
        rows: [2],
        origins: [{ source: "atlas-part.csv", row: 2 }],
        source_id: "P1",
        name: "Coil seal",
        result: "error",
        reason: unplaced,
        parent: null,
        location: null,
      });
      // Both questions are ready at once, whichever is answered first.
      for (const { parts, places, no_unit } of [nothing, plan]) {
        assert.deepEqual(parts, []);
        assert.equal(no_unit, 3);
        assert.deepEqual(places, [
          { ...BLANK, source: "atlas-part.csv", records: 3, target: null },
        ]);
      }
    });

  it("plans the reviewed bin and unit once for the group, and still holds the blank cost", () => {
    const plan = planFiles([atlas("each")], ONE_BIN, choose(IN_A));
    assert.deepEqual(plan.outcomes.map(why), [
      "new",
      "new",
      { code: "missing_cost" },
    ]);
    const details = {
      description: null,
      manufacturer: null,
      manufacturer_part_number: null,
      stock_unit: "each",
    };
    assert.deepEqual(plan.parts, [
      {
        ...details,
        outcome: 0,
        source_id: "P1",
        name: "Coil seal",
        stock: { bin_id: "bin-a", quantity: 8, unit_cost: 2.5 },
      },
      {
        ...details,
        outcome: 1,
        source_id: "P2",
        name: "Shim ring",
        stock: { bin_id: "bin-a", quantity: 4, unit_cost: 0 },
      },
    ]);
  });

  it("counts every row of a group left out as left out, not as an error", () => {
    for (const unit of [undefined, "each", null]) {
      const plan = planFiles([atlas(unit)], ONE_BIN, choose("left_out"));
      assert.deepEqual(
        plan.outcomes.map(({ result }) => result),
        ["left_out", "left_out", "left_out"],
      );
      assert.deepEqual(plan.parts, []);
      assert.equal(plan.places[0]?.target, "left_out");
    }
  });
});

describe("placing opening stock (#1482)", () => {
  it("resolves only a storeroom and bin that exactly match one live bin", () => {
    const site: PartSite = {
      ...EMPTY,
      bins: [
        bin("bin-a", "A-01"),
        bin("bin-other", "A-01", "Line store"),
        bin("bin-twin-1", "T-01", "Twin store"),
        bin("bin-twin-2", "T-01", "Twin store"),
      ],
    };
    const cases: [string, string, boolean][] = [
      [" Main store ", "A-01", true],
      ["Line store", "A-01", true],
      ["", "A-01", false],
      ["Main store", "", false],
      ["", "", false],
      ["main store", "A-01", false],
      ["Main store", "A-1", false],
      ["Twin store", "T-01", false],
    ];
    const plan = planRows(
      cases.map(([Storeroom, Bin], i) => ({
        ...GOOD,
        ID: `P${i}`,
        Storeroom,
        Bin,
      })),
      site,
    );
    assert.deepEqual(
      plan.outcomes.map(why),
      cases.map(([storeroom, bin, placed]) =>
        placed ? "new" : { code: "bin_unplaced", storeroom, bin },
      ),
    );
    assert.deepEqual(
      plan.parts.map(({ stock }) => stock?.bin_id),
      ["bin-a", "bin-other"],
    );
  });

  it("asks again when a chosen bin is gone, and never swaps in another", () => {
    for (const words of [BLANK, { storeroom: "Main store", bin: "A-01" }]) {
      const plan = planFiles(
        [source([{ ...GOOD, Storeroom: words.storeroom, Bin: words.bin }])],
        ONE_BIN,
        choose({ id: "bin-gone" }, words),
      );
      assert.deepEqual(why(plan.outcomes[0]), {
        code: "bin_unplaced",
        ...words,
      });
      assert.equal(plan.places[0]?.target, null);
      assert.deepEqual(plan.parts, []);
    }
  });

  it("asks once for each distinct place, across files, and one open group blocks nothing else", () => {
    const old = { storeroom: "Old shed", bin: "9" };
    const lost = { ...GOOD, Storeroom: old.storeroom, Bin: old.bin };
    const files = [
      source([GOOD, { ...lost, ID: "P2" }], "a.csv"),
      source([{ ...lost, ID: "P3" }], "b.csv"),
    ];
    const open = planFiles(files, ONE_BIN);
    assert.deepEqual(
      open.outcomes.map(({ result }) => result),
      ["new", "error", "error"],
    );
    assert.deepEqual(open.places, [
      { ...old, source: "a.csv", records: 2, target: null },
    ]);
    const settled = planFiles(files, ONE_BIN, choose(IN_A, old));
    assert.deepEqual(
      settled.parts.map(({ stock }) => stock?.bin_id),
      ["bin-a", "bin-a", "bin-a"],
    );
  });

  it("needs no cost and no place for a blank or zero quantity", () => {
    const row = { ...GOOD, Storeroom: "", Bin: "", Cost: "" };
    const plan = planRows([
      { ...row, ID: "P1", Quantity: "" },
      { ...row, ID: "P2", Quantity: "0" },
      { ...row, ID: "P3", Quantity: " 0.0 " },
    ]);
    assert.deepEqual(plan.outcomes.map(why), ["new", "new", "new"]);
    assert.deepEqual(
      plan.parts.map(({ stock }) => stock),
      [null, null, null],
    );
    assert.deepEqual(plan.places, []);
  });
});

describe("a part's own cells (#1482)", () => {
  it("holds a quantity or cost it can't read, with the reason", () => {
    const cases: [Row, unknown][] = [
      [{ Quantity: "-1" }, { code: "invalid_quantity", value: "-1" }],
      [{ Quantity: "a few" }, { code: "invalid_quantity", value: "a few" }],
      [{ Quantity: "0.0001" }, { code: "invalid_quantity", value: "0.0001" }],
      [{ Cost: "   " }, { code: "missing_cost" }],
      [{ Cost: "-2" }, { code: "invalid_cost", value: "-2" }],
      [{ Cost: "free" }, { code: "invalid_cost", value: "free" }],
      [
        { Quantity: "", Cost: "free" },
        { code: "invalid_cost", value: "free" },
      ],
      [
        { Quantity: "999999999", Cost: "9999999999" },
        { code: "balance_out_of_range" },
      ],
      [{ Cost: "0" }, "new"],
    ];
    const plan = planRows(
      cases.map(([row], i) => ({ ...GOOD, ...row, ID: `P${i}` })),
    );
    assert.deepEqual(
      plan.outcomes.map(why),
      cases.map(([, expected]) => expected),
    );
  });

  it("keeps the limits a part made by hand has", () => {
    const limits: [keyof Row, string, number][] = [
      ["Name", "name", 200],
      ["Description", "description", 2000],
      ["Maker", "manufacturer", 200],
      ["Maker number", "manufacturer_part_number", 120],
      ["Unit", "stock_unit", 60],
      ["ID", "source_id", 200],
    ];
    for (const [header, field, max] of limits) {
      const plan = planRows([
        { ...GOOD, [header]: "x".repeat(max) },
        { ...GOOD, ID: "P2", [header]: "y".repeat(max + 1) },
      ]);
      assert.deepEqual(plan.outcomes.map(why), [
        "new",
        { code: "too_long", field },
      ]);
    }
    assert.deepEqual(why(planRows([{ ...GOOD, Name: " " }]).outcomes[0]), {
      code: "name_missing",
    });
  });

  it("uses the file's stock unit first, then the one choice, and never a default", () => {
    const rows = [
      { ...GOOD, Unit: "metre" },
      { ...GOOD, ID: "P2", Unit: "" },
    ];
    const units = (stock_unit?: string | null) => {
      const plan = planFiles([source(rows, "", 2, stock_unit)], ONE_BIN);
      assert.equal(plan.no_unit, 1);
      return [plan.parts.map((r) => r.stock_unit), why(plan.outcomes[1])];
    };
    assert.deepEqual(units(), [["metre"], { code: "unit_missing" }]);
    assert.deepEqual(units("box"), [["metre", "box"], "new"]);
    assert.deepEqual(units(null), [["metre"], { code: "left_out" }]);
  });

  it("applies a confirmed match to a unit, a storeroom and a bin", () => {
    const file = source([
      { ...GOOD, Unit: "EA", Storeroom: "Store", Bin: "1" },
      { ...GOOD, ID: "P2", Unit: "odd" },
      { ...GOOD, ID: "P3", Bin: "junk" },
      { ...GOOD, ID: "P4", Unit: "unread" },
    ]);
    const rule = (
      field: ImportMapping["columns"][number],
      ...to: [string, string | null][]
    ) => ({
      column: MAPPING.columns.indexOf(field),
      matches: to.map(([from, to]) => ({ from, to })),
    });
    file.mapping = {
      ...MAPPING,
      rules: [
        rule("stock_unit", ["EA", "each"], ["odd", null], ["each", "each"]),
        rule(
          "storeroom",
          ["Store", "Main store"],
          ["Main store", "Main store"],
        ),
        rule("bin", ["1", "A-01"], ["A-01", "A-01"], ["junk", null]),
      ],
    };
    const plan = planFiles([file], ONE_BIN);
    assert.deepEqual(plan.outcomes.map(why), [
      "new",
      { code: "left_out", value: "odd" },
      { code: "left_out", value: "junk" },
      { code: "unplaced", value: "unread" },
    ]);
    assert.deepEqual(
      plan.parts.map((p) => [p.stock_unit, p.stock?.bin_id]),
      [["each", "bin-a"]],
    );
  });

  it("refuses cells past the last column", () => {
    const long = source([GOOD]);
    long.table.rows[0]?.cells.push("stray");
    assert.deepEqual(why(planFiles([long], ONE_BIN).outcomes[0]), {
      code: "extra_cells",
    });
  });
});

describe("source IDs (#1482)", () => {
  it("takes identical rows as one record, and errors rows that differ, naming every row", () => {
    const plan = planFiles(
      [
        source([GOOD, { ...GOOD, ID: "P2" }], "a.csv"),
        source([GOOD, { ...GOOD, ID: "P2", Quantity: "9" }], "b.csv", 7),
      ],
      ONE_BIN,
    );
    const from = (a: number, b: number) => [
      { source: "a.csv", row: a },
      { source: "b.csv", row: b },
    ];
    assert.deepEqual(
      plan.outcomes.map(({ rows, origins }) => [rows, origins]),
      [
        [[2, 7], from(2, 7)],
        [[3, 8], from(3, 8)],
      ],
    );
    assert.deepEqual(plan.outcomes.map(why), [
      "new",
      { code: "rows_differ", rows: [3, 8], origins: from(3, 8) },
    ]);
    assert.equal(plan.parts.length, 1);
  });

  it("errors a missing ID when a column identifies each part", () => {
    assert.deepEqual(why(planRows([{ ...GOOD, ID: " " }]).outcomes[0]), {
      code: "source_id_missing",
    });
  });

  it("plans every row of a file with no identifying column as its own part, stock included", () => {
    const file = source([{ ...GOOD, Quantity: "" }, GOOD, GOOD]);
    file.mapping = { ...MAPPING, identify: null };
    const plan = planFiles([file], ONE_BIN);
    assert.deepEqual(plan.outcomes.map(why), ["new", "new", "new"]);
    const stock = { bin_id: "bin-a", quantity: 8, unit_cost: 2.5 };
    assert.deepEqual(
      plan.parts.map((r) => [r.source_id, r.stock]),
      [
        [null, null],
        [null, stock],
        [null, stock],
      ],
    );
  });

  it("keeps parts as they are alone when their sheet also holds locations and assets", () => {
    const other = (kind: "location" | "asset", ...fields: string[]) => ({
      kind,
      columns: HEADERS.map((head) =>
        head === "Maker" && fields.includes("name")
          ? ("name" as const)
          : head === "Storeroom" && fields.includes("location")
            ? ("location" as const)
            : null,
      ),
      identify: null,
    });
    const plan = (identify: number | null, rows: Row[], mixed: boolean) => {
      const parts = source(rows, "plant.csv");
      parts.mapping = { ...MAPPING, identify };
      return planFiles(
        mixed
          ? [
              { ...parts, mapping: other("location", "name") },
              { ...parts, mapping: other("asset", "name", "location") },
              parts,
            ]
          : [parts],
        ONE_BIN,
      );
    };
    const row = { ...GOOD, Maker: "Main store" };
    const rows = [row, row, { ...row, Quantity: "3", Cost: "4" }];
    const partsOf = ({ outcomes }: ReturnType<typeof plan>) =>
      outcomes
        .filter(({ kind }) => kind === "part")
        .map((o) => [o.rows, why(o)]);
    const stockOf = ({ parts }: ReturnType<typeof plan>) =>
      parts.map(({ stock }) => [stock?.quantity, stock?.unit_cost]);

    const [alone, mixed] = [plan(null, rows, false), plan(null, rows, true)];
    assert.deepEqual(partsOf(mixed), [
      [[2], "new"],
      [[3], "new"],
      [[4], "new"],
    ]);
    assert.deepEqual(partsOf(mixed), partsOf(alone));
    assert.deepEqual(stockOf(mixed), [
      [8, 2.5],
      [8, 2.5],
      [3, 4],
    ]);
    assert.deepEqual(stockOf(mixed), stockOf(alone));
    // A location or an asset repeated down the sheet is still one record.
    assert.deepEqual(
      mixed.outcomes
        .filter(({ kind }) => kind !== "part")
        .map((o) => [o.kind, o.rows, why(o)]),
      [
        ["location", [2, 3, 4], "new"],
        ["asset", [2, 3, 4], "new"],
      ],
    );

    // An old number still says which rows are one part.
    const numbered = plan(0, [...rows.slice(0, 2), { ...row, ID: "P2" }], true);
    assert.deepEqual(partsOf(numbered), [
      [[2, 3], "new"],
      [[4], "new"],
    ]);
    assert.deepEqual(stockOf(numbered), [
      [8, 2.5],
      [8, 2.5],
    ]);
    assert.deepEqual(
      partsOf(plan(0, rows, true)).map(([, reason]) => reason),
      [
        {
          code: "rows_differ",
          rows: [2, 3, 4],
          origins: [2, 3, 4].map((at) => ({ source: "plant.csv", row: at })),
        },
      ],
    );
  });

  it("trusts only an earlier import to say which part an ID means, and never plans a used ID as new", () => {
    const known = (id: string, ...source_ids: string[]) =>
      sitePart(id, { source_ids });
    const booked = (source_id: string, id: string) => ({
      source_id,
      id,
      code: `PRT-${id}`,
    });
    const site: PartSite = {
      ...ONE_BIN,
      parts: [
        known("1", "IMPORTED"),
        known("3", "BOTH"),
        known("4", "APART"),
        known("6", "TWICE"),
        known("7", "TWICE"),
      ],
      booked: [
        booked("BOOKED", "2"),
        booked("BOTH", "3"),
        booked("APART", "5"),
      ],
    };
    const used = { ...GOOD, Cost: "", Bin: "" };
    const plan = planRows(
      [
        ...["IMPORTED", "BOOKED", "BOTH", "APART", "TWICE"].map((ID) => ({
          ...used,
          ID,
        })),
        { ...GOOD, ID: "FREE" },
      ],
      site,
    );
    const codes = (...ids: string[]) =>
      ids.map((id) => ({ by: "code", value: `PRT-${id}` }));
    assert.deepEqual(plan.outcomes.map(why), [
      "no_change",
      { code: "source_id_booked", matches: codes("2") },
      "no_change",
      { code: "source_id_ambiguous", matches: codes("4", "5") },
      { code: "source_id_ambiguous", matches: codes("6", "7") },
      "new",
    ]);
    assert.deepEqual(plan.existing.slice(0, 3), ["1", null, "3"]);
    assert.deepEqual(
      plan.parts.map((r) => r.source_id),
      ["FREE"],
    );
    assert.deepEqual(plan.places, []);
  });

  it("refreshes only mapped part details, never stock, cost or bin", () => {
    const site: PartSite = {
      ...ONE_BIN,
      parts: [
        sitePart("1", { source_ids: ["P1"], manufacturer: "Example Seals" }),
        sitePart("2", { source_ids: ["P2"] }),
      ],
    };
    const plan = planRows(
      [
        { ...GOOD, Name: "Coil ring", Unit: "box", Quantity: "99" },
        {
          ID: "P2",
          Name: "Coil seal",
          Quantity: "many",
          Storeroom: "Nowhere",
        },
      ],
      site,
    );
    assert.deepEqual(plan.outcomes.map(why), [
      {
        code: "refreshed",
        revived: false,
        differences: [
          { field: "name", hum: "Coil seal", file: "Coil ring" },
          { field: "manufacturer", hum: "Example Seals", file: null },
          { field: "stock_unit", hum: "each", file: "box" },
        ],
      },
      "no_change",
    ]);
    assert.equal(plan.outcomes[0]?.result, "refreshed");
    assert.deepEqual([plan.parts, plan.places, plan.no_unit], [[], [], 0]);
  });

  it("gives every row exactly one outcome", () => {
    const rows = [
      GOOD,
      GOOD,
      { ...GOOD, ID: "" },
      { ...GOOD, ID: "P2", Bin: "" },
      { ...GOOD, ID: "P3", Cost: "" },
      { ...GOOD, ID: "P4" },
      { ...GOOD, ID: "P5", Storeroom: "Old shed" },
    ];
    const plan = planFiles(
      [source(rows)],
      { ...ONE_BIN, parts: [sitePart("4", { source_ids: ["P4"] })] },
      choose("left_out", { storeroom: "Old shed", bin: "A-01" }),
    );
    assert.deepEqual(
      plan.outcomes.map(({ result }) => result),
      ["new", "error", "error", "error", "no_change", "left_out"],
    );
    assert.deepEqual(
      plan.outcomes.flatMap((o) => o.rows).sort((a, b) => a - b),
      rows.map((_, i) => i + 2),
    );
  });
});
