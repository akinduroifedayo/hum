import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { pmDay } from "../src/index.ts";
import {
  parseReliabilityAnswer,
  projectReliabilityChart,
  type ReliabilityAnswer,
  type ReliabilityChart,
  type ReliabilityMeasure,
  type ReliabilityStop,
  reliabilityEvidence,
  reliabilityPeriods,
  reliabilityStopsNeeded,
  reliabilityTargetProblem,
} from "../src/report-reliability.ts";

const FILLER = "filler";
const CAPPER = "capper";

const stop = (
  id: string,
  stopped: string,
  restarted: string | null,
  asset_id = FILLER,
): ReliabilityStop => ({
  id,
  asset_id,
  work_order: { id: `order-${id}`, code: `WO-${id}` },
  stopped_at: `2026-${stopped}:00.000Z`,
  restarted_at: restarted === null ? null : `2026-${restarted}:00.000Z`,
});

const asset = (id: string, recorded_from = "2026-01-01T00:00:00.000Z") => ({
  id,
  code: null,
  name: id,
  recorded_from,
  retired: [],
});

function answer(
  stops: ReliabilityStop[],
  {
    from = "2026-12-10",
    to = from,
    now = "2026-12-20T12:00:00.000Z",
    zone = "UTC",
    ...over
  }: Partial<ReliabilityAnswer> & {
    from?: string;
    to?: string;
    now?: string;
    zone?: string;
  } = {},
): ReliabilityAnswer {
  return {
    site_id: "site",
    as_of: now,
    recorded_from: "2026-01-01T00:00:00.000Z",
    ...reliabilityPeriods(
      { from: pmDay(from), to: pmDay(to) },
      new Date(now),
      zone,
    ),
    targets: { downtime: null, time_to_repair: null, time_between_stops: null },
    definition: {
      downtime: { metric: "Hours stopped", target: null },
      time_to_repair: { metric: "Average stop", target: null },
      time_between_stops: { metric: "Average gap", target: null },
    },
    assets: [asset(FILLER), asset(CAPPER)],
    stops,
    ...over,
  };
}

const chart = (
  measure: ReliabilityMeasure,
  over: Partial<ReliabilityChart> = {},
): ReliabilityChart => ({
  measure,
  filters: { asset: null },
  group: null,
  ...over,
});
const show = (
  given: ReliabilityAnswer,
  measure: ReliabilityMeasure,
  over: Partial<ReliabilityChart> = {},
) => projectReliabilityChart(given, chart(measure, over));
const values = (given: ReliabilityAnswer) => [
  show(given, "downtime").total.value,
  show(given, "time_to_repair").total.value,
  show(given, "time_between_stops").total.value,
];

const example = [
  stop("1", "12-10T08:00", "12-10T10:00"),
  stop("2", "12-10T16:00", "12-10T17:00"),
];

