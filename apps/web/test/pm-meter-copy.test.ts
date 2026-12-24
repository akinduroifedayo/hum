import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type PmDueView,
  type PmTriggerPreview,
  pmDueView,
  pmMeterChoices,
} from "@hum/session";
import {
  dueFooterText,
  dueRowText,
  meterNoteText,
  meterOptionText,
  meterSettingRows,
  modeHelp,
  opensAtText,
  pmEveryText,
  pmIntervalText,
  previewCurrentLines,
  previewFollowingText,
  previewOrderNote,
  previewOutlookText,
  previewRows,
  readoutText,
  registerDue,
  startHelpText,
  switchedText,
  timeLeadHelp,
  toleranceReadout,
} from "../src/pm-meter-copy.ts";
import {
  ASSET,
  bothTriggers,
  hourMeterB,
  meterFacts,
  meterOnlyRow,
  motorStarts,
  now,
  ORDER,
  pmRow,
  runHours,
  runInfo,
  timeFacts,
  timeZone,
  today,
} from "./pm-meter-519-samples.ts";

// DESIGN.md "PM setup (meter and whichever-first triggers)": every state's
// words, from the shared @hum/session results (#519).

describe("setup words (#519 Meter block)", () => {
  const [run, starts, b] = pmMeterChoices(
    [runHours, motorStarts, hourMeterB],
    ASSET,
  );
  assert.ok(run && starts && b);

  it("gives each option its last confirmed reading or why there is none", () => {
    assert.equal(meterOptionText(run), "Run hours · last 14,280 hr");
    assert.equal(meterOptionText(starts), "Motor starts · No readings yet");
    assert.equal(meterOptionText(b), "Hour meter B · No confirmed reading yet");
  });

  it("explains the start reading", () => {
    assert.equal(
      startHelpText(run.reading, "hr", timeZone),
      "Last confirmed 14,280 hr on 7 Dec. Can be above 0.",
    );
    assert.equal(
      startHelpText(starts.reading, "starts", timeZone),
      "No readings yet. Enter the dial reading the PM counts from, or 0.",
    );
    assert.equal(
      startHelpText(b.reading, "hr", timeZone),
      "No confirmed reading yet. Enter the dial reading the PM counts from, or 0.",
    );
    assert.equal(startHelpText(null, "hr", timeZone), null);
  });

  it("reads out the lead point, finer than the inputs when needed", () => {
    assert.equal(
      readoutText(
        {
          kind: "ready",
          opens_at: 14_730,
          before_due: 50,
          due: 14_780,
          decimals: 0,
        },
        "hr",
      ),
      "Automatic work order when a confirmed reading reaches 14,730 hr, 50 hr before the due reading.",
    );
    assert.equal(
      readoutText(
        {
          kind: "ready",
          opens_at: 0.99,
          before_due: 0.01,
          due: 1,
          decimals: 2,
        },
        "hr",
      ),
      "Automatic work order when a confirmed reading reaches 0.99 hr, 0.01 hr before the due reading.",
    );
    assert.equal(
      readoutText({ kind: "needs_start" }, "hr"),
      "Enter a start reading to see the lead point.",
    );
    assert.equal(readoutText({ kind: "invalid" }, "hr"), null);
    assert.equal(readoutText({ kind: "no_meter" }, "hr"), null);
  });

  it("states the time lead's limit for the interval", () => {
    assert.equal(
      timeLeadHelp(89, "90"),
      "Whole days, 0 to 89 for a 90-day interval. Must be shorter than the interval.",
    );
    assert.equal(timeLeadHelp(null, ""), "Must be shorter than the interval.");
  });

  it("uses the combined and reading words on the mode cards", () => {
    assert.equal(
      modeHelp("fixed", "both"),
      "The trigger that governs moves on one interval. The other restarts from where the cycle ends.",
    );
    assert.equal(
      modeHelp("floating", "both"),
      "Both restart from the completion date and reading.",
    );
    assert.equal(modeHelp("fixed", "meter"), "Keep the original due readings.");
    assert.equal(modeHelp("fixed", "time"), "Keep the original dates.");
  });

  it("prints the tolerance window in each trigger's unit", () => {
    assert.equal(
      toleranceReadout(
        { share: 0.1, source: "site", days: 9, reading: 50 },
        "hr",
      ),
      "On time within 9 days of the due date or 50 hr of the due reading.",
    );
    assert.equal(
      toleranceReadout(
        { share: 0.1, source: "site", days: 0, reading: 50 },
        "hr",
      ),
      "On time within 50 hr of the due reading.",
    );
  });
});

