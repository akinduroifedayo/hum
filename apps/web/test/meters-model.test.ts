import assert from "node:assert/strict";
import { it } from "node:test";
import {
  type ReadingDecision as Decision,
  filteredReadings,
  flagPreview,
  forecastAt,
  type MeterHistory,
  type MeterSummary,
  meterActions,
  numberInput,
  type MeterPoint as Point,
  previewPoint,
  type MeterReading as Reading,
  readingCounts,
  rolloverPreview,
  sampleSession,
  shiftedDuePoint,
  usageBarHeight,
  usageBars,
  usageChart,
  usageColumns,
  usageScale,
  withRole,
} from "@hum/session";
import {
  flagSentence,
  flagText,
  forecastText,
  noForecastHelp,
  noneConfirmed,
  storedFlagText,
} from "../src/meters-copy.ts";

const before = "2026-12-07T15:41:00.000Z";
const now = "2026-12-08T15:41:00.000Z";
const last: Point = { id: "last", value: 8412, at: before, adjustment: 0 };
const tenDaysBefore = "2026-11-27T15:41:00.000Z";
/** Confirmed readings 10 days apart, ending at `last`, at `perDay` a day. */
const daily = (perDay: number): Point[] => [
  { id: "old", value: 8412 - perDay * 10, at: tenDaysBefore, adjustment: 0 },
  last,
];
const meter: MeterSummary = {
  id: "dial",
  asset_id: "press",
  name: "Load cycles",
  kind: "counter",
  unit: "cycles",
  created_at: before,
  flag_multiple: 3,
  last_confirmed: last,
  recent_confirmed: daily(41),
  flagged: 0,
  has_readings: true,
};
const reading: Reading = {
  id: "reading",
  value: 140,
  source: "typed",
  actor_name: "Jo Dial",
  recorded_at: now,
  flag: "lower",
  status: "flagged",
  late_reason: null,
};

it("accepts decimal and grouped dial values and leaves blank or malformed input out of previews", () => {
  assert.equal(numberInput(" 1,284,560.5 "), 1284560.5);
  assert.equal(numberInput("0"), 0);
  assert.equal(numberInput("-.5"), -0.5);
  for (const text of ["", " ", "7.2.1", "4,12", "14 hr", "1e4", "Infinity"])
    assert.equal(numberInput(text), null, text);
});

it("previews all three reasons using the confirmed point, elapsed days and configured threshold", () => {
  assert.equal(flagPreview(meter, 140, now), "lower");
  assert.equal(
    flagText("lower", meter, last, 41, 140, now),
    "Lower than the last confirmed reading (8,412 cycles)",
  );
  assert.equal(flagPreview(meter, 8824, now), "high_use");
  assert.equal(
    flagText("high_use", meter, last, 41, 8824, now),
    "412 cycles in 1 day. More than 3 × the usual 41 a day",
  );

  const hours = {
    ...meter,
    kind: "hours" as const,
    unit: "hr",
    recent_confirmed: daily(2),
  };
  assert.equal(flagPreview(hours, 8442, now), "hours_per_day");
  assert.equal(
    flagText("hours_per_day", hours, last, 2, 8442, now),
    "30 hr in 1 day. An hour meter can’t run more than 24 hours a day",
  );
  assert.equal(
    flagPreview({ ...hours, recent_confirmed: [last] }, 8436, now),
    null,
  );
  assert.equal(flagPreview({ ...meter, flag_multiple: 12 }, 8824, now), null);
  assert.equal(flagPreview(meter, last.value + 123, now), null);
  assert.equal(flagPreview(meter, 99_999, before), null);
  assert.equal(
    flagPreview({ ...meter, recent_confirmed: [] }, -1, now),
    "lower",
  );
});

it("explains no forecast by its reason, with the day-apart line for a short span (#840)", () => {
  const dayApart =
    "A forecast needs readings at least a day apart in the last 30 days.";
  assert.equal(noForecastHelp("short_span"), dayApart);
  assert.equal(
    noForecastHelp("few_readings"),
    "A forecast needs two confirmed readings in the last 30 days.",
  );
});

