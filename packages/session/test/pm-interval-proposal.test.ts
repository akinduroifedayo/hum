import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { inLocale, untranslatedWords } from "@hum/i18n";
import {
  AI_FEATURES,
  aiFeatures,
  type IntervalEvidence,
  type IntervalFacts,
  intervalEvidenceCount,
  intervalEvidenceHead,
  intervalEvidenceRows,
  intervalLine,
  intervalProposalHead,
  intervalSpoken,
  intervalVersionNote,
  intervalWhy,
  judgeIntervalAnswer,
  visitsSaved,
} from "../src/index.ts";

const timePm: IntervalFacts = {
  interval_days: 90,
  lead_days: 7,
  meter_interval: null,
  average_per_day: null,
  cycles: 4,
  checks: new Map([
    ["c1", { bad: 3, total: 4 }],
    ["c2", { bad: 0, total: 4 }],
  ]),
  readings: new Map([
    ["r1", { bad: 1, total: 4 }],
    ["r2", { bad: 0, total: 4 }],
  ]),
  work_orders: new Set(["w1", "w2"]),
  anything_bad: true,
};
const calm: IntervalFacts = {
  ...timePm,
  checks: new Map([["c2", { bad: 0, total: 4 }]]),
  readings: new Map([["r2", { bad: 0, total: 4 }]]),
  work_orders: new Set(),
  anything_bad: false,
};
const answer = (proposal: Record<string, unknown> | null) => ({ proposal });
const cites = { check: null, reading: null, work_orders: [] };

