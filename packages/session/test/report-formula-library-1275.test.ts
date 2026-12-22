import assert from "node:assert/strict";
import { it } from "node:test";
import {
  copyReportFormula,
  embedReportFormula,
  evaluateFormula,
  type Formula,
  type FormulaSource,
  MAX_FORMULA_DESCRIPTION,
  MAX_REPORT_NAME,
  parseReportFormulaDefinition,
  parseSavedReportFormula,
  parseSavedReportFormulas,
  parseSaveReportFormula,
  ReportProblem,
  reportFormulaLibrary,
  type SavedReportFormula,
} from "../src/index.ts";

const id = "20000000-0000-4000-8000-000000000001";
const total = (field: string): Formula => ({
  expression: { kind: "sum", of: { kind: "field", field }, where: null },
  classes: {
    bands: [{ name: "Low", to: { value: "1000", inclusive: false } }],
    above: "High",
  },
  formats: [],
});
const saved: SavedReportFormula = {
  id,
  revision: 3,
  name: "Repair cost",
  description: "Adds up what each repair cost.\nLeaves nothing out.",
  formula: total("cost"),
};
const source = (access: "allowed" | "restricted"): FormulaSource => ({
  counts: "work_orders",
  fields: ["cost", "labour"].map((field) => ({
    id: field,
    label: field,
    unit: { kind: "number" },
    access,
  })),
  records: [{ id: "r1", values: { cost: "600", labour: "20" } }],
});
const refuses = (field: string, run: () => unknown) =>
  assert.throws(
    run,
    (err) => err instanceof ReportProblem && err.field === field,
  );

it("reads a saved formula whole, and an empty description as none", () => {
  const sent = JSON.parse(JSON.stringify(saved));
  assert.deepEqual(parseSavedReportFormula(sent), saved);
  assert.deepEqual(parseSavedReportFormulas({ formulas: [sent] }), [saved]);
  const { id: _, ...save } = saved;
  assert.deepEqual(
    parseSaveReportFormula({
      ...save,
      name: "  Repair cost ",
      description: "  ",
    }),
    { ...save, description: null },
  );
});

it("names the part it can't keep, and never repairs it", () => {
  const { id: _, ...save } = saved;
  for (const [field, change] of [
    ["name", { name: " " }],
    ["name", { name: "x".repeat(MAX_REPORT_NAME + 1) }],
    ["name", { name: "Two\nlines" }],
    ["description", { description: 5 }],
    ["description", { description: "x".repeat(MAX_FORMULA_DESCRIPTION + 1) }],
    ["description", { description: "null\u0000byte" }],
    ["revision", { revision: -1 }],
    ["formula", { formula: "sum(cost)" }],
    ["formula", { formula: { ...saved.formula, query: "SELECT 1" } }],
    ["definition", { site_id: id }],
  ] as const)
    refuses(field, () => parseSaveReportFormula({ ...save, ...change }));
  refuses("revision", () => parseSavedReportFormula({ ...saved, revision: 0 }));
  refuses("id", () => parseSavedReportFormula({ ...saved, id: "1" }));
  refuses("definition", () =>
    parseSavedReportFormulas({ formulas: [saved, saved] }),
  );
});

it("embeds the whole definition with no way back to the private formula", () => {
  const mine = structuredClone(saved);
  const embedded = embedReportFormula(mine);
  assert.deepEqual(embedded, {
    name: saved.name,
    description: saved.description,
    formula: saved.formula,
  });
  Object.assign(mine, { name: "Changed", description: null });
  Object.assign(mine.formula, total("labour"), { classes: null });
  Object.assign(mine.formula.expression, { kind: "average" });

  const published = parseReportFormulaDefinition(
    JSON.parse(JSON.stringify(embedded)),
  );
  assert.deepEqual(published, embedReportFormula(saved));
  const outcome = evaluateFormula(published.formula, source("allowed"));
  assert.ok(outcome.state === "known");
  assert.deepEqual([outcome.value, outcome.class?.name], ["600", "Low"]);
  refuses("definition", () => parseReportFormulaDefinition(saved));
});

it("works an embedded formula out with each reader's own access", () => {
  const { formula } = embedReportFormula(saved);
  assert.deepEqual(evaluateFormula(formula, source("restricted")), {
    state: "restricted",
  });
});

it("copies a formula as a new one that changes on its own", () => {
  const original = structuredClone(saved);
  const copy = copyReportFormula(original, "Repair cost, mine");
  assert.deepEqual(copy, {
    name: "Repair cost, mine",
    description: saved.description,
    formula: saved.formula,
    revision: 0,
  });
  Object.assign(copy.formula.expression, { kind: "average" });
  assert.deepEqual(original, saved);
  assert.deepEqual(
    copyReportFormula(embedReportFormula(saved), saved.name).formula,
    saved.formula,
  );
  refuses("name", () => copyReportFormula(saved, ""));
});

it("tells built-ins from personal formulas, even with the same name", () => {
  const [count] = reportFormulaLibrary([], false);
  assert.ok(count?.origin === "built_in");
  const twin = { ...saved, name: count.name };
  const library = reportFormulaLibrary([twin], false);
  assert.deepEqual(
    library.filter(({ name }) => name === count.name),
    [count, { origin: "personal", ...twin }],
  );
  assert.ok(!("id" in count) && !("revision" in count));
  const kinds = (advanced: boolean) =>
    reportFormulaLibrary([], advanced).map(
      (each) => each.origin === "built_in" && each.kind,
    );
  assert.ok(!kinds(false).includes("if"));
  assert.ok(kinds(true).includes("if"));
});