it("says No readings yet only for an empty history (#623)", () => {
  assert.equal(noneConfirmed(true), "No confirmed reading yet");
  assert.equal(noneConfirmed(false), "No readings yet");
});

it("shows zero use as a forecast and skips only the multiple check when there is no positive average", () => {
  assert.equal(forecastText(null, "hr"), "No forecast");
  assert.equal(forecastText(0, "hr"), "0 hr a day");
  assert.equal(forecastText(18.64, "hr"), "18.6 hr a day");
  for (const recent_confirmed of [[last], daily(0)]) {
    const withoutRate = { ...meter, recent_confirmed };
    assert.equal(flagPreview(withoutRate, 99_999, now), null);
    assert.equal(flagPreview(withoutRate, 140, now), "lower");
    assert.equal(
      flagPreview({ ...withoutRate, kind: "hours" }, 8442, now),
      "hours_per_day",
    );
  }
});

it("keeps the remaining use unchanged across a reset and includes only readings on the new dial", () => {
  assert.equal(shiftedDuePoint(10_000, 8455, 0), 1545);
  assert.equal(shiftedDuePoint(10_000, 8455, 140) - 140, 10_000 - 8455);
  assert.deepEqual(rolloverPreview(last, 8455, 0, now, reading), {
    before: 43,
    after: 140,
    use: 183,
    counts: true,
    shift: -8455,
  });
  assert.equal(rolloverPreview(last, 8455, 200, now, reading)?.counts, false);
  assert.equal(
    rolloverPreview(last, 8455, 0, "2026-12-08T16:00:00.000Z", reading)?.counts,
    false,
  );
  assert.equal(rolloverPreview(last, 8000, 0, now, reading), null);
});

it("uses the shared role actions for editing, recording and decisions", () => {
  const roles = [
    ["Technician", false, true, false, false],
    ["Team lead", false, true, true, false],
    ["Planner", true, true, true, false],
    ["Supervisor", true, true, true, false],
    ["Storekeeper", true, false, false, false],
    ["Manager", true, false, false, false],
    ["Admin", true, false, false, true],
    ["Viewer", false, false, false, false],
    ["Requester", false, false, false, false],
  ] as const;
  for (const [role, edit, record, manage, flagAt] of roles) {
    const actions = meterActions(withRole(sampleSession, role), true, false);
    assert.deepEqual(
      [
        actions.read,
        actions.edit,
        actions.record,
        actions.manage,
        actions.flagAt,
      ],
      [role !== "Requester", edit, record, manage, flagAt],
      role,
    );
  }
  const guest = {
    ...sampleSession,
    rolesAt: {},
    guest: { ends_on: "2026-12-10" },
  };
  assert.equal(meterActions(guest, true, false).read, false);
});

it("hides write entry points offline and at a retired asset while keeping reading access", () => {
  const supervisor = withRole(sampleSession, "Supervisor");
  for (const [online, retired] of [
    [false, false],
    [true, true],
  ] as const) {
    const { read, edit, record, manage, mayCheck } = meterActions(
      supervisor,
      online,
      retired,
    );
    assert.deepEqual(
      [read, edit, record, manage, mayCheck],
      [true, false, false, false, true],
    );
  }
});

it("counts held readings only in All and keeps void history distinct from flags", () => {
  const readings: Reading[] = [
    reading,
    { ...reading, id: "void", status: "void" },
    { ...reading, id: "held", status: "held" },
    { ...reading, id: "confirmed", status: "confirmed" },
  ];
  assert.deepEqual(readingCounts(readings), { all: 4, flagged: 1, void: 1 });
  assert.deepEqual(
    filteredReadings(readings, "flagged").map((r) => r.id),
    ["reading"],
  );
  assert.deepEqual(
    filteredReadings(readings, "void").map((r) => r.id),
    ["void"],
  );
  assert.equal(filteredReadings(readings, "all").length, 4);
});

