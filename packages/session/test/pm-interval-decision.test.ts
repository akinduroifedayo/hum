import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { inLocale, untranslatedWords } from "@hum/i18n";
import {
  type IntervalMeter,
  type IntervalNextDue,
  type IntervalProposalView,
  intervalApprovalComparison,
  intervalApproveDialog,
  intervalDecisionButtons,
  intervalDecisionRefusal,
  intervalDismissDialog,
  intervalHeading,
  intervalLoadFailed,
  intervalNarrowFoot,
  intervalNextDueLines,
  intervalNextDueOf,
  intervalNoLongerApplies,
  intervalOffline,
  intervalReadingDetails,
  intervalShortRows,
  type PmMeterInfo,
  type PmOpenOrder,
  type PmRow,
  readIntervalProposalAnswer,
} from "../src/index.ts";

const results = (codes: string[], on = "2026-11-03") =>
  codes.map((code) => ({ work_order_id: `id-${code}`, code, on }));
const CODES = ["WO-2298", "WO-2171", "WO-2054", "WO-1936"];

const proposal: IntervalProposalView = {
  id: "32d7",
  pm_id: "8dc9",
  from_interval_days: 90,
  to_interval_days: 60,
  from_meter_interval: null,
  to_meter_interval: null,
  direction: "shorter",
  evidence: {
    cycles: 4,
    since: "2026-02-06",
    until: "2026-11-03",
    asset: { id: "a1", name: "Air Compressor AC-2", code: "AST-0001" },
    meter: null,
    check: {
      title: "Inlet filter condition",
      section: "Checks",
      bad: 3,
      total: 4,
      results: results(CODES).map((r, i) => ({
        ...r,
        outcome: i < 3 ? "fail" : "pass",
      })),
    },
    reading: {
      title: "Filter pressure drop",
      unit: "mbar",
      min: null,
      max: 50,
      bad: 3,
      results: results(CODES.slice(0, 3)).map((r) => ({
        ...r,
        value: 58,
        outside: true,
      })),
    },
    work_orders: [
      {
        id: "w1",
        code: "WO-2311",
        title: "High discharge temperature",
        reported_on: "2026-11-12",
        problem: "Inlet filter blocked",
      },
      {
        id: "w2",
        code: null,
        title: "Compressor tripped",
        reported_on: "2026-08-02",
        problem: null,
      },
    ],
    breakdowns: 2,
  },
  evidence_count: 9,
  visits_saved: null,
  proposed_at: "2026-12-12T10:34:22.003Z",
  time_zone: "Europe/Berlin",
  version: 3,
  next_version: 4,
  may_decide: true,
};
const { evidence } = proposal;
const { check, reading } = evidence;
assert.ok(check && reading);

const longer: IntervalProposalView = {
  ...proposal,
  from_interval_days: 30,
  to_interval_days: 45,
  direction: "longer",
  visits_saved: 4,
};

const METER = "66666666-6666-4666-8666-666666666666";
const meterProposal: IntervalProposalView = {
  ...proposal,
  from_interval_days: null,
  to_interval_days: null,
  from_meter_interval: 500,
  to_meter_interval: 333,
};

const runHours: IntervalMeter = {
  name: "Run hours",
  unit: "hr",
  kind: "hours",
};

const pm = (over: Partial<PmRow> = {}): PmRow => ({
  id: "44444444-4444-4444-8444-000000000001",
  site_id: "11111111-1111-4111-8111-111111111111",
  code: "PM-0042",
  asset_id: "22222222-2222-4222-8222-222222222222",
  title: "Inspect inlet filter",
  sub_type_id: null,
  mode: "fixed",
  interval_days: 90,
  start_on: "2026-11-03",
  lead_days: 7,
  estimated_hours: 1,
  default_crew_id: null,
  urgency: "normal",
  tolerance_share: null,
  switched_off: false,
  next_due_on: "2027-02-01",
  cycle_index: 1,
  version: 3,
  group_key: null,
  ...over,
});

const openOrder: PmOpenOrder = {
  id: "55555555-5555-4555-8555-555555555555",
  code: "WO-2412",
  status: "scheduled",
  cycle_index: 1,
  due_on: "2026-12-31",
  version: 3,
  on_time_from: null,
  on_time_through: null,
  group_key: null,
};

type At = Parameters<typeof intervalNextDueOf>[1];
const at = (over: Partial<At> = {}): At => ({
  pm: pm(),
  today: "2026-12-14",
  siteShare: 0.1,
  assetState: "in_service",
  state: "on",
  open: null,
  meter: null,
  lastDue: null,
  ...over,
});

