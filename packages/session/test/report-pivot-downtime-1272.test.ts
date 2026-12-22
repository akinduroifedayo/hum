import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type DowntimeFacts,
  type DowntimeShiftRun,
  type DowntimeStop,
  downtimeHeatmap,
  downtimePareto,
  downtimeRecords,
  pivotDowntime,
} from "../src/report-pivot-downtime.ts";

const FILLER = { id: "filler", code: null, name: "Filler" };
const CAPPER = { id: "capper", code: null, name: "Capper" };
const JAM = { key: "jam", text: "Jam" };
const WEAR = { key: "wear", text: "Wear" };
const HOUR = 3_600_000;

const run = (
  shift: string,
  day: string,
  from: string,
  to: string,
): DowntimeShiftRun => ({
  shift: { id: shift.toLowerCase(), name: shift },
  day,
  from: new Date(`${from}:00Z`),
  to: new Date(`${to}:00Z`),
});
const shift_runs = [
  ["2026-12-20", "2026-12-21"],
  ["2026-12-21", "2026-12-22"],
  ["2026-12-22", "2026-12-23"],
].flatMap(([day = "", next = ""]) => [
  run("Day", day, `${day}T06:00`, `${day}T14:00`),
  run("Evening", day, `${day}T14:00`, `${day}T22:00`),
  run("Night", day, `${day}T22:00`, `${next}T06:00`),
]);

const stop = (
  id: string,
  asset: DowntimeStop["asset"],
  cause: DowntimeStop["cause"],
  from: string,
  to: string | null,
): DowntimeStop => ({
  id,
  asset,
  cause,
  stopped_at: `2026-12-${from}:00.000Z`,
  restarted_at: to === null ? null : `2026-12-${to}:00.000Z`,
});

/** `overlap` runs into `morning` on the same asset, for another cause. */
const stops = [
  stop("morning", FILLER, JAM, "21T08:00", "21T10:00"),
  stop("handover", FILLER, JAM, "21T13:00", "21T15:00"),
  stop("midnight", CAPPER, WEAR, "21T23:00", "22T01:00"),
  stop("overlap", FILLER, WEAR, "21T09:00", "21T11:00"),
  stop("open", CAPPER, null, "22T07:00", null),
  stop("carried", CAPPER, JAM, "20T20:00", "21T01:00"),
  stop("before", CAPPER, JAM, "19T08:00", "19T09:00"),
];
const facts: DowntimeFacts = {
  stops,
  shift_runs,
  period: { from: "2026-12-21", to: "2026-12-22", time_zone: "UTC" },
  now: new Date("2026-12-22T10:00:00Z"),
  recorded_from: new Date("2026-01-01T00:00:00Z"),
};
const records = downtimeRecords(facts);

/** Counts stopped minutes straight from the events, one asset at a time. */
function stoppedHours(wanted: (stop: DowntimeStop) => boolean): number {
  let minutes = 0;
  const from = Date.parse("2026-12-21T00:00:00Z");
  for (const asset of [FILLER, CAPPER])
    for (let at = from; at < facts.now.getTime(); at += 60_000)
      if (
        stops.some(
          (s) =>
            s.asset === asset &&
            wanted(s) &&
            Date.parse(s.stopped_at) <= at &&
            (s.restarted_at === null || at < Date.parse(s.restarted_at)),
        )
      )
        minutes += 1;
  return minutes / 60;
}