it("charts adjusted confirmed use and keeps calculable flagged intervals separate", () => {
  const history: MeterHistory = {
    meter,
    pm_plans: [],
    readings: [
      { ...reading, flag: "high_use" },
      { ...reading, id: "void", status: "void" },
    ],
    decisions: [],
    last_confirmed: last,
    confirmed: [
      { id: "old", value: 8360, at: "2026-12-06T15:41:00.000Z", adjustment: 0 },
      { ...last, value: 10, adjustment: -8400 },
    ],
  };
  assert.deepEqual(
    usageBars(history, Date.parse(now), "America/Chicago").map(
      ({ rate, flagged }) => [rate, flagged],
    ),
    [
      [50, false],
      [130, true],
    ],
  );
  assert.deepEqual(
    usageBars(
      { ...history, confirmed: [last] },
      Date.parse(now),
      "America/Chicago",
    ),
    [],
  );
});

it("draws no bar for a confirmed interval under a day inside a longer series (#840)", () => {
  const history: MeterHistory = {
    meter,
    pm_plans: [],
    readings: [],
    decisions: [],
    last_confirmed: null,
    confirmed: [
      {
        id: "dec6",
        value: 7800,
        at: "2026-12-06T15:17:00.000Z",
        adjustment: 0,
      },
      {
        id: "0917",
        value: 8100,
        at: "2026-12-08T15:17:00.000Z",
        adjustment: 0,
      },
      {
        id: "0918",
        value: 8412,
        at: "2026-12-08T15:18:00.000Z",
        adjustment: 0,
      },
    ],
  };
  assert.deepEqual(
    usageBars(history, Date.parse(now), "America/Chicago").map(
      ({ id, rate }) => [id, rate],
    ),
    [["0917", 150]],
  );
});

it("keeps the chart and its average with a forecast even when every interval is under a day (#840)", () => {
  const history: MeterHistory = {
    meter,
    pm_plans: [],
    readings: [],
    decisions: [],
    last_confirmed: null,
    confirmed: [
      { id: "h0", value: 0, at: "2026-12-07T09:00:00.000Z", adjustment: 0 },
      { id: "h12", value: 12, at: "2026-12-07T21:00:00.000Z", adjustment: 0 },
      { id: "h24", value: 24, at: "2026-12-08T09:00:00.000Z", adjustment: 0 },
    ],
  };
  assert.deepEqual(usageChart(history, Date.parse(now), "America/Chicago"), {
    bars: [],
    average: 24,
  });
  assert.equal(
    usageChart(
      {
        ...history,
        confirmed: [
          { id: "m0", value: 0, at: "2026-12-08T15:00:00.000Z", adjustment: 0 },
          { id: "m1", value: 1, at: "2026-12-08T15:01:00.000Z", adjustment: 0 },
        ],
      },
      Date.parse(now),
      "America/Chicago",
    ),
    null,
  );
  // Cached history: the oldest reading has left the 30-day window since it
  // was fetched, and the rest are a minute apart.
  const aged: MeterHistory = {
    ...history,
    confirmed: [
      { id: "old", value: 0, at: "2026-11-01T09:00:00.000Z", adjustment: 0 },
      { id: "m0", value: 30, at: "2026-12-08T15:00:00.000Z", adjustment: 0 },
      { id: "m1", value: 31, at: "2026-12-08T15:01:00.000Z", adjustment: 0 },
    ],
  };
  assert.equal(usageChart(aged, Date.parse(now), "America/Chicago"), null);
});

