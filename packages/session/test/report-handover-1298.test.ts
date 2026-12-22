import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { inLocale, untranslatedWords } from "@hum/i18n";
import {
  askForHandover,
  type Backlog,
  type BacklogOrder,
  checkReportHandover,
  currentHandoverRun,
  discardHandoverSummary,
  firstReportPage,
  groupReportChart,
  isReportBacklogChart,
  isReportCostChart,
  newReportChart,
  type PmComplianceCycle,
  parseHandoverDraft,
  parseReportHandovers,
  parseSavedReportHandover,
  parseSaveReportHandover,
  projectReportHandover,
  type ReportChart,
  type ReportHandoverRun,
  type ReportHandoverStatement,
  ReportProblem,
  type ReportResult,
  readHandoverAnswer,
  reportBacklogResult,
  reportComplianceResult,
  reportCostResult,
} from "../src/index.ts";
import { type ReportDates, resolveReportDates } from "../src/report-period.ts";

const id = (n: number) =>
  `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const COUNT = id(1);
const HOURS = id(2);
const PM = id(3);
const FILLER = id(31);
const CAPPER = id(32);
const LINE = id(500);
const REPORT = id(800);
const RUN = id(700);

const order = (n: number, over: Partial<BacklogOrder> = {}): BacklogOrder => ({
  id: id(100 + n),
  code: `WO-${n}`,
  title: `Sample work ${n}`,
  status: "approved",
  priority: 3,
  scheduled_day: null,
  scheduled_shift_id: null,
  estimated_hours: 2,
  planned_headcount: 1,
  labour_hours_override: null,
  asset: { id: FILLER, code: "AST-1", name: "Filler" },
  locations: [],
  assigned: [],
  ...over,
});
const ORDERS = [
  order(1, { priority: 1 }),
  order(2),
  order(3, {
    estimated_hours: null,
    asset: { id: CAPPER, code: "AST-2", name: "Capper" },
  }),
];

function backlogResult(
  chart: string,
  measure: "backlog_count" | "backlog_hours",
  {
    orders = ORDERS,
    asset = null,
    title = null,
  }: {
    orders?: BacklogOrder[];
    asset?: string | null;
    title?: string | null;
  } = {},
): ReportResult {
  const made = groupReportChart(newReportChart(chart, measure), "priority");
  assert.ok(isReportBacklogChart(made));
  const backlog: Backlog = {
    state: "available",
    site_id: id(9),
    as_of: "2026-12-22T08:00:00.000Z",
    definition: "How Backlog is counted",
    limits: { count: null, hours: null },
    orders,
  };
  return reportBacklogResult(
    { ...made, title, filters: { ...made.filters, asset } },
    backlog,
  );
}

const cycle = (
  n: number,
  outcome: PmComplianceCycle["outcome"],
): PmComplianceCycle => ({
  pm: {
    id: id(200 + n),
    number: `PM-${n}`,
    name: `Sample plan ${n}`,
    kind: "asset",
    mode: "fixed",
  },
  asset: { id: FILLER, name: "Filler", code: "AST-1" },
  crew: null,
  cycle: 1,
  due_on: "2026-12-10",
  due_reading: null,
  on: "2026-12-10",
  outcome,
  still_open: false,
  work_order: null,
  done_on: null,
  window_closed_on: null,
  days_after_window: null,
  reason: null,
  by: null,
  at: null,
});
function pmResult(
  cycles: PmComplianceCycle[],
  range = { from: "2026-11-23", to: "2026-12-22", today: "2026-12-22" },
): ReportResult {
  const chart = newReportChart(PM, "pm_compliance");
  assert.ok(chart.measure === "pm_compliance");
  return reportComplianceResult(chart, "2026-12-22T08:00:00.000Z", {
    range,
    definition: { metric: "On time over due", target: null, route: "Per stop" },
    cycles,
  });
}

const runOf = (
  results: ReportResult[],
  over: Partial<ReportHandoverRun> = {},
): ReportHandoverRun => ({ id: RUN, report_id: REPORT, results, ...over });

/** Undecided lines for the figures at these places in what Hum offered. */
function picked(
  results: ReportResult[],
  ...places: number[]
): ReportHandoverStatement[] {
  const found = readHandoverAnswer(
    { figures: places.map((n) => `f${n}`) },
    runOf(results),
  );
  assert.ok(found);
  return found.map((figure, at) => ({
    ...figure,
    id: id(500 + at),
    decision: "drafted",
    note: null,
  }));
}
const handoverOf = (
  summary: readonly ReportHandoverStatement[],
  commentary: string | null = null,
) => ({ report_id: REPORT, summary, withheld: [], commentary });
const linesOf = (
  summary: readonly ReportHandoverStatement[],
  results: ReportResult[],
) =>
  projectReportHandover(
    handoverOf(summary),
    runOf(results),
  ).summary?.statements.map(({ checked }) => checked.text);

describe("generating a summary", () => {
  it("writes each line from the reader's own figures and links its evidence", () => {
    const results = [
      backlogResult(COUNT, "backlog_count"),
      backlogResult(HOURS, "backlog_hours"),
      pmResult([cycle(1, "on_time"), cycle(2, "late"), cycle(3, "paused")]),
    ];
    const shown = projectReportHandover(
      handoverOf(picked(results, 1, 2, 3, 4)),
      runOf(results),
    );
    assert.equal(shown.summary?.label, "Drafted by Hum");
    assert.deepEqual(
      shown.summary?.statements.map(({ checked }) => checked.text),
      [
        "Backlog: 3 work orders",
        "Backlog labour hours: 4.0 h, 1 missing estimate",
        "PM compliance, 23 Nov 2026 to 22 Dec 2026: 50% of 2 due cycles on time",
        "Backlog · P1: 1 work order",
      ],
    );
    assert.deepEqual(shown.summary?.statements[3], {
      id: id(503),
      chart: COUNT,
      group: { key: "1" },
      decision: "drafted",
      checked: {
        source: "report",
        text: "Backlog · P1: 1 work order",
        name: "Backlog · P1",
        unit: "work_orders",
        figure: { value: 1, records: 1, counted: 1 },
        as_of: "2026-12-22T08:00:00.000Z",
      },
      chart_title: null,
      note: null,
    });
    assert.deepEqual(shown.withheld, []);
  });

  it("says a figure covers only part of the site", () => {
    const results = [backlogResult(COUNT, "backlog_count", { asset: FILLER })];
    assert.deepEqual(linesOf(picked(results, 1), results), [
      "Backlog (filtered): 2 work orders",
    ]);
  });

  it("offers a true zero but nothing unknown or unavailable", () => {
    const unknown = backlogResult(HOURS, "backlog_hours", {
      orders: [order(1, { estimated_hours: null })],
    });
    const { chart } = backlogResult(COUNT, "backlog_count");
    const gone: ReportResult = {
      source: "unavailable",
      chart,
      as_of: "2026-12-22T08:00:00.000Z",
      reason: "before_history",
    };
    assert.equal(askForHandover([unknown, gone, pmResult([])]), null);

    const empty = [backlogResult(COUNT, "backlog_count", { orders: [] })];
    assert.equal(askForHandover(empty)?.sources.length, 1);
    assert.deepEqual(linesOf(picked(empty, 1), empty), [
      "Backlog: 0 work orders",
    ]);
  });

  it("offers no maintenance cost, beside the figures it can cite", () => {
    const chart = newReportChart(PM, "cost_total");
    assert.ok(isReportCostChart(chart));
    const cost = reportCostResult(chart, {
      site_id: id(9),
      as_of: "2026-12-22T08:00:00.000Z",
      definition: "What maintenance cost",
      currency: "EUR",
      time_zone: "Europe/Berlin",
      range: { from: "2026-11-23", to: "2026-12-22", today: "2026-12-22" },
      excludes_labour: false,
      postings: [],
    });
    assert.equal(askForHandover([cost]), null);
    const backlog = backlogResult(COUNT, "backlog_count");
    assert.deepEqual(
      askForHandover([cost, backlog]),
      askForHandover([backlog]),
    );
  });

  it("refuses an answer with a word, a number or a reference of its own", () => {
    const run = runOf([backlogResult(COUNT, "backlog_count")]);
    for (const answer of [
      null,
      "Backlog fell to 7",
      { figures: ["f99"] },
      { figures: ["f1", "f1"] },
      { figures: ["f1", 7] },
      { figures: "f1" },
      { figures: ["f1"], text: "Backlog fell to 7" },
      { figures: [{ ref: "f1", value: 7 }] },
    ])
      assert.equal(readHandoverAnswer(answer, run), null);
    assert.deepEqual(readHandoverAnswer({ figures: [] }, run), []);
  });

  it("sends names and figures only, a bounded number of them", () => {
    const many = Array.from({ length: 20 }, (_, n) =>
      backlogResult(id(400 + n), "backlog_count", {
        orders: ([1, 2, 3, 4] as const).map((priority) =>
          order(priority, { priority }),
        ),
      }),
    );
    const ask = askForHandover(many);
    assert.equal(ask?.sources.length, 60);
    assert.deepEqual(JSON.parse(ask?.sources[0] ?? ""), {
      ref: "f1",
      title: null,
      name: "Backlog",
      figure: "4 work orders",
    });
    assert.doesNotMatch(JSON.stringify(ask), /WO-|Sample work|10000000/);
  });

  it("writes in the reader's language", () => {
    const results = [pmResult([cycle(1, "on_time")])];
    const words = inLocale("pseudo", () =>
      linesOf(picked(results, 1), results),
    );
    assert.deepEqual(
      untranslatedWords(words?.join(" ") ?? "Missing").filter(
        (word) => !["Nov", "Dec"].includes(word),
      ),
      [],
    );
  });
});

describe("editing and discarding", () => {
  const results = [backlogResult(COUNT, "backlog_count", { title: "Line 3" })];
  const PROSE = [
    "Really a quadrillion work orders.",
    "Line 3 fell by seven to {figure}",
    "{name}: 0 work orders",
    "Umpteen, ٧ or sept",
  ];
  const checkedOf = (summary: ReportHandoverStatement[], of = results) =>
    projectReportHandover(
      handoverOf(summary),
      runOf(of),
    ).summary?.statements.map(({ checked }) => checked);

  it("never lets an edit into checked text, whatever it says", () => {
    const untouched = checkedOf(picked(results, 1));
    assert.equal(untouched?.[0]?.text, "Backlog: 3 work orders");
    for (const note of PROSE) {
      const edited = picked(results, 1).map((each) => ({
        ...each,
        decision: "edited" as const,
        note,
      }));
      assert.deepEqual(checkedOf(edited), untouched);
      assert.deepEqual(
        projectReportHandover(handoverOf(edited), runOf(results)).summary
          ?.statements[0]?.note,
        {
          source: "person",
          label: "Note, not checked against the report",
          text: note,
        },
      );
    }
  });

  it("never lets a chart's title into checked text", () => {
    for (const title of PROSE) {
      const titled = [backlogResult(COUNT, "backlog_count", { title })];
      const line = picked(titled, 1);
      assert.deepEqual(checkedOf(line, titled), checkedOf(picked(results, 1)));
      assert.deepEqual(
        projectReportHandover(handoverOf(line), runOf(titled)).summary
          ?.statements[0]?.chart_title,
        {
          source: "person",
          label: "Chart title, not checked against the report",
          text: title,
        },
      );
    }
  });

  it("tells checked figures from commentary nobody checked", () => {
    const text = "7 people short, two sick.";
    const shown = projectReportHandover(
      handoverOf(picked(results, 1), text),
      runOf(results),
    );
    assert.equal(shown.summary?.statements[0]?.checked.source, "report");
    assert.deepEqual(shown.commentary, {
      source: "person",
      label: "Commentary, not checked against the report",
      text,
    });
    assert.doesNotMatch(JSON.stringify(shown.summary), /short|sick/);
    assert.deepEqual(projectReportHandover(handoverOf([], text), runOf([])), {
      summary: null,
      withheld: [],
      commentary: shown.commentary,
    });
  });

  it("discards every line, the withheld ones too", () => {
    const both = [...results, backlogResult(HOURS, "backlog_hours")];
    const checked = checkReportHandover(
      handoverOf(picked(both, 1, 2), "Two short."),
      runOf(results),
    );
    assert.deepEqual([checked.summary.length, checked.withheld.length], [1, 1]);
    assert.deepEqual(discardHandoverSummary(checked), [
      { line: LINE, decision: "rejected", note: null },
      { line: id(501), decision: "rejected", note: null },
    ]);
  });
});

describe("checking again after the report changes", () => {
  const before = [backlogResult(COUNT, "backlog_count")];
  const summary = picked(before, 1);
  const outdated = {
    summary: null,
    withheld: [{ id: LINE, chart: COUNT, group: null, reason: "outdated" }],
    commentary: null,
  };

  it("takes evidence only from the line's own report, however alike the figures", () => {
    const reasonsFor = (
      report_id: string | null,
      run: ReportHandoverRun | null,
    ) =>
      checkReportHandover(
        { ...handoverOf(summary), report_id },
        run,
      ).withheld.map(({ reason }) => reason);
    const later = { id: id(701) };
    assert.deepEqual(reasonsFor(REPORT, runOf(before, later)), []);
    for (const report_id of [id(801), null])
      assert.deepEqual(reasonsFor(REPORT, runOf(before, { report_id })), [
        "other_report",
      ]);
    assert.deepEqual(reasonsFor(null, runOf(before)), ["other_report"]);

    // Two runs of reports never saved can't be told to be the same report.
    const own = runOf(before, { report_id: null });
    assert.deepEqual(reasonsFor(null, own), []);
    assert.deepEqual(reasonsFor(null, { ...own, ...later }), ["other_report"]);
  });

  it("keeps from a run only the charts its report still asks for", () => {
    const run = runOf([...before, pmResult([cycle(1, "on_time")])]);
    const [count, pm] = run.results?.map(({ chart }) => chart) ?? [];
    assert.ok(count?.measure === "backlog_count");
    assert.ok(pm?.measure === "pm_compliance");
    const left = (...charts: ReportChart[]) =>
      currentHandoverRun(run, null, [{ charts }]).results?.map(
        ({ chart }) => chart.id,
      );
    assert.deepEqual(left(count, pm), [COUNT, PM]);
    assert.deepEqual(left({ ...count, title: "Renamed" }, pm), [COUNT, PM]);
    for (const changed of [
      { ...count, filters: { ...count.filters, asset: FILLER } },
      { ...count, measure: "backlog_hours" as const },
      groupReportChart(count, null),
      { ...count, id: HOURS },
    ])
      assert.deepEqual(left(changed, pm), [PM]);
    for (const dates of [
      { kind: "days", days: 90 },
      { kind: "fixed", from: "2026-11-23", to: "2026-12-22" },
    ] as const)
      assert.deepEqual(left(count, { ...pm, dates }), [COUNT]);
    assert.deepEqual(currentHandoverRun(run, null, []).results, []);
  });

  it("follows the report's shared dates, and ignores what they compare with", () => {
    const [count, hours, pm] = [
      backlogResult(COUNT, "backlog_count"),
      backlogResult(HOURS, "backlog_hours"),
      pmResult([cycle(1, "on_time")]),
    ];
    assert.ok(count.source === "backlog" && hours.source === "backlog");
    assert.ok(pm.source === "pm_compliance");
    const live = { ...hours.chart, dates: { kind: "live" as const } };
    const follows = { ...pm.chart, dates: { kind: "inherit" as const } };
    const run = runOf([
      count,
      { ...hours, chart: live },
      { ...pm, chart: follows },
    ]);
    const month: ReportDates = {
      period: { kind: "to_date", unit: "month" },
      comparison: { kind: "matched_elapsed" },
    };
    const charts = [count.chart, live, follows];
    const left = (dates: ReportDates, now: ReportChart[] = charts) =>
      currentHandoverRun(run, month, [{ charts: now, dates }]).results?.map(
        ({ chart }) => chart.id,
      );
    assert.deepEqual(left(month), [COUNT, HOURS, PM]);
    assert.deepEqual(left({ ...month, comparison: { kind: "none" } }), [
      COUNT,
      HOURS,
      PM,
    ]);
    const week: ReportDates = {
      ...month,
      period: { kind: "to_date", unit: "week" },
    };
    assert.deepEqual(left(week), [HOURS]);
    const own = { kind: "own" as const, dates: month };
    assert.deepEqual(
      left(week, [count.chart, live, { ...follows, dates: own }]),
      [HOURS, PM],
    );
  });

  it("dates a Backlog line, and neither cites nor sends the earlier close", () => {
    const dated = (days: number, compared: boolean): ReportResult => {
      const result = backlogResult(COUNT, "backlog_count");
      const earlier = backlogResult(COUNT, "backlog_count", {
        orders: ORDERS.slice(0, 1),
      });
      assert.ok(result.source === "backlog" && earlier.source === "backlog");
      const dates = resolveReportDates(
        {
          period: { kind: "rolling", days },
          comparison: { kind: compared ? "full_previous" : "none" },
        },
        { time_zone: "UTC", now: new Date("2026-12-22T08:00:00.000Z") },
      );
      const previous = compared ? earlier : null;
      return { ...result, period: { dates, previous } };
    };
    const compared = [dated(7, true)];
    assert.deepEqual(linesOf(picked(compared, 1), compared), [
      "Backlog, 16 Dec 2026 to 22 Dec 2026: 3 work orders",
    ]);
    assert.deepEqual(
      askForHandover(compared),
      askForHandover([dated(7, false)]),
    );
    for (const other of [dated(30, true), ...before])
      assert.deepEqual(
        projectReportHandover(handoverOf(picked(compared, 1)), runOf([other])),
        outdated,
      );
  });

  it("withholds a line when any part of its evidence differs", () => {
    const [line] = summary;
    assert.ok(line);
    const { evidence } = line;
    const { figure, filters } = evidence;
    for (const over of [
      { measure: "backlog_hours" },
      { grouping: null },
      { grouping: "asset" },
      { filters: { ...filters, asset: FILLER } },
      { filters: {} },
      { filters: { ...filters, extra: null } },
      { range: { from: "2026-12-01", to: "2026-12-22" } },
      { figure: { ...figure, value: figure.value + 1 } },
      { figure: { ...figure, records: figure.records + 1 } },
      { figure: { ...figure, counted: figure.counted - 1 } },
    ])
      assert.deepEqual(
        projectReportHandover(
          handoverOf([{ ...line, evidence: { ...evidence, ...over } }]),
          runOf(before),
        ),
        outdated,
        JSON.stringify(over),
      );
    const reordered = Object.fromEntries(Object.entries(filters).reverse());
    const same = { ...line, evidence: { ...evidence, filters: reordered } };
    assert.deepEqual(linesOf([same], before), ["Backlog: 3 work orders"]);
  });

  it("withholds a whole figure once its chart's grouping changes, even at the same value", () => {
    const [grouped] = before;
    assert.ok(grouped?.source === "backlog");
    const chart = groupReportChart(grouped.chart, null);
    assert.ok(isReportBacklogChart(chart));
    const ungrouped = [reportBacklogResult(chart, grouped.backlog)];
    assert.equal(picked(before, 1)[0]?.evidence.grouping, "priority");
    assert.equal(picked(ungrouped, 1)[0]?.evidence.grouping, null);
    for (const [from, to] of [
      [ungrouped, before],
      [before, ungrouped],
    ] as const) {
      const line = picked([...from], 1);
      assert.deepEqual(linesOf(line, [...from]), ["Backlog: 3 work orders"]);
      assert.deepEqual(
        projectReportHandover(handoverOf(line), runOf([...to])),
        outdated,
      );
    }
  });

  it("withholds a line once its filter changes, even at the same value", () => {
    const all = ORDERS.map((each) => ({ ...each, asset: order(1).asset }));
    const whole = [backlogResult(COUNT, "backlog_count", { orders: all })];
    const filtered = [
      backlogResult(COUNT, "backlog_count", { orders: all, asset: FILLER }),
    ];
    assert.deepEqual(
      projectReportHandover(handoverOf(picked(whole, 1)), runOf(filtered)),
      outdated,
    );
  });

  it("withholds a line once its value, chart or access is gone", () => {
    for (const after of [
      [backlogResult(COUNT, "backlog_count", { orders: ORDERS.slice(1) })],
      [backlogResult(COUNT, "backlog_hours")],
      [backlogResult(HOURS, "backlog_count")],
      [],
    ])
      assert.deepEqual(
        projectReportHandover(handoverOf(summary), runOf(after)),
        outdated,
      );
  });

  it("drops a withheld line's old value and note", () => {
    const edited = summary.map((each) => ({
      ...each,
      decision: "edited" as const,
      note: "It was 3",
    }));
    const checked = checkReportHandover(handoverOf(edited), runOf([]));
    assert.deepEqual(checked, {
      report_id: REPORT,
      summary: [],
      withheld: outdated.withheld,
      commentary: null,
    });
    for (const run of [null, runOf([], { results: null })])
      assert.deepEqual(
        checkReportHandover(handoverOf(edited), run).withheld.map(
          ({ reason }) => reason,
        ),
        ["not_checked"],
      );
  });

  it("withholds a rolling period's line once its days move on", () => {
    const cycles = [cycle(1, "on_time")];
    const days = { from: "2026-11-24", to: "2026-12-23", today: "2026-12-23" };
    const { withheld } = projectReportHandover(
      handoverOf(picked([pmResult(cycles)], 1)),
      runOf([pmResult(cycles, days)]),
    );
    assert.deepEqual(withheld, [
      { id: LINE, chart: PM, group: null, reason: "outdated" },
    ]);
  });

  it("keeps the lines that still hold, on a cut page too", () => {
    const hours = backlogResult(HOURS, "backlog_hours");
    const shown = projectReportHandover(
      handoverOf(picked([...before, hours], 1, 2)),
      runOf([firstReportPage(backlogResult(COUNT, "backlog_count"), 1)]),
    );
    assert.deepEqual(
      shown.summary?.statements.map(({ checked }) => checked.text),
      ["Backlog: 3 work orders"],
    );
    assert.deepEqual(shown.withheld, [
      { id: id(501), chart: HOURS, group: null, reason: "outdated" },
    ]);
  });
});

describe("reading and saving a handover", () => {
  const results = [backlogResult(COUNT, "backlog_count")];
  const [first, second] = picked(results, 1, 2);
  assert.ok(first && second);
  const saved = {
    id: id(600),
    revision: 1,
    report_id: null,
    summary: [first],
    withheld: [
      {
        id: second.id,
        chart: second.chart,
        group: second.group,
        reason: "outdated",
      },
    ],
    commentary: "First line\nSecond line",
  };
  const edit = {
    line: LINE,
    decision: "edited",
    note: "Really a quadrillion, 7 at most",
  };
  const save = {
    report_id: null,
    run: RUN,
    revision: 1,
    commentary: "Written by hand, 4 people short.",
    decisions: [edit],
  };

  it("reads a saved one, a draft, a list and a save", () => {
    assert.deepEqual(parseSavedReportHandover(saved), saved);
    assert.deepEqual(parseHandoverDraft({ handover: saved }), {
      handover: saved,
    });
    const off = { handover: null, reason: "ai_off" };
    assert.deepEqual(parseHandoverDraft(off), off);
    const entry = {
      id: id(600),
      report_id: null,
      updated_at: "2026-12-22T08:00:00.000Z",
    };
    assert.deepEqual(parseReportHandovers({ handovers: [entry] }), [entry]);
    assert.deepEqual(parseSaveReportHandover(save), save);
    const manual = { ...save, run: null, decisions: [] };
    assert.deepEqual(parseSaveReportHandover(manual), manual);
  });

  it("refuses a saved one it can't read", () => {
    for (const over of [
      { revision: 0 },
      { commentary: " " },
      { summary: [{ ...first, value: 7 }] },
      { summary: [{ ...first, chart: "first" }] },
      { summary: [{ ...first, group: { key: 7 } }] },
      { summary: [{ ...first, decision: "rejected" }] },
      { summary: [{ ...first, decision: "edited" }] },
      { summary: [{ ...first, note: "Not edited" }] },
      { summary: [{ ...first, run: null }] },
      { summary: [{ ...first, evidence: "[]" }] },
      { summary: [{ ...first, evidence: { ...first.evidence, text: "7" } }] },
      {
        summary: [
          { ...first, evidence: { ...first.evidence, filters: { asset: 7 } } },
        ],
      },
      { summary: [first, second] },
    ])
      assert.throws(
        () => parseSavedReportHandover({ ...saved, ...over }),
        ReportProblem,
      );
    assert.throws(
      () => parseHandoverDraft({ handover: null, reason: "guess" }),
      ReportProblem,
    );
  });

  it("refuses a save that brings its own text or evidence for a line", () => {
    for (const over of [
      { commentary: "a\u0000b" },
      { commentary: "x".repeat(2001) },
      { summary: [first] },
      { decisions: [edit, edit] },
      { decisions: [{ ...edit, note: null }] },
      { decisions: [{ ...edit, decision: "confirmed" }] },
      { decisions: [{ ...edit, decision: "drafted", note: null }] },
      { decisions: [{ ...edit, text: "Backlog: 7 work orders" }] },
      { decisions: [{ ...edit, evidence: first.evidence }] },
      { run: null },
    ])
      assert.throws(
        () => parseSaveReportHandover({ ...save, ...over }),
        ReportProblem,
      );
    const reject = { line: LINE, decision: "rejected", note: null };
    const offline = { ...save, run: null, decisions: [reject] };
    assert.deepEqual(parseSaveReportHandover(offline), offline);
  });
});