describe("judging the model's answer (#526)", () => {
  it("takes a shorter interval with at least two bad cited records", () => {
    const verdict = judgeIntervalAnswer(
      answer({ ...cites, interval_days: 60, check: "c1", work_orders: ["w1"] }),
      timePm,
    );
    assert.deepEqual(verdict?.change, {
      from_interval_days: 90,
      to_interval_days: 60,
      from_meter_interval: null,
      to_meter_interval: null,
    });
    assert.equal(verdict?.direction, "shorter");
    assert.equal(verdict?.visits_saved, null);
    assert.ok(
      judgeIntervalAnswer(
        answer({ ...cites, interval_days: 60, work_orders: ["w1", "w2"] }),
        timePm,
      ),
    );
  });

  it("refuses a shorter interval on one bad record, or citing a good one", () => {
    for (const proposal of [
      { ...cites, interval_days: 60, reading: "r1" },
      { ...cites, interval_days: 60, work_orders: ["w1"] },
      { ...cites, interval_days: 60, check: "c1", reading: "r2" },
    ])
      assert.equal(judgeIntervalAnswer(answer(proposal), timePm), null);
  });

  it("takes a longer interval only when nothing went wrong and a visit is saved", () => {
    const verdict = judgeIntervalAnswer(
      answer({ ...cites, interval_days: 120, check: "c2" }),
      calm,
    );
    assert.equal(verdict?.direction, "longer");
    assert.equal(verdict?.visits_saved, 1);
    assert.equal(
      judgeIntervalAnswer(
        answer({ ...cites, interval_days: 120, check: "c2" }),
        { ...calm, anything_bad: true },
      ),
      null,
      "a failed safety step blocks a longer interval",
    );
    assert.equal(
      judgeIntervalAnswer(answer({ ...cites, interval_days: 120 }), calm),
      null,
      "a longer interval cites a good check or reading",
    );
    assert.equal(
      judgeIntervalAnswer(
        answer({ ...cites, interval_days: 100, check: "c2" }),
        calm,
      ),
      null,
      "90 to 100 days saves less than a visit a year",
    );
  });

  it("takes a longer interval only on a check or reading answered every cycle", () => {
    const gap: IntervalFacts = {
      ...calm,
      checks: new Map([["c2", { bad: 0, total: 3 }]]),
    };
    assert.equal(
      judgeIntervalAnswer(
        answer({ ...cites, interval_days: 120, check: "c2" }),
        gap,
      ),
      null,
      "a cycle with no result is no support",
    );
    assert.equal(
      judgeIntervalAnswer(
        answer({ ...cites, interval_days: 120, check: "c2", reading: "r2" }),
        gap,
      ),
      null,
      "every cited record needs a result each cycle",
    );
    assert.ok(
      judgeIntervalAnswer(
        answer({ ...cites, interval_days: 120, reading: "r2" }),
        gap,
      ),
    );
  });

  it("keeps the change within half to double, past the lead time", () => {
    const shorter = { ...cites, check: "c1", work_orders: ["w1"] };
    for (const days of [44, 7, 181])
      assert.equal(
        judgeIntervalAnswer(
          answer({ ...shorter, interval_days: days }),
          days > 90 ? calm : timePm,
        ),
        null,
      );
    assert.equal(
      judgeIntervalAnswer(answer({ ...shorter, interval_days: 45 }), {
        ...timePm,
        lead_days: 45,
      }),
      null,
    );
    assert.ok(
      judgeIntervalAnswer(answer({ ...shorter, interval_days: 45 }), timePm),
    );
  });

  it("refuses unknown keys, unknown or repeated refs, missing triggers and unchanged values", () => {
    for (const body of [
      answer({ ...cites, interval_days: 60, check: "c1", why: "Trust me" }),
      { proposal: { ...cites, interval_days: 60 }, note: "extra" },
      answer({ ...cites, interval_days: 60, check: "c9", work_orders: ["w1"] }),
      answer({ ...cites, interval_days: 60, work_orders: ["w1", "w1"] }),
      answer({ ...cites, interval_days: 60, work_orders: ["w1", "x"] }),
      answer({ ...cites, meter_interval: 1500, work_orders: ["w1", "w2"] }),
      answer({ ...cites, interval_days: 90, work_orders: ["w1", "w2"] }),
      answer({ ...cites, interval_days: 60.5, work_orders: ["w1", "w2"] }),
      answer({ interval_days: 60, work_orders: ["w1", "w2"] }),
      answer({ ...cites }),
      answer(null),
      "{}",
      null,
    ])
      assert.equal(
        judgeIntervalAnswer(body, timePm),
        null,
        JSON.stringify(body),
      );
  });

  it("moves both triggers of a combined PM the same way, or not at all", () => {
    const combined: IntervalFacts = {
      ...timePm,
      meter_interval: 2000,
      average_per_day: 20,
    };
    const both = { ...cites, check: "c1", work_orders: ["w1"] };
    assert.ok(
      judgeIntervalAnswer(
        answer({ ...both, interval_days: 60, meter_interval: 1500 }),
        combined,
      ),
    );
    assert.equal(
      judgeIntervalAnswer(
        answer({ ...both, interval_days: 60, meter_interval: 2500 }),
        combined,
      ),
      null,
    );
  });

  it("shortens a combined PM only when it brings visits sooner", () => {
    // Every 90 days or 2,000 run hours at 20 a day (100 days): time comes first.
    const combined: IntervalFacts = {
      ...timePm,
      meter_interval: 2000,
      average_per_day: 20,
    };
    const cited = { ...cites, check: "c1", work_orders: ["w1"] };
    assert.equal(
      judgeIntervalAnswer(answer({ ...cited, meter_interval: 1900 }), combined),
      null,
      "1,900 run hours is 95 days: still after 90 days, so no visit sooner",
    );
    assert.ok(
      judgeIntervalAnswer(answer({ ...cited, meter_interval: 1500 }), combined),
      "1,500 run hours is 75 days: sooner than 90",
    );
    assert.ok(
      judgeIntervalAnswer(answer({ ...cited, meter_interval: 1900 }), {
        ...combined,
        average_per_day: null,
      }),
      "without a usable average Hum can't tell, and leaves it",
    );
  });

  it("counts visits saved by days, by the meter's average use, or by whichever comes first", () => {
    const longerDays = {
      from_interval_days: 90,
      to_interval_days: 180,
      from_meter_interval: null,
      to_meter_interval: null,
    };
    assert.equal(visitsSaved(timePm, longerDays), 2);
    const meterOnly = {
      interval_days: null,
      meter_interval: 1000,
      average_per_day: 20,
    };
    const longerMeter = {
      from_interval_days: null,
      to_interval_days: null,
      from_meter_interval: 1000,
      to_meter_interval: 2000,
    };
    // 7.3 a year at 1,000 run hours, 3.65 at 2,000.
    assert.equal(visitsSaved(meterOnly, longerMeter), 4);
    assert.equal(
      visitsSaved({ ...meterOnly, average_per_day: null }, longerMeter),
      null,
    );
    // Combined: the meter comes first (every 50 days), so 90 → 180 days saves nothing.
    assert.equal(
      visitsSaved({ ...meterOnly, interval_days: 90 }, longerDays),
      0,
    );
  });
});

