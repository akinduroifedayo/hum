import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type CombinedReportField,
  changeReport,
  MAX_COMBINED_MEASURES,
  MAX_REPORT_COMBINATIONS,
  newReportChart,
  type ReportCombination,
  type ReportCombinationAnswer,
  type ReportContent,
  redoReport,
  reportFields,
  startReportEdits,
  undoReport,
} from "@hum/session";
import { observeWrites, writeSignal } from "../src/api-call.ts";
import {
  reportContentProblem,
  reportPreviewKey,
} from "../src/reports/builder/builder-edits.ts";
import {
  type CombinedApi,
  createCombinedApi,
} from "../src/reports/combined/combined-api.ts";
import {
  addCombination,
  changeCombination,
  combinationsOf,
  filterOf,
  groupBy,
  hasMeasure,
  newCombination,
  newFilterDraft,
  recordMeasures,
  removeCombination,
  toggleMeasure,
} from "../src/reports/combined/combined-edits.ts";
import {
  combinationSettings,
  createLatest,
  type Loaded,
} from "../src/reports/combined/combined-loader.ts";
import {
  calculationChoices,
  cautionTexts,
  fieldChoices,
  figureText,
  measurePlot,
  recordScopes,
} from "../src/reports/combined/combined-words.ts";

const id = (n: number) =>
  `70000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const power: CombinedReportField = {
  id: id(50),
  record: "asset",
  source: "asset_type",
  kind: "number",
  label: "Power",
  unit: "kW",
};
const fields = [...reportFields([]), power];
const content: ReportContent = {
  name: "Sample report",
  definition: { charts: [newReportChart(id(1), "backlog_count")] },
};
const added = (item: ReportCombination = newCombination(id(2))) => {
  const next = addCombination(content, item);
  assert.ok(next);
  return next;
};

const none = { count: 0, rows: [] };
const count = (value: number) => ({
  value,
  unit: { kind: "count" as const },
  missing: 0,
});
const answer: ReportCombinationAnswer = {
  as_of: "2026-12-22T10:00:00.000Z",
  period: { from: "2026-12-16", to: "2026-12-22" },
  words: { measures: ["Assets", "Hours worked"], group: "Status", filters: [] },
  figures: {
    state: "available",
    coverage: { complete: true },
    totals: [count(2), { value: 4, unit: { kind: "hours" }, missing: 1 }],
    overlaps: [true, false],
    groups: [
      {
        label: "Approved",
        figures: [
          count(2),
          { value: null, unit: { kind: "hours" }, missing: 1 },
        ],
        assets: none,
        work_orders: none,
      },
    ],
    groups_count: 3,
    assets: none,
    work_orders: none,
    left_out: { labour: 2, parts: 0 },
  },
  credit: {
    method: "hours",
    work_orders: 2,
    credited: 1,
    uncredited: {
      count: 1,
      rows: [{ id: id(9), code: "WO-9", name: "Sample work" }],
    },
    running: 0,
    overlaps: false,
    people: [
      { id: id(60), name: "Sample Dana", credit: 0.75, work_orders: none },
    ],
  },
};

describe("combined records in the builder's edits", () => {
  it("adds, changes and removes one without touching the charts", () => {
    const one = added();
    assert.equal(reportContentProblem(one), null);
    assert.equal(reportPreviewKey(one), reportPreviewKey(content));
    const changed = changeCombination(one, id(2), (item) => ({
      ...item,
      credit: "lead",
    }));
    assert.ok(changed);
    assert.equal(combinationsOf(changed)[0]?.credit, "lead");
    assert.deepEqual(changed.definition.charts, content.definition.charts);
    assert.deepEqual(removeCombination(changed, id(2)), content);
  });

  it("undoes and redoes a change like any other", () => {
    const edits = changeReport(startReportEdits(content), added());
    const undone = undoReport(edits);
    assert.deepEqual(undone.present, content);
    assert.deepEqual(redoReport(undone).present, added());
  });

  it("leaves the report alone for a change it can't keep", () => {
    const refused = changeCombination(added(), id(2), (item) => ({
      ...item,
      dates: { kind: "fixed", from: "2024-01-01", to: "2026-12-01" },
    }));
    assert.equal(refused, null);
    assert.equal(
      changeCombination(content, id(2), (item) => item),
      null,
    );
  });

  it("stops at the most a report holds", () => {
    let full = content;
    for (let n = 0; n < MAX_REPORT_COMBINATIONS; n++)
      full = addCombination(full, newCombination(id(100 + n))) ?? content;
    assert.equal(combinationsOf(full).length, MAX_REPORT_COMBINATIONS);
    assert.equal(addCombination(full, newCombination(id(200))), null);
  });

  it("moves to a chart that fits when the breakdown comes or goes", () => {
    const grouped = groupBy(newCombination(id(2)), "work_order.status");
    assert.equal(grouped.chart, "bar");
    assert.equal(groupBy(grouped, null).chart, "headline");
    const table = groupBy({ ...grouped, chart: "table" }, "asset.state");
    assert.equal(table.chart, "table");
  });

  it("keeps at least one measure and no more than fit", () => {
    let item = newCombination(id(2));
    for (const measure of recordMeasures)
      if (!hasMeasure(item, measure)) item = toggleMeasure(item, measure);
    assert.equal(item.report.measures.length, MAX_COMBINED_MEASURES);
    for (const measure of recordMeasures)
      if (hasMeasure(item, measure)) item = toggleMeasure(item, measure);
    assert.equal(item.report.measures.length, 1);
  });

  it("makes a filter only from a value it can read", () => {
    const range = newFilterDraft("number");
    assert.equal(filterOf(power, range), null);
    assert.equal(filterOf(power, { ...range, from: "ten" }), null);
    assert.deepEqual(filterOf(power, { ...range, from: "0" }), {
      field: power.id,
      from: 0,
      to: null,
    });
    const choice = { id: "asset.state", kind: "choice" } as const;
    const draft = newFilterDraft("choice");
    assert.equal(filterOf(choice, draft), null);
    assert.deepEqual(filterOf(choice, { ...draft, picked: ["running"] }), {
      field: "asset.state",
      is: ["running"],
    });
  });
});

describe("the figures on their way", () => {
  type Answer = Awaited<ReturnType<CombinedApi["answer"]>>;
  function setUp() {
    const waiting: ((answer: Answer) => void)[] = [];
    const told: Loaded<ReportCombinationAnswer>[] = [];
    const loader = createLatest<string, ReportCombinationAnswer>(
      () => new Promise((resolve) => waiting.push(resolve)),
      (now) => told.push(now),
    );
    return { waiting, told, loader };
  }

  it("ignores an answer to settings the author has since changed", async () => {
    const { waiting, told, loader } = setUp();
    const first = loader.ask("first");
    const second = loader.ask("second");
    const newer = { ...answer, as_of: "2026-12-22T11:00:00.000Z" };
    waiting[1]?.({ ok: true, value: newer });
    await second;
    waiting[0]?.({ ok: true, value: answer });
    await first;
    assert.deepEqual(told.at(-1), {
      value: newer,
      loading: false,
      problem: null,
    });
  });

  it("keeps figures through a lost connection and clears them with access", async () => {
    const { waiting, told, loader } = setUp();
    const ask = async (reply: Answer) => {
      const asked = loader.ask("same");
      waiting.at(-1)?.(reply);
      await asked;
      return told.at(-1);
    };
    await ask({ ok: true, value: answer });
    assert.deepEqual(
      await ask({ ok: false, error: { error: "no_connection" } }),
      { value: answer, loading: false, problem: "no_connection" },
    );
    assert.deepEqual(await ask({ ok: false, error: { error: "not_found" } }), {
      value: null,
      loading: false,
      problem: "gone",
    });
  });

  it("drops figures for earlier settings, and keeps them for the same ones", async () => {
    const waiting: ((answer: Answer) => void)[] = [];
    const told: { now: Loaded<ReportCombinationAnswer>; asked: string }[] = [];
    const loader = createLatest<string, ReportCombinationAnswer>(
      () => new Promise((resolve) => waiting.push(resolve)),
      (now, asked) => told.push({ now, asked }),
      (before, now) => before === now,
    );
    const first = loader.ask("last 7 days");
    waiting[0]?.({ ok: true, value: answer });
    await first;
    void loader.ask("last 7 days");
    assert.equal(told.at(-1)?.now.value, answer);
    const changed = loader.ask("last 30 days");
    assert.deepEqual(told.at(-1), {
      now: { value: null, loading: true, problem: null },
      asked: "last 30 days",
    });
    waiting[2]?.({ ok: false, error: { error: "no_connection" } });
    await changed;
    assert.equal(told.at(-1)?.now.value, null);
  });

  it("asks again for a setting that changes figures, never for a title or chart type", () => {
    const item = newCombination(id(2));
    const settings = combinationSettings(item);
    assert.equal(
      combinationSettings({ ...item, title: "Sample", chart: "table" }),
      settings,
    );
    assert.notEqual(combinationSettings({ ...item, credit: "lead" }), settings);
  });

  it("sends the settings as they are, reads them back and counts as no write", async () => {
    const sent: { path: string; body: unknown }[] = [];
    const before = writeSignal.current();
    const api = createCombinedApi(
      observeWrites(async (path, init) => {
        sent.push({
          path: String(path),
          body: JSON.parse(String(init?.body)),
        });
        return Response.json(answer);
      }),
    );
    const item = newCombination(id(2));
    assert.deepEqual(await api.answer("site 1", item), {
      ok: true,
      value: answer,
    });
    assert.deepEqual(sent, [
      { path: "/api/sites/site%201/report-combinations", body: item },
    ]);
    assert.equal(writeSignal.current(), before);
  });

  it("says which setting the server refused", async () => {
    const api = createCombinedApi(async () =>
      Response.json({ error: "bad_request", field: "period" }, { status: 400 }),
    );
    assert.deepEqual(await api.answer("s1", newCombination(id(2))), {
      ok: false,
      error: { error: "bad_request", field: "period" },
    });
  });
});

describe("the words beside the figures", () => {
  it("never shows an unknown figure as zero", () => {
    assert.equal(
      figureText({ value: null, unit: { kind: "hours" }, missing: 2 }),
      "Not recorded",
    );
    assert.equal(
      figureText({
        value: null,
        unit: { kind: "quantity", unit: null },
        missing: 0,
      }),
      "Different units",
    );
    assert.match(
      figureText({
        value: 2400,
        unit: { kind: "money", currency: "EUR" },
        missing: 0,
      }),
      /24/,
    );
    assert.ok(answer.figures.state === "available");
    const plot = measurePlot("Hours worked", 1, answer.figures.groups);
    assert.deepEqual(plot.series[0]?.values, [null]);
  });

  it("says when groups overlap, are cut short or leave entries out", () => {
    assert.ok(answer.figures.state === "available");
    const [overlap, more, labour, ...rest] = cautionTexts(
      answer.words,
      answer.figures,
    );
    assert.match(overlap ?? "", /more than the total for: Assets\.$/);
    assert.match(more ?? "", /^2 more groups/);
    assert.match(labour ?? "", /^2 labour entries/);
    assert.deepEqual(rest, []);
  });

  it("opens records for everything, each group, each person and no credit", () => {
    assert.deepEqual(
      recordScopes(answer).map(({ label }) => label),
      ["Everything", "Approved", "Credited to Sample Dana", "No time logged"],
    );
  });

  it("offers each field with the reason another can't be used", () => {
    const group = fieldChoices(fields, "group").find(
      ({ value }) => value === power.id,
    );
    assert.equal(group?.disabled, true);
    assert.match(group?.label ?? "", /^Power \(asset\): /);
    assert.equal(
      fieldChoices(fields, "filter").some(({ disabled }) => disabled),
      false,
    );
    const usable = calculationChoices(fields).filter(
      ({ disabled }) => !disabled,
    );
    assert.deepEqual(
      usable.map(({ value }) => value),
      [`sum:${power.id}`, `average:${power.id}`],
    );
  });
});