const preview = (extra: Partial<PmTriggerPreview> = {}): PmTriggerPreview => ({
  kind: "triggers",
  time: {
    due_on: "2027-03-08",
    order_on: "2027-03-01",
    on_time_from: "2027-02-27",
    on_time_through: "2027-03-17",
  },
  meter: {
    due: 14_780,
    order_at: 14_730,
    on_time_from: 14_730,
    on_time_through: 14_830,
    forecast: { kind: "date", on: "2027-01-21", average: 11.3 },
  },
  following: { kind: "set_when_cycle_ends" },
  outlook: { kind: "likely_first", trigger: "meter" },
  current: null,
  tolerance: { share: 0.1, source: "site", days: 9, reading: 50 },
  opens_order: null,
  ...extra,
});

describe("schedule preview words (#519 Schedule preview)", () => {
  it("fills the Time and Meter columns", () => {
    assert.deepEqual(
      previewRows(preview(), "hr", today).map((r) => [
        r.label,
        r.time,
        r.meter,
      ]),
      [
        ["First due", "8 Mar 2027", "14,780 hr"],
        ["Work order", "1 Mar 2027", "at 14,730 hr"],
        ["On-time window", "27 Feb–17 Mar", "14,730–14,830 hr"],
        ["Forecast", "—", "about 21 Jan 2027"],
      ],
    );
    assert.equal(
      previewFollowingText(preview(), "hr"),
      "Set when the cycle ends: the trigger that governs moves on one interval, the other restarts from where the cycle ends",
    );
  });

  it("names the likely first trigger with the chip", () => {
    assert.deepEqual(previewOutlookText(preview(), "hr", today), {
      chip: true,
      lines: ["Meter, forecast about 21 Jan 2027 from 11.3 hr a day."],
    });
    assert.deepEqual(
      previewOutlookText(
        preview({
          meter: {
            ...preview().meter,
            forecast: { kind: "date", on: "2027-03-20", average: 4.9 },
          },
          outlook: { kind: "likely_first", trigger: "time" },
        }),
        "hr",
        today,
      ),
      {
        chip: true,
        lines: [
          "Time, 8 Mar 2027. Meter forecast about 20 Mar 2027 from 4.9 hr a day.",
        ],
      },
    );
  });

  it("has no chip on zero use, the same day or no forecast", () => {
    const zero = preview({
      meter: { ...preview().meter, forecast: { kind: "zero_use", average: 0 } },
      outlook: { kind: "zero_use" },
    });
    assert.equal(previewRows(zero, "hr", today)[3]?.meter, "No forecast date");
    assert.deepEqual(previewOutlookText(zero, "hr", today), {
      chip: false,
      lines: [
        "No use in the last 30 days, so there is no forecast date. Both stay live.",
      ],
    });
    assert.deepEqual(
      previewOutlookText(
        preview({ outlook: { kind: "same_day" } }),
        "hr",
        today,
      ).lines,
      ["Both about 8 Mar 2027, so neither is likely first."],
    );
    const none = preview({
      meter: {
        ...preview().meter,
        forecast: { kind: "no_forecast", reason: "short_span" },
      },
      outlook: { kind: "no_forecast", reason: "short_span" },
    });
    assert.equal(previewRows(none, "hr", today)[3]?.meter, "No forecast");
    assert.deepEqual(previewOutlookText(none, "hr", today), {
      chip: false,
      lines: [
        "No forecast yet, so Hum can't say which comes first. Both stay live.",
        "A forecast needs readings at least a day apart in the last 30 days.",
      ],
    });
  });

  it("says a meter-only preview with no readings has no forecast yet", () => {
    const meterOnly = preview({
      time: null,
      meter: {
        due: 450,
        order_at: 405,
        on_time_from: 405,
        on_time_through: 495,
        forecast: { kind: "no_forecast", reason: "no_readings" },
      },
      following: { kind: "reading", due: 900 },
      outlook: { kind: "no_forecast", reason: "no_readings" },
    });
    assert.equal(previewRows(meterOnly, "starts", today)[0]?.time, null);
    assert.equal(previewFollowingText(meterOnly, "starts"), "900 starts");
    assert.deepEqual(previewOutlookText(meterOnly, "starts", today).lines, [
      "No forecast yet.",
      "A forecast needs two confirmed readings in the last 30 days.",
    ]);
    assert.deepEqual(previewOrderNote(meterOnly, "starts", today), [
      "Automatic work order at a confirmed 405 starts, never at the forecast.",
    ]);
  });

  it("ends a combined preview with when the order is made and whose window counts", () => {
    assert.deepEqual(previewOrderNote(preview(), "hr", today), [
      "Automatic work order on 1 Mar 2027 or at a confirmed 14,730 hr, whichever comes first. Never at the forecast.",
      "The on-time window belongs to the trigger that governs at completion.",
    ]);
  });

  it("shows Current next due with the floor caption when a start is behind", () => {
    const behind = preview({
      time: null,
      meter: {
        due: 13_900,
        order_at: 13_850,
        on_time_from: 13_850,
        on_time_through: 13_950,
        forecast: { kind: "behind" },
      },
      following: { kind: "reading", due: 14_400 },
      outlook: { kind: "behind" },
      current: {
        kind: "points",
        floor: "meter",
        triggers: {
          ...bothTriggers,
          time: null,
          likely_first: null,
          meter: {
            start: 13_900,
            due: 14_400,
            lead: 14_350,
            interval: 500,
            used: 380,
            window: 50,
            forecast: { kind: "date", on: "2026-12-19", average: 11.3 },
          },
        },
      },
    });
    assert.equal(previewRows(behind, "hr", today)[3]?.meter, "—");
    assert.deepEqual(previewCurrentLines(behind, "hr", today), {
      lines: [
        {
          point: "14,400 hr",
          sub: "Work order at a confirmed 14,350 hr · forecast about 19 Dec",
        },
      ],
      floor: "A due reading is never below the last confirmed reading.",
    });
    assert.deepEqual(
      previewCurrentLines(
        preview({
          current: {
            kind: "after_open_order",
            due_on: "2027-02-12",
            due_reading: 14_520,
          },
        }),
        "hr",
        today,
      )?.lines,
      [
        {
          point:
            "Applies after the open work order, due 12 Feb 2027 or 14,520 hr",
          sub: null,
        },
      ],
    );
  });
});

