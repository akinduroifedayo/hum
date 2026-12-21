import assert from "node:assert/strict";
import { test } from "node:test";
import { filterOptions } from "../src/shell/filter-options.ts";

const rows = [
  { code: "PRT-0007", name: "Air filter" },
  { code: "PRT-0025", name: "Oil filter" },
  { code: "PRT-0030", name: "Air hose" },
];
const text = (row: (typeof rows)[number]) => [row.name, row.code].join(" ");

test("local selectors search across the displayed name and Hum code in either order", () => {
  assert.deepEqual(filterOptions(rows, " prt0007   AIR ", text), [rows[0]]);
  assert.deepEqual(filterOptions(rows, "filter oil", text), [rows[1]]);
  assert.deepEqual(filterOptions(rows, "air oil", text), []);
});

test("filtering preserves identities and order and clearing restores the original list", () => {
  const matches = filterOptions(rows, "air", text);
  assert.equal(matches.length, 2);
  assert.equal(matches[0], rows[0]);
  assert.equal(matches[1], rows[2]);
  assert.equal(filterOptions(rows, "  ", text), rows);
});