describe("downtime by descending cause", () => {
  const pareto = downtimePareto(records);

  it("agrees with the original events, overlaps counted once", () => {
    assert.equal(pareto.total.value, 11);
    assert.equal(
      pareto.total.value,
      stoppedHours(() => true),
    );
    for (const bar of pareto.bars)
      assert.equal(
        bar.figure.value,
        stoppedHours((s) => (s.cause?.key ?? null) === bar.key),
      );
    assert.deepEqual(
      pareto.bars.map(({ key, figure }) => [key, figure.value, figure.records]),
      [
        ["jam", 5, ["morning", "handover", "carried"]],
        ["wear", 4, ["midnight", "overlap"]],
        [null, 3, ["open"]],
      ],
    );
  });

  it("builds the cumulative share from merged time, up to exactly 100%", () => {
    assert.deepEqual(
      pareto.bars.map(({ share, cumulative }) => [share, cumulative]),
      [
        [45.5, { value: 45.5, numerator: 5 * HOUR, denominator: 11 * HOUR }],
        [36.4, { value: 72.7, numerator: 8 * HOUR, denominator: 11 * HOUR }],
        [27.3, { value: 100, numerator: 11 * HOUR, denominator: 11 * HOUR }],
      ],
    );
    assert.equal(pareto.overlap, HOUR);
  });

  it("keeps the total and each cumulative share in a top or bottom list", () => {
    const top = downtimePareto(records, { keep: "top", count: 1 });
    assert.deepEqual(
      top.bars.map(({ key }) => key),
      ["jam"],
    );
    assert.equal(top.total.value, 11);
    assert.equal(top.omitted?.groups, 2);
    assert.equal(top.omitted?.figure.value, 7);

    const bottom = downtimePareto(records, { keep: "bottom", count: 1 });
    assert.deepEqual(
      bottom.bars.map(({ key, cumulative }) => [key, cumulative.value]),
      [[null, 100]],
    );
    const every = downtimePareto(records, { keep: "top", count: 3 });
    assert.equal(every.omitted, null);
  });

  it("is an empty chart with a true zero when nothing stopped", () => {
    const none = downtimePareto(downtimeRecords({ ...facts, stops: [] }));
    assert.deepEqual(none.bars, []);
    assert.equal(none.total.value, 0);
    assert.equal(none.overlap, 0);
  });
});

describe("downtime by day and shift", () => {
  const heatmap = downtimeHeatmap(records);
  const at = (day: string, shift: string | null) =>
    heatmap.cells.find((cell) => cell.day === day && cell.shift === shift);

  it("credits a night shift to the day it began", () => {
    assert.deepEqual(
      heatmap.shifts.map(({ key }) => key),
      ["day", "evening", "night"],
    );
    assert.deepEqual(
      heatmap.cells.map(({ day, shift, figure }) => [
        day.slice(-2),
        shift,
        figure?.value ?? null,
      ]),
      [
        ["20", "day", null],
        ["20", "evening", null],
        ["20", "night", 1],
        ["21", "day", 4],
        ["21", "evening", 1],
        ["21", "night", 2],
        ["22", "day", 3],
        ["22", "evening", null],
        ["22", "night", null],
      ],
    );
    assert.deepEqual(at("2026-12-21", "night")?.figure?.records, ["midnight"]);
    assert.equal(heatmap.total.value, 11);
  });

  it("tells no stops from a shift outside the period or still to come", () => {
    assert.equal(at("2026-12-20", "day")?.state, "no_run_in_period");
    assert.equal(at("2026-12-22", "evening")?.state, "not_reached");
    const quiet = downtimeHeatmap(downtimeRecords({ ...facts, stops: [] }));
    const cell = quiet.cells.find(
      ({ day, shift }) => day === "2026-12-21" && shift === "day",
    );
    assert.equal(cell?.state, "measured");
    assert.equal(cell?.figure?.value, 0);
    assert.equal(quiet.total.value, 0);
  });

  it("never shows time from before the site's records as zero", () => {
    const late = downtimeHeatmap(
      downtimeRecords({
        ...facts,
        stops: [],
        recorded_from: new Date("2026-12-21T20:00:00Z"),
      }),
    );
    const state = (shift: string) =>
      late.cells.find(
        (cell) => cell.day === "2026-12-21" && cell.shift === shift,
      )?.state;
    assert.equal(state("day"), "not_recorded");
    assert.equal(state("evening"), "measured");
    assert.equal(late.total.value, 0);

    const never = downtimePareto(
      downtimeRecords({ ...facts, stops: [], recorded_from: null }),
    );
    assert.equal(never.total.value, null);
  });

  it("keeps time outside every shift, on its site day", () => {
    const offShift = downtimeRecords({
      ...facts,
      stops: [stop("late", FILLER, JAM, "21T12:00", "22T02:00")],
      shift_runs: shift_runs.filter(({ shift }) => shift.id === "day"),
    });
    const map = downtimeHeatmap(offShift);
    assert.deepEqual(
      map.cells
        .filter(({ figure }) => (figure?.value ?? 0) > 0)
        .map(({ day, shift, figure }) => [day, shift, figure?.value]),
      [
        ["2026-12-21", "day", 2],
        ["2026-12-21", null, 10],
        ["2026-12-22", null, 2],
      ],
    );
    assert.equal(map.total.value, 14);
  });
});