const point = (due_on: string | null, due_reading: number | null = null) => ({
  due_on,
  due_reading,
});
const points = (
  from: ReturnType<typeof point>,
  to: ReturnType<typeof point>,
  opens = false,
): IntervalNextDue => ({ kind: "points", from, to, opens });

describe("reading Hum's answer (#526)", () => {
  it("reads a proposal, and none", () => {
    assert.deepEqual(
      readIntervalProposalAnswer(JSON.parse(JSON.stringify({ proposal }))),
      { proposal },
    );
    assert.deepEqual(readIntervalProposalAnswer({ proposal: null }), {
      proposal: null,
    });
    const bare: IntervalProposalView = {
      ...proposal,
      from_meter_interval: 500,
      to_meter_interval: 333.5,
      evidence: {
        ...evidence,
        asset: { ...evidence.asset, code: null },
        meter: { name: "Strokes", unit: "strokes", kind: "counter" },
        check: null,
        reading: null,
        work_orders: [],
      },
    };
    assert.deepEqual(readIntervalProposalAnswer({ proposal: bare }), {
      proposal: bare,
    });
  });

  it("rejects what it can't read", () => {
    const bad: Record<string, unknown> = {
      "no proposal key": {},
      "not an object": "proposal",
      nothing: null,
      "no changed trigger": {
        proposal: {
          ...proposal,
          from_interval_days: null,
          to_interval_days: null,
        },
      },
      "a half pair": { proposal: { ...proposal, to_interval_days: null } },
      "a half meter pair": {
        proposal: { ...proposal, to_meter_interval: 333 },
      },
      "the same interval": { proposal: { ...proposal, to_interval_days: 90 } },
      "a missing pair": {
        proposal: { ...proposal, from_meter_interval: undefined },
      },
      "days in text": { proposal: { ...proposal, to_interval_days: "60" } },
      "half a day": { proposal: { ...proposal, to_interval_days: 60.5 } },
      "an unknown direction": { proposal: { ...proposal, direction: "same" } },
      "no version": { proposal: { ...proposal, next_version: null } },
      "no say on deciding": { proposal: { ...proposal, may_decide: null } },
      "a bad time": { proposal: { ...proposal, proposed_at: "soon" } },
      "no evidence": { proposal: { ...proposal, evidence: null } },
    };
    const badEvidence: Record<string, unknown> = {
      "a bad day": { since: "2026-13-01" },
      "an unknown meter kind": { meter: { ...runHours, kind: "level" } },
      "a missing check": { check: undefined },
      "an unknown outcome": {
        check: {
          ...check,
          results: [{ ...results(["WO-1"])[0], outcome: "maybe" }],
        },
      },
      "a work order with no day": {
        work_orders: [{ ...evidence.work_orders[0], reported_on: null }],
      },
      "no work order list": { work_orders: null },
    };
    for (const [why, over] of Object.entries(badEvidence))
      bad[why] = {
        proposal: {
          ...proposal,
          evidence: { ...evidence, ...(over as object) },
        },
      };
    for (const [why, body] of Object.entries(bad))
      assert.equal(readIntervalProposalAnswer(body), null, why);
  });
});

describe("interval approval evidence (#1137)", () => {
  it("compares the actual current and proposed values from the preview", () => {
    const comparison = intervalApprovalComparison(
      {
        ...proposal,
        next_version: 2,
        from_interval_days: 10,
        to_interval_days: 7,
      },
      {
        kind: "points",
        from: { due_on: "2026-12-26", due_reading: null },
        to: { due_on: "2026-12-18", due_reading: null },
        opens: false,
      },
    );
    assert.equal(comparison.title, "Service every 7 days?");
    assert.deepEqual(comparison.rows, [
      { label: "Interval", from: "10 days", to: "7 days" },
      { label: "Due in 2026", from: "Sat 26 Dec", to: "Fri 18 Dec" },
    ]);
    assert.equal(comparison.dueNote, "Next service is due 8 days earlier.");
  });

  it("keeps the order link when a retained reading lacks details", () => {
    const [original] = reading.results;
    assert.ok(original);
    const answer = readIntervalProposalAnswer({
      proposal: {
        ...proposal,
        evidence: {
          ...evidence,
          reading: {
            ...reading,
            results: [
              original,
              { ...original, work_order_id: "another", on: null, value: null },
            ],
          },
        },
      },
    });
    const details = intervalReadingDetails(
      answer?.proposal?.evidence.reading ?? null,
    );
    assert.equal(details?.records[0]?.id, original.work_order_id);
    assert.equal(details?.records[1]?.id, "another");
    assert.equal(details?.records[1]?.day, "Unavailable");
    assert.equal(details?.records[1]?.value, "Unavailable");
  });
});