it("#826: a flagged reading below the last confirmed one draws no bar and leaves the scale to real use", () => {
  const history: MeterHistory = {
    meter,
    pm_plans: [],
    readings: [
      reading,
      { ...reading, id: "lower-2", value: 125 },
      { ...reading, id: "high", value: 9000, flag: "high_use" },
    ],
    decisions: [],
    last_confirmed: last,
    confirmed: [
      { id: "old", value: 8250, at: "2026-12-06T15:41:00.000Z", adjustment: 0 },
      last,
    ],
  };
  const bars = usageBars(history, Date.parse(now), "America/Chicago");
  assert.deepEqual(
    bars.map(({ id, rate, flagged }) => [id, rate, flagged]),
    [
      ["last", 162, false],
      ["high", 588, true],
    ],
  );
  // #830 h: the hatched bar no longer sets the scale.
  assert.equal(usageScale(bars, 39), 162);
  const lowerOnly = usageBars(
    { ...history, readings: [reading] },
    Date.parse(now),
    "America/Chicago",
  );
  assert.deepEqual(
    lowerOnly.map(({ id, flagged }) => [id, flagged]),
    [["last", false]],
  );
  assert.equal(usageScale(lowerOnly, 39), 162);
  assert.equal(usageScale([], -5), 1);
});

it("#830 h: a high flagged reading caps at the top of the plot and leaves the scale to confirmed use and the average", () => {
  const confirmed = (rate: number) => ({ rate, flagged: false });
  const flagged = (rate: number) => ({ rate, flagged: true });
  const bars = [confirmed(150), confirmed(162), flagged(588)];
  const scale = usageScale(bars, 156);
  assert.equal(scale, 162);
  assert.deepEqual(usageBarHeight(confirmed(162), scale, 96), {
    height: 96,
    capped: false,
  });
  assert.deepEqual(usageBarHeight(flagged(588), scale, 96), {
    height: 96,
    capped: true,
  });
  assert.equal(usageBarHeight(confirmed(150), scale, 96).capped, false);
  assert.ok(usageBarHeight(confirmed(150), scale, 96).height > 80);
  // A flagged bar under the scale draws at its own height.
  assert.deepEqual(usageBarHeight(flagged(81), scale, 96), {
    height: 48,
    capped: false,
  });
  // A confirmed bar that sets the scale fills the plot and is never marked,
  // even when the division rounds past it.
  assert.deepEqual(usageBarHeight(confirmed(1.35), 1.35, 96), {
    height: 96,
    capped: false,
  });
  // The average alone can set the scale.
  assert.equal(usageScale([confirmed(40)], 60), 60);
  assert.deepEqual(usageBarHeight(confirmed(0), scale, 96), {
    height: 1,
    capped: false,
  });
});

it("every web surface reads the forecast from the readings it holds and now, not a fetched rate (#840)", () => {
  // An asset-row summary or cached history: a day apart when fetched...
  const held: Point[] = [
    { id: "a", value: 100, at: "2026-11-08T15:41:00.000Z", adjustment: 0 },
    { id: "b", value: 140, at: "2026-11-09T15:41:00.000Z", adjustment: 0 },
    { id: "c", value: 141, at: "2026-11-09T15:42:00.000Z", adjustment: 0 },
  ];
  assert.equal(
    forecastAt(held, "2026-12-08T15:40:00.000Z").average,
    (41 * 86_400_000) / 86_460_000,
  );
  // ...then "a" ages out of the 30 days and the rest are a minute apart.
  assert.deepEqual(forecastAt(held, "2026-12-08T15:42:00.000Z"), {
    average: null,
    none: "short_span",
    flagCheck: false,
    readings: [],
  });
  const summary = { ...meter, recent_confirmed: held };
  assert.equal(flagPreview(summary, 9999, "2026-12-08T15:42:00.000Z"), null);
});

