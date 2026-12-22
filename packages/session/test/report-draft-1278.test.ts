import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  AI_FEATURES,
  type DraftLocation,
  filterReportChart,
  groupReportChart,
  isReportBacklogChart,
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
  reportDraftPlace,
  reportDraftReply,
  reportMeasureLabel,
  reportRecordFilters,
  reportReliabilityResult,
  reportTemplateOf,
} from "../src/index.ts";
import { SessionViewError } from "../src/parse.ts";
import type { ReportWidgetDates } from "../src/report-period.ts";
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
  place: null as DraftLocation | null,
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

  it("never drops the equipment for a measure that can't keep it", () => {
    const cost = reply(asking("Pumps by cost"), {
      kind: "draft",
      changes: { measure: "cost_total", equipment_type: "Pump" },
    });
    assert.deepEqual(cost, {
      kind: "ask",
      about: "measure",
      choices: RELIABILITY,
    });
  });
});

describe("dates a report keeps (#1269)", () => {
  const NOVEMBER = {
    kind: "fixed",
    from: "2026-11-01",
    to: "2026-11-30",
  } as const;
  const shared = {
    period: { kind: "to_date", unit: "month" },
    comparison: { kind: "full_previous" },
  } as const;
  const backlogOn = (dates: ReportWidgetDates | null) => {
    const chart = newReportChart(id(8), "backlog_count");
    assert.ok(isReportBacklogChart(chart));
    return { ...chart, dates };
  };
  const november = backlogOn({
    kind: "own",
    dates: { period: NOVEMBER, comparison: { kind: "full_previous" } },
  });
  const datesSaid = (made: ReturnType<typeof draft>) => made.assumptions[1];

  it("drafts Backlog at the close of the dates asked for", () => {
    const made = draft(asking("Backlog last month"), {
      measure: "backlog_count",
      dates: { kind: "previous", unit: "month" },
    });
    assert.deepEqual(made.chart.dates, {
      kind: "own",
      dates: { period: NOVEMBER, comparison: { kind: "none" } },
    });
    assert.deepEqual(datesSaid(made), {
      kind: "dates",
      from: NOVEMBER.from,
      to: NOVEMBER.to,
    });
  });

  it("keeps a historical Backlog chart's period and comparison", () => {
    const table = draft(asking("As a table", { chart: november }), {
      presentation: "table",
    });
    assert.deepEqual(table.chart, { ...november, presentation: "table" });

    const october = draft(asking("October instead", { chart: november }), {
      dates: { kind: "fixed", from: "2026-10-01", to: "2026-10-31" },
    });
    assert.deepEqual(october.chart.dates, {
      kind: "own",
      dates: {
        period: { kind: "fixed", from: "2026-10-01", to: "2026-10-31" },
        comparison: { kind: "full_previous" },
      },
    });
  });

  it("carries historical dates to and from Backlog, and says what is lost", () => {
    const compliance = draft(asking("Show compliance", { chart: november }), {
      measure: "pm_compliance",
    });
    assert.deepEqual(compliance.chart.dates, NOVEMBER);
    assert.ok(compliance.assumptions.some(({ kind }) => kind === "dropped"));

    const back = draft(asking("Backlog", { chart: compliance.chart }), {
      measure: "backlog_count",
    });
    assert.deepEqual(back.chart.dates, {
      kind: "own",
      dates: { period: NOVEMBER, comparison: { kind: "none" } },
    });
    assert.ok(back.assumptions.every(({ kind }) => kind !== "dropped"));
  });

  it("refines a dated chart that has a moving period of its own", () => {
    const own = { kind: "own", dates: shared } as const;
    const chart = {
      ...newReportChart(id(8), "pm_compliance"),
      dates: own,
    } as ReportChart;
    const made = draft(asking("As a table", { chart }), {
      presentation: "table",
    });
    assert.deepEqual(made.chart, { ...chart, presentation: "table" });
    assert.deepEqual(datesSaid(made), {
      kind: "moving",
      from: "2026-12-01",
      to: "2026-12-22",
    });
    assert.ok(made.assumptions.every(({ kind }) => kind !== "dropped"));
  });

  it("starts a chart on the report's shared dates and leaves them shared", () => {
    const made = draft(asking("Pump downtime", { dates: shared }), {
      measure: "downtime",
      equipment_type: "Pump",
    });
    assert.deepEqual(made.chart.dates, { kind: "inherit" });
    const said = datesSaid(made);
    assert.ok(said);
    assert.deepEqual(said, {
      kind: "shared",
      from: "2026-12-01",
      to: "2026-12-22",
    });
    assert.match(reportDraftAssumptionText(said), /1 Dec 2026.*22 Dec 2026/);

    const ask = asking("As a table", { chart: made.chart, dates: shared });
    assert.deepEqual(parseReportDraftAsk(wired(ask)), ask);
    assert.deepEqual(draft(ask, { presentation: "table" }).chart, {
      ...made.chart,
      presentation: "table",
    });
    const { dates: _, ...alone } = ask;
    assert.throws(() => parseReportDraftAsk(wired(alone)), SessionViewError);
  });

  it("follows the shared dates when a Backlog chart becomes a dated one", () => {
    for (const dates of [null, { kind: "inherit" } as const]) {
      const made = draft(
        asking("Show downtime", { chart: backlogOn(dates), dates: shared }),
        { measure: "downtime" },
      );
      assert.deepEqual(made.chart.dates, { kind: "inherit" });
    }
    const live = draft(
      asking("Show downtime", {
        chart: backlogOn({ kind: "live" }),
        dates: shared,
      }),
      { measure: "downtime" },
    );
    assert.deepEqual(datesSaid(live), {
      kind: "days",
      days: 30,
      chosen: false,
    });
  });

  it("tells live Backlog from Backlog on the shared or a moving period", () => {
    const table = (dates: ReportWidgetDates | null) =>
      datesSaid(
        draft(
          asking("As a table", { chart: backlogOn(dates), dates: shared }),
          { presentation: "table" },
        ),
      )?.kind;
    assert.equal(table(null), "shared");
    assert.equal(table({ kind: "live" }), "now");
    assert.equal(table({ kind: "own", dates: shared }), "moving");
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
    assert.ok(next.assumptions.some(({ kind }) => kind === "all_equipment"));
  });

  it("asks before moving to equipment the author never named", () => {
    const { chart } = pumps();
    const changes = { presentation: "table", equipment_type: "Motor" };
    assert.deepEqual(
      reply(asking("As a table", { chart }), { kind: "draft", changes }),
      { kind: "ask", about: "equipment", choices: [MOTOR, PUMP] },
    );
    const named = draft(asking("Motors, as a table", { chart }), changes);
    assert.deepEqual(reportRecordFilters(named.chart), [
      { field: "asset_type", id: MOTOR.id },
    ]);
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

describe("the location an author names", () => {
  const place = (
    n: number,
    name: string,
    parent: DraftLocation | null = null,
    live = true,
  ): DraftLocation => ({
    id: id(n),
    name,
    code: `LOC-${String(n).padStart(4, "0")}`,
    parent_id: parent?.id ?? null,
    live,
  });
  const PACKAGING = place(20, "Packaging");
  const FILLING = place(21, "Filling");
  const LINE_3 = place(22, "Line 3", PACKAGING);
  const LINE_4 = place(23, "Line 4", PACKAGING);
  const PACKAGING_DOCK = place(24, "Dock", PACKAGING);
  const FILLING_DOCK = place(25, "Dock", FILLING);
  const ANNEX = place(26, "Line 3 Annex", FILLING);
  const OLD_STORE = place(27, "Old store", null, false);
  const L8 = place(28, "L8", FILLING);
  const places = [
    PACKAGING,
    FILLING,
    LINE_3,
    LINE_4,
    PACKAGING_DOCK,
    FILLING_DOCK,
    ANNEX,
    OLD_STORE,
    L8,
  ];
  const placeOf = (
    ask: ReportDraftAsk,
    equipment = context.equipment,
  ): string | null => {
    const found = reportDraftPlace(ask, { places, equipment });
    return typeof found === "string" ? found : (found.place?.id ?? null);
  };
  const onLine3 = filterReportChart(newReportChart(id(8), "backlog_count"), {
    location: LINE_3.id,
  });

  it("finds one the site has, by name, code or the place it is in", () => {
    for (const [words, wanted] of [
      ["Show Line 3 backlog by priority", LINE_3],
      ["backlog on line  3, last 30 days", LINE_3],
      ["Line 3’s backlog", LINE_3],
      ["Backlog at LOC-0023", LINE_4],
      ["Line 3 Annex backlog", ANNEX],
      ["Backlog in Packaging › Line 3", LINE_3],
      ["Filling dock backlog", FILLING_DOCK],
      ["L8 backlog", L8],
    ] as const)
      assert.equal(placeOf(asking(words)), wanted.id, words);
    for (const words of [
      "Backlog by priority",
      "Backlog as a line chart for 30 days",
      "Outline 3 ideas",
    ])
      assert.equal(placeOf(asking(words)), null, words);
  });

  it("never guesses when the place is missing, removed or unclear", () => {
    for (const words of [
      "Line 7 backlog",
      "Line 3B backlog",
      "Line 3-B backlog",
      "Line B backlog",
      "L7 backlog",
      "LOC-0099 backlog",
      "Hall 2 backlog",
      "Old store backlog",
      "Line 3 and Line 7 backlog",
    ])
      assert.equal(placeOf(asking(words)), "missing", words);
    for (const words of [
      "Dock backlog",
      "Line 3 and Line 4 backlog",
      "Line 3 and 4 backlog",
      "Lines 3 & 4 backlog",
      "Backlog except for Line 3",
      "Backlog with Line 3 excluded",
      "Remove the Line 3 filter",
    ])
      assert.equal(placeOf(asking(words)), "unclear", words);
  });

  it("refuses a location phrase it can't match, however it is worded", () => {
    for (const words of [
      "Show backlog by priority in location Missing Dock",
      "Show backlog by priority for Room Blue",
      "Show backlog by priority for Line CC",
      "Show backlog by priority in Warehouse East",
      "Show backlog in the dockside store",
      "Show loading ramp backlog by priority",
      "Show old packaging backlog",
      "Don’t show the backlog for Line 3",
      "Warehouse East backlog",
      "Backlog in A by priority",
      "Backlog for the other site",
      "Backlog by location Missing Dock",
      "Line 3 and dockside backlog",
      "Packaging warehouse backlog",
    ])
      assert.equal(placeOf(asking(words)), "unclear", words);
  });

  it("reads places together only as a path, never as a choice or a range", () => {
    for (const words of [
      "Show backlog in Packaging or Line 3",
      "Show backlog in Packaging and Line 3",
      "Show backlog from Packaging to Line 3",
      "Show backlog between Packaging and Line 3",
      "Packaging backlog, or maybe Line 3",
    ])
      assert.equal(placeOf(asking(words)), "unclear", words);
    for (const words of [
      "Backlog in Packaging > Line 3",
      "Backlog in Packaging/Line 3",
      "Packaging Line 3 backlog",
      "Packaging’s Line 3 backlog",
      "Backlog for Line 3 in Packaging",
      "Backlog on Line 3 (Packaging) by priority",
      "Backlog at Line 3, Packaging",
      "Show LOC-0022 Line 3 backlog",
    ])
      assert.equal(placeOf(asking(words)), LINE_3.id, words);
  });

  it("refuses to leave out part of a place", () => {
    for (const words of [
      "Show backlog in Line 3, excluding its child locations",
      "Show backlog in Line 3 without its children",
      "Show backlog in Line 3 but not the annex",
      "Show backlog for Line 3 itself",
      "Show backlog in Line 3 with child locations left out",
    ])
      assert.equal(placeOf(asking(words)), "unclear", words);
  });

  it("refuses to take a chart's location away, and keeps it for other changes", () => {
    const refine = (words: string) =>
      placeOf(asking(words, { chart: onLine3 }));
    for (const words of [
      "Show all locations instead",
      "Remove location filter",
      "Remove the filter",
      "Clear all filters",
      "Use backlog hours without any location filter",
      "Show the whole site",
      "Show everything instead",
      "Show backlog everywhere",
      "Switch to dockside",
      "Use dockside instead",
    ])
      assert.equal(refine(words), "unclear", words);
    for (const words of [
      "Use backlog hours",
      "Use backlog hours instead of the count",
      "Show it as a table",
      "Show it as a bar chart, not a table",
      "Sort by priority in descending order",
      "Group by location",
      "Only the last 30 days",
      "Backlog from 1 October to 31 October 2026",
      "Backlog in November instead",
      "Remove the pump filter",
      "Remove the title",
    ])
      assert.equal(refine(words), LINE_3.id, words);
  });

  it("takes the whole site only when no location is in play", () => {
    for (const words of [
      "Show backlog for the whole site",
      "Site-wide backlog by priority",
      "Backlog by location",
    ])
      assert.equal(placeOf(asking(words)), null, words);
    const earlier = ["Show Line 4 backlog"];
    assert.equal(placeOf(asking("For the whole site", { earlier })), "unclear");
  });

  it("keeps to what earlier words named while Hum's question is open", () => {
    const unread = ["Show the worst jobs in Missing Dock"];
    assert.equal(
      placeOf(asking("By priority", { earlier: unread })),
      "unclear",
    );
    assert.equal(
      placeOf(asking("Line 3 instead", { earlier: unread })),
      LINE_3.id,
    );

    const earlier = ["Show Line 3 backlog", "Show Line 4 downtime"];
    const answered = asking("Backlog hours", { chart: onLine3, earlier });
    assert.equal(placeOf(answered), LINE_3.id);
    assert.equal(placeOf({ ...answered, pending: 1 }), LINE_4.id);
    assert.equal(
      placeOf(
        asking("Backlog hours", {
          chart: onLine3,
          earlier: unread,
          pending: 1,
        }),
      ),
      "unclear",
    );
  });

  it("doesn't read a place in a longer equipment type's name", () => {
    const machine = { id: id(30), name: "Packaging machine" };
    const ask = asking("Packaging machines by downtime");
    assert.equal(placeOf(ask, [machine]), null);
    assert.equal(placeOf(ask), PACKAGING.id);
  });

  it("takes plain words around a measure, but no unknown place beside them", () => {
    for (const words of [
      "I'd like backlog by priority",
      "Show a simple backlog chart",
      "Show backlog at a glance",
    ])
      assert.equal(placeOf(asking(words)), null, words);
    for (const words of [
      "I'd like dockside backlog",
      "Show a simple backlog chart for dockside",
    ])
      assert.equal(placeOf(asking(words)), "unclear", words);
  });

  it("refuses an unknown name with a number, wherever it stands", () => {
    for (const words of [
      "show dockside 2 backlog",
      "show dockSide2 backlog",
      "show dockside 2 and 3 backlog",
      "show dockside 2 current backlog",
      "dockside 2 by backlog",
      "show dockside2 by backlog",
      "show backlog dockside 2",
      "show backlog dockside2 by priority",
      "show backlog dockside 2b by priority",
      "show backlog dockside 2 as a table",
      "show backlog dockside 2 last 30 days",
      "show backlog for dockside 2",
    ])
      assert.equal(placeOf(asking(words)), "unclear", words);
  });

  it("keeps numbers in durations, dates, priorities and counts", () => {
    for (const words of [
      "show backlog by priority",
      "show last 30 days backlog",
      "show backlog over 30 days",
      "show backlog over 1.5 hours",
      "show backlog over 30d",
      "show backlog ending 31 december",
      "show backlog ending 2nd october 2026",
      "show backlog trending 2026",
      "show backlog from 2026-10-01 to 2026-10-31",
      "show q3 2026 backlog",
      "show priority 1 backlog",
      "show backlog for priority p1",
      "show top 5 backlog",
    ])
      assert.equal(placeOf(asking(words)), null, words);
  });

  it("finds one place among thousands, and refuses one the site lacks", () => {
    const areas = Array.from({ length: 10_000 }, (_, i) => ({
      ...place(i + 1, `Area ${i + 1}`),
      code: `AR-${i + 1}`,
    }));
    const inAreas = (request: string, earlier: string[] = []) => {
      const found = reportDraftPlace(asking(request, { earlier }), {
        places: areas,
        equipment: context.equipment,
      });
      return typeof found === "string" ? found : (found.place?.name ?? null);
    };
    assert.equal(inAreas("Show area 7777 backlog"), "Area 7777");
    assert.equal(inAreas("Backlog at ar-10000"), "Area 10000");
    assert.equal(inAreas("Area 12 (AR-12) backlog"), "Area 12");
    assert.equal(inAreas("Area 10001 backlog"), "missing");
    assert.equal(inAreas("Backlog at AR-10001"), "missing");
    assert.equal(inAreas("Area 1 and Area 2 backlog"), "unclear");
    for (const words of ["Dockside 2", "dockside 2", "dockSide 2", "dockside2"])
      assert.equal(inAreas(`Show ${words} backlog`), "unclear", words);
    assert.equal(inAreas("show bottling hall backlog"), "unclear");
    assert.equal(inAreas("show backlog by priority"), null);
    const turns = Array.from({ length: 19 }, () => "Show it as a table");
    assert.equal(inAreas("By priority", turns), null);
    assert.equal(
      inAreas("By priority", ["Area 9999 backlog", ...turns]),
      "Area 9999",
    );
    assert.equal(
      inAreas("By priority", ["AR-10001 backlog", ...turns]),
      "missing",
    );
  });

  it("tells thousands of places with one name apart only by more words", () => {
    const docks = Array.from({ length: 10_000 }, (_, i) =>
      place(1000 + i, "Dock"),
    );
    const inDocks = (request: string) =>
      reportDraftPlace(asking(request), {
        places: docks,
        equipment: context.equipment,
      });
    assert.equal(inDocks("Dock backlog"), "unclear");
    assert.deepEqual(inDocks("LOC-5000 Dock backlog"), { place: docks[4000] });
  });

  it("matches a name's case, marks and numbers as written", () => {
    const named = (request: string, ...names: string[]) => {
      const found = reportDraftPlace(asking(request), {
        places: names.map((name, i) => place(40 + i, name)),
        equipment: context.equipment,
      });
      return typeof found === "string" ? found : (found.place?.name ?? null);
    };
    assert.equal(named("Show it as a table", "IT"), null);
    assert.equal(named("IT backlog", "IT"), "IT");
    assert.equal(named("ÖLRAUM backlog", "Ölraum"), "Ölraum");
    assert.equal(named("Store (east) backlog", "Store (East)"), "Store (East)");
    assert.equal(named("B1-2 backlog", "B1-2"), "B1-2");
    assert.equal(named("B1-7 backlog", "B1-2"), "missing");
  });

  it("asks only about the equipment named among thousands of types", () => {
    const types = Array.from({ length: 10_000 }, (_, i) => ({
      id: id(1000 + i),
      name: `Type ${i + 1}`,
    }));
    const earlier = Array.from({ length: 19 }, () => "Show it as a table");
    assert.deepEqual(
      reportDraftReply(
        asking("By downtime", { earlier: ["Type 4321 stops", ...earlier] }),
        { kind: "draft", changes: { measure: "downtime" } },
        { ...context, equipment: types },
      ),
      { kind: "ask", about: "equipment", choices: [types[4320]] },
    );
  });

  it("keeps the chart's own until the author names another", () => {
    const earlier = ["Show Line 4 backlog"];
    assert.equal(placeOf(asking("By priority", { earlier })), LINE_4.id);
    assert.equal(placeOf(asking("Line 3 instead", { earlier })), LINE_3.id);
    const refine = (words: string) =>
      placeOf(asking(words, { chart: onLine3, earlier }));
    assert.equal(refine("Use backlog hours"), LINE_3.id);
    assert.equal(refine("Show Line 4"), LINE_4.id);
    assert.equal(refine("Show Line 7"), "missing");
  });

  it("asks for another measure, or refuses a formula, over a wider answer", () => {
    const here = { ...context, place: LINE_3 };
    const downtime = reportDraftReply(
      asking("Line 3 downtime"),
      { kind: "draft", changes: { measure: "downtime" } },
      here,
    );
    assert.ok(downtime.kind === "ask" && downtime.about === "measure");
    assert.ok(downtime.choices.includes("backlog_count"));
    assert.ok(!downtime.choices.includes("downtime"));
    assert.deepEqual(
      reportDraftReply(
        asking("What share of Line 3 is late?", {
          chart: newReportChart(id(8), "pm_compliance"),
        }),
        { kind: "formula", name: "Late share", formula: {} },
        here,
      ),
      { kind: "none", reason: "unavailable" },
    );
  });

  it("filters the draft and says so", () => {
    const made = reportDraftReply(
      asking("Line 3 backlog"),
      { kind: "draft", changes: { measure: "backlog_count" } },
      { ...context, place: LINE_3 },
    );
    assert.deepEqual(parseReportDraftReply(wired(made)), made);
    assert.ok(made.kind === "draft");
    assert.deepEqual(reportRecordFilters(made.chart), [
      { field: "location", id: LINE_3.id },
    ]);
    const said = made.assumptions.map(reportDraftAssumptionText);
    assert.ok(said.includes("Only Line 3 and any location inside it."));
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
    const waiting = { ...ask, earlier: ["Worst pumps"], pending: 1 };
    assert.deepEqual(parseReportDraftAsk(wired(waiting)), waiting);
    for (const wrong of [
      { ...waiting, pending: 0 },
      { ...waiting, pending: 2 },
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
