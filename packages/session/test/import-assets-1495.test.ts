import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type ImportMapping,
  nameContains,
  parentsShown,
  parseImportProposals,
  readImportMapping,
  reusableTypes,
  typeFor,
} from "../src/index.ts";

const PUMP = "00000000-0000-4000-8000-000000000002";
const MOTOR = "00000000-0000-4000-8000-000000000001";
const table = (...rows: string[]) => ({
  rows: rows.map((cells, i) => ({ row: i + 2, cells: cells.split(",") })),
});
const mapping = (extra: object = {}): ImportMapping => ({
  kind: "asset",
  columns: [null, "name", "parent"],
  identify: 0,
  ...extra,
});

describe("asset types and hierarchy in an import (#1495)", () => {
  it("finds whole words only, in any case, with a plural last", () => {
    for (const name of ["Coolant PUMP 3", "pump-204", "Pumps skid"])
      assert.ok(nameContains(name, "pump"), name);
    for (const name of ["Pumpkin bay", "Sump", ""])
      assert.equal(nameContains(name, "pump"), false, name);
    assert.ok(nameContains("Main heat exchangers", "Heat exchanger"));
    assert.equal(nameContains("Heat pump exchanger", "heat exchanger"), false);
    assert.equal(nameContains("Pump", "-"), false);
  });

  it("gives a type only when one fits, and a person's own answer over any rule", () => {
    const types = {
      rules: [
        { contains: "pump", type: PUMP },
        { contains: "coolant", type: PUMP },
        { contains: "motor", type: MOTOR },
      ],
      rows: [{ row: 9, type: null }],
    };
    assert.deepEqual(typeFor(types, [2], "Coolant pump"), { type: PUMP });
    assert.deepEqual(typeFor(types, [2], "Pump motor"), {
      unclear: [PUMP, MOTOR],
    });
    assert.deepEqual(typeFor(types, [2, 9], "Pump motor"), { type: null });
    assert.deepEqual(typeFor(types, [2], "Fan"), { type: null });
  });

  it("puts a record under the nearest one its number starts with, by whole words", () => {
    const found = parentsShown(
      table(
        "P-2,A,",
        "P-20,B,",
        "P-2-M,C,",
        "P-2-M-1,D,",
        "P-2-X,E,P-20",
        "Q-9,F,",
      ),
      mapping({ parents: { column: 0 } }),
    );
    assert.deepEqual(
      [...found].map(([row, { value, rows }]) => [row, value, rows]),
      [
        [4, "P-2", [2]],
        [5, "P-2-M", [4]],
      ],
    );
  });

  it("reads types and parents only in their own shape, and for assets alone", () => {
    const rule = { contains: "pump", type: PUMP };
    const read = (extra: object) => readImportMapping(mapping(extra), 3);
    assert.deepEqual(read({ types: { rules: [rule] } })?.types, {
      rules: [rule],
    });
    assert.deepEqual(read({ parents: { column: 1 } })?.parents, { column: 1 });
    for (const bad of [
      { types: { rules: [{ ...rule, type: "Pump" }] } },
      { types: { rules: [{ ...rule, contains: "--" }] } },
      { types: { rules: [rule, { ...rule, contains: "PUMP" }] } },
      { types: { rules: [{ ...rule, reason: "x" }] } },
      { types: { rules: [], rows: [{ row: 0, type: null }] } },
      { types: { rules: [], rows: [{ row: 2, type: "Pump" }] } },
      { parents: { column: 2 } },
      { parents: { column: 0, rows: [{ row: 2, parent: "P-2" }] } },
      { parents: { column: 0, by: "ai" } },
      { kind: "location", types: { rules: [rule] } },
      { kind: "location", parents: { column: 0 } },
    ])
      assert.equal(read(bad), null, JSON.stringify(bad));
  });

  it("reuses the rules without a row's answer or where a rule came from", () => {
    assert.deepEqual(
      reusableTypes({
        rules: [{ contains: "pump", type: PUMP, proposed: "pump" }],
        rows: [{ row: 2, type: null }],
      }),
      { rules: [{ contains: "pump", type: PUMP }] },
    );
  });

  it("refuses an answer that says Hum is sure, or that has a shape of its own", () => {
    const ID = "00000000-0000-4000-8000-0000000000aa";
    const answer = (types: unknown) => ({
      id: ID,
      outcome: "by_hand",
      why: "ai_off",
      proposals: null,
      offer: { try_again: false, by_hand: true },
      files: [],
      types,
    });
    const type = {
      group: "needs_a_look",
      contains: "pump",
      type: { id: PUMP, name: "Pump" },
      reason: "Fits.",
      sheets: ["f1s1"],
    };
    assert.deepEqual(parseImportProposals(answer([type])).types, [type]);
    // A server from before #1495 sends none.
    assert.deepEqual(parseImportProposals(answer(undefined)).types, []);
    for (const bad of [
      {},
      [{ ...type, group: "hum_is_sure" }],
      [{ ...type, type: "Pump" }],
      [{ ...type, sheets: undefined }],
      [{ ...type, sheets: [1] }],
    ])
      assert.throws(() => parseImportProposals(answer(bad)));
  });
});