const view = (row = pmRow()) => pmDueView(row, now, today);

function rowAt(due: PmDueView, index: number) {
  const row = due.rows[index];
  assert.ok(row);
  return row;
}

describe("Next due words (#519 Next due on the PM page)", () => {
  it("orders a combined PM's rows by projected date with the chip on the first", () => {
    const due = view();
    const [meter, time] = due.rows.map((r) => dueRowText(r, today, timeZone));
    assert.deepEqual(meter, {
      point: "14,520 hr",
      sub: "Run hours · forecast about 29 Dec",
      caption: "260 of 500 hr used · work order at 14,470 hr",
      help: null,
      likely_first: true,
    });
    assert.equal(time?.point, "12 Feb 2027");
    assert.equal(time?.sub, "Time");
    assert.equal(
      time?.caption,
      "24 of 90 days used · work order on 5 Feb 2027",
    );
    assert.equal(time?.likely_first, false);
    assert.equal(
      dueFooterText(due, null),
      "Whichever comes first. One automatic work order, at the first lead point reached.",
    );
    assert.equal(
      opensAtText(due.opens_at, "hr", today),
      "Opens at a confirmed 14,470 hr or on 5 Feb 2027, whichever comes first.",
    );
  });

  it("drops the work order part while the PM is not On", () => {
    const due = view(pmRow({ state: "paused" }));
    assert.deepEqual(
      due.rows.map((r) => dueRowText(r, today, timeZone).caption),
      ["260 of 500 hr used", "24 of 90 days used"],
    );
    assert.equal(opensAtText(due.opens_at, "hr", today), null);
  });

  it("puts time first with the only-date words when there is no forecast", () => {
    const row = pmRow({
      meter: { ...runInfo, average_per_day: null, no_forecast: "few_readings" },
      triggers: {
        ...bothTriggers,
        likely_first: null,
        meter: {
          ...meterFacts,
          forecast: { kind: "no_forecast", reason: "few_readings" },
        },
      },
    });
    const due = view(row);
    const [time, meter] = due.rows.map((r) => dueRowText(r, today, timeZone));
    assert.equal(time?.sub, "Time · the only date Hum can give yet");
    assert.equal(meter?.sub, "Run hours · No forecast");
    assert.equal(
      meter?.help,
      "A forecast needs two confirmed readings in the last 30 days.",
    );
    assert.equal(meter?.likely_first, false);
    assert.equal(
      dueFooterText(due, null),
      "Hum can't say which comes first yet. Both stay live.",
    );
  });

  it("keeps both rows with no chip on zero use and the same day", () => {
    const zero = pmRow({
      triggers: {
        ...bothTriggers,
        likely_first: null,
        meter: {
          ...meterFacts,
          forecast: { kind: "zero_use", average: 0 },
        },
      },
    });
    const zeroView = view(zero);
    assert.equal(
      dueRowText(rowAt(zeroView, 1), today, timeZone).sub,
      "Run hours · No forecast date",
    );
    assert.equal(
      dueFooterText(zeroView, null),
      "No use in the last 30 days, so Hum can't say which comes first. Both stay live.",
    );
    const same = view(
      pmRow({
        triggers: {
          ...bothTriggers,
          likely_first: null,
          same_day: true,
          meter: {
            ...meterFacts,
            forecast: { kind: "date", on: "2027-02-12", average: 4 },
          },
        },
      }),
    );
    assert.equal(same.rows[0]?.kind, "time");
    assert.equal(
      dueFooterText(same, null),
      "Both fall due about the same day. Both stay live.",
    );
  });

  it("names stale readings, no readings and no confirmed reading", () => {
    const stale = view(
      meterOnlyRow({
        meter: {
          ...runInfo,
          name: "Blower hours",
          last_confirmed: { value: 5_980, at: "2026-10-02T14:00:00.000Z" },
          average_per_day: null,
          no_forecast: "few_readings",
        },
        triggers: {
          ...bothTriggers,
          time: null,
          likely_first: null,
          meter: {
            ...meterFacts,
            forecast: { kind: "no_forecast", reason: "few_readings" },
          },
        },
      }),
    );
    assert.equal(
      dueRowText(rowAt(stale, 0), today, timeZone).sub,
      "No forecast · last confirmed 5,980 hr on 2 Oct, 67 days ago",
    );
    const noReadings = view(
      meterOnlyRow({
        meter: {
          ...runInfo,
          name: "Motor starts",
          unit: "starts",
          kind: "counter",
          last_confirmed: null,
          average_per_day: null,
          no_forecast: "no_readings",
        },
        triggers: {
          ...bothTriggers,
          time: null,
          likely_first: null,
          meter: {
            start: 0,
            due: 500,
            lead: 450,
            interval: 500,
            used: null,
            window: 50,
            forecast: { kind: "no_forecast", reason: "no_readings" },
          },
        },
      }),
    );
    assert.deepEqual(dueRowText(rowAt(noReadings, 0), today, timeZone), {
      point: "500 starts",
      sub: "No readings yet",
      caption: "No confirmed reading yet · work order at 450 starts",
      help: null,
      likely_first: false,
    });
    const unconfirmed = view(
      meterOnlyRow({
        meter: {
          ...runInfo,
          name: "Hour meter B",
          last_confirmed: null,
          average_per_day: null,
          no_forecast: "no_confirmed",
          readings_to_check: 1,
        },
        triggers: {
          ...bothTriggers,
          time: null,
          likely_first: null,
          meter: {
            start: 500,
            due: 1_000,
            lead: 950,
            interval: 500,
            used: null,
            window: 50,
            forecast: { kind: "no_forecast", reason: "no_confirmed" },
          },
        },
      }),
    );
    const row = dueRowText(rowAt(unconfirmed, 0), today, timeZone);
    assert.equal(row.sub, "Hour meter B · No forecast");
    assert.equal(
      row.caption,
      "No confirmed reading yet · work order at 950 hr",
    );
    assert.equal(
      row.help,
      "A forecast needs two confirmed readings in the last 30 days.",
    );
    assert.equal(unconfirmed.readings_to_check, 1);
  });

  it("shows only the time grid while a fixed combined order is open", () => {
    const due = view(
      pmRow({
        open_due_on: "2027-05-13",
        open_due_reading: 14_520,
        opens_at: null,
        triggers: {
          ...bothTriggers,
          meter: null,
          likely_first: null,
          time: { ...timeFacts, due_on: "2027-08-11" },
        },
      }),
    );
    assert.deepEqual(
      due.rows.map((r) => dueRowText(r, today, timeZone).point),
      ["11 Aug 2027", "Set when the cycle ends"],
    );
    assert.equal(
      dueFooterText(due, "WO-1240"),
      "While WO-1240 is open, missed cycles are counted on the time trigger only.",
    );
  });
});