describe("the next due after approving (#526)", () => {
  it("brings 90 to 60 days forward from the start date", () => {
    const next = intervalNextDueOf(proposal, at());
    assert.deepEqual(next, points(point("2027-02-01"), point("2027-01-02")));
    assert.ok(next);
    assert.deepEqual(intervalNextDueLines(next, null), [
      "Next due moves from Mon 1 Feb 2027 to Sat 2 Jan 2027",
    ]);
  });

  it("shows 30 to 45 days bringing the next due date earlier", () => {
    const next = intervalNextDueOf(
      longer,
      at({
        pm: pm({
          interval_days: 30,
          start_on: "2026-11-01",
          next_due_on: "2026-12-31",
        }),
        lastDue: "2026-12-01",
      }),
    );
    assert.ok(next);
    assert.deepEqual(intervalNextDueLines(next, null), [
      "Next due moves from Thu 31 Dec 2026 to Wed 16 Dec 2026. Approving opens its work order right away.",
    ]);
  });

  it("says when the next due date stays", () => {
    const next = intervalNextDueOf(
      { ...longer, to_interval_days: 60 },
      at({
        pm: pm({ interval_days: 30, next_due_on: "2027-01-02" }),
        lastDue: "2026-12-03",
      }),
    );
    assert.ok(next);
    assert.deepEqual(intervalNextDueLines(next, null), [
      "Next due stays Sat 2 Jan 2027",
    ]);
  });

  it("keeps an open work order's due date, fixed or floating", () => {
    for (const row of [pm(), pm({ mode: "floating", next_due_on: null })]) {
      const next = intervalNextDueOf(
        proposal,
        at({ pm: row, open: openOrder }),
      );
      assert.deepEqual(next, {
        kind: "open_order",
        code: "WO-2412",
        at: point("2026-12-31"),
      });
    }
  });

  it("has no line when there is nothing true to say", () => {
    const none: Record<string, Partial<At>> = {
      "switched off": { state: "switched_off" },
      "switched off on the row": { pm: pm({ switched_off: true }) },
      paused: { state: "paused" },
      ended: { state: "ended" },
      "asset retired": { assetState: "retired" },
      "no saved due point": { pm: pm({ next_due_on: null }) },
      "an open order without a code": { open: { ...openOrder, code: null } },
      "a meter trigger with no due reading": {
        pm: pm({ meter_id: METER, meter_interval: 500, start_reading: 1000 }),
      },
      "a preview that isn't ready": { pm: pm({ lead_days: 75 }) },
      "a PM already on another interval": { pm: pm({ interval_days: 45 }) },
    };
    for (const [why, over] of Object.entries(none))
      assert.equal(intervalNextDueOf(proposal, at(over)), null, why);
    assert.equal(
      intervalNextDueOf(
        {
          ...proposal,
          from_interval_days: null,
          to_interval_days: null,
          from_meter_interval: 500,
          to_meter_interval: 250,
        },
        at(),
      ),
      null,
      "only the meter interval changes",
    );
  });

  it("counts a meter from its running start, not the PM's start reading", () => {
    const row = pm({
      interval_days: null,
      lead_days: null,
      start_on: null,
      next_due_on: null,
      meter_id: METER,
      meter_interval: 500,
      start_reading: 1000,
      next_due_reading: 3000,
    });
    const meter = (value: number): PmMeterInfo => ({
      id: METER,
      name: "Run hours",
      unit: "hr",
      kind: "hours",
      last_confirmed: { value, at: "2026-12-10T09:00:00.000Z" },
      average_per_day: null,
      no_forecast: "few_readings",
      readings_to_check: 0,
    });
    const due = (value: number) =>
      intervalNextDueOf(meterProposal, at({ pm: row, meter: meter(value) }));
    const [from, to] = [point(null, 3000), point(null, 2833)];
    assert.deepEqual(due(2510), points(from, to));
    assert.deepEqual(due(2800), points(from, to, true));
    assert.deepEqual(
      intervalNextDueOf(
        meterProposal,
        at({
          pm: row,
          meter: meter(2510),
          open: { ...openOrder, due_on: null, due_reading: 3000 } as At["open"],
        }),
      ),
      { kind: "open_order", code: "WO-2412", at: from },
    );
    assert.equal(
      intervalNextDueOf(meterProposal, at({ pm: row })),
      null,
      "its last reading isn't known",
    );
  });

  it("says once, after the last line, that approving opens the work order", () => {
    const both = point("2027-02-12", 14520);
    const opens = "Approving opens its work order right away.";
    const cases: [IntervalNextDue, string[], string][] = [
      [
        points(point("2026-12-31"), point("2026-12-16"), true),
        [`Next due moves from Thu 31 Dec 2026 to Wed 16 Dec 2026. ${opens}`],
        `Next due moves from Thu 31 Dec 2026 to Wed 16 Dec 2026. ${opens}`,
      ],
      [
        points(point(null, 14520), point(null, 14520), true),
        [`Next due stays 14,520 hr. ${opens}`],
        `Next due stays 14,520 hr. ${opens}`,
      ],
      [
        points(both, point("2027-01-13", 14270), true),
        [
          "Next due moves from 14,520 hr to 14,270 hr",
          `Next due moves from Fri 12 Feb 2027 to Wed 13 Jan 2027. ${opens}`,
        ],
        `Next due moves from 14,520 hr to 14,270 hr. Next due moves from Fri 12 Feb 2027 to Wed 13 Jan 2027. ${opens}`,
      ],
    ];
    const withMeter = {
      ...proposal,
      evidence: { ...evidence, meter: runHours },
    };
    for (const [next, lines, dialog] of cases) {
      assert.deepEqual(intervalNextDueLines(next, runHours), lines);
      const { body } = intervalApproveDialog(withMeter, next);
      assert.ok(body.includes(` ${dialog} Version 4 is saved`), body);
      assert.equal(body.split(opens).length, 2);
    }
  });

  it("words every case, meter and combined included", () => {
    const both = point("2027-02-12", 14520);
    const cases: [IntervalNextDue, string[]][] = [
      [
        points(point("2026-12-31"), point("2026-12-16")),
        ["Next due moves from Thu 31 Dec 2026 to Wed 16 Dec 2026"],
      ],
      [
        points(point("2027-02-01"), point("2027-02-01")),
        ["Next due stays Mon 1 Feb 2027"],
      ],
      [
        points(point(null, 14520), point(null, 14270)),
        ["Next due moves from 14,520 hr to 14,270 hr"],
      ],
      [
        points(point(null, 14520), point(null, 14520)),
        ["Next due stays 14,520 hr"],
      ],
      [
        points(both, point("2027-01-13", 14270)),
        [
          "Next due moves from 14,520 hr to 14,270 hr",
          "Next due moves from Fri 12 Feb 2027 to Wed 13 Jan 2027",
        ],
      ],
      [
        points(both, point("2027-02-12", 14270)),
        ["Next due moves from 14,520 hr to 14,270 hr"],
      ],
      [
        points(both, point("2027-01-13", 14520)),
        ["Next due moves from Fri 12 Feb 2027 to Wed 13 Jan 2027"],
      ],
      [points(both, both), ["Next due stays 14,520 hr or 12 Feb 2027"]],
      [
        { kind: "open_order", code: "WO-2412", at: point("2026-12-31") },
        [
          "WO-2412 stays open and keeps its due date, 31 Dec 2026. The new interval applies after it.",
        ],
      ],
      [
        { kind: "open_order", code: "WO-2412", at: point(null, 14520) },
        [
          "WO-2412 stays open and keeps its due reading, 14,520 hr. The new interval applies after it.",
        ],
      ],
      [
        { kind: "open_order", code: "WO-2412", at: both },
        [
          "WO-2412 stays open and keeps its due point, 14,520 hr or 12 Feb 2027. The new interval applies after it.",
        ],
      ],
      [points(point(null), point(null)), []],
      [{ kind: "open_order", code: "WO-2412", at: point(null) }, []],
    ];
    for (const [next, lines] of cases)
      assert.deepEqual(intervalNextDueLines(next, runHours), lines);
  });
});

