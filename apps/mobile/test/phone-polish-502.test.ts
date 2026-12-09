import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { emptyPlan, type SiteShift } from "@hum/session";
import { metaLine, metaStacks, planViewOf } from "../src/work-orders/model.ts";
import { todaySummaryParts } from "../src/work-orders/today.ts";

// Phone polish from iPhone batch 5 (#502).

const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), "utf8");

const LONG = "Packaging Hall preventive maintenance day shift";
const shift = {
  id: "shift-day",
  site_id: "site",
  name: LONG,
  start_time: "06:00",
  end_time: "14:00",
  rotation_kind: "weekly",
  days_of_week: [1, 2, 3, 4, 5],
  cycle_pattern: null,
} as unknown as SiteShift;

describe("phone polish from iPhone batch 5 (#502)", () => {
  it("stacks Today's summary at accessibility sizes, so no line ends on a dot", () => {
    const parts = todaySummaryParts({
      day: "2026-12-08",
      shift: LONG,
      crew: "Crew A",
      count: 3,
      hours: 4.5,
    });
    assert.deepEqual(parts, ["Tue 8 Dec", LONG, "Crew A", "3 jobs, 4.5 h"]);
    assert.equal(
      metaLine(parts, false),
      `Tue 8 Dec · ${LONG} · Crew A · 3 jobs, 4.5 h`,
    );
    const large = metaLine(parts, true);
    assert.deepEqual(large.split("\n"), parts);
    assert.ok(!large.includes("·"));
    assert.deepEqual(
      todaySummaryParts({ day: "2026-12-08", count: 1, hours: 0 }),
      ["Tue 8 Dec", "1 job"],
    );
    assert.deepEqual(todaySummaryParts({ day: "2026-12-08", count: 0 }), [
      "Tue 8 Dec",
    ]);
    const screen = read("../src/work-orders/TodayScreen.tsx");
    assert.match(screen, /const summary = todaySummaryParts\(/);
    assert.match(screen, /<MetaLine\s+parts=\{summary\}/);
  });

  it("stacks a meta line at standard size too, once the joined line wraps (Ink, #509)", () => {
    // Scale 1.0: not large. Unmeasured or one line keeps the dots.
    assert.equal(metaStacks(false, null), false);
    assert.equal(metaStacks(false, 1), false);
    // A long shift on a 390 pt phone wraps the joined line: stack it.
    assert.equal(metaStacks(false, 2), true);
    // Accessibility sizes always stack, measured or not.
    assert.equal(metaStacks(true, null), true);
    assert.equal(metaStacks(true, 1), true);
    const meta = read("../src/work-orders/MetaLine.tsx");
    assert.match(meta, /metaStacks\(fontScale >= largeTextScale, lines\)/);
    // Measures only the joined text, and again when the text changes.
    assert.match(meta, /measured\?\.text === joined \? measured\.lines : null/);
    assert.match(meta, /stacked\s+\? undefined/);
    assert.match(meta, /accessibilityLabel=\{spokenParts\(parts\)\}/);
    assert.match(meta, /\{metaLine\(parts, stacked\)\}/);
  });

  it("gives a work order's Day and shift as two values, to the screen reader too", () => {
    const view = planViewOf(
      {
        ...emptyPlan,
        scheduled_day: "2026-12-08",
        scheduled_shift_id: shift.id,
        estimated_hours: null,
        status: "planned",
      },
      { shifts: [shift], crews: [], people: [] },
      true,
    );
    assert.equal(view.dayShift, `Tue 8 Dec · ${LONG}`);
    assert.deepEqual(view.dayShiftParts, ["Tue 8 Dec", LONG]);
    const unscheduled = planViewOf(
      { ...emptyPlan, estimated_hours: null, status: "open" },
      { shifts: [shift], crews: [], people: [] },
      true,
    );
    assert.deepEqual(unscheduled.dayShiftParts, [unscheduled.dayShift]);
    // DESIGN.md *Screen-reader text for Day and shift* (#508): one label,
    // two values, no `·` and no en dash.
    assert.equal(
      view.daySpoken,
      `Day, Tue 8 Dec. Shift, ${LONG}, 06:00 to 14:00, start time not set.`,
    );
    assert.equal(unscheduled.daySpoken, "Day and shift, Not scheduled yet.");
    for (const spoken of [view.daySpoken, unscheduled.daySpoken]) {
      assert.ok(!/[·–]/.test(spoken), spoken);
    }
    const screen = read("../src/work-orders/WorkOrdersScreen.tsx");
    const day = screen.slice(
      screen.indexOf('key="day"'),
      screen.indexOf('key="duration"'),
    );
    assert.match(day, /parts=\{plan\.dayShiftParts\}/);
    assert.match(day, /spoken=\{plan\.daySpoken\}/);
    const fact = screen.slice(screen.indexOf("function Fact("));
    const body = fact.slice(0, fact.indexOf("\n}\n"));
    assert.match(body, /<MetaLine\s+parts=\{parts\}/);
    // The label, value and hours line are one stop, read as `spoken`.
    assert.match(body, /accessible=\{spoken !== undefined\}/);
    assert.match(body, /accessibilityLabel=\{spokenText\(spoken\)\}/);
  });

  it("keeps a hold sheet's Cancel on screen at accessibility sizes", () => {
    const hold = read("../src/work-orders/HoldSection.tsx");
    assert.equal([...hold.matchAll(/<SheetHeader\b/g)].length, 2);
    // The one sheet header lives with the bars (#655).
    const ui = read("../src/sites/ui.tsx");
    const header = ui.slice(ui.indexOf("export function SheetHeader("));
    const body = header.slice(0, header.indexOf("\n}\n"));
    assert.match(body, /fontScale >= largeTextScale/);
    assert.match(body, /large && styles\.sheetHeaderStacked/);
    // Stacked, the title takes the full width; in one row it stays centred.
    assert.match(
      body,
      /style=\{\[styles\.sheetHeaderTitle, large && styles\.sheetHeaderTitleStacked\]\}/,
    );
    // Trailing on its own row: TextButton's own alignSelf beats alignItems.
    assert.match(body, /align=\{large \? "end" : "center"\}/);
    const styles = ui.slice(ui.indexOf("  sheetHeaderStacked: {"));
    assert.match(
      styles.slice(0, styles.indexOf("},")),
      /flexDirection: "column-reverse"/,
    );
    const title = ui.slice(ui.indexOf("  sheetHeaderTitle: {"));
    assert.match(title.slice(0, title.indexOf("},")), /flexShrink: 1/);
  });
});