describe("register words (#519 PM register)", () => {
  const due = (row = pmRow()) => registerDue(view(row), today);

  it("names both intervals", () => {
    assert.equal(pmIntervalText(pmRow()), "90 days or 500 hr");
    assert.equal(pmIntervalText(meterOnlyRow()), "500 hr");
    assert.equal(
      pmIntervalText(pmRow({ meter_id: null, meter_interval: null })),
      "Every 90 days",
    );
  });

  it("reads as a rule in the record's head, where no column names it", () => {
    assert.equal(pmEveryText(pmRow()), "Every 90 days or 500 hr");
    assert.equal(pmEveryText(meterOnlyRow()), "Every 500 hr");
    assert.equal(
      pmEveryText(pmRow({ meter_id: null, meter_interval: null })),
      "Every 90 days",
    );
  });

  it("leads with the likely first point and the chip", () => {
    assert.deepEqual(due(), {
      lead: "14,520 hr",
      chip: true,
      about: "About 29 Dec",
      lines: ["or 12 Feb 2027"],
    });
  });

  it("keeps the forecast date on the meter point when time is likely first", () => {
    assert.deepEqual(
      due(
        pmRow({
          triggers: {
            ...bothTriggers,
            likely_first: "time",
            meter: {
              ...meterFacts,
              forecast: { kind: "date", on: "2027-02-21", average: 3.2 },
            },
          },
        }),
      ),
      {
        lead: "12 Feb 2027",
        chip: true,
        lines: ["or 14,520 hr · about 21 Feb 2027"],
      },
    );
  });

  it("leads with time and no chip on no forecast, zero use and the same day", () => {
    assert.deepEqual(
      due(
        pmRow({
          triggers: {
            ...bothTriggers,
            likely_first: null,
            meter: {
              ...meterFacts,
              forecast: { kind: "no_forecast", reason: "few_readings" },
            },
          },
        }),
      ),
      {
        lead: "12 Feb 2027",
        chip: false,
        lines: [
          "or 14,520 hr",
          "No forecast · needs two confirmed readings in the last 30 days",
        ],
      },
    );
    assert.deepEqual(
      due(
        pmRow({
          triggers: {
            ...bothTriggers,
            likely_first: null,
            meter: {
              ...meterFacts,
              forecast: { kind: "zero_use", average: 0 },
            },
          },
        }),
      ),
      {
        lead: "12 Feb 2027",
        chip: false,
        lines: ["or 14,520 hr · No forecast date"],
      },
    );
    assert.deepEqual(
      due(
        pmRow({
          triggers: {
            ...bothTriggers,
            likely_first: null,
            same_day: true,
            meter: {
              ...meterFacts,
              forecast: { kind: "date", on: "2027-02-12", average: 4 },
            },
          },
        }),
      ),
      {
        lead: "12 Feb 2027",
        chip: false,
        lines: ["or 14,520 hr · about the same day"],
      },
    );
  });

  it("gives a meter-only row its forecast, compact reason or no date", () => {
    assert.deepEqual(due(meterOnlyRow()), {
      lead: "14,520 hr",
      chip: false,
      lines: ["About 29 Dec"],
    });
    const reasons = (
      ["no_readings", "no_confirmed", "few_readings", "short_span"] as const
    ).map(
      (reason) =>
        due(
          meterOnlyRow({
            triggers: {
              ...bothTriggers,
              time: null,
              likely_first: null,
              meter: {
                ...meterFacts,
                forecast: { kind: "no_forecast", reason },
              },
            },
          }),
        )?.lines[0],
    );
    assert.deepEqual(reasons, [
      "No forecast · No readings yet",
      "No forecast · No confirmed reading yet",
      "No forecast · needs two confirmed readings in the last 30 days",
      "No forecast · needs readings at least a day apart in the last 30 days",
    ]);
    assert.deepEqual(
      due(
        meterOnlyRow({
          triggers: {
            ...bothTriggers,
            time: null,
            likely_first: null,
            meter: {
              ...meterFacts,
              forecast: { kind: "zero_use", average: 0 },
            },
          },
        }),
      )?.lines,
      ["No forecast date"],
    );
  });
});

