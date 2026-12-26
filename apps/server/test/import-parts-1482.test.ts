import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { type ImportTable, readImportCsv } from "@hum/session";
import {
  type PartDecisions,
  type PartMapping,
  type PartOutcome,
  type PartSite,
  type PartSource,
  type PlaceChoice,
  placeKey,
  planPartImport,
} from "../src/import-parts.ts";

// #1482: what importing a parts file would do, worked out without a database.

const MAIN = { storeroom_id: "room-main", bin_id: "bin-a" };
const bin = (
  id: string,
  name: string,
  storeroom_id = MAIN.storeroom_id,
  storeroom_name = "Main store",
) => ({ id, name, storeroom_id, storeroom_name });

const EMPTY: PartSite = { bins: [], taken: [] };
const ONE_BIN: PartSite = { bins: [bin(MAIN.bin_id, "A-01")], taken: [] };
const UNDECIDED: PartDecisions = { places: new Map(), stock_unit: null };
const BLANK = { storeroom: "", bin: "" };

const decide = (
  choice: PlaceChoice,
  stock_unit: string | null = "each",
  words = BLANK,
): PartDecisions => ({
  places: new Map([[placeKey(words), choice]]),
  stock_unit,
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
const MAPPING: PartMapping = {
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

const source = (rows: Row[], name = "", firstRow = 2): PartSource => ({
  name,
  mapping: MAPPING,
  table: {
    headers: HEADERS,
    header_row: 1,
    rows: rows.map((row, i) => ({
      row: firstRow + i,
      cells: HEADERS.map((header) => row[header] ?? ""),
    })),
  },
});

const planRows = (
  rows: Row[],
  site: PartSite = ONE_BIN,
  decisions: PartDecisions = UNDECIDED,
) => planPartImport([source(rows)], site, decisions);

/** What a test reads first: the result, and why when there is a why. */
const why = (outcome: PartOutcome | undefined) =>
  outcome?.result === "error"
    ? outcome.reason
    : outcome?.result === "undecided"
      ? outcome.needs
      : outcome?.result;

function atlas(): PartSource {
  const table = readImportCsv(
    readFileSync(new URL("./import-fixtures/atlas-part.csv", import.meta.url)),
  ) as ImportTable;
  const at = (header: string) => table.headers.indexOf(header);
  const columns: PartMapping["columns"] = table.headers.map(() => null);
  columns[at("Name")] = "name";
  columns[at("Description")] = "description";
  columns[at("Quantity")] = "quantity";
  columns[at("Cost")] = "unit_cost";
  return {
    name: "atlas-part.csv",
    table,
    mapping: { columns, identify: at("ID") },
  };
}

describe("a parts file with no decisions (#1482)", () => {
  for (const [label, site] of [
    ["no bins", EMPTY],
    ["exactly one bin", ONE_BIN],
  ] as const)
    it(`places nothing and defaults no stock unit at a site with ${label}`, () => {
      const plan = planPartImport([atlas()], site, UNDECIDED);
      const needs = [
        { code: "cant_place", problem: "blank" },
        { code: "stock_unit", problem: "missing" },
      ];
      assert.deepEqual(plan.outcomes, [
        {
          rows: [2],
          origins: [{ source: "atlas-part.csv", row: 2 }],
          source_id: "P1",
          name: "Coil seal",
          result: "undecided",
          needs,
        },
        {
          rows: [3],
          origins: [{ source: "atlas-part.csv", row: 3 }],
          source_id: "P2",
          name: "Shim ring",
          result: "undecided",
          needs,
        },
        {
          rows: [4],
          origins: [{ source: "atlas-part.csv", row: 4 }],
          source_id: "P3",
          name: "Baffle clip",
          result: "error",
          reason: { code: "missing_cost" },
        },
      ]);
      assert.deepEqual(plan.records, []);
      assert.deepEqual(plan.places, [
        {
          words: BLANK,
          outcomes: [0, 1, 2],
          state: "undecided",
          problem: "blank",
        },
      ]);
    });

  it("plans the reviewed bin and unit once for the group, and still holds the blank cost", () => {
    const plan = planPartImport([atlas()], ONE_BIN, decide(MAIN));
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
    assert.deepEqual(plan.records, [
      {
        ...details,
        outcome: 0,
        source_id: "P1",
        name: "Coil seal",
        stock: { ...MAIN, quantity: 8, unit_cost: 2.5 },
      },
      {
        ...details,
        outcome: 1,
        source_id: "P2",
        name: "Shim ring",
        stock: { ...MAIN, quantity: 4, unit_cost: 0 },
      },
    ]);
  });

  it("counts every row of a group left out as left out, not as an error", () => {
    const plan = planPartImport([atlas()], ONE_BIN, decide("leave_out"));
    assert.deepEqual(plan.outcomes.map(why), [
      "left_out",
      "left_out",
      "left_out",
    ]);
    assert.deepEqual(plan.records, []);
    assert.equal(plan.places[0]?.state, "left_out");
  });
});

describe("placing opening stock (#1482)", () => {
  it("resolves only a storeroom and bin that exactly match one live bin", () => {
    const site: PartSite = {
      bins: [
        bin("bin-a", "A-01"),
        bin("bin-other", "A-01", "room-2", "Line store"),
        bin("bin-twin-1", "T-01", "room-3", "Twin store"),
        bin("bin-twin-2", "T-01", "room-4", "Twin store"),
      ],
      taken: [],
    };
    const cases: [string, string, unknown][] = [
      [" Main store ", "A-01", "new"],
      ["Line store", "A-01", "new"],
      ["", "A-01", "storeroom_missing"],
      ["Main store", "", "bin_missing"],
      ["", "", "blank"],
      ["main store", "A-01", "no_match"],
      ["Main store", "A-1", "no_match"],
      ["Twin store", "T-01", "ambiguous"],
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
      cases.map(([, , expected]) =>
        expected === "new"
          ? expected
          : [{ code: "cant_place", problem: expected }],
      ),
    );
    assert.deepEqual(
      plan.records.map(({ stock }) => stock?.bin_id),
      ["bin-a", "bin-other"],
    );
  });

  it("refuses a chosen bin the site doesn't hold in that storeroom, and never swaps in another", () => {
    for (const choice of [
      { ...MAIN, bin_id: "bin-gone" },
      { ...MAIN, storeroom_id: "room-2" },
    ])
      for (const words of [BLANK, { storeroom: "Main store", bin: "A-01" }]) {
        const plan = planRows(
          [{ ...GOOD, Storeroom: words.storeroom, Bin: words.bin }],
          ONE_BIN,
          decide(choice, "each", words),
        );
        assert.deepEqual(why(plan.outcomes[0]), [
          { code: "cant_place", problem: "choice_refused" },
        ]);
        assert.deepEqual(plan.records, []);
      }
  });

  it("asks once for each distinct place, across files, and one open group blocks nothing else", () => {
    const old = { storeroom: "Old shed", bin: "9" };
    const lost = { ...GOOD, Storeroom: old.storeroom, Bin: old.bin };
    const files = [
      source([GOOD, { ...lost, ID: "P2" }], "a.csv"),
      source([{ ...lost, ID: "P3" }], "b.csv"),
    ];
    const open = planPartImport(files, ONE_BIN, UNDECIDED);
    assert.deepEqual(
      open.outcomes.map(({ result }) => result),
      ["new", "undecided", "undecided"],
    );
    assert.deepEqual(open.places, [
      {
        words: { storeroom: "Main store", bin: "A-01" },
        outcomes: [0],
        state: "placed",
        place: MAIN,
      },
      { words: old, outcomes: [1, 2], state: "undecided", problem: "no_match" },
    ]);
    const settled = planPartImport(files, ONE_BIN, decide(MAIN, null, old));
    assert.deepEqual(
      settled.records.map(({ stock }) => stock?.bin_id),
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
      plan.records.map(({ stock }) => stock),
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
    const units = (stock_unit: string | null) => {
      const plan = planRows(rows, ONE_BIN, { places: new Map(), stock_unit });
      return [plan.records.map((r) => r.stock_unit), why(plan.outcomes[1])];
    };
    assert.deepEqual(units(null), [
      ["metre"],
      [{ code: "stock_unit", problem: "missing" }],
    ]);
    assert.deepEqual(units(" box "), [["metre", "box"], "new"]);
    for (const bad of ["  ", "x".repeat(61)])
      assert.deepEqual(units(bad), [
        ["metre"],
        [{ code: "stock_unit", problem: "choice_refused" }],
      ]);
  });

  it("refuses cells past the last column", () => {
    const long = source([GOOD]);
    long.table.rows[0]?.cells.push("stray");
    assert.deepEqual(
      why(planPartImport([long], ONE_BIN, UNDECIDED).outcomes[0]),
      { code: "extra_cells" },
    );
  });
});

describe("source IDs (#1482)", () => {
  it("takes identical rows as one record, and errors rows that differ, naming every row", () => {
    const plan = planPartImport(
      [
        source([GOOD, { ...GOOD, ID: "P2" }], "a.csv"),
        source([GOOD, { ...GOOD, ID: "P2", Quantity: "9" }], "b.csv", 7),
      ],
      ONE_BIN,
      UNDECIDED,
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
    assert.equal(plan.records.length, 1);
  });

  it("errors a missing ID when a column identifies each part", () => {
    assert.deepEqual(why(planRows([{ ...GOOD, ID: " " }]).outcomes[0]), {
      code: "source_id_missing",
    });
  });

  it("plans every row of a file with no identifying column as its own part, stock included", () => {
    const file = source([{ ...GOOD, Quantity: "" }, GOOD, GOOD]);
    file.mapping = { ...MAPPING, identify: null };
    const plan = planPartImport([file], ONE_BIN, UNDECIDED);
    assert.deepEqual(plan.outcomes.map(why), ["new", "new", "new"]);
    const stock = { ...MAIN, quantity: 8, unit_cost: 2.5 };
    assert.deepEqual(
      plan.records.map((r) => [r.source_id, r.stock]),
      [
        [null, null],
        [null, stock],
        [null, stock],
      ],
    );
  });

  it("trusts only an earlier import to say which part an ID means, and never plans a used ID as new", () => {
    const use = (
      source_id: string,
      part_id: string,
      origin: "import" | "opening",
    ) => ({ source_id, part_id, origin });
    const site: PartSite = {
      ...ONE_BIN,
      taken: [
        use("IMPORTED", "part-1", "import"),
        use("BOOKED", "part-2", "opening"),
        use("BOTH", "part-3", "opening"),
        use("BOTH", "part-3", "import"),
        use("APART", "part-4", "import"),
        use("APART", "part-5", "opening"),
        use("TWICE", "part-6", "import"),
        use("TWICE", "part-7", "import"),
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
    assert.deepEqual(
      plan.outcomes.map((o) =>
        o.result === "already_here" ? [o.result, o.part_id] : why(o),
      ),
      [
        ["already_here", "part-1"],
        { code: "source_id_booked", part_id: "part-2" },
        ["already_here", "part-3"],
        { code: "source_id_ambiguous", part_ids: ["part-4", "part-5"] },
        { code: "source_id_ambiguous", part_ids: ["part-6", "part-7"] },
        "new",
      ],
    );
    assert.deepEqual(
      plan.records.map((r) => r.source_id),
      ["FREE"],
    );
    assert.deepEqual(
      plan.places.flatMap((g) => g.outcomes),
      [5],
    );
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
    const plan = planRows(
      rows,
      {
        ...ONE_BIN,
        taken: [{ source_id: "P4", part_id: "part-4", origin: "import" }],
      },
      decide("leave_out", null, { storeroom: "Old shed", bin: "A-01" }),
    );
    assert.deepEqual(
      plan.outcomes.map(({ result }) => result),
      ["new", "error", "undecided", "error", "already_here", "left_out"],
    );
    assert.deepEqual(
      plan.outcomes.flatMap((o) => o.rows).sort((a, b) => a - b),
      rows.map((_, i) => i + 2),
    );
  });
});