const filterCheck: NonNullable<IntervalEvidence["check"]> = {
  title: "Inlet filter condition",
  section: null,
  bad: 3,
  total: 4,
  results: [
    {
      work_order_id: "o4",
      code: "WO-104",
      on: "2026-12-01",
      outcome: "fail",
    },
    {
      work_order_id: "o3",
      code: "WO-103",
      on: "2026-11-03",
      outcome: "fail",
    },
    {
      work_order_id: "o2",
      code: "WO-102",
      on: "2026-08-05",
      outcome: "pass",
    },
    {
      work_order_id: "o1",
      code: "WO-101",
      on: "2026-05-07",
      outcome: "fail",
    },
  ],
};
const evidence: IntervalEvidence = {
  cycles: 4,
  since: "2026-07-04",
  until: "2026-12-01",
  asset: { id: "a1", name: "Air Compressor AC-2", code: "DL-3" },
  meter: null,
  check: filterCheck,
  reading: {
    title: "Filter pressure drop",
    unit: "mbar",
    min: null,
    max: 50,
    bad: 3,
    results: [
      {
        work_order_id: "o3",
        code: "WO-103",
        on: "2026-11-03",
        value: 62,
        outside: true,
      },
      {
        work_order_id: "o2",
        code: "WO-102",
        on: "2026-08-05",
        value: 58,
        outside: true,
      },
      {
        work_order_id: "o1",
        code: "WO-101",
        on: "2026-05-07",
        value: 55,
        outside: true,
      },
    ],
  },
  work_orders: [
    {
      id: "b1",
      code: "WO-120",
      title: "Low air pressure",
      reported_on: "2026-10-02",
      problem: "Inlet filter clogged",
    },
    {
      id: "b2",
      code: "WO-121",
      title: "Compressor trips",
      reported_on: "2026-11-20",
      problem: null,
    },
  ],
  breakdowns: 2,
};
const shorter = {
  from_interval_days: 90,
  to_interval_days: 60,
  from_meter_interval: null,
  to_meter_interval: null,
};