describe("the three measures", () => {
  it("gives the reporting spec's worked example", () => {
    assert.deepEqual(values(answer(example)), [3, 1.5, 6]);
  });

  it("counts overlapping and touching stops on one asset once", () => {
    const stops = [
      stop("1", "12-10T08:00", "12-10T10:00"),
      stop("2", "12-10T09:00", "12-10T09:30"),
      stop("3", "12-10T10:00", "12-10T11:00"),
    ];
    assert.deepEqual(values(answer(stops)), [3, 3, null]);
    const [event] = reliabilityEvidence(answer(stops), chart("downtime"));
    assert.deepEqual(
      event?.stops.map(({ id }) => id),
      ["1", "2", "3"],
    );
  });

  it("adds two assets stopped at once, and never pairs one's gap with the other", () => {
    const stops = [
      stop("1", "12-10T08:00", "12-10T10:00"),
      stop("2", "12-10T08:00", "12-10T10:00", CAPPER),
    ];
    assert.deepEqual(values(answer(stops)), [4, 2, null]);
  });

  it("averages every eligible stop, not each asset's average", () => {
    const stops = [...example, stop("3", "12-10T01:00", "12-10T07:00", CAPPER)];
    assert.equal(show(answer(stops), "time_to_repair").total.value, 3);
  });

  it("clips downtime to the dates but keeps a repair's full length", () => {
    const stops = [stop("1", "12-09T20:00", "12-10T04:00")];
    assert.deepEqual(values(answer(stops)), [4, 8, null]);
  });

  it("includes the start of the dates and leaves out the next day's start", () => {
    const atStart = [stop("1", "12-09T22:00", "12-10T00:00")];
    const atEnd = [stop("1", "12-10T22:00", "12-11T00:00")];
    assert.deepEqual(values(answer(atStart)), [0, 2, null]);
    assert.deepEqual(values(answer(atEnd)), [2, null, null]);
    const nextStop = [...atStart, stop("2", "12-11T00:00", "12-11T01:00")];
    assert.equal(
      show(answer(nextStop), "time_between_stops").total.value,
      null,
    );
  });

  it("measures a gap from a restart before the dates", () => {
    const stops = [
      stop("1", "12-01T08:00", "12-01T10:00"),
      stop("2", "12-10T10:00", "12-10T11:00"),
    ];
    assert.equal(show(answer(stops), "time_between_stops").total.value, 216);
  });

  it("ends an open stop at now, or at the end of dates already past", () => {
    const open = [stop("1", "12-10T18:00", null)];
    const today = answer(open, { now: "2026-12-10T20:30:00.000Z" });
    assert.deepEqual(values(today), [2.5, null, null]);
    assert.deepEqual(show(today, "downtime").gaps, [
      { kind: "ongoing", count: 1 },
    ]);
    assert.equal(show(today, "downtime").so_far, true);
    assert.equal(show(answer(open), "downtime").total.value, 6);
    const [event] = reliabilityEvidence(today, chart("downtime"));
    assert.deepEqual(
      [event?.to, event?.ongoing],
      ["2026-12-10T20:30:00.000Z", true],
    );
  });

  it("uses the site's own midnight and a 25-hour day", () => {
    const berlin = answer([stop("1", "10-24T22:00", "10-25T23:00")], {
      from: "2026-10-25",
      zone: "Europe/Berlin",
    });
    assert.equal(show(berlin, "downtime").total.value, 25);
  });

  it("rounds halves up once, after adding", () => {
    const threeMinutes = stop("1", "12-10T08:00", "12-10T08:03");
    assert.equal(show(answer([threeMinutes]), "downtime").total.value, 0.1);
    const twice = [threeMinutes, stop("2", "12-10T09:00", "12-10T09:03")];
    assert.equal(show(answer(twice), "downtime").total.value, 0.1);
  });
});

describe("nothing to count", () => {
  it("shows zero downtime but no average when no asset stopped", () => {
    const quiet = answer([]);
    assert.deepEqual(values(quiet), [0, null, null]);
    assert.deepEqual(show(quiet, "downtime").gaps, []);
    assert.deepEqual(show(quiet, "time_to_repair").gaps, [
      { kind: "no_events" },
    ]);
  });

  it("shows no downtime figure for dates before the site's records", () => {
    const early = answer([], { recorded_from: "2026-12-15T00:00:00.000Z" });
    assert.equal(show(early, "downtime").total.value, null);
    assert.deepEqual(show(early, "downtime").gaps, [
      { kind: "history_starts", at: "2026-12-15T00:00:00.000Z" },
      { kind: "no_events" },
    ]);
  });

  it("lists a gap Hum could not record but leaves it out of the average", () => {
    const retired = {
      ...asset(FILLER),
      retired: [
        { from: "2026-12-10T11:00:00.000Z", to: "2026-12-10T12:00:00.000Z" },
      ],
    };
    const late = asset(FILLER, "2026-12-10T10:30:00.000Z");
    for (const filler of [retired, late]) {
      const given = answer(example, { assets: [filler] });
      const shown = show(given, "time_between_stops");
      assert.deepEqual(shown.total, { value: null, records: 1, counted: 0 });
      assert.deepEqual(shown.gaps, [
        { kind: "left_out", count: 1 },
        { kind: "no_events" },
      ]);
      assert.equal(show(given, "time_to_repair").total.value, 1.5);
    }
  });
});