describe("the words both screens share (#526)", () => {
  it("heads the narrow card on two lines", () => {
    assert.deepEqual(intervalHeading(proposal), {
      now: "Every 90 days now",
      proposed: "Every 60 days proposed",
    });
    assert.equal(
      intervalNarrowFoot(proposal),
      "Approve saves Version 4 in your name.",
    );
  });

  it("shortens each evidence row", () => {
    const rows = intervalShortRows(evidence);
    assert.deepEqual(
      rows.map(({ label, short, count, narrow, open }) => [
        label,
        short,
        count,
        narrow,
        open,
      ]),
      [
        [
          "Checklist results",
          "Fail on 3 of 4",
          4,
          "Checklist results · Fail on 3 of 4",
          "Open 4",
        ],
        ["Readings", "Above 50 mbar", 3, "Readings · above 50 mbar", "Open 3"],
        ["Work orders", "Breakdown", 2, "Breakdown work orders", "Open 2"],
      ],
    );
    assert.deepEqual(
      rows[0]?.records.map((r) => r.code),
      CODES,
    );
  });

  it("names the limit the readings broke", () => {
    const short = (over: Partial<typeof reading>, values: number[]) =>
      intervalShortRows({
        ...evidence,
        check: null,
        work_orders: [],
        reading: {
          ...reading,
          ...over,
          results: results(CODES.slice(0, values.length)).map((r, i) => ({
            ...r,
            value: values[i] ?? 0,
            outside: true,
          })),
        },
      }).find((row) => row.kind === "reading")?.short;
    assert.equal(short({ min: 10 }, [4, 20, 6]), "Below 10 mbar");
    assert.equal(short({ min: 10 }, [4, 58, 6]), "Outside 10–50 mbar");
    assert.equal(short({ min: 10 }, [20, 58, 61]), "Above 50 mbar");
    assert.equal(short({ max: null }, [20, 58, 61]), "Outside limits");
    assert.equal(short({ unit: null }, [58]), "Above 50");
  });

  it("says nothing went wrong on a longer interval", () => {
    const rows = intervalShortRows({
      ...evidence,
      check: {
        ...check,
        bad: 0,
        results: check.results.map((r) => ({ ...r, outcome: "pass" })),
      },
      reading: {
        ...reading,
        bad: 0,
        results: reading.results.map((r) => ({
          ...r,
          value: 30,
          outside: false,
        })),
      },
      work_orders: [],
      breakdowns: 0,
    });
    assert.deepEqual(
      rows.map(({ short, narrow, open }) => [short, narrow, open]),
      [
        ["Pass on all 4", "Checklist results · Pass on all 4", "Open 4"],
        ["Within limits", "Readings · within limits", "Open 3"],
        [
          "No Breakdown reported",
          "Breakdown work orders · none reported",
          null,
        ],
      ],
    );
  });

  it("words the approve dialog with the next due sentences", () => {
    const saved =
      "Version 4 is saved in your name, with Hum’s proposal and its evidence in the audit trail. Work orders already open keep Version 3 unless you update them.";
    assert.deepEqual(intervalApproveDialog(proposal, null), {
      title: "Save Version 4 of this PM?",
      body: `The interval changes from every 90 days to every 60 days. ${saved}`,
      cancel: "Cancel",
      confirm: "Approve and save Version 4",
    });
    assert.equal(
      intervalApproveDialog(
        proposal,
        points(point("2026-12-31"), point("2026-12-16")),
      ).body,
      `The interval changes from every 90 days to every 60 days. Next due moves from Thu 31 Dec 2026 to Wed 16 Dec 2026. ${saved}`,
    );
    assert.equal(
      intervalApproveDialog(proposal, {
        kind: "open_order",
        code: "WO-2412",
        at: point("2026-12-31"),
      }).body,
      `The interval changes from every 90 days to every 60 days. WO-2412 stays open and keeps its due date, 31 Dec 2026. The new interval applies after it. ${saved}`,
    );
  });

  it("words the dismiss dialog and the other states", () => {
    assert.deepEqual(intervalDismissDialog(proposal), {
      title: "Dismiss this proposal?",
      body: "The PM stays at every 90 days, Version 3. Your reason goes in the audit trail with your name.",
      reason: "Reason",
      cancel: "Cancel",
      confirm: "Dismiss proposal",
    });
    assert.deepEqual(intervalDecisionButtons(), {
      dismiss: "Dismiss",
      approve: "Approve",
    });
    assert.deepEqual(intervalOffline(), {
      title: "No connection",
      body: "Connect to approve or dismiss this proposal.",
    });
    assert.deepEqual(intervalLoadFailed(), {
      chip: "Load failed",
      title: "Couldn’t load the proposal for this PM",
      retry: "Try again",
    });
  });

  it("takes every word from the catalog", () => {
    const screen = inLocale("pseudo", () => [
      ...Object.values(intervalHeading(proposal)),
      intervalNarrowFoot(proposal),
      ...intervalShortRows(evidence).flatMap((r) => [
        r.label,
        r.short,
        r.narrow,
        r.open ?? "",
      ]),
      ...intervalNextDueLines(
        points(point("2026-12-31"), point("2026-12-16")),
        null,
      ),
      ...Object.values(intervalApproveDialog(proposal, null)),
      ...Object.values(intervalDismissDialog(proposal)),
      ...Object.values(intervalOffline()),
      ...Object.values(intervalLoadFailed()),
    ]);
    for (const line of screen) assert.deepEqual(untranslatedWords(line), []);
  });
});

