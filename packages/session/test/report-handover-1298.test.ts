import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { inLocale, untranslatedWords } from "@hum/i18n";
import {
  askForHandover,
  type Backlog,
  type BacklogOrder,
  checkReportHandover,
  discardHandoverSummary,
  firstReportPage,
  groupReportChart,
  handoverWordsProblem,
  newReportChart,
  type PmComplianceCycle,
  parseHandoverDraft,
  parseReportHandovers,
  parseSavedReportHandover,
  parseSaveReportHandover,
  projectReportHandover,
  type ReportHandoverStatement,
  ReportProblem,
  type ReportResult,
  readHandoverAnswer,
  reportBacklogResult,
  reportComplianceResult,
} from "../src/index.ts";

const id = (n: number) =>
  `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const COUNT = id(1);
const HOURS = id(2);
const PM = id(3);
const FILLER = id(31);
const CAPPER = id(32);
const LINE = id(500);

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
  assert.ok(made.measure !== "pm_compliance");
  const backlog: Backlog = {
    state: "available",
    site_id: id(9),
    as_of: "2026-12-22T08:00:00.000Z",
    definition: "How Backlog is counted",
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

/** Undecided lines for the figures at these places in what Hum offered. */
function picked(
  results: readonly ReportResult[],
  ...places: number[]
): ReportHandoverStatement[] {
  const found = readHandoverAnswer(
    { figures: places.map((n) => `f${n}`) },
    results,
  );
  assert.ok(found);
  return found.map((figure, at) => ({
    ...figure,
    id: id(500 + at),
    decision: "drafted",
    words: null,
  }));
}
const handoverOf = (
  summary: readonly ReportHandoverStatement[],
  commentary: string | null = null,
) => ({ summary, withheld: [], commentary });
const linesOf = (
  summary: readonly ReportHandoverStatement[],
  results: readonly ReportResult[],
) =>
  projectReportHandover(handoverOf(summary), results).summary?.statements.map(
    ({ text }) => text,
  );

describe("generating a summary", () => {
  it("writes each line from the reader's own figures and links its evidence", () => {
    const results = [
      backlogResult(COUNT, "backlog_count"),
      backlogResult(HOURS, "backlog_hours"),
      pmResult([cycle(1, "on_time"), cycle(2, "late"), cycle(3, "paused")]),
    ];
    const shown = projectReportHandover(
      handoverOf(picked(results, 1, 2, 3, 4)),
      results,
    );
    assert.equal(shown.summary?.label, "Drafted by Hum");
    assert.deepEqual(
      shown.summary?.statements.map(({ text }) => text),
      [
        "Backlog: 3 work orders",
        "Backlog labour hours: 4.0 h, 1 missing estimate",
        "PM compliance, 23 Nov 2026 to 22 Dec 2026: 50% of 2 due cycles on time",
        "Backlog · P1: 1 work order",
      ],
    );
    assert.partialDeepStrictEqual(shown.summary?.statements[3], {
      chart: COUNT,
      group: { key: "1" },
      unit: "work_orders",
      figure: { value: 1, records: 1, counted: 1 },
      as_of: "2026-12-22T08:00:00.000Z",
      decision: "drafted",
    });
    assert.deepEqual(shown.withheld, []);
  });

  it("says a figure covers only part of the site", () => {
    const results = [
      backlogResult(COUNT, "backlog_count", { asset: FILLER, title: "Line 3" }),
    ];
    assert.deepEqual(linesOf(picked(results, 1), results), [
      "Line 3 (filtered): 2 work orders",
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

  it("refuses an answer with a word, a number or a reference of its own", () => {
    const results = [backlogResult(COUNT, "backlog_count")];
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
      assert.equal(readHandoverAnswer(answer, results), null);
    assert.deepEqual(readHandoverAnswer({ figures: [] }, results), []);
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
  const reworded = (words: string) =>
    picked(results, 1).map((each) => ({
      ...each,
      decision: "edited" as const,
      words,
    }));

  it("keeps Hum's name and figure inside a person's own wording", () => {
    const shown = projectReportHandover(
      handoverOf(reworded("{name} still has {figure} waiting.")),
      results,
    );
    assert.partialDeepStrictEqual(shown.summary?.statements[0], {
      text: "Line 3 still has 3 work orders waiting.",
      decision: "edited",
    });
  });

  it("never reads a slot out of a chart's title", () => {
    const titled = [
      backlogResult(COUNT, "backlog_count", { title: "Line {figure}" }),
    ];
    const [line] = picked(titled, 1);
    assert.ok(line);
    const words = "{name} has {figure}";
    assert.deepEqual(linesOf([{ ...line, decision: "edited", words }], titled), [
      "Line {figure} has 3 work orders",
    ]);
  });

  it("withholds wording that drops the figure or states another value", () => {
    for (const [words, problem] of [
      ["{name} is quiet.", "figure_missing"],
      ["{figure} and {figure}", "figure_missing"],
      ["Fell by 7 to {figure}", "unsupported_figure"],
      ["Fell by 3.5 to {figure}", "unsupported_figure"],
      ["Shift ٧ has {figure}", "unsupported_figure"],
      ["Backlog{figure}", "unsupported_figure"],
      ["Backlog is -{figure}", "unsupported_figure"],
      ["{figure}{name}", "unsupported_figure"],
      // The name's own digits, typed as a value.
      ["Line 3 has {figure}", "unsupported_figure"],
      ["{name} had 3 failures, {figure}", "unsupported_figure"],
      // Values written as words.
      ["{name} fell by seven to {figure}", "unsupported_figure"],
      ["{name} has Twenty-One late, {figure}", "unsupported_figure"],
      ["{name} is fortyfive over, {figure}", "unsupported_figure"],
      ["{name} doubled to {figure}", "unsupported_figure"],
      ["Two dozens more than {figure}", "unsupported_figure"],
      ["{name} is at minus {figure}", "unsupported_figure"],
      ["{name} has {figure} hundred", "unsupported_figure"],
      ["{name} fell by se\u200bven to {figure}", "unsupported_figure"],
    ] as const) {
      assert.equal(handoverWordsProblem(words), problem, words);
      assert.deepEqual(
        projectReportHandover(handoverOf(reworded(words)), results),
        {
          summary: null,
          withheld: [
            { id: LINE, chart: COUNT, group: null, reason: "wording" },
          ],
          commentary: null,
        },
      );
    }
    for (const words of [
      "{name} still has {figure}, often after someone phones.",
      "Tonight’s weight: {figure}.",
    ])
      assert.equal(handoverWordsProblem(words), null, words);
  });

  it("tells checked figures from commentary nobody checked", () => {
    const text = "7 people short, two sick.";
    const shown = projectReportHandover(
      handoverOf(picked(results, 1), text),
      results,
    );
    assert.equal(shown.summary?.source, "report");
    assert.deepEqual(shown.commentary, {
      source: "person",
      label: "Commentary, not checked against the report",
      text,
    });
    assert.doesNotMatch(JSON.stringify(shown.summary), /short|sick/);
    assert.deepEqual(projectReportHandover(handoverOf([], text), []), {
      summary: null,
      withheld: [],
      commentary: shown.commentary,
    });
  });

  it("discards every line, the withheld ones too", () => {
    const both = [...results, backlogResult(HOURS, "backlog_hours")];
    const checked = checkReportHandover(
      handoverOf(picked(both, 1, 2), "Two short."),
      results,
    );
    assert.deepEqual(
      [checked.summary.length, checked.withheld.length],
      [1, 1],
    );
    assert.deepEqual(discardHandoverSummary(checked), [
      { line: LINE, decision: "rejected", words: null },
      { line: id(501), decision: "rejected", words: null },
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

  it("withholds a line once its filter changes, even at the same value", () => {
    const all = ORDERS.map((each) => ({ ...each, asset: order(1).asset }));
    const whole = [backlogResult(COUNT, "backlog_count", { orders: all })];
    const filtered = [
      backlogResult(COUNT, "backlog_count", { orders: all, asset: FILLER }),
    ];
    assert.deepEqual(
      projectReportHandover(handoverOf(picked(whole, 1)), filtered),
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
        projectReportHandover(handoverOf(summary), after),
        outdated,
      );
  });

  it("drops a withheld line's old value and wording", () => {
    const edited = summary.map((each) => ({
      ...each,
      decision: "edited" as const,
      words: "Was {figure}",
    }));
    const checked = checkReportHandover(handoverOf(edited), []);
    assert.deepEqual(checked, {
      summary: [],
      withheld: outdated.withheld,
      commentary: null,
    });
    assert.deepEqual(
      checkReportHandover(handoverOf(edited), null).withheld.map(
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
      [pmResult(cycles, days)],
    );
    assert.deepEqual(withheld, [
      { id: LINE, chart: PM, group: null, reason: "outdated" },
    ]);
  });

  it("keeps the lines that still hold, on a cut page too", () => {
    const hours = backlogResult(HOURS, "backlog_hours");
    const shown = projectReportHandover(
      handoverOf(picked([...before, hours], 1, 2)),
      [firstReportPage(backlogResult(COUNT, "backlog_count"), 1)],
    );
    assert.deepEqual(
      shown.summary?.statements.map(({ text }) => text),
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
  const edit = { line: LINE, decision: "edited", words: "Now {figure}" };
  const save = {
    report_id: null,
    run: id(700),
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
      { summary: [{ ...first, words: "Now {figure}" }] },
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

  it("refuses a save with a value, or a figure, of its own", () => {
    for (const over of [
      { commentary: "a\u0000b" },
      { commentary: "x".repeat(2001) },
      { summary: [first] },
      { decisions: [edit, edit] },
      { decisions: [{ ...edit, words: null }] },
      { decisions: [{ ...edit, words: "Now seven, was {figure}" }] },
      { decisions: [{ ...edit, words: "Backlog fell to 7" }] },
      { decisions: [{ ...edit, decision: "confirmed" }] },
      { decisions: [{ ...edit, decision: "drafted", words: null }] },
      { decisions: [{ ...edit, basis: "[]" }] },
      { run: null },
    ])
      assert.throws(
        () => parseSaveReportHandover({ ...save, ...over }),
        ReportProblem,
      );
    const reject = { line: LINE, decision: "rejected", words: null };
    const offline = { ...save, run: null, decisions: [reject] };
    assert.deepEqual(parseSaveReportHandover(offline), offline);
  });
});