describe("targets", () => {
  const targets = {
    downtime: 10,
    time_to_repair: 1.5,
    time_between_stops: 6.1,
  };

  it("judges each number its own way, as displayed", () => {
    const given = answer(example, { targets });
    assert.deepEqual(show(given, "downtime").target, {
      state: "off_target",
      direction: "at_most",
      entered: 10,
      applied: 1.4,
      days: 1,
    });
    assert.deepEqual(show(given, "time_to_repair").target, {
      state: "on_target",
      direction: "at_most",
      entered: 1.5,
      applied: 1.5,
      days: null,
    });
    assert.equal(show(given, "time_between_stops").target.state, "off_target");
  });

  it("scales a weekly downtime target by calendar days", () => {
    for (const [from, applied] of [
      ["2026-12-04", 10],
      ["2026-11-27", 20],
      ["2026-11-11", 42.9],
    ] as const) {
      const { target } = show(
        answer([], { from, to: "2026-12-10", targets }),
        "downtime",
      );
      assert.ok("applied" in target);
      assert.equal(target.applied, applied);
    }
  });

  it("says no target before no data", () => {
    const unset = show(answer([]), "time_to_repair").target;
    assert.deepEqual(unset, { state: "no_target_set" });
    const given = answer([], { targets });
    assert.equal(show(given, "time_to_repair").target.state, "no_data");
    assert.equal(show(given, "downtime").target.state, "on_target");
  });

  it("never judges one asset against the site's target", () => {
    const given = answer(example, { targets });
    const one = show(given, "downtime", { filters: { asset: FILLER } });
    assert.equal(one.scope, "subset");
    assert.deepEqual(one.target, { state: "whole_site_only" });
  });

  it("takes only positive hours to one decimal", () => {
    assert.equal(reliabilityTargetProblem(null), null);
    assert.equal(reliabilityTargetProblem(0.1), null);
    assert.equal(reliabilityTargetProblem(0), "not_positive");
    assert.equal(reliabilityTargetProblem(-1), "not_positive");
    assert.equal(reliabilityTargetProblem(1.25), "not_one_decimal");
    assert.equal(reliabilityTargetProblem("10"), "not_one_decimal");
    assert.equal(reliabilityTargetProblem(Number.NaN), "not_one_decimal");
  });
});

describe("comparing with the period before", () => {
  const stops = [
    stop("1", "12-09T08:00", "12-09T09:00"),
    stop("2", "12-09T20:00", "12-09T22:00"),
    ...example.map((each) => ({ ...each, id: `today-${each.id}` })),
  ];

  it("compares whole periods once these dates are over", () => {
    const { comparison } = show(answer(stops), "downtime");
    assert.deepEqual(comparison, {
      from: "2026-12-09",
      to: "2026-12-09",
      previous: { value: 3, records: 2, counted: 2 },
      change: 0,
      missing_history: false,
    });
  });

  it("matches the time elapsed while the dates are still going", () => {
    const given = answer(stops, { now: "2026-12-10T18:00:00.000Z" });
    const { comparison } = show(given, "downtime");
    assert.equal(comparison.previous.value, 1);
    assert.equal(comparison.change, 2);
  });

  it("tells missing history and no data from no change", () => {
    const partly = answer(stops, {
      recorded_from: "2026-12-09T06:00:00.000Z",
    });
    const missing = show(partly, "downtime").comparison;
    assert.deepEqual([missing.change, missing.missing_history], [null, true]);
    const none = show(answer(example), "time_to_repair").comparison;
    assert.deepEqual([none.change, none.missing_history], [null, false]);
  });
});