describe("a refused decision (#526)", () => {
  const current_version = {
    number: 4,
    created_by_name: "Morgan Bell",
    created_at: "2026-12-12T13:05:00.000Z",
  };
  const decided = {
    error: "pm_interval_proposal_decided",
    state: "approved",
    decided_by_name: "Alex Rivera",
    decided_at: "2026-12-12T23:30:00.000Z",
    current_version,
  };

  it("tells each refusal apart", () => {
    assert.deepEqual(
      intervalDecisionRefusal({ error: "pm_changed", current_version }, 409),
      {
        kind: "pm_changed",
        number: 4,
        by: "Morgan Bell",
        at: "2026-12-12T13:05:00.000Z",
      },
    );
    assert.deepEqual(intervalDecisionRefusal(decided, 409), {
      kind: "decided",
      state: "approved",
      by: "Alex Rivera",
      at: "2026-12-12T23:30:00.000Z",
    });
    assert.deepEqual(intervalDecisionRefusal({ error: "role_refused" }, 403), {
      kind: "not_allowed",
    });
    assert.deepEqual(intervalDecisionRefusal({ error: "not_found" }, 404), {
      kind: "gone",
    });
    for (const problem of ["blank", "too_long"])
      assert.deepEqual(
        intervalDecisionRefusal(
          { error: "bad_request", field: "reason", problem },
          400,
        ),
        { kind: "reason", problem },
      );
    assert.deepEqual(
      intervalDecisionRefusal({ error: "pm_asset_retired" }, 409),
      { kind: "pm_refused", error: "pm_asset_retired" },
    );
    assert.deepEqual(
      intervalDecisionRefusal(
        {
          error: "bad_request",
          field: "checklist",
          problem: "too_many",
          index: 2,
        },
        400,
      ),
      {
        kind: "pm_refused",
        error: "bad_request",
        field: "checklist",
        problem: "too_many",
        index: 2,
      },
    );
    assert.deepEqual(intervalDecisionRefusal({ error: "pm_changed" }, 409), {
      kind: "pm_refused",
      error: "pm_changed",
    });
  });

  it("leaves every other failure to the caller", () => {
    for (const [body, status] of [
      [{ error: "signed_out" }, 401],
      [{ error: "access_ended" }, 409],
      [{ error: "internal" }, 500],
      [null, 502],
      [{}, 409],
    ] as const)
      assert.equal(intervalDecisionRefusal(body, status), null);
  });

  it("says who changed or decided it, and when, on the site's clock", () => {
    const words = (body: unknown) => {
      const refusal = intervalDecisionRefusal(body, 409);
      assert.ok(refusal?.kind === "pm_changed" || refusal?.kind === "decided");
      const { title, body: sentence } = intervalNoLongerApplies(
        refusal,
        "Europe/Berlin",
      );
      assert.equal(title, "This proposal no longer applies.");
      return sentence;
    };
    const changed = (over: object = {}) => ({
      error: "pm_changed",
      current_version: { ...current_version, ...over },
    });
    assert.equal(
      words(changed()),
      "Morgan Bell changed this PM on 12 Dec 2026 at 14:05.",
    );
    assert.equal(
      words(changed({ created_by_name: null })),
      "This PM was changed on 12 Dec 2026 at 14:05.",
    );
    assert.equal(
      words(decided),
      "Alex Rivera approved it on 13 Dec 2026 at 00:30.",
    );
    assert.equal(
      words({ ...decided, decided_by_name: null }),
      "It was approved on 13 Dec 2026 at 00:30.",
    );
    assert.equal(
      words({ ...decided, state: "dismissed" }),
      "Alex Rivera dismissed it on 13 Dec 2026 at 00:30.",
    );
    assert.equal(
      words({
        ...decided,
        state: "dismissed",
        decided_by_name: null,
        decided_at: null,
      }),
      "It was dismissed.",
    );
  });
});
