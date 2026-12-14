import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { t } from "@hum/i18n/mobile";
import { type PmTriggerPreview, pmDueView } from "@hum/session";
import {
  checkText,
  dueLine,
  heldText,
  intervalText,
  meterNoteText,
  nextDueFooter,
  nextDueRows,
  opensAtText,
  previewWaitText,
  triggerPreviewTable,
} from "../src/pms/meter-text.ts";
import {
  info,
  meter,
  noTime,
  now,
  pmRow,
  time,
  timeZone,
  today,
  triggers,
} from "./pm-meter-519-samples.ts";

const view = (over: Parameters<typeof pmRow>[0] = {}) =>
  pmDueView(pmRow(over), now, today);

const preview = (over: Partial<PmTriggerPreview> = {}): PmTriggerPreview => ({
  kind: "triggers",
  time: {
    due_on: "2027-02-12",
    order_on: "2027-02-05",
    on_time_from: "2027-02-08",
    on_time_through: "2027-02-16",
  },
  meter: {
    due: 14_520,
    order_at: 14_470,
    on_time_from: 14_495,
    on_time_through: 14_545,
    forecast: { kind: "date", on: "2026-12-29", average: 11.3 },
  },
  following: { kind: "set_when_cycle_ends" },
  outlook: { kind: "likely_first", trigger: "meter" },
  current: null,
  tolerance: { share: 0.05, source: "site", days: 4.5, reading: 25 },
  opens_order: null,
  ...over,
});

describe("setup preview (DESIGN.md Schedule preview, meter and combined)", () => {
  it("lays a combined PM out in two columns with the meter likely first", () => {
    const p = triggerPreviewTable(preview(), "hr");
    assert.deepEqual(p.time, { label: "Time", likely: false });
    assert.equal(p.meter.likely, true);
    assert.deepEqual(
      p.rows.map((r) => [r.label, r.time, r.meter]),
      [
        ["First due", "Fri 12 Feb 2027", "14,520 hr"],
        ["Work order", "Fri 5 Feb", "at 14,470 hr"],
        ["On-time window", "Mon 8 Feb to Tue 16 Feb", "14,495 hr to 14,545 hr"],
        ["Forecast", "—", "about Tue 29 Dec"],
      ],
    );
    assert.equal(p.following.label, "Next due after that");
    assert.match(p.following.value, /^Set when the cycle ends/);
    assert.deepEqual(p.outlook, {
      likely: "meter",
      text: "Meter, forecast about Tue 29 Dec from 11.3 hr a day.",
    });
    assert.match(p.notes[0] ?? "", /on Fri 5 Feb or at a confirmed 14,470 hr/);
    assert.equal(p.notes.length, 2);
    assert.equal(
      p.tolerance,
      "On time within 4.5 days of the due date or 25 hr of the due reading.",
    );
    assert.equal(p.current, null);
  });

  it("puts time first when it falls due before the forecast", () => {
    const p = triggerPreviewTable(
      preview({ outlook: { kind: "likely_first", trigger: "time" } }),
      "hr",
    );
    assert.equal(p.time?.likely, true);
    assert.equal(p.meter.likely, false);
    assert.equal(
      p.outlook?.text,
      "Time, Fri 12 Feb 2027. Meter forecast about Tue 29 Dec from 11.3 hr a day.",
    );
  });

  it("shows no chip without a forecast", () => {
    for (const [outlook, forecast, text] of [
      [
        { kind: "zero_use" },
        { kind: "zero_use" },
        /^No use in the last 30 days.*Both stay live\.$/,
      ],
      [
        { kind: "no_forecast", reason: "few_readings" },
        { kind: "no_forecast", reason: "few_readings" },
        /^No forecast yet, so Hum can't say which comes first\. Both stay live\. /,
      ],
      [{ kind: "same_day" }, meter.forecast, /^Both about Fri 12 Feb 2027/],
    ] as const) {
      const p = triggerPreviewTable(
        preview({
          outlook: outlook as PmTriggerPreview["outlook"],
          meter: { ...preview().meter, forecast: forecast as never },
        }),
        "hr",
      );
      assert.equal(p.outlook?.likely, null);
      assert.equal(p.time?.likely, false);
      assert.equal(p.meter.likely, false);
      assert.match(p.outlook?.text ?? "", text);
    }
  });

  it("names the forecast cell for each meter state", () => {
    const cell = (forecast: unknown) =>
      triggerPreviewTable(
        preview({
          outlook: null,
          meter: { ...preview().meter, forecast: forecast as never },
        }),
        "hr",
      ).rows[3]?.meter;
    assert.equal(cell({ kind: "zero_use" }), "No forecast date");
    assert.equal(
      cell({ kind: "no_forecast", reason: "no_readings" }),
      "No forecast",
    );
    assert.equal(cell({ kind: "behind" }), "—");
  });

  it("lays a meter-only PM out in one column", () => {
    const p = triggerPreviewTable(
      preview({
        time: null,
        outlook: { kind: "forecast" },
        following: { kind: "reading", due: 15_020 },
      }),
      "hr",
    );
    assert.equal(p.time, null);
    assert.ok(p.rows.every((r) => r.time === null));
    assert.equal(p.following.value, "15,020 hr");
    assert.equal(p.outlook, null);
    assert.deepEqual(p.notes, [
      "Automatic work order at a confirmed 14,470 hr, never at the forecast.",
    ]);
    assert.equal(p.tolerance, "On time within 25 hr of the due reading.");
  });

  it("says Floating follows completion", () => {
    const p = triggerPreviewTable(
      preview({ following: { kind: "after_completion" } }),
      "hr",
    );
    assert.equal(p.following.value, "After completion");
  });

  it("shows the current next due when editing, with the floor rule", () => {
    const p = triggerPreviewTable(
      preview({
        current: {
          kind: "points",
          floor: "meter",
          triggers: triggers({
            time,
            meter: { ...meter, due: 14_600, lead: 14_550 },
          }),
        },
      }),
      "hr",
    );
    assert.deepEqual(p.current, {
      label: "Current next due",
      values: [
        "Fri 12 Feb 2027",
        "14,600 hr",
        "Work order at a confirmed 14,550 hr · forecast about Tue 29 Dec",
      ],
      caption: "A due reading is never below the last confirmed reading.",
    });
  });

  it("shows both open due points after the open work order", () => {
    const p = triggerPreviewTable(
      preview({
        current: {
          kind: "after_open_order",
          due_on: "2027-01-10",
          due_reading: 14_520,
        },
      }),
      "hr",
    );
    assert.deepEqual(p.current?.values, [
      "Applies after the open work order, due 14,520 hr or Sun 10 Jan 2027",
    ]);
  });

  it("names why there is no preview yet", () => {
    assert.equal(
      previewWaitText("choose_meter"),
      "Choose a meter to see the schedule preview. Your fields are kept.",
    );
    assert.match(previewWaitText("needs_start"), /^Enter a start reading/);
    assert.match(previewWaitText("invalid"), /^Enter a valid interval/);
  });
});

