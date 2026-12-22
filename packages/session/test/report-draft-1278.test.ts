import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  AI_FEATURES,
  filterReportChart,
  groupReportChart,
  isReportReliabilityChart,
  newReportChart,
  parseReportDefinition,
  parseReportDraftAsk,
  parseReportDraftReply,
  pmDay,
  projectReportChart,
  type ReportChart,
  type ReportDraftAsk,
  type ReportDraftReply,
  reportDraftAssumptionText,
  reportDraftFormulaText,
  reportDraftPayload,
  reportDraftReply,
  reportMeasureLabel,
  reportRecordFilters,
  reportReliabilityResult,
  reportTemplateOf,
} from "../src/index.ts";
import { SessionViewError } from "../src/parse.ts";
import {
  type ReliabilityAnswer,
  reliabilityPeriods,
} from "../src/report-reliability.ts";

const id = (n: number) =>
  `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const NOW = new Date("2026-12-22T08:00:00.000Z");
const PUMP = { id: id(1), name: "Pump" };
const MOTOR = { id: id(2), name: "Motor" };
const ASSET = id(3);
const NEW = id(9);
const RELIABILITY = ["downtime", "time_to_repair", "time_between_stops"];

const context = {
  equipment: [MOTOR, PUMP],
  clock: { time_zone: "Europe/Berlin", now: NOW },
  newId: () => NEW,
};
const asking = (
  request: string,
  over: Partial<ReportDraftAsk> = {},
): ReportDraftAsk => ({
  request,
  earlier: [],
  chart: null,
  picked: { measure: null, asset_type: null },
  ...over,
});
const wired = (value: unknown): unknown => JSON.parse(JSON.stringify(value));
const reply = (ask: ReportDraftAsk, answer: unknown): ReportDraftReply => {
  const made = reportDraftReply(ask, wired(answer), context);
  assert.deepEqual(parseReportDraftReply(wired(made)), made);
  return made;
};
const draft = (ask: ReportDraftAsk, changes: object) => {
  const made = reply(ask, { kind: "draft", changes });
  assert.ok(made.kind === "draft", JSON.stringify(made));
  return made;
};
const BY_DOWNTIME = {
  measure: "downtime",
  group: "asset",
  sort: { field: "hours", direction: "desc" },
  dates: { kind: "to_date", unit: "quarter" },
  equipment_type: "Pump",
};
const pumps = () =>
  draft(asking("Show pumps by downtime this quarter"), BY_DOWNTIME);

describe("the two pump requests", () => {
  it("drafts pumps by downtime this quarter directly, sorted and filtered", () => {
    const { chart, assumptions } = pumps();
    assert.deepEqual(
      {
        id: chart.id,
        measure: chart.measure,
        group: chart.group,
        presentation: chart.presentation,
        dates: chart.dates,
        sort: chart.sort,
        filters: chart.filters,
      },
      {
        id: NEW,
        measure: "downtime",
        group: "asset",
        presentation: "bar",
        dates: { kind: "fixed", from: "2026-10-01", to: "2026-12-22" },
        sort: { field: "hours", direction: "desc" },
        filters: { asset: null, asset_type: PUMP.id },
      },
    );
    assert.deepEqual(
      assumptions.map(({ kind }) => kind),
      ["measure", "dates", "equipment", "order"],
    );
    const said = assumptions.map(reportDraftAssumptionText).join(" ");
    assert.match(said, /Downtime/);
    assert.match(said, /1 Oct 2026/);
    assert.match(said, /Pump/);
  });

  it("asks which measure matters for the worst pumps, even when the AI picks one", () => {
    const ask = asking("Show me the worst pumps");
    const expected = { kind: "ask", about: "measure", choices: RELIABILITY };
    assert.deepEqual(
      reply(ask, { kind: "clarify", about: "measure" }),
      expected,
    );
    assert.deepEqual(
      reply(ask, { kind: "draft", changes: BY_DOWNTIME }),
      expected,
    );
    const picked = asking(ask.request, {
      picked: { measure: "time_to_repair", asset_type: null },
    });
    const { chart } = draft(picked, BY_DOWNTIME);
    assert.equal(chart.measure, "time_to_repair");
    assert.deepEqual(reportRecordFilters(chart), [
      { field: "asset_type", id: PUMP.id },
    ]);
  });

  it("asks which equipment when the AI drops it or names one the site lacks", () => {
    const ask = asking("Pumps by downtime");
    assert.deepEqual(
      reply(ask, { kind: "draft", changes: { measure: "downtime" } }),
      { kind: "ask", about: "equipment", choices: [PUMP] },
    );
    assert.deepEqual(
      reply(ask, {
        kind: "draft",
        changes: { measure: "downtime", equipment_type: "Secret press" },
      }),
      { kind: "ask", about: "equipment", choices: [MOTOR, PUMP] },
    );
    assert.deepEqual(
      reply(asking("By downtime", { earlier: ["Worst pumps"] }), {
        kind: "draft",
        changes: { measure: "downtime" },
      }),
      { kind: "ask", about: "equipment", choices: [PUMP] },
    );
  });

  it("never swaps the equipment or dates for a measure that can't keep them", () => {
    const cost = reply(asking("Pumps by cost"), {
      kind: "draft",
      changes: { measure: "cost_total", equipment_type: "Pump" },
    });
    assert.deepEqual(cost, {
      kind: "ask",
      about: "measure",
      choices: RELIABILITY,
    });
    const backlog = reply(asking("Backlog this quarter"), {
      kind: "draft",
      changes: {
        measure: "backlog_count",
        dates: { kind: "to_date", unit: "quarter" },
      },
    });
    assert.ok(backlog.kind === "ask" && backlog.about === "measure");
    assert.ok(!backlog.choices.includes("backlog_count"));
    assert.ok(backlog.choices.includes("pm_compliance"));
  });
});

describe("refining a draft", () => {
  it("changes only what was asked and keeps the quarter and the pumps", () => {
    const { chart } = pumps();
    const next = draft(
      asking("Show it as a table", {
        chart,
        earlier: ["Show pumps by downtime this quarter"],
      }),
      { presentation: "table" },
    );
    assert.deepEqual(next.chart, { ...chart, presentation: "table" });

    const repair = draft(asking("Use repair time instead", { chart }), {
      measure: "time_to_repair",
    });
    assert.equal(repair.chart.id, chart.id);
    assert.equal(repair.chart.group, "asset");
    assert.deepEqual(repair.chart.dates, chart.dates);
    assert.deepEqual(repair.chart.sort, chart.sort);
    assert.deepEqual(repair.chart.filters, chart.filters);
  });

  it("clears the equipment only when asked to", () => {
    const { chart } = pumps();
    const next = draft(asking("Remove the pump filter", { chart }), {
      equipment_type: null,
    });
    assert.deepEqual(reportRecordFilters(next.chart), []);
  });

  it("keeps an asset filter the new measure has, and says what it dropped", () => {
    const chart = {
      ...filterReportChart(newReportChart(id(8), "downtime"), {
        asset: ASSET,
      }),
      title: "Filler stops",
    };
    const next = draft(asking("Show its cost", { chart }), {
      measure: "cost_total",
    });
    assert.deepEqual(next.chart.filters, { asset: ASSET, location: null });
    assert.equal(next.chart.title, null);
    assert.ok(next.assumptions.some(({ kind }) => kind === "dropped"));
    assert.deepEqual(
      reply(asking("Show parts issued", { chart }), {
        kind: "draft",
        changes: { measure: "parts_issued" },
      }).kind,
      "ask",
    );
  });

  it("says when it chose the dates itself", () => {
    const { chart, assumptions } = draft(asking("Pump downtime"), {
      measure: "downtime",
      equipment_type: "pump",
    });
    assert.deepEqual(chart.dates, { kind: "days", days: 30 });
    assert.deepEqual(
      assumptions.find(({ kind }) => kind === "days"),
      { kind: "days", days: 30, chosen: false },
    );
  });
});

describe("proposing a formula", () => {
  const chart = newReportChart(id(8), "pm_compliance");
  const sum = (field: string) => ({
    kind: "sum",
    of: { kind: "field", field },
    where: null,
  });
  const late = {
    kind: "formula",
    name: "Late share",
    formula: {
      expression: {
        kind: "percentage",
        left: sum("late"),
        right: sum("due"),
      },
      classes: null,
      formats: [],
    },
  };

  it("proposes one Hum can work out and explains it in Hum's own words", () => {
    const made = reply(asking("What share is late?", { chart }), late);
    assert.ok(made.kind === "formula");
    assert.equal(made.chart, chart.id);
    assert.equal(made.calculation.name, "Late share");
    const said = reportDraftFormulaText(made);
    assert.match(said, /Late PM cycles/);
    assert.match(said, /Due PM cycles/);
  });

  it("refuses an unknown value, and a chart that takes no formula", () => {
    assert.throws(
      () =>
        reply(asking("Wages per job", { chart }), {
          ...late,
          formula: { ...late.formula, expression: sum("hourly_rate") },
        }),
      SessionViewError,
    );
    for (const other of [null, newReportChart(id(8), "downtime")])
      assert.deepEqual(reply(asking("Average", { chart: other }), late), {
        kind: "none",
        reason: "no_formula",
      });
  });
});

describe("what crosses the wire", () => {
  it("refuses an answer with anything Hum didn't ask for", () => {
    const ask = asking("Downtime");
    for (const answer of [
      null,
      "downtime",
      { kind: "draft" },
      { kind: "draft", changes: { measure: "wages" } },
      { kind: "draft", changes: { measure: "downtime", note: "trust me" } },
      { kind: "draft", changes: { measure: "downtime", group: "crew" } },
      { kind: "draft", changes: { ...BY_DOWNTIME, sort: { field: "cost" } } },
      { kind: "draft", changes: BY_DOWNTIME, value: 12 },
      { kind: "clarify", about: "salary" },
    ])
      assert.throws(
        () => reportDraftReply(ask, answer, context),
        SessionViewError,
        JSON.stringify(answer),
      );
  });

  it("refuses a request that is empty, too long or carries more", () => {
    const ask = asking("Pump downtime", { chart: pumps().chart });
    assert.deepEqual(parseReportDraftAsk(wired(ask)), ask);
    for (const wrong of [
      { ...ask, request: " " },
      { ...ask, request: "x".repeat(1001) },
      { ...ask, earlier: Array.from({ length: 21 }, () => "more") },
      { ...ask, figures: [1] },
      { ...ask, chart: { ...ask.chart, measure: "wages" } },
      { ...ask, picked: { measure: null, asset_type: "Pump" } },
    ])
      assert.throws(() => parseReportDraftAsk(wired(wrong)), SessionViewError);
  });

  it("sends only listed fields, with no record id, title or figure", () => {
    const chart: ReportChart = {
      ...filterReportChart(pumps().chart, { asset: ASSET }),
      title: "Private title",
    };
    const sent = reportDraftPayload(asking("Fewer days", { chart }), {
      equipment: context.equipment,
      language: "en",
    });
    const listed = AI_FEATURES.report_drafts.sends.map(({ field }) => field);
    assert.ok(Object.keys(sent).every((field) => listed.includes(field)));
    const text = JSON.stringify(sent);
    for (const hidden of [ASSET, PUMP.id, chart.id, "Private title"])
      assert.ok(!text.includes(hidden), hidden);
    assert.match(text, /Pump/);
  });

  it("names every measure for the question", () => {
    assert.equal(reportMeasureLabel("time_to_repair"), "Time to repair");
  });
});

describe("the equipment type filter and order by hours", () => {
  const stop = (n: number, asset: string, from: string, to: string) => ({
    id: id(100 + n),
    asset_id: asset,
    work_order: { id: id(200 + n), code: `WO-${n}` },
    stopped_at: `2026-12-${from}:00.000Z`,
    restarted_at: `2026-12-${to}:00.000Z`,
  });
  const answer: ReliabilityAnswer = {
    site_id: id(50),
    as_of: NOW.toISOString(),
    recorded_from: "2026-01-01T00:00:00.000Z",
    ...reliabilityPeriods(
      { from: pmDay("2026-12-01"), to: pmDay("2026-12-20") },
      NOW,
      "UTC",
    ),
    targets: { downtime: null, time_to_repair: null, time_between_stops: null },
    definition: {
      downtime: { metric: "Hours stopped", target: null },
      time_to_repair: { metric: "Average stop", target: null },
      time_between_stops: { metric: "Average gap", target: null },
    },
    assets: ["Booster", "Coolant", "Drain"].map((name, i) => ({
      id: id(60 + i),
      code: null,
      name,
      recorded_from: "2026-01-01T00:00:00.000Z",
      retired: [],
    })),
    stops: [
      stop(1, id(60), "10T08:00", "10T10:00"),
      stop(2, id(61), "10T08:00", "10T13:00"),
      stop(3, id(62), "10T08:00", "10T09:00"),
    ],
  };
  const barsOf = (sort: {
    field: "date" | "hours";
    direction: "asc" | "desc";
  }) => {
    const chart = groupReportChart(newReportChart(id(8), "downtime"), "asset");
    assert.ok(isReportReliabilityChart(chart));
    return projectReportChart(
      reportReliabilityResult({ ...chart, sort }, answer),
    ).groups.map(({ label, value }) => [label, value]);
  };

  it("puts the bars in the order the author sorted hours", () => {
    const most = [
      ["Coolant", 5],
      ["Booster", 2],
      ["Drain", 1],
    ];
    assert.deepEqual(barsOf({ field: "hours", direction: "desc" }), most);
    assert.deepEqual(
      barsOf({ field: "hours", direction: "asc" }),
      most.toReversed(),
    );
    assert.deepEqual(
      barsOf({ field: "date", direction: "desc" }).map(([label]) => label),
      ["Booster", "Coolant", "Drain"],
    );
  });

  it("saves the filter, leaves older charts alone and asks again in a template", () => {
    const old = newReportChart(id(8), "downtime");
    assert.ok(!("asset_type" in old.filters));
    assert.deepEqual(parseReportDefinition(wired({ charts: [old] })), {
      charts: [old],
    });
    const { chart } = pumps();
    const definition = { charts: [chart] };
    assert.deepEqual(parseReportDefinition(wired(definition)), definition);
    let n = 70;
    const template = reportTemplateOf(definition, () => id(n++));
    assert.deepEqual(
      template.choose.map(({ field }) => field),
      ["asset_type"],
    );
    assert.ok(!JSON.stringify(template).includes(PUMP.id));
  });
});