it("a same-time confirmed step draws no bar of its own, and the day before it ends at the last value (#840)", () => {
  const day = (n: number) => `2026-12-0${n}T12:00:00.000Z`;
  const history: MeterHistory = {
    meter,
    pm_plans: [],
    readings: [],
    decisions: [],
    last_confirmed: null,
    confirmed: [
      { id: "d1", value: 0, at: day(1), adjustment: 0 },
      { id: "d2", value: 100, at: day(2), adjustment: 0 },
      { id: "d2b", value: 200, at: day(2), adjustment: 0 },
    ],
  };
  assert.deepEqual(
    usageBars(history, Date.parse(day(3)), "America/Chicago").map(
      ({ id, rate }) => [id, rate],
    ),
    [["d2b", 200]],
  );
});

it("a rollover is never a chart endpoint: no chart under a day of readings, and use carries across it (#840)", () => {
  const day = (n: number) => `2026-12-0${n}T12:00:00.000Z`;
  const base = {
    meter,
    pm_plans: [],
    readings: [],
    decisions: [],
    last_confirmed: null,
  };
  const minuteThenRollover: MeterHistory = {
    ...base,
    confirmed: [
      { id: "a", value: 100, at: "2026-12-01T12:00:00.000Z", adjustment: 0 },
      { id: "b", value: 101, at: "2026-12-01T12:01:00.000Z", adjustment: 0 },
      { id: "r", value: 0, at: day(3), adjustment: -110, reset: true },
    ],
  };
  const now = Date.parse(day(4));
  assert.equal(usageChart(minuteThenRollover, now, "America/Chicago"), null);
  assert.deepEqual(usageBars(minuteThenRollover, now, "America/Chicago"), []);
  const across: MeterHistory = {
    ...base,
    confirmed: [
      { id: "a", value: 1000, at: day(1), adjustment: 0 },
      { id: "r", value: 0, at: day(2), adjustment: -1200, reset: true },
      { id: "b", value: 30, at: day(3), adjustment: -1200 },
    ],
  };
  const chart = usageChart(across, now, "America/Chicago");
  assert.equal(chart?.average, 115);
  assert.deepEqual(
    chart?.bars.map(({ id, rate }) => [id, rate]),
    [["b", 115]],
  );
});

it("a flagged bar starts at a reading the forecast measured, never at a reset, and needs a day (#840)", () => {
  const day = (n: number) => `2026-12-0${n}T12:00:00.000Z`;
  const flagged = (id: string, value: number, at: string): Reading => ({
    ...reading,
    id,
    value,
    recorded_at: at,
    flag: "high_use",
  });
  const history: MeterHistory = {
    meter,
    pm_plans: [],
    decisions: [],
    last_confirmed: null,
    confirmed: [
      { id: "a", value: 100, at: day(1), adjustment: 0 },
      { id: "b", value: 200, at: day(2), adjustment: 0 },
      { id: "r", value: 0, at: day(3), adjustment: -210, reset: true },
    ],
    readings: [
      flagged("spike", 400, day(4)),
      flagged("soon", 900, "2026-12-02T12:30:00.000Z"),
    ],
  };
  const bars = usageBars(history, Date.parse(day(5)), "America/Chicago");
  // (400 - 200 + 210) over the 2 days since b, not 400 a day since the reset.
  assert.deepEqual(
    bars.map(({ id, rate, flagged }) => [id, rate, flagged]),
    [
      ["b", 100, false],
      ["spike", 205, true],
    ],
  );
});

it("a stored flag names the multiple it was checked against, not today's (#842)", () => {
  const checked: Reading = {
    ...reading,
    flag: "high_use",
    flag_multiple: 3,
    flag_rate: 401,
  };
  const edited = { ...meter, flag_multiple: 5 };
  assert.equal(
    storedFlagText(checked, edited),
    "More than 3 × the usual use per day",
  );
  assert.match(flagSentence(checked, edited), /3 ×/);
  // A flag raised before its basis was stored reads the meter's multiple.
  assert.equal(
    storedFlagText({ ...checked, flag_multiple: null }, edited),
    "More than 5 × the usual use per day",
  );
  assert.equal(
    storedFlagText(reading, meter),
    "Lower than the last confirmed reading",
  );
  assert.equal(
    flagSentence(reading, meter),
    "is lower than the last confirmed reading",
  );
});