describe("Next due on the PM page", () => {
  it("orders the rows by projected date, meter likely first", () => {
    const rows = nextDueRows(view(), { timeZone });
    assert.deepEqual(
      rows.map((r) => [r.key, r.point, r.sub, r.caption, r.likely]),
      [
        [
          "meter",
          "14,520 hr",
          "Run hours · forecast about Tue 29 Dec",
          "260 of 500 hr · work order at 14,470 hr",
          true,
        ],
        [
          "time",
          "Fri 12 Feb 2027",
          "Time",
          "24 of 90 days · work order on Fri 5 Feb",
          false,
        ],
      ],
    );
    assert.deepEqual(rows[0]?.bar, { used: 0.52, lead: 0.9 });
    assert.equal(rows[0]?.icon, "timer");
    assert.equal(rows[1]?.icon, "clock");
    assert.match(rows[0]?.spoken ?? "", /, Likely first$/);
    assert.equal(
      nextDueFooter(view(), null),
      "Whichever comes first. One automatic work order, at the first lead point reached.",
    );
  });

  it("leads with time and says it is the only date without a forecast", () => {
    const v = view({
      meter: info(14_280, null, "few_readings", "2026-12-07T14:55:00.000Z"),
      triggers: triggers({
        likely_first: null,
        meter: {
          ...meter,
          forecast: { kind: "no_forecast", reason: "few_readings" },
        },
      }),
    });
    const rows = nextDueRows(v, { timeZone });
    assert.equal(rows[0]?.key, "time");
    assert.equal(rows[0]?.sub, "Time · the only date Hum can give yet");
    assert.equal(rows[1]?.sub, "Run hours · No forecast");
    assert.match(rows[1]?.help ?? "", /./);
    assert.ok(rows.every((r) => !r.likely));
    assert.equal(
      nextDueFooter(v, null),
      "Hum can't say which comes first yet. Both stay live.",
    );
  });

  it("names a stale last reading", () => {
    const v = view({
      meter: info(14_280, null, "few_readings", "2026-10-20T14:55:00.000Z"),
      triggers: triggers({
        likely_first: null,
        meter: {
          ...meter,
          forecast: { kind: "no_forecast", reason: "few_readings" },
        },
      }),
    });
    assert.equal(
      nextDueRows(v, { timeZone })[1]?.sub,
      "No forecast · last confirmed 14,280 hr on 20 Oct, 48 days ago",
    );
  });

  it("names zero use and the same day", () => {
    const zero = view({
      triggers: triggers({
        likely_first: null,
        meter: { ...meter, forecast: { kind: "zero_use", average: 0 } },
      }),
    });
    assert.equal(
      nextDueRows(zero, { timeZone }).find((r) => r.key === "meter")?.sub,
      "Run hours · No forecast date",
    );
    assert.match(
      nextDueFooter(zero, null) ?? "",
      /^No use in the last 30 days/,
    );
    const same = view({
      triggers: triggers({ likely_first: null, same_day: true }),
    });
    assert.equal(
      nextDueFooter(same, null),
      "Both fall due about the same day. Both stay live.",
    );
  });

  it("has no bar progress before a confirmed reading", () => {
    const v = view({
      meter: { ...info(null, null, "no_readings"), last_confirmed: null },
      triggers: triggers({
        likely_first: null,
        meter: {
          ...meter,
          used: null,
          forecast: { kind: "no_forecast", reason: "no_readings" },
        },
      }),
    });
    const row = nextDueRows(v, { timeZone }).find((r) => r.key === "meter");
    assert.equal(row?.bar, null);
    assert.equal(
      row?.caption,
      "No confirmed reading yet · work order at 14,470 hr",
    );
    assert.equal(row?.help, t("mobile.meters.noForecastHelp"));
  });

  it("drops the work order point when the PM makes none", () => {
    const v = view({ state: "switched_off", switched_off: true });
    const rows = nextDueRows(v, { timeZone });
    assert.equal(rows[0]?.caption, "260 of 500 hr");
    assert.equal(rows[1]?.caption, "24 of 90 days");
    assert.equal(opensAtText(v, "hr"), null);
  });

  it("shows a meter-only PM with one row and no footer", () => {
    const v = view({
      ...noTime,
      opens_at: { reading: 14_470, on: null },
      triggers: triggers({ time: null, likely_first: null }),
    });
    const rows = nextDueRows(v, { timeZone });
    assert.deepEqual(
      rows.map((r) => r.key),
      ["meter"],
    );
    assert.equal(nextDueFooter(v, null), null);
    assert.equal(opensAtText(v, "hr"), "Opens at a confirmed 14,470 hr.");
  });

  it("sets the meter point when the cycle ends on a fixed combined PM with its order open", () => {
    const v = view({
      open_due_on: "2027-02-12",
      open_due_reading: null,
      triggers: triggers({ meter: null, likely_first: null }),
    });
    const rows = nextDueRows(v, { timeZone });
    assert.deepEqual(
      rows.map((r) => [r.key, r.point, r.bar]),
      [
        ["time", "Fri 12 Feb 2027", { used: 24 / 90, lead: 83 / 90 }],
        ["meter", "Set when the cycle ends", null],
      ],
    );
    assert.equal(
      nextDueFooter(v, "WO-1240"),
      "While WO-1240 is open, missed cycles are counted on the time trigger only.",
    );
    assert.equal(opensAtText(v, "hr"), null);
    assert.deepEqual(dueLine(v)?.lines, []);
  });

  it("names a held order", () => {
    const v = view({
      open_due_on: null,
      open_due_reading: 14_000,
      meter: info(14_480, 11.3),
    });
    assert.equal(
      heldText(v, "WO-1240"),
      "No new work order while WO-1240 is open.",
    );
    assert.equal(heldText(view(), "WO-1240"), null);
  });

  it("shows Opens at only when the server gives it", () => {
    assert.equal(
      opensAtText(view(), "hr"),
      "Opens at a confirmed 14,470 hr or on Fri 5 Feb, whichever comes first.",
    );
    assert.equal(opensAtText(view({ opens_at: undefined }), "hr"), null);
    assert.equal(opensAtText(view({ opens_at: null }), "hr"), null);
  });

  it("counts readings to check", () => {
    assert.equal(checkText(view()), null);
    assert.deepEqual(
      checkText(
        view({ meter: { ...info(14_280, 11.3), readings_to_check: 1 } }),
      ),
      {
        title: "1 reading to check",
        body: "This reading doesn't count toward the meter lead point.",
      },
    );
  });
});