describe("stop records in a period", () => {
  it("marks open stops and ends them now", () => {
    assert.deepEqual(records.ongoing, ["open"]);
  });

  it("keeps a stop open when it restarted after the as-of time, not at it", () => {
    const asOf = downtimeRecords({
      ...facts,
      stops: [
        stop("restarted-later", FILLER, JAM, "22T08:00", "22T11:00"),
        stop("restarted-then", CAPPER, JAM, "22T08:00", "22T10:00"),
        stop("stopped-later", FILLER, WEAR, "22T10:30", "22T11:00"),
      ],
    });
    assert.deepEqual(asOf.ongoing, ["restarted-later"]);
    assert.equal(downtimePareto(asOf).total.value, 4);
  });

  it("uses the site's own day, 25 hours when the clocks go back", () => {
    const long = downtimeRecords({
      stops: [
        {
          id: "long",
          asset: FILLER,
          cause: JAM,
          stopped_at: "2026-10-30T00:00:00.000Z",
          restarted_at: "2026-11-05T00:00:00.000Z",
        },
      ],
      shift_runs: [],
      period: {
        from: "2026-11-01",
        to: "2026-11-01",
        time_zone: "America/New_York",
      },
      now: new Date("2026-12-22T10:00:00Z"),
      recorded_from: new Date("2026-01-01T00:00:00Z"),
    });
    assert.equal(downtimePareto(long).total.value, 25);
    assert.deepEqual(long.ongoing, []);
  });

  it("counts two overlapping shifts' shared time once in the total", () => {
    const both = pivotDowntime(
      downtimeRecords({
        ...facts,
        stops: [stop("shared", FILLER, JAM, "21T12:00", "21T14:00")],
        shift_runs: [
          run("Day", "2026-12-21", "2026-12-21T06:00", "2026-12-21T14:00"),
          run("Swing", "2026-12-21", "2026-12-21T13:00", "2026-12-21T21:00"),
        ],
      }),
      {
        rows: ["shift"],
        columns: [],
        measures: ["downtime"],
        sort: null,
        limit: null,
      },
    );
    assert.deepEqual(
      both.rows.map(({ label, cells }) => [label, cells[0]?.[0]?.value]),
      [
        [null, 2],
        ["Day", 2],
        ["Swing", 1],
      ],
    );
  });

  it("pivots by asset, cause and shift with merged subtotals", () => {
    const table = pivotDowntime(records, {
      rows: ["asset", "cause"],
      columns: ["shift"],
      measures: ["downtime"],
      sort: { measure: "downtime", direction: "desc" },
      limit: null,
    });
    assert.deepEqual(
      table.columns.map(({ label }) => label),
      [null, "Day", "Evening", "Night"],
    );
    assert.deepEqual(
      table.rows.map(({ path, cells }) => [
        path.join("/"),
        ...cells.map(([figure]) => figure?.value),
      ]),
      [
        ["", 11, 7, 1, 3],
        ["capper", 6, 3, 0, 3],
        ["capper/", 3, 3, 0, 0],
        ["capper/wear", 2, 0, 0, 2],
        ["capper/jam", 1, 0, 0, 1],
        ["filler", 5, 4, 1, 0],
        ["filler/jam", 4, 3, 1, 0],
        ["filler/wear", 2, 2, 0, 0],
      ],
    );
  });
});