it("a flagged bar shows the rate its flag was checked at, through a later confirmation (#842)", () => {
  // The #840 server fixture: 0 on day 0, 100 on day 1, 501 on day 2 flagged
  // at 401 a day, then 400 on day 1.5 confirmed.
  const day = (n: number) =>
    new Date(
      Date.parse("2026-12-01T12:00:00.000Z") + n * 86_400_000,
    ).toISOString();
  const spike: Reading = {
    ...reading,
    id: "spike",
    value: 501,
    recorded_at: day(2),
    flag: "high_use",
    flag_multiple: 3,
    flag_rate: 401,
  };
  const history = (confirmed: Point[]): MeterHistory => ({
    meter,
    pm_plans: [],
    decisions: [],
    last_confirmed: null,
    confirmed,
    readings: [spike],
  });
  const a = { id: "a", value: 0, at: day(0), adjustment: 0 };
  const b = { id: "b", value: 100, at: day(1), adjustment: 0 };
  const between = { id: "c", value: 400, at: day(1.5), adjustment: 0 };
  const rate = (h: MeterHistory) =>
    usageBars(h, Date.parse(day(3)), "America/Chicago").find(
      (bar) => bar.id === "spike",
    )?.rate;
  assert.equal(rate(history([a, b])), 401);
  assert.equal(rate(history([a, b, between])), 401);
});

it("at the same time, only a point the server confirmed before it judged the flag can hide a hatched bar (#840)", () => {
  const day = (n: number) => `2026-12-0${n}T12:00:00.000Z`;
  const a = { id: "a", value: 100, at: day(1), adjustment: 0, sync_seq: "1" };
  const b = { id: "b", value: 200, at: day(2), adjustment: 0, sync_seq: "2" };
  const r = {
    id: "r",
    value: 0,
    at: day(3),
    adjustment: -210,
    reset: true,
    sync_seq: "3",
  };
  const decision = (
    kind: Decision["kind"],
    id: string,
    seq: string,
  ): Decision => ({
    id: `d${seq}`,
    kind,
    reading_id: id,
    reason: null,
    actor_name: "Ana",
    created_at: day(3),
    effective_at: day(3),
    old_final: null,
    new_start: null,
    sync_seq: seq,
  });
  const flagged = (
    confirmed: Point[],
    readings: Reading[],
    decisions: Decision[] = [],
  ) =>
    usageBars(
      {
        meter,
        pm_plans: [],
        last_confirmed: null,
        confirmed,
        readings,
        decisions,
      },
      Date.parse(day(5)),
      "America/Chicago",
    )
      .filter((bar) => bar.flagged)
      .map(({ id, rate }) => [id, rate]);
  const at = (n: number, id: string, value: number, seq: string): Reading => ({
    ...reading,
    id,
    value,
    recorded_at: day(n),
    sync_seq: seq,
  });
  // Confirmed 20 saved first, then a lower 0 at the same time: no bar.
  assert.deepEqual(
    flagged(
      [
        a,
        b,
        r,
        { id: "c", value: 20, at: day(4), adjustment: -210, sync_seq: "4" },
      ],
      [at(4, "low", 0, "5")],
    ),
    [],
  );
  // Flagged 400 saved first, then 500 at the same time: the 400 bar stays,
  // (400 - 200 + 210) over 2 days from the day 2 reading.
  assert.deepEqual(
    flagged(
      [
        a,
        b,
        r,
        { id: "c", value: 500, at: day(4), adjustment: -210, sync_seq: "5" },
      ],
      [{ ...at(4, "f", 400, "4"), flag: "high_use" }],
    ),
    [["f", 205]],
  );
  // 600 then 550 at the same time, both flagged against 200; 600 confirmed
  // afterwards. 550 was judged before 600 was confirmed, so its bar stays.
  assert.deepEqual(
    flagged(
      [
        a,
        b,
        { id: "six", value: 600, at: day(3), adjustment: 0, sync_seq: "3" },
      ],
      [{ ...at(3, "five", 550, "4"), flag: "high_use" }],
      [decision("confirm", "six", "5")],
    ),
    [["five", 350]],
  );
  // After a rollover, a held 150, then a confirmed 300 at the same time,
  // then 150 released as lower against 300: no bar.
  assert.deepEqual(
    flagged(
      [
        a,
        b,
        r,
        {
          id: "three",
          value: 300,
          at: day(3),
          adjustment: -210,
          sync_seq: "5",
        },
      ],
      [at(3, "held", 150, "4")],
      [decision("release", "held", "6")],
    ),
    [],
  );
});

