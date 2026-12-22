import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  MAX_REPORT_NAME,
  newReportChart,
  type ReportCalculation,
  reportFormulaInputs,
  reportFormulaLibrary,
  type SavedReportFormula,
} from "@hum/session";
import { remakeChart } from "../src/reports/builder/builder-edits.ts";
import {
  checkCalculation,
  newCalculation,
} from "../src/reports/builder/formula-edits.ts";
import {
  createFormulaLibrary,
  type FormulaLibraryApi,
  formulaCopyName,
  sameFormula,
  startCalculation,
} from "../src/reports/builder/formula-library.ts";

const id = (n: number) =>
  `70000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const hours: SavedReportFormula = {
  id: id(1),
  revision: 1,
  name: "Labour hours",
  description: "Adds up the estimates",
  formula: {
    expression: {
      kind: "sum",
      of: { kind: "field", field: "labour_hours" },
      where: null,
    },
    classes: null,
    formats: [],
  },
};

type Refusal = "no_connection" | "changed" | "not_found";

function setup(...held: SavedReportFormula[]) {
  const saved = new Map(held.map((each) => [each.id, each]));
  const asked: string[] = [];
  const next: { list: Refusal | null; save: Refusal | null; lost: boolean } = {
    list: null,
    save: null,
    lost: false,
  };
  const refuse = (error: string) => ({ ok: false, error: { error } }) as const;
  const api: FormulaLibraryApi = {
    async list() {
      return next.list
        ? refuse(next.list)
        : { ok: true, value: [...saved.values()] };
    },
    async save(_site, at, given) {
      asked.push(at);
      if (next.save) return refuse(next.save);
      const now = saved.get(at);
      if (now && sameFormula(now, given)) return { ok: true, value: now };
      if ((now?.revision ?? 0) !== given.revision) return refuse("changed");
      if (
        [...saved.values()].some(
          (each) => each.id !== at && each.name === given.name,
        )
      )
        return refuse("name_taken");
      const value = { ...given, id: at, revision: given.revision + 1 };
      saved.set(at, value);
      return next.lost ? refuse("no_connection") : { ok: true, value };
    },
  };
  let made = 100;
  const library = createFormulaLibrary("s1", api, () => id(made++));
  const names = () => {
    const { mine } = library.current();
    return mine.state === "ready"
      ? mine.formulas.map(({ name }) => name).sort()
      : mine.state;
  };
  return { library, saved, asked, next, names };
}

const settled = () => new Promise((resolve) => setImmediate(resolve));

describe("personal formulas in the report builder", () => {
  it("saves a described formula and lists it", async () => {
    const { library, names, saved } = setup();
    assert.equal(names(), "loading");
    await library.load();
    assert.deepEqual(names(), []);
    const done = await library.create({
      ...newCalculation("Open jobs"),
      description: "How many are waiting",
    });
    assert.ok(done?.ok);
    assert.equal(done.formula.description, "How many are waiting");
    assert.ok(!("comparison" in (saved.get(done.formula.id) ?? {})));
    assert.deepEqual(names(), ["Open jobs"]);
  });

  it("saves once when the answer is lost and the person tries again", async () => {
    const { library, asked, next, saved } = setup();
    await library.load();
    next.lost = true;
    const first = await library.create(newCalculation("Open jobs"));
    assert.ok(first && !first.ok);
    next.lost = false;
    const again = await library.create(newCalculation("Open jobs"));
    assert.ok(again?.ok);
    assert.equal(asked[0], asked[1]);
    assert.equal(saved.size, 1);
  });

  it("copies a formula under a free name and leaves the first alone", async () => {
    const { library, names, saved } = setup(hours);
    await library.load();
    const copy = await library.copy(hours);
    assert.ok(copy?.ok);
    assert.notEqual(copy.formula.id, hours.id);
    await library.update(copy.formula, newCalculation("Open jobs"));
    assert.deepEqual(saved.get(hours.id), hours);
    assert.deepEqual(names(), ["Labour hours", "Open jobs"]);
  });

  it("finds a copy name that is free and fits", () => {
    const first = formulaCopyName("Hours", []);
    const second = formulaCopyName("Hours", [{ name: first.toUpperCase() }]);
    assert.notEqual(second.toLowerCase(), first.toLowerCase());
    const long = "x".repeat(MAX_REPORT_NAME);
    const cut = formulaCopyName(long, []);
    assert.ok(cut.length <= MAX_REPORT_NAME);
    assert.ok(formulaCopyName(long, [{ name: cut }]).length <= MAX_REPORT_NAME);
  });

  it("refuses to save over a change made in another window", async () => {
    const { library, saved } = setup(hours);
    await library.load();
    const theirs = { ...hours, revision: 2, name: "Renamed" };
    saved.set(hours.id, theirs);
    const mine = await library.update(hours, newCalculation("Open jobs"));
    assert.ok(mine && !mine.ok);
    assert.match(mine.why, /changed in another window/);
    assert.deepEqual(saved.get(hours.id), theirs);
  });

  it("says when a name is already used", async () => {
    const { library } = setup(hours);
    await library.load();
    const twin = await library.create(newCalculation(hours.name));
    assert.ok(twin && !twin.ok);
    assert.match(twin.why, /already have a formula with this name/);
  });

  it("keeps the list through a lost connection, and drops it once access ends", async () => {
    const { library, names, next } = setup(hours);
    await library.load();
    next.list = "no_connection";
    await library.load();
    assert.deepEqual(names(), ["Labour hours"]);
    next.list = "not_found";
    next.save = "not_found";
    const refused = await library.update(hours, newCalculation("Open jobs"));
    await settled();
    assert.ok(refused && !refused.ok);
    assert.equal(names(), "failed");
  });
});

describe("a formula a report starts from", () => {
  const inputs = reportFormulaInputs("backlog_count");
  assert.ok(inputs);
  const now: ReportCalculation = newCalculation("Draft");

  it("stays as it was when the personal formula changes", async () => {
    const { library } = setup(hours);
    await library.load();
    const calculation = startCalculation(
      { origin: "personal", ...hours },
      now,
      inputs,
    );
    const chart = remakeChart(newReportChart(id(9), "backlog_count"), {
      calculation,
    });
    assert.ok(chart?.calculation);
    const before = JSON.stringify(chart);
    assert.ok(!before.includes(hours.id));
    assert.deepEqual(Object.keys(chart.calculation).sort(), [
      "comparison",
      "description",
      "formula",
      "name",
    ]);
    const changed = await library.update(hours, newCalculation("Open jobs"));
    assert.ok(changed?.ok);
    assert.equal(JSON.stringify(chart), before);
    assert.ok(sameFormula(chart.calculation, hours));
  });

  it("keeps the comparison the chart already has", () => {
    const comparison = { kind: "full_previous" } as const;
    for (const choice of reportFormulaLibrary([hours], true))
      assert.deepEqual(
        startCalculation(choice, { comparison }, inputs).comparison,
        comparison,
      );
  });

  it("starts a built-in as that function", () => {
    const sum = reportFormulaLibrary([hours], false).find(
      (choice) => choice.origin === "built_in" && choice.kind === "sum",
    );
    assert.ok(sum);
    const started = startCalculation(sum, now, inputs);
    assert.equal(started.formula.expression.kind, "sum");
    assert.equal(checkCalculation(started, "backlog_count").state, "ready");
  });
});
