import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type ForecastPoint,
  meterCheck,
  meterFlag,
  meterForecast,
} from "../src/meter-forecast.ts";

// PM rule 10, DESIGN.md Meters › Forecast (#840): one answer for every surface.
const at = "2026-12-10T15:18:00.000Z";
const point = (iso: string, value: number, adjustment = 0): ForecastPoint => ({
  at: iso,
  value,
  adjustment,
});
const reset = (iso: string, value: number, adjustment: number) => ({
  ...point(iso, value, adjustment),
  reset: true,
});
// Verifier case: two readings a minute apart, then a 110 → 0 rollover two days later.
const minuteThenRollover = [
  point("2026-12-07T15:17:00.000Z", 100),
  point("2026-12-07T15:18:00.000Z", 101),
  reset("2026-12-09T15:18:00.000Z", 0, -110),
];
const minuteApart = [
  point("2026-12-10T15:17:00.000Z", 8100),
  point("2026-12-10T15:18:00.000Z", 8412),
];

describe("meterForecast (#840)", () => {
  const answer = (points: ForecastPoint[], when: string | Date) => {
    const { readings: _, ...rest } = meterForecast(points, when);
    return rest;
  };
  const cases: [string, ForecastPoint[], ReturnType<typeof answer>][] = [
    [
      "no readings",
      [],
      { average: null, none: "few_readings", flagCheck: false },
    ],
    [
      "one reading",
      [point(at, 10)],
      { average: null, none: "few_readings", flagCheck: false },
    ],
    [
      "under 1 day: a minute apart",
      minuteApart,
      { average: null, none: "short_span", flagCheck: false },
    ],
    [
      "under 1 day: same instant",
      [point(at, 1), point(at, 2)],
      { average: null, none: "short_span", flagCheck: false },
    ],
    [
      "exactly 1 day",
      [point("2026-12-09T15:18:00.000Z", 100), point(at, 140)],
      { average: 40, none: null, flagCheck: true },
    ],
    [
      "over 1 day, carrying a rollover",
      [point("2026-12-08T15:18:00.000Z", 1000), point(at, 30, -1000)],
      { average: 15, none: null, flagCheck: true },
    ],
    [
      "a rollover is never an endpoint: readings a minute apart stay under a day",
      minuteThenRollover,
      { average: null, none: "short_span", flagCheck: false },
    ],
    [
      "a rollover between readings over a day apart carries across",
      [
        point("2026-12-08T15:18:00.000Z", 1000),
        reset("2026-12-09T15:18:00.000Z", 0, -1200),
        point(at, 30, -1200),
      ],
      { average: 115, none: null, flagCheck: true },
    ],
    [
      "a lone rollover after one reading is still too few readings",
      [point("2026-12-08T15:18:00.000Z", 1000), reset(at, 0, -1200)],
      { average: null, none: "few_readings", flagCheck: false },
    ],
    [
      "over 1 day with zero use: a rate, no 3× check",
      [point("2026-12-08T15:18:00.000Z", 500), point(at, 500)],
      { average: 0, none: null, flagCheck: false },
    ],
    [
      "readings older than 30 days don't count",
      [point("2026-11-01T15:18:00.000Z", 0), ...minuteApart],
      { average: null, none: "short_span", flagCheck: false },
    ],
  ];
  for (const [name, points, expected] of cases)
    it(name, () => assert.deepEqual(answer(points, at), expected));

  it("hands back the readings it measured, never a reset, and none without a forecast", () => {
    const across = [
      point("2026-12-08T15:18:00.000Z", 1000),
      reset("2026-12-09T15:18:00.000Z", 0, -1200),
      point(at, 30, -1200),
    ];
    assert.deepEqual(meterForecast(across, at).readings, [
      across[0],
      across[2],
    ]);
    assert.deepEqual(meterForecast(minuteThenRollover, at).readings, []);
    assert.deepEqual(meterForecast(minuteApart, at).readings, []);
  });

  it("changes its answer as the window ages past the oldest reading", () => {
    const points = [point("2026-11-12T15:18:00.000Z", 0), ...minuteApart];
    assert.equal(meterForecast(points, at).none, null);
    assert.equal(
      meterForecast(points, "2026-12-13T15:18:00.000Z").none,
      "short_span",
    );
  });

  it("takes Date and string times alike", () => {
    const dated = minuteApart.map((p) => ({ ...p, at: new Date(p.at) }));
    assert.deepEqual(answer(dated, new Date(at)), answer(minuteApart, at));
  });
});

describe("meterFlag (#840)", () => {
  const counter = { kind: "counter" as const, flag_multiple: 3 };
  const hours = { kind: "hours" as const, flag_multiple: 3 };
  const tomorrow = "2026-12-11T15:18:00.000Z";
  const daily = [point("2026-12-08T15:18:00.000Z", 0), point(at, 200)];

  it("skips the 3× check while readings span less than a day", () => {
    assert.equal(meterFlag(counter, minuteApart, 28412, tomorrow), null);
    // Over 3 × the old minute-pair rate of 449,280 a day: flagged before #840.
    assert.equal(meterFlag(counter, minuteApart, 1_408_412, tomorrow), null);
    // A rollover two days on doesn't make the span: 5 a day before the fix.
    assert.equal(meterFlag(counter, minuteThenRollover, 100, at), null);
  });

  it("flags over 3 × the average once readings are a day apart", () => {
    assert.equal(meterFlag(counter, daily, 200 + 301, tomorrow), "high_use");
    assert.equal(meterFlag(counter, daily, 200 + 300, tomorrow), null);
  });

  it("gives the rate a flag was checked at, and none for lower (#842)", () => {
    assert.deepEqual(meterCheck(counter, daily, 200 + 301, tomorrow), {
      flag: "high_use",
      rate: 301,
    });
    assert.deepEqual(meterCheck(counter, daily, 100, tomorrow), {
      flag: "lower",
      rate: null,
    });
  });

  it("keeps the lower and 24-hours checks with or without a forecast", () => {
    assert.equal(meterFlag(counter, minuteApart, 8000, tomorrow), "lower");
    assert.equal(
      meterFlag(hours, minuteApart, 8412 + 25, tomorrow),
      "hours_per_day",
    );
  });

  it("gives nothing for a reading at or before the last confirmed time", () => {
    assert.equal(meterFlag(counter, daily, 9999, at), null);
  });

  // #844: a rollover or replacement effective after the reading isn't its
  // comparison point yet.
  describe("before a future-effective reset (#844)", () => {
    const before = [
      point("2026-12-07T15:18:00.000Z", 0),
      point("2026-12-08T15:18:00.000Z", 100),
      reset("2026-12-10T15:18:00.000Z", 0, -150),
    ];
    const between = "2026-12-09T15:18:00.000Z";

    it("checks lower against the last reading before it", () => {
      assert.equal(meterFlag(counter, before, 50, between), "lower");
    });

    it("runs the 3× check against the points before it", () => {
      assert.equal(meterFlag(counter, before, 100 + 301, between), "high_use");
      assert.equal(meterFlag(counter, before, 100 + 300, between), null);
    });
  });
});