it("the preview explains a lower reading against the point it was checked with, not a later reset (#844)", () => {
  const day = (n: number) =>
    new Date(
      Date.parse("2026-12-07T12:00:00.000Z") + n * 86_400_000,
    ).toISOString();
  const confirmed: Point = { id: "b", value: 125, at: day(1), adjustment: 0 };
  const reset: Point = { id: "r", value: 10, at: day(3), adjustment: -150 };
  const ahead: MeterSummary = {
    ...meter,
    last_confirmed: reset,
    recent_confirmed: [
      { id: "a", value: 0, at: day(0), adjustment: 0 },
      confirmed,
      reset,
    ],
  };
  assert.equal(flagPreview(ahead, 50, day(2)), "lower");
  assert.equal(previewPoint(ahead, day(2)), confirmed);
  assert.equal(
    flagText("lower", ahead, previewPoint(ahead, day(2)), null, 50, day(2)),
    "Lower than the last confirmed reading (125 cycles)",
  );
  assert.equal(previewPoint(ahead, day(-1)), null);
});

it("a lower flag draws no bar, even after an earlier reading is confirmed (#842)", () => {
  const day = (n: number) =>
    new Date(
      Date.parse("2026-12-01T12:00:00.000Z") + n * 86_400_000,
    ).toISOString();
  const low: Reading = {
    ...reading,
    id: "low",
    value: 90,
    recorded_at: day(3),
    flag: "lower",
    flag_multiple: null,
    flag_rate: null,
  };
  const bars = (confirmed: Point[]) =>
    usageBars(
      {
        meter,
        pm_plans: [],
        decisions: [],
        last_confirmed: null,
        confirmed,
        readings: [low],
      },
      Date.parse(day(4)),
      "America/Chicago",
    ).filter((bar) => bar.id === "low");
  const a = { id: "a", value: 0, at: day(0), adjustment: 0 };
  const b = { id: "b", value: 100, at: day(1), adjustment: 0 };
  assert.deepEqual(bars([a, b]), []);
  assert.deepEqual(
    bars([a, b, { id: "c", value: 80, at: day(2), adjustment: 0 }]),
    [],
  );
});

it("lays a flagged reading alongside a confirmed reading on the same site day", () => {
  const bar = {
    at: "2026-12-02T10:00:00Z",
    day: 1,
    rate: 14,
    flagged: false,
    id: "confirmed",
  };
  const data = [
    { ...bar, at: "2026-12-03T10:00:00Z", day: 2, id: "next" },
    bar,
    { ...bar, at: "2026-12-02T17:00:00Z", flagged: true, id: "flag" },
  ];
  const columns = usageColumns(data);
  assert.deepEqual(
    columns.map((c) => c.id),
    ["confirmed", "flag", "next"],
  );
  assert.equal(data[0]?.id, "next");
  const [first, flagged, last] = columns;
  assert.ok(first && flagged && last);
  assert.ok(first.x + first.width < flagged.x);
  assert.ok(flagged.x + flagged.width < last.x);
  assert.equal(first.width, flagged.width);
  assert.ok(last.width > first.width);
  assert.deepEqual(usageColumns([]), []);
});
