import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { emptyPlan, type SiteShift } from "@hum/session";
import { metaLine, planViewOf } from "../src/work-orders/model.ts";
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
    assert.match(screen, /metaLine\(\s*todaySummaryParts\(/);
    assert.match(screen, /const large = fontScale >= largeTextScale;/);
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
    const screen = read("../src/work-orders/WorkOrdersScreen.tsx");
    const day = screen.slice(
      screen.indexOf('key="day"'),
      screen.indexOf('key="duration"'),
    );
    assert.match(day, /parts=\{plan\.dayShiftParts\}/);
    const fact = screen.slice(screen.indexOf("function Fact("));
    const body = fact.slice(0, fact.indexOf("\n}\n"));
    assert.match(body, /accessibilityLabel=\{parts\?\.join\(", "\)\}/);
    assert.match(body, /metaLine\(parts, large\)/);
  });

  it("keeps a hold sheet's Cancel on screen at accessibility sizes", () => {
    const hold = read("../src/work-orders/HoldSection.tsx");
    assert.equal([...hold.matchAll(/<SheetHeader\b/g)].length, 2);
    const header = hold.slice(hold.indexOf("function SheetHeader("));
    const body = header.slice(0, header.indexOf("\n}\n"));
    assert.match(body, /fontScale >= largeTextScale/);
    assert.match(body, /large && styles\.sheetHeaderStacked/);
    assert.match(body, /style=\{styles\.sheetTitle\}/);
    const styles = hold.slice(hold.indexOf("  sheetHeaderStacked: {"));
    assert.match(
      styles.slice(0, styles.indexOf("},")),
      /flexDirection: "column-reverse"/,
    );
    const title = hold.slice(hold.indexOf("  sheetTitle: {"));
    assert.match(title.slice(0, title.indexOf("},")), /flexShrink: 1/);
  });
});
