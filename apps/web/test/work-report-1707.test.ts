import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  isNotStarted,
  jobsThatFit,
  openingWorkPlace,
  startedDates,
  typedDatesProblem,
  type WorkPlace,
  withWorkDates,
  workReportAddress,
  workReportLink,
} from "../src/reports/work/work-place.ts";
import { NARROW_PLOT, workPlot } from "../src/reports/work/work-plot.ts";
import {
  firstMoves,
  moreMoves,
  movesChanged,
  nothingRead,
  readRefused,
  settleRead,
} from "../src/reports/work/work-read.ts";

const SITE = "0b8f6c1e-5a52-4d0c-9f3e-2f1f6f0a7c11";
const ASSET = "3d0c9a52-77e1-4b8c-8c39-9b1f4a6e2d10";
const TODAY = "2026-12-29";

describe("The Work report's address (#1707)", () => {
  const read = (place: WorkPlace) => {
    const address = workReportAddress(SITE, place);
    return workReportLink(address.slice(address.indexOf("?")));
  };

  it("brings back the dates, filters, kind and row it was made from", () => {
    const chosen: WorkPlace = {
      dates: { from: "2026-11-30", to: "2026-12-13" },
      filters: { asset: ASSET, location: null, priority: "2", assignee: null },
      kind: "finished",
      row: "2026-12-07",
    };
    assert.deepEqual(read(chosen), { siteId: SITE, place: chosen });
    assert.deepEqual(read(openingWorkPlace), {
      siteId: SITE,
      place: openingWorkPlace,
    });
  });

  it("falls back on what it can't read, and never on another page's address", () => {
    const link = (query: string) =>
      workReportLink(`?page=work-report&site=${SITE}&${query}`)?.place;
    assert.deepEqual(link("dates=forever"), openingWorkPlace);
    assert.deepEqual(link("from=2026-02-30&to=2026-03-01"), openingWorkPlace);
    assert.deepEqual(link("from=2026-12-13&to=2026-11-30"), openingWorkPlace);
    assert.deepEqual(
      link("asset=drive-motor&priority=9&kind=lost&row=soon"),
      openingWorkPlace,
    );
    assert.equal(workReportLink(`?work-order=${ASSET}&site=${SITE}`), null);
    assert.equal(workReportLink("?page=work-report&site=D02"), null);
  });

  it("leaves the chosen row when the dates change", () => {
    const at = { ...openingWorkPlace, row: "2026-12-21", kind: "new" as const };
    assert.deepEqual(withWorkDates(at, "week"), {
      ...at,
      dates: "week",
      row: null,
    });
  });
});

describe("Dates typed or saved for later (#1707)", () => {
  it("says what is wrong with two typed days, but not while a year is typed", () => {
    const problem = (from: string, to: string) =>
      typedDatesProblem({ from, to }, TODAY);
    assert.equal(problem("2026-12-01", TODAY), null);
    assert.equal(problem("0202-12-01", TODAY), "typing");
    assert.deepEqual(problem("", TODAY), { end: "start", problem: "missing" });
    assert.deepEqual(problem("2026-12-01", "2026-12-30"), {
      end: "end",
      problem: "after_today",
    });
    assert.deepEqual(problem("2026-12-20", "2026-12-19"), {
      end: "end",
      problem: "after_to",
    });
  });

  it("stops a saved link at today, and knows when none of it has come", () => {
    const days = { from: "2026-12-20", to: "2027-01-10" };
    assert.deepEqual(startedDates(days, TODAY), { ...days, to: TODAY });
    assert.equal(startedDates("year", TODAY), "year");
    const later = { from: "2027-01-05", to: "2027-01-10" };
    assert.equal(startedDates(later, TODAY), later);
    assert.equal(isNotStarted(later, TODAY), true);
    assert.equal(isNotStarted(days, TODAY), false);
  });
});

describe("What stays while the Work report reads (#1707)", () => {
  const held = settleRead<number>(nothingRead, "a", { ok: true, value: 28 });
  const fails = (error: string) =>
    settleRead(held, "b", { ok: false, error: { error } });

  it("keeps the last figures after a failure", () => {
    assert.deepEqual(fails("server_unreachable"), {
      key: "a",
      value: 28,
      failed: { key: "b", error: "server_unreachable" },
    });
  });

  it("drops them once the reader may not see them", () => {
    for (const error of ["not_found", "role_refused", "access_ended"])
      assert.equal(fails(error).value, null, error);
    assert.equal(readRefused("not_found"), true);
    assert.equal(readRefused("session_ended"), false);
  });

  it("adds a page under the rows it follows, and knows when work moved", () => {
    const page = (ids: string[], next_cursor: string | null) =>
      ({ totals: {}, total: 3, moves: ids, next_cursor }) as never;
    const first = firstMoves("k", "2026-12-29T13:02:00Z", page(["a"], "x"));
    const both = moreMoves(first, page(["b", "c"], null));
    assert.deepEqual(both.rows, ["a", "b", "c"]);
    assert.equal(both.cursor, null);
    assert.equal(movesChanged("records_changed"), true);
    assert.equal(movesChanged("figures_changed"), true);
    assert.equal(movesChanged("server_unreachable"), false);
  });
});

describe("The Work report's sizes (#1707)", () => {
  const chart = { length: 37, lineTicks: [10, 20, 30], barTop: 4 };

  it("turns a pixel back into the day it was drawn from", () => {
    for (const width of [340, 610, 850]) {
      const { x, at } = workPlot(chart, width);
      for (const day of [0, 7, 36.3])
        assert.ok(Math.abs(at(x(day)) - day) < 1e-9);
    }
  });

  it("keeps 44 px clear for the end's press area at every width", () => {
    for (const width of [340, NARROW_PLOT, 850])
      assert.equal(width - workPlot(chart, width).x(chart.length), 44);
  });

  it("fills the column beside the report, never with fewer than ten jobs", () => {
    assert.equal(jobsThatFit(200), 10);
    assert.equal(jobsThatFit(800), 14);
  });
});

describe("The chart's two ends (#1707)", () => {
  const source = readFileSync(
    new URL("../src/ui/chart-ends.tsx", import.meta.url),
    "utf8",
  );

  it("leaves a vertical swipe to the page and says each value in words", () => {
    assert.match(source, /touch-pan-y/);
    assert.match(source, /role="slider"/);
    assert.match(source, /aria-valuetext=/);
  });

  it("puts the value back when the browser takes the pointer away", () => {
    assert.match(source, /onPointerCancel=/);
    assert.match(source, /onLostPointerCapture=/);
  });
});
