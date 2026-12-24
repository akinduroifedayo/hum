import assert from "node:assert/strict";
import { it, mock } from "node:test";
import * as i18n from "@hum/i18n/mobile";
import * as session from "@hum/session";
import type { FigureRow } from "../src/charts/FigureRows.tsx";
import * as comparisonCopy from "../src/pm-compliance/comparison-copy.ts";
import * as copy from "../src/pm-compliance/copy.ts";
import * as historyCopy from "../src/pm-compliance/history-copy.ts";
import * as marks from "../src/pm-compliance/trend-marks.ts";
import { type Drawn, h, mount, type World } from "./render-bar.ts";

const stub = (name: string) =>
  ({
    [name]: (props: Record<string, unknown>) =>
      h("View", { children: props.children ?? [] }),
  })[name];
const extra = {
  ...i18n,
  ...session,
  ...copy,
  ...comparisonCopy,
  ...historyCopy,
  Section: stub("Section"),
  InfoRow: stub("InfoRow"),
  NothingRow: stub("NothingRow"),
  LineChart: stub("LineChart"),
  FigureRows: stub("FigureRows"),
};

const step = (from: string, to: string, due: number, on_time: number) => ({
  from,
  to,
  due,
  on_time,
});
const comparison: session.PmComplianceComparison = {
  previous: { ...step("2026-12-01", "2026-12-03", 4, 3), left_out: 2 },
  recorded_from: "2025-01-01",
  trend: {
    current: [
      step("2026-12-04", "2026-12-04", 2, 2),
      step("2026-12-05", "2026-12-05", 0, 0),
      step("2026-12-06", "2026-12-06", 3, 2),
    ],
    previous: [
      step("2026-12-01", "2026-12-01", 1, 0),
      step("2026-12-02", "2026-12-02", 3, 3),
      step("2026-12-03", "2026-12-03", 0, 0),
    ],
  },
};
const value = {
  range: { from: "2026-12-04", to: "2026-12-06", today: "2026-12-06" },
  site: { due: 5, left_out: 0, rate: 80, counts: { on_time: 4 } },
};

const named = (drawn: Drawn, name: string) =>
  drawn.parts
    .filter((p) => typeof p.type === "function" && p.type.name === name)
    .map((p) => p.props);

function show(
  platform: World["platform"],
  over: Partial<session.PmComplianceComparison> = {},
  onOpen: (period: session.PmCompliancePeriod) => void = () => {},
) {
  const drawn = mount(
    { platform, fontScale: 1, width: 390, sync: { kind: "synced" } as never },
    "pm-compliance/PeriodComparison.tsx",
    "PeriodComparison",
    extra,
    ["pm-compliance/PeriodFigures.tsx"],
  )
    .show(() => ({
      value,
      comparison: { ...comparison, ...over },
      target: null,
      onOpen,
    }))
    .at(-1);
  assert.ok(drawn);
  return drawn;
}

for (const platform of ["ios", "android"] as const) {
  it(`shows both periods' dates, rates and counts, and the change, on ${platform}`, () => {
    const rows = named(show(platform), "InfoRow");
    assert.deepEqual(
      rows.slice(0, 3).map((r) => [r.label, r.detail, r.value]),
      [
        ["This period", "4 Dec to 6 Dec 2026 · 4 of 5 on time", "80%"],
        [
          "Previous period",
          "1 Dec to 3 Dec 2026 · 3 of 4 on time · 2 left out",
          "75%",
        ],
        ["Up 5 percentage points", undefined, undefined],
      ],
    );
    assert.equal(rows[2]?.plain, true);
  });

  it(`reads every step of the trend as a row, and opens only counted ones, on ${platform}`, () => {
    const onOpen = mock.fn<(period: session.PmCompliancePeriod) => void>();
    const rows = named(show(platform, {}, onOpen), "FigureRows").flatMap(
      (table) => table.rows as FigureRow[],
    );
    assert.deepEqual(
      rows.map(({ date, figures }) => [date, figures]),
      [
        ["6 Dec so far", ["2", "1", "3", "67%"]],
        ["5 Dec", "No cycles due"],
        ["4 Dec", ["2", "0", "2", "100%"]],
        ["3 Dec", "No cycles due"],
        ["2 Dec", ["3", "0", "3", "100%"]],
        ["1 Dec", ["0", "1", "1", "0%"]],
      ],
    );
    assert.deepEqual(
      rows.filter(({ chosen }) => chosen).map(({ date }) => date),
      ["6 Dec so far", "3 Dec"],
    );
    for (const row of rows) row.onPress?.();
    assert.deepEqual(
      onOpen.mock.calls.map((call) => call.arguments[0].from),
      ["2026-12-06", "2026-12-04", "2026-12-02", "2026-12-01"],
    );
  });
}

it("says history is missing or partial instead of a change", () => {
  const said = (recorded_from: string | null) =>
    named(show("ios", { recorded_from }), "InfoRow")[2]?.label;
  assert.equal(
    said("2026-12-04"),
    "Hum has no PM records before 4 Dec 2026, so there is no change to show.",
  );
  assert.equal(
    said("2026-12-02"),
    "PM records start on 2 Dec 2026, partway through the previous period, so there is no change to show.",
  );
  assert.equal(
    said(null),
    "Hum has no PM records yet, so there is no change to show.",
  );
});

it("says each step of the lines to a screen reader, and draws none without two points", () => {
  const lines = (drawn: Drawn) => named(drawn, "TrendLines").length;
  const drawn = show("ios");
  assert.equal(lines(drawn), 1);
  const [chart] = named(drawn, "LineChart");
  assert.ok(chart);
  assert.deepEqual((chart.sayAt as (at: number) => string[])(1), [
    "5 Dec · No cycles due",
    "Previous period · 2 Dec · 3 of 3 on time · 100%",
  ]);
  const quiet = comparison.trend.current.map((s) => ({
    ...s,
    due: 0,
    on_time: 0,
  }));
  const nothing = show("ios", { trend: { current: quiet, previous: quiet } });
  assert.equal(lines(nothing), 0);
  // Each period says it once, not once a date.
  assert.deepEqual(
    named(nothing, "NothingRow").map(({ text }) => text),
    ["No PM cycles fell due", "No PM cycles fell due"],
  );
  assert.equal(named(nothing, "FigureRows").length, 0);
});

it("breaks the line at a step with nothing due", () => {
  assert.deepEqual(marks.trendMarks([100, 0, null, 50], 38, 108, 4), {
    dots: [
      { at: 0, x: 4, y: 4 },
      { at: 1, x: 14, y: 104 },
      { at: 3, x: 34, y: 54 },
    ],
    path: "M4 4L14 104M34 54",
  });
});