describe("the meter note", () => {
  const at = { meter: "Run hours", unit: "hr", pm: "PM-0042", timeZone };

  it("names a replacement with its date", () => {
    assert.deepEqual(
      meterNoteText(
        {
          kind: "meter_reset",
          reset: "replacement",
          on: "2026-12-05T15:00:00.000Z",
          due_reading: 520,
          use_left: 240,
        },
        at,
      ),
      {
        title: "Meter replaced on 5 Dec",
        body: "Every due point on Run hours moved by the difference. PM-0042 now falls due at 520 hr, with the same 240 hr of use left.",
      },
    );
  });

  it("names a rollover with its date (#1059)", () => {
    const n = meterNoteText(
      {
        kind: "meter_reset",
        reset: "rollover",
        on: "2026-12-03T15:00:00.000Z",
        due_reading: 520,
        use_left: 240,
      },
      at,
    );
    assert.deepEqual(n, {
      title: "Meter rolled over on 3 Dec",
      body: "Every due point on Run hours moved by the difference. PM-0042 now falls due at 520 hr, with the same 240 hr of use left.",
    });
  });

  it("names a moved due point", () => {
    assert.deepEqual(
      meterNoteText(
        {
          kind: "due_point_updated",
          work_order: { id: "w1", code: "WO-1240" },
          from: 14_520,
          to: 14_560,
          confirmed_at: "2026-12-07T14:55:00.000Z",
        },
        at,
      ),
      {
        title: "Due point updated",
        body: "WO-1240 stays open. Its due reading moved from 14,520 hr to 14,560 hr after a reading was confirmed late.",
      },
    );
  });

  it("names a corrected start with the order's outcome", () => {
    const n = meterNoteText(
      {
        kind: "start_corrected",
        work_order: { id: "w1", code: "WO-1240", outcome: "on_time" },
        reading: 14_300,
        confirmed_at: "2026-12-07T14:55:00.000Z",
        next_due_reading: null,
      },
      at,
    );
    assert.equal(n.title, "Start point corrected");
    assert.match(
      n.body,
      /^WO-1240's completion reading, 14,300 hr, was confirmed on 7 Dec\./,
    );
    assert.match(n.body, /keeps its On time outcome\.$/);
  });

  it("names a corrected start with no work order (#1059)", () => {
    assert.deepEqual(
      meterNoteText(
        {
          kind: "start_corrected",
          work_order: null,
          reading: 14_020,
          confirmed_at: "2026-11-16T15:00:00.000Z",
          next_due_reading: null,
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

describe("the list row's due line", () => {
  it("keeps the #518 line on a time-only PM", () => {
    assert.equal(
      dueLine(
        view({
          meter_id: null,
          meter: null,
          triggers: triggers({ meter: null, likely_first: null }),
        }),
      ),
      null,
    );
  });

  it("leads with the likely first point and names the other", () => {
    assert.deepEqual(dueLine(view()), {
      lead: "Due 14,520 hr",
      likely: true,
      about: "About Tue 29 Dec",
      lines: ["or Fri 12 Feb"],
      check: null,
    });
    assert.deepEqual(
      dueLine(view({ triggers: triggers({ likely_first: "time" }) }))?.lines,
      ["or 14,520 hr · about Tue 29 Dec"],
    );
  });

  it("names zero use, the same day and no forecast", () => {
    const line = (f: unknown, over = {}) =>
      dueLine(
        view({
          triggers: triggers({
            likely_first: null,
            meter: { ...meter, forecast: f as never },
            ...over,
          }),
        }),
      );
    assert.deepEqual(line({ kind: "zero_use" })?.lines, [
      "or 14,520 hr · No forecast date",
    ]);
    assert.deepEqual(line(meter.forecast, { same_day: true })?.lines, [
      "or 14,520 hr · about the same day",
    ]);
    const none = line({ kind: "no_forecast", reason: "short_span" });
    assert.equal(none?.likely, false);
    assert.deepEqual(none?.lines, [
      "or 14,520 hr",
      "No forecast · needs readings at least a day apart in the last 30 days",
    ]);
  });

  it("gives a meter-only PM its forecast line", () => {
    const only = (f: unknown) =>
      dueLine(
        view({
          ...noTime,
          triggers: triggers({
            time: null,
            likely_first: null,
            meter: { ...meter, forecast: f as never },
          }),
        }),
      );
    assert.deepEqual(only(meter.forecast), {
      lead: "Due 14,520 hr",
      likely: false,
      about: null,
      lines: ["About Tue 29 Dec"],
      check: null,
    });
    assert.deepEqual(
      only({ kind: "no_forecast", reason: "no_readings" })?.lines,
      ["No forecast · No readings yet"],
    );
  });

  it("names readings to check in the line", () => {
    assert.equal(
      dueLine(view({ meter: { ...info(14_280, 11.3), readings_to_check: 2 } }))
        ?.check,
      "2 readings to check",
    );
  });

  it("names both intervals", () => {
    assert.equal(intervalText(pmRow()), "Every 90 days or 500 hr");
    assert.equal(intervalText(pmRow({ ...noTime })), "Every 500 hr");
    assert.equal(
      intervalText(
        pmRow({ meter_id: null, meter_interval: null, meter: null }),
      ),
      "Every 90 days",
    );
  });
});