describe("the words of a proposal (#526)", () => {
  it("names only the trigger that changes, and both when both do", () => {
    assert.equal(intervalLine(shorter, null), "Every 90 days → Every 60 days");
    assert.equal(
      intervalSpoken(shorter, null),
      "Every 90 days now, every 60 days proposed",
    );
    const runHours = { name: "Run hours", unit: "hr", kind: "hours" as const };
    const meter = {
      from_interval_days: null,
      to_interval_days: null,
      from_meter_interval: 2000,
      to_meter_interval: 1500,
    };
    assert.equal(
      intervalLine(meter, runHours),
      "Every 2,000 run hours → Every 1,500 run hours",
    );
    assert.equal(
      intervalLine(
        { ...shorter, from_meter_interval: 2000, to_meter_interval: 1500 },
        runHours,
      ),
      "Every 90 days or every 2,000 run hours → Every 60 days or every 1,500 run hours",
    );
    assert.equal(
      intervalLine(meter, {
        name: "Bottles",
        unit: "bottles",
        kind: "counter",
      }),
      "Every 2,000 bottles → Every 1,500 bottles",
    );
  });

  it("works out the why and the evidence rows from the records", () => {
    assert.equal(intervalEvidenceCount(evidence), 9);
    assert.equal(intervalEvidenceHead(9), "Evidence Hum used · 9 records");
    assert.equal(
      intervalProposalHead("2026-12-12T09:00:00Z", "America/Chicago"),
      "Proposal from Hum · 12 Dec 2026",
    );
    assert.equal(
      intervalWhy({ direction: "shorter", evidence, visits_saved: null }),
      "Why: the check “Inlet filter condition” failed on 3 of the last 4 cycles, the reading “Filter pressure drop” was outside its limits 3 of the last 3 times and 2 Breakdown work orders were reported between cycles, such as “Inlet filter clogged”. A shorter interval would reach the problem sooner.",
    );
    const rows = intervalEvidenceRows(evidence);
    assert.deepEqual(
      rows.map((row) => [row.label, row.line, row.open]),
      [
        [
          "Checklist results",
          "Inlet filter condition · Fail on 3 of the last 4 cycles",
          null,
        ],
        [
          "Readings",
          "Filter pressure drop · 62, 58 and 55 mbar on 3 Nov, 5 Aug and 7 May · limit 50 mbar",
          "Open 3 readings",
        ],
        [
          "Work orders",
          "2 Breakdown work orders between cycles · such as “Inlet filter clogged”",
          null,
        ],
      ],
    );
    assert.deepEqual(
      rows[2]?.chips.map((chip) => chip.code),
      ["WO-120", "WO-121"],
    );
  });

  it("quotes a problem for all the Breakdown work orders only when they all name it", () => {
    const clogged = evidence.work_orders.map((order) => ({
      ...order,
      problem: "Inlet filter clogged",
    }));
    const same: IntervalEvidence = { ...evidence, work_orders: clogged };
    assert.match(
      intervalWhy({ direction: "shorter", evidence: same, visits_saved: null }),
      /2 Breakdown work orders between cycles named “Inlet filter clogged”\./,
    );
    assert.equal(
      intervalEvidenceRows(same)[2]?.line,
      "2 Breakdown work orders between cycles · “Inlet filter clogged”",
    );
    const titled: IntervalEvidence = {
      ...evidence,
      work_orders: evidence.work_orders.map((o) => ({ ...o, problem: null })),
    };
    assert.match(
      intervalWhy({
        direction: "shorter",
        evidence: titled,
        visits_saved: null,
      }),
      /2 Breakdown work orders were reported between cycles\./,
    );
    assert.equal(
      intervalEvidenceRows(titled)[2]?.line,
      "2 Breakdown work orders between cycles · such as “Low air pressure”",
    );
  });

  it("counts a failed check against every cycle looked at, answered or not", () => {
    const gap: IntervalEvidence = {
      ...evidence,
      check: {
        ...filterCheck,
        bad: 2,
        total: 3,
        results: filterCheck.results.slice(0, 3),
      },
      reading: null,
      work_orders: [],
    };
    assert.match(
      intervalWhy({ direction: "shorter", evidence: gap, visits_saved: null }),
      /failed on 2 of the last 4 cycles/,
    );
    assert.equal(
      intervalEvidenceRows(gap)[0]?.line,
      "Inlet filter condition · Fail on 2 of the last 4 cycles",
    );
  });

  it("says a longer interval's saving, and that no Breakdown was found", () => {
    const quiet: IntervalEvidence = {
      ...evidence,
      check: { ...filterCheck, bad: 0 },
      reading: null,
      work_orders: [],
      breakdowns: 0,
    };
    assert.equal(
      intervalWhy({ direction: "longer", evidence: quiet, visits_saved: 4 }),
      "Why: the check “Inlet filter condition” passed on all of the last 4 cycles and no Breakdown work order was reported on DL-3 between cycles. A longer interval would save about 4 visits a year.",
    );
    assert.deepEqual(
      intervalEvidenceRows(quiet).map((row) => row.line),
      [
        "Inlet filter condition · Pass on all of the last 4 cycles",
        "No Breakdown work order on DL-3 between cycles since 4 Jul 2026",
      ],
    );
  });

  it("shows four work orders as chips, and more as three and a count", () => {
    const many = (n: number) =>
      intervalEvidenceRows({
        ...evidence,
        check: null,
        reading: null,
        work_orders: Array.from({ length: n }, (_, i) => ({
          id: `b${i}`,
          code: `WO-${130 + i}`,
          title: "Low air pressure",
          reported_on: "2026-10-02",
          problem: null,
        })),
      })[0];
    assert.equal(many(4)?.chips.length, 4);
    assert.equal(many(4)?.more, null);
    assert.equal(many(6)?.chips.length, 3);
    assert.equal(many(6)?.more, "+3 more");
    assert.equal(
      many(6)?.line,
      "6 Breakdown work orders between cycles · “Low air pressure”",
    );
  });

  it("notes the version an approval made", () => {
    assert.equal(
      intervalVersionNote(shorter, null, "Priya Nair", 9),
      "Interval every 90 days → every 60 days. Proposal from Hum, approved by Priya Nair. 9 evidence records kept.",
    );
  });

  it("takes every word from the catalog", () => {
    const words = inLocale("pseudo", () =>
      [
        intervalLine(shorter, null),
        intervalWhy({ direction: "shorter", evidence, visits_saved: null }),
        ...intervalEvidenceRows(evidence).map((row) => row.line),
      ].join(" "),
    );
    // Record titles are data; month names come from the reader's date format.
    const data =
      /^(Inlet|filter|condition|Filter|pressure|drop|mbar|clogged|Nov|Aug|May)$/;
    assert.deepEqual(
      untranslatedWords(words).filter((word) => !data.test(word)),
      [],
    );
  });

  it("lists the feature in AI settings with what it sends", () => {
    assert.ok(aiFeatures.includes("pm_interval_proposals"));
    assert.equal(
      AI_FEATURES.pm_interval_proposals.label,
      "PM interval proposals",
    );
    assert.deepEqual(
      AI_FEATURES.pm_interval_proposals.sends.map((s) => s.field),
      [
        "asset_type",
        "pm",
        "cycles",
        "checks",
        "readings",
        "work_orders",
        "decisions",
      ],
    );
  });
});
