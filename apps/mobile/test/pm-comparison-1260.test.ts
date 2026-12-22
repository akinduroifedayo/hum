import assert from "node:assert/strict";
import { it, mock } from "node:test";
import * as session from "@hum/session";
import * as comparisonCopy from "../src/pm-compliance/comparison-copy.ts";
import * as copy from "../src/pm-compliance/copy.ts";
import * as marks from "../src/pm-compliance/trend-marks.ts";
import { type Drawn, h, mount, type World } from "./render-bar.ts";

const stub = (name: string) =>
  ({
    [name]: (props: Record<string, unknown>) =>
      h("View", { children: props.children ?? [] }),
  })[name];
const extra = {
  ...session,
  ...copy,
  ...comparisonCopy,
  ...marks,
  Section: stub("Section"),
  InfoRow: stub("InfoRow"),
  Svg: () => h("View"),
  Path: "Path",
  Circle: "Circle",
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
  )
    .show(() => ({ value, comparison: { ...comparison, ...over }, onOpen }))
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
    const rows = named(show(platform, {}, onOpen), "InfoRow").slice(3);
    assert.deepEqual(
      rows.map((r) => [r.detail, r.value, r.plain]),
      [
        ["2 of 2 on time", "100%", false],
        ["No cycles due", undefined, true],
        ["2 of 3 on time", "67%", false],
        ["0 of 1 on time", "0%", false],
        ["3 of 3 on time", "100%", false],
        ["No cycles due", undefined, true],
      ],
    );
    for (const row of rows) (row.onPress as (() => void) | undefined)?.();
    assert.deepEqual(
      onOpen.mock.calls.map((call) => call.arguments[0].from),
      ["2026-12-04", "2026-12-06", "2026-12-01", "2026-12-02"],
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

it("hides the drawn lines from a screen reader, and draws none without two points", () => {
  const lines = (drawn: Drawn) => named(drawn, "TrendLines").length;
  const drawn = show("ios");
  assert.equal(lines(drawn), 1);
  const hidden = drawn.parts.find(
    (p) => p.type === "View" && p.props.accessibilityElementsHidden === true,
  );
  assert.equal(hidden?.props.importantForAccessibility, "no-hide-descendants");
  const quiet = comparison.trend.current.map((s) => ({
    ...s,
    due: 0,
    on_time: 0,
  }));
  assert.equal(
    lines(show("ios", { trend: { current: quiet, previous: quiet } })),
    0,
  );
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