describe("settings rows and meter notes (#519 Meter states)", () => {
  it("adds Meter, Start reading and Lead", () => {
    assert.deepEqual(meterSettingRows(pmRow(), today), [
      ["Trigger", "Whichever comes first", false],
      ["Interval", "90 days", true],
      ["Start date", "14 Nov 2026", true],
      ["Meter", "Run hours · every 500 hr", false],
      ["Start reading", "14,020 hr · this cycle", true],
      ["Lead", "7 days · 10% (50 hr)", true],
    ]);
    assert.deepEqual(meterSettingRows(meterOnlyRow(), today)?.[0], [
      "Trigger",
      "Meter reading",
      false,
    ]);
    assert.equal(
      meterSettingRows(pmRow({ meter_id: null, meter_interval: null }), today),
      null,
    );
  });

  const at = { pm: "PM-0215", meter: "Run hours", unit: "hr", timeZone };

  it("notes a replacement, a late confirmed reading and a corrected start", () => {
    assert.deepEqual(
      meterNoteText(
        {
          kind: "meter_reset",
          reset: "replacement",
          on: "2026-12-03T15:00:00.000Z",
          due_reading: 240,
          use_left: 240,
        },
        at,
      ),
      {
        title: "Meter replaced on 3 Dec",
        body: "Every due point on Run hours moved by the difference. PM-0215 now falls due at 240 hr, with the same 240 hr of use left.",
      },
    );
    assert.deepEqual(
      meterNoteText(
        {
          kind: "due_point_updated",
          work_order: { id: ORDER, code: "WO-1240" },
          from: 14_520,
          to: 14_540,
          confirmed_at: "2026-12-08T15:00:00.000Z",
        },
        at,
      ),
      {
        title: "Due point updated",
        body: "WO-1240 stays open. Its due reading moved from 14,520 hr to 14,540 hr after a reading was confirmed late.",
      },
    );
    assert.deepEqual(
      meterNoteText(
        {
          kind: "start_corrected",
          work_order: { id: ORDER, code: "WO-1101", outcome: "on_time" },
          reading: 14_020,
          confirmed_at: "2026-11-16T15:00:00.000Z",
          next_due_reading: 14_520,
        },
        at,
      ),
      {
        title: "Start point corrected",
        body: "WO-1101's completion reading, 14,020 hr, was confirmed on 16 Nov. The next cycle now counts from it. WO-1101 keeps its On time outcome.",
      },
    );
    assert.equal(meterNoteText(null, at), null);
  });

  it("titles a rollover, and a corrected start with no work order (#1059)", () => {
    assert.deepEqual(
      meterNoteText(
        {
          kind: "meter_reset",
          reset: "rollover",
          on: "2026-12-03T15:00:00.000Z",
          due_reading: 240,
          use_left: 240,
        },
        at,
      ),
      {
        title: "Meter rolled over on 3 Dec",
        body: "Every due point on Run hours moved by the difference. PM-0215 now falls due at 240 hr, with the same 240 hr of use left.",
      },
    );
    assert.deepEqual(
      meterNoteText(
        {
          kind: "start_corrected",
          work_order: null,
          reading: 14_020,
          confirmed_at: "2026-11-16T15:00:00.000Z",
          next_due_reading: 14_520,
        },
        at,
      ),
      {
        title: "Start point corrected",
        body: "The completion reading, 14,020 hr, was confirmed on 16 Nov. The next cycle now counts from it.",
      },
    );
  });
});

describe("switching a PM on, from its page or its asset's page (#519, #527)", () => {
  const detail = (pm: Parameters<typeof pmRow>[0]) => ({
    pm: pmRow({ open_work_order: null, switched_off: false, ...pm }),
    version: null,
    instructions: [],
    ai_drafted: null,
    linked_procedures: [],
    outcomes: [],
    open: null,
    meter_note: null,
  });

  it("names the due reading of a meter-only PM, and both points of a combined one", () => {
    const due = { next_due_on: "2027-02-12", next_due_reading: 14_520 };
    assert.equal(
      switchedText(
        "on",
        detail({ ...due, interval_days: null, next_due_on: null }),
        today,
      ),
      "PM switched on · Next due 14,520 hr",
    );
    const both = switchedText("on", detail(due), today);
    assert.match(both, /14,520 hr/);
    assert.match(both, /12 Feb/);
    assert.equal(switchedText("off", detail(due), today), "PM switched off");
  });
});