describe("the stops behind a number", () => {
  const stops = [...example, stop("3", "12-10T09:00", "12-10T12:00", CAPPER)];

  it("groups by asset, with evidence that adds up to each figure", () => {
    const given = answer(stops);
    const grouped = chart("downtime", { group: "asset" });
    const { groups, total } = projectReliabilityChart(given, grouped);
    assert.deepEqual(
      groups.map(({ key, value }) => [key, value]),
      [
        [CAPPER, 3],
        [FILLER, 3],
      ],
    );
    assert.equal(total.value, 6);
    assert.deepEqual(
      reliabilityEvidence(given, grouped, { key: CAPPER }).flatMap((event) =>
        event.stops.map(({ id }) => id),
      ),
      ["3"],
    );
  });

  it("shows both stops around a gap, and the previous period's own events", () => {
    const given = answer([stop("0", "12-09T08:00", "12-09T09:00"), ...stops]);
    const [gap] = reliabilityEvidence(given, chart("time_between_stops"));
    assert.deepEqual(
      gap?.stops.map(({ id }) => id),
      ["1", "2"],
    );
    const downtime = chart("downtime");
    const before = reliabilityEvidence(given, downtime, undefined, "previous");
    assert.deepEqual(
      before.flatMap((event) => event.stops.map(({ id }) => id)),
      ["0"],
    );
  });

  it("lists a joined stop only in the dates it reaches, on either side", () => {
    const given = answer(
      [
        stop("early", "12-08T20:00", "12-08T23:00"),
        stop("into", "12-08T22:00", "12-09T02:00"),
        stop("crossing", "12-09T17:00", "12-09T20:00"),
        stop("later", "12-09T19:00", "12-10T01:00"),
      ],
      { now: "2026-12-10T18:00:00.000Z" },
    );
    const idsIn = (measure: ReliabilityMeasure, which: "period" | "previous") =>
      reliabilityEvidence(given, chart(measure), undefined, which).map(
        (event) => event.stops.map(({ id }) => id),
      );
    assert.equal(given.previous.ends_at, "2026-12-09T18:00:00.000Z");
    assert.deepEqual(idsIn("downtime", "previous"), [["crossing"], ["into"]]);
    assert.deepEqual(idsIn("downtime", "period"), [["later"]]);
    assert.deepEqual(show(given, "downtime").comparison.previous, {
      value: 3,
      records: 2,
      counted: 2,
    });
    assert.deepEqual(idsIn("time_to_repair", "previous"), [["early", "into"]]);
    assert.deepEqual(idsIn("time_to_repair", "period"), [
      ["crossing", "later"],
    ]);
    assert.deepEqual(idsIn("time_between_stops", "previous"), [
      ["early", "into", "crossing"],
    ]);
  });

  it("keeps only the stops the dates need, with the one before them", () => {
    const history = [
      stop("old", "11-01T08:00", "11-01T09:00"),
      stop("before", "12-01T08:00", "12-01T09:00"),
      ...example,
      stop("idle", "11-01T08:00", "11-01T09:00", CAPPER),
    ];
    const kept = reliabilityStopsNeeded(
      history,
      "2026-12-09T00:00:00.000Z",
      "2026-12-20T00:00:00.000Z",
    );
    assert.deepEqual(kept.map(({ id }) => id).sort(), ["1", "2", "before"]);
    assert.deepEqual(values(answer(kept)), values(answer(history)));
  });
});

describe("reading an answer", () => {
  it("keeps a valid one whole through JSON", () => {
    const given = answer(example);
    assert.deepEqual(
      parseReliabilityAnswer(JSON.parse(JSON.stringify(given))),
      given,
    );
  });

  it("refuses one it can't count from, so a failed read never shows as zero", () => {
    const given = answer(example);
    for (const broken of [
      null,
      { error: "not_found" },
      { ...given, stops: undefined },
      { ...given, assets: [] },
      { ...given, stops: [example[0], example[0]] },
      { ...given, stops: [{ ...example[0], stopped_at: "yesterday" }] },
      { ...given, stops: [stop("1", "12-10T10:00", "12-10T08:00")] },
      { ...given, targets: { ...given.targets, downtime: 0 } },
    ])
      assert.throws(() => parseReliabilityAnswer(broken));
  });
});
