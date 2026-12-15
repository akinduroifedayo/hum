import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { MeterPoint, ReadingDecision } from "@hum/session";
import { deltaText, needsCheckText } from "../src/meters/copy.ts";
import type { MeterView, PhoneReading } from "../src/meters/data.ts";
import {
  changedAt,
  chartDates,
  checkNoteText,
  filterEmpty,
  groupRow,
  historyEntries,
  meterDraft,
  meterLoad,
  pendingState,
  problemText,
  readingRow,
  readingSource,
  resetDraft,
  savedMessage,
  saveLabel,
  scanOf,
  typedWhen,
} from "../src/meters/view.ts";

const TZ = "America/Chicago";
const DAY = 86_400_000;
const start = Date.parse("2026-12-01T15:41:00.000Z");
const at = (days: number) => new Date(start + days * DAY).toISOString();

const meter = {
  id: "meter-1",
  asset_id: "asset-1",
  name: "Run hours",
  kind: "hours" as const,
  unit: "hr",
  flag_multiple: 3,
  created_at: at(-10),
};

function reading(
  id: string,
  value: number,
  day: number,
  more: Partial<PhoneReading> = {},
): PhoneReading {
  return {
    id,
    value,
    source: "typed",
    recorded_at: at(day),
    actor_name: "Sam Ortiz",
    flag: null,
    status: "confirmed",
    late_reason: null,
    local: false,
    sync: "synced",
    ...more,
  };
}

function decision(
  id: string,
  kind: ReadingDecision["kind"],
  readingId: string | null,
  day: number,
  more: Partial<ReadingDecision> = {},
): ReadingDecision {
  return {
    id,
    kind,
    reading_id: readingId,
    reason: null,
    actor_name: "Dana Lee",
    created_at: at(day),
    effective_at: at(day),
    old_final: null,
    new_start: null,
    ...more,
  };
}

const point = (r: PhoneReading): MeterPoint => ({
  id: r.id,
  value: r.value,
  at: r.recorded_at,
  adjustment: 0,
});

function view(
  readings: PhoneReading[],
  decisions: ReadingDecision[] = [],
  average: number | null = 18.6,
): MeterView {
  const confirmed = readings
    .filter((r) => !r.local && r.status === "confirmed")
    .map(point);
  const last = confirmed.at(-1) ?? null;
  return {
    meter,
    history: {
      meter,
      pm_plans: [],
      readings,
      decisions,
      confirmed,
      last_confirmed: last,
    },
    summary: {
      ...meter,
      last_confirmed: last,
      recent_confirmed: confirmed,
      flagged: readings.filter((r) => !r.local && r.status === "flagged")
        .length,
      has_readings: readings.length > 0,
    },
    average,
    noForecast: average === null ? "few_readings" : null,
    queued: readings.filter((r) => r.local).length,
  };
}

describe("meter screen states (#517)", () => {
  it("chooses loading, offline, error, refresh failure and ready", () => {
    assert.equal(
      meterLoad({ syncedAt: null, failed: false, online: true }),
      "loading",
    );
    assert.equal(
      meterLoad({ syncedAt: null, failed: false, online: false }),
      "offline",
    );
    assert.equal(
      meterLoad({ syncedAt: null, failed: true, online: true }),
      "failed",
    );
    assert.equal(
      meterLoad({ syncedAt: start, failed: true, online: true }),
      "refresh_failed",
    );
    assert.equal(
      meterLoad({ syncedAt: start, failed: true, online: false }),
      "ready",
    );
    assert.equal(
      meterLoad({ syncedAt: start, failed: false, online: true }),
      "ready",
    );
  });

  it("shows the last confirmed reading, the forecast and the readings to check", () => {
    const row = groupRow(
      view([
        reading("r-1", 14_206, 0),
        reading("r-2", 14_280, 4),
        reading("r-3", 13_900, 5, { status: "flagged", flag: "lower" }),
      ]),
      TZ,
    );
    assert.deepEqual(row, {
      name: "Run hours",
      icon: "timer",
      reading: "14,280 hr",
      when: "5 Dec 09:41",
      empty: false,
      forecast: "18.6 hr a day",
      noForecast: false,
      toCheck: "1 reading to check",
      pending: null,
    });
  });

  it("shows a reading saved on this phone, queued, before Hum's copy", () => {
    const row = groupRow(
      view([
        reading("r-1", 14_206, 0),
        reading("local-1", 14_298, 6, {
          local: true,
          sync: "saved_on_device",
        }),
      ]),
      TZ,
    );
    assert.equal(row.reading, "14,298 hr");
    assert.equal(row.when, "Just now");
    assert.equal(row.pending, "saved_on_device");
    assert.equal(
      pendingState([
        reading("a", 1, 0, { local: true, sync: "uploading" }),
        reading("b", 2, 1, { local: true, sync: "queued" }),
      ]),
      "queued",
    );
  });

  it("says No readings yet and gives no forecast before any reading", () => {
    const row = groupRow(view([], [], null), TZ);
    assert.equal(row.reading, "No readings yet");
    assert.equal(row.empty, true);
    assert.equal(row.forecast, null);
    assert.equal(row.noForecast, false);
  });

  for (const [state, entry] of [
    ["flagged", reading("r-1", 1, 0, { status: "flagged", flag: "lower" })],
    ["held", reading("r-1", 1, 0, { status: "held" })],
    ["void", reading("r-1", 1, 0, { status: "void" })],
    ["still uploading", reading("r-1", 1, 0, { local: true, sync: "queued" })],
  ] as const)
    it(`says No confirmed reading yet when the only entry is ${state} (#623)`, () => {
      const row = groupRow(view([entry], [], null), TZ);
      assert.equal(row.reading, "No confirmed reading yet");
      assert.equal(row.when, null);
      assert.equal(row.empty, true);
      assert.equal(row.forecast, "No forecast yet");
      assert.equal(row.pending, entry.local ? "queued" : null);
    });

  it("counts a flag this phone raised while its reading is queued", () => {
    const row = groupRow(
      view([
        reading("r-1", 14_206, 0),
        reading("local-1", 14_100, 2, {
          status: "flagged",
          flag: "lower",
          local: true,
          sync: "queued",
        }),
      ]),
      TZ,
    );
    assert.equal(row.toCheck, "1 reading to check");
    assert.equal(row.reading, "14,206 hr", "the last confirmed one leads");
    assert.equal(row.when, "1 Dec 09:41");
    assert.equal(row.pending, "queued");
  });

  it("says No forecast yet, never a made-up rate, with one reading", () => {
    const row = groupRow(view([reading("r-1", 14_206, 0)], [], null), TZ);
    assert.equal(row.forecast, "No forecast yet");
    assert.equal(row.noForecast, true);
  });
});

describe("meter page reading rows (#517)", () => {
  const confirmed = reading("r-1", 14_206, 0);

  it("gives a confirmed reading its source, person and use since the last", () => {
    const later = reading("r-2", 14_244, 2, { source: "scanned" });
    const v = view([confirmed, later]);
    const row = readingRow(later, v.history, undefined, TZ);
    assert.equal(row.value, "14,244 hr");
    assert.equal(row.meta, "3 Dec 09:41 · Sam Ortiz · Scanned · +38");
    assert.equal(row.sourceIcon, "scan");
    assert.deepEqual(row.lines, []);
    assert.equal(row.struck, false);
  });

  it("says why a reading was flagged", () => {
    const flagged = reading("r-2", 14_100, 2, {
      status: "flagged",
      flag: "lower",
    });
    const row = readingRow(
      flagged,
      view([confirmed, flagged]).history,
      undefined,
      TZ,
    );
    assert.equal(row.flagged, true);
    assert.deepEqual(row.lines, [
      {
        kind: "flag",
        icon: "warning",
        text: "Lower than the last confirmed reading",
      },
    ]);
    const high = reading("r-3", 15_000, 3, {
      status: "flagged",
      flag: "high_use",
      flag_multiple: 4,
    });
    assert.equal(
      readingRow(high, view([confirmed, high]).history, undefined, TZ).lines[0]
        ?.text,
      "More than 4 × the usual use per day",
    );
  });

  it("marks a phone's own flag as provisional and its row as queued", () => {
    const mine = reading("local-1", 14_100, 2, {
      status: "flagged",
      flag: "lower",
      local: true,
      sync: "queued",
      actor_name: "Robin Tech",
    });
    const row = readingRow(
      mine,
      view([confirmed, mine]).history,
      undefined,
      TZ,
    );
    assert.deepEqual(
      row.lines.map((l) => l.kind),
      ["flag", "provisional"],
    );
    assert.equal(
      row.lines[1]?.text,
      "Checked on this phone. Hum checks again when it uploads, and that check counts.",
    );
    assert.equal(row.lines[1]?.icon, "sync");
    assert.equal(row.pending, "queued");
    assert.equal(row.meta, "3 Dec 09:41 · Robin Tech · Typed");
  });

  it("strikes a void reading and names who voided it and why", () => {
    const voided = reading("r-2", 1_428, 2, { status: "void" });
    const why = decision("d-1", "void", "r-2", 3, {
      reason: "Typo, missed a digit",
    });
    const row = readingRow(
      voided,
      view([confirmed, voided], [why]).history,
      why,
      TZ,
    );
    assert.equal(row.struck, true);
    assert.equal(row.meta, "3 Dec 09:41 · Sam Ortiz · Typed");
    assert.deepEqual(row.lines, [
      {
        kind: "void",
        icon: "ban",
        text: "Void · Dana Lee: Typo, missed a digit",
      },
    ]);
  });

  it("names a held reading and a late entry", () => {
    const held = reading("r-2", 14_250, 2, {
      status: "held",
      late_reason: "access_ended",
    });
    assert.deepEqual(
      readingRow(held, view([confirmed, held]).history, undefined, TZ).lines,
      [
        {
          kind: "held",
          icon: "people",
          text: "Waiting for a Supervisor · guest access ended",
        },
      ],
    );
    const late = reading("r-3", 14_260, 3, { late_reason: "retired" });
    assert.deepEqual(
      readingRow(late, view([confirmed, late]).history, undefined, TZ).lines,
      [
        {
          kind: "late",
          icon: null,
          text: "Late entry · Sent after the asset retired",
        },
      ],
    );
  });

  it("names who confirmed a flagged reading", () => {
    const ok = reading("r-2", 14_100, 2, { flag: "lower" });
    const by = decision("d-1", "confirm", "r-2", 3);
    assert.equal(
      readingRow(ok, view([confirmed, ok], [by]).history, by, TZ).lines[0]
        ?.text,
      "Flagged, confirmed by Dana Lee 4 Dec 09:41",
    );
  });
});

describe("meter page Readings list (#517)", () => {
  const readings = [
    reading("r-1", 14_206, 0),
    reading("r-2", 120, 3, { status: "flagged", flag: "lower" }),
    reading("r-3", 1_428, 4, { status: "void" }),
  ];
  const decisions = [
    decision("d-1", "rollover", "r-2", 3.5, {
      effective_at: at(2),
      old_final: 14_290,
      new_start: 0,
    }),
    decision("d-2", "void", "r-3", 4.5, { reason: "Typo" }),
  ];
  const history = view(readings, decisions).history;

  it("lists readings and rollovers newest first on All", () => {
    const entries = historyEntries(history, "all", TZ);
    assert.deepEqual(
      entries.map((e) => (e.kind === "reading" ? e.reading.id : e.decision.id)),
      ["r-3", "r-2", "d-1", "r-1"],
    );
    const reset = entries[2];
    assert.equal(reset?.kind, "reset");
    if (reset?.kind === "reset") {
      assert.equal(reset.label, "Rollover");
      assert.equal(reset.text, "14,290 hr → 0 hr");
      assert.equal(reset.meta, "3 Dec 09:41 · Dana Lee");
    }
    const voided = entries[0];
    assert.equal(
      voided?.kind === "reading" ? voided.decision?.reason : null,
      "Typo",
    );
  });

  it("filters to the readings to check and the void ones, without resets", () => {
    assert.deepEqual(
      historyEntries(history, "flagged", TZ).map(
        (e) => e.kind === "reading" && e.reading.id,
      ),
      ["r-2"],
    );
    assert.deepEqual(
      historyEntries(history, "void", TZ).map(
        (e) => e.kind === "reading" && e.reading.id,
      ),
      ["r-3"],
    );
  });

  it("says what an empty filter holds and offers all readings", () => {
    assert.deepEqual(filterEmpty("flagged"), {
      text: "No readings to check",
      showAll: true,
    });
    assert.deepEqual(filterEmpty("void"), {
      text: "No void readings",
      showAll: true,
    });
    assert.deepEqual(filterEmpty("all"), {
      text: "No readings yet",
      showAll: false,
    });
  });

  it("tells a Technician who checks, and anyone offline that it needs a connection", () => {
    assert.equal(
      checkNoteText("roles"),
      "A Team lead, Planner or Supervisor can confirm it.",
    );
    assert.equal(
      checkNoteText("offline"),
      "Checking a reading needs a connection.",
    );
    assert.equal(checkNoteText("actions"), null);
    assert.equal(checkNoteText("none"), null);
  });
});

describe("recording readings (#517)", () => {
  it("says readings were saved on the phone, in each platform's form", () => {
    assert.deepEqual(savedMessage(2, "ios"), {
      text: "2 readings saved on this phone",
      body: "No signal. They upload when you’re back online.",
    });
    assert.deepEqual(savedMessage(1, "ios"), {
      text: "1 reading saved on this phone",
      body: "No signal. It uploads when you’re back online.",
    });
    assert.deepEqual(savedMessage(2, "android"), {
      text: "2 readings saved on this phone. They upload when you’re back online.",
      body: null,
    });
  });

  it("records Scanned after a scan of this asset, else Typed", () => {
    const scan = { assetId: "asset-1", at: start };
    assert.deepEqual(readingSource(scan, "asset-1", start + 60_000, TZ), {
      source: "scanned",
      label: "Scanned 09:41",
    });
    assert.deepEqual(readingSource(scan, "asset-2", start + 60_000, TZ), {
      source: "typed",
      label: "Typed",
    });
    assert.deepEqual(readingSource(scan, "asset-1", start + 16 * 60_000, TZ), {
      source: "typed",
      label: "Typed",
    });
    assert.equal(readingSource(null, "asset-1", start, TZ).source, "typed");
  });

  it("dates the use chart's first, middle and last day", () => {
    assert.deepEqual(chartDates(Date.parse("2026-12-08T15:00:00Z"), TZ), [
      "8 Nov",
      "23 Nov",
      "8 Dec",
    ]);
  });

  it("counts only a scanned label as a scan, never a typed code", () => {
    const asset = { kind: "asset", id: "asset-1" };
    assert.deepEqual(scanOf(asset, "scan", start), {
      assetId: "asset-1",
      at: start,
    });
    assert.equal(scanOf(asset, "code", start), null);
    assert.equal(
      scanOf({ kind: "location", id: "loc-1" }, "scan", start),
      null,
    );
  });

  it("prints a negative change with the true minus sign", () => {
    assert.equal(deltaText(-8_272, "cycles"), "\u22128,272 cycles");
    assert.equal(deltaText(38, "hr"), "+38 hr");
    const lower = reading("r-2", 14_100, 2, { status: "void" });
    const after = reading("r-3", 14_190, 3);
    const v = view([reading("r-1", 14_206, 0), lower, after]);
    v.history.confirmed = [
      point(reading("r-1", 14_206, 0)),
      { ...point(after), value: 14_190 },
    ];
    assert.match(readingRow(after, v.history, undefined, TZ).meta, /\u221216$/);
  });

  it("names the last confirmed value a lower reading fell below", () => {
    const flagged = reading("r-2", 140, 2, {
      status: "flagged",
      flag: "lower",
    });
    const v = view([reading("r-1", 8_412, 0), flagged]);
    assert.equal(
      needsCheckText(flagged, v.history, TZ),
      "140 hr on 3 Dec 09:41 is lower than the last confirmed reading (8,412). It’s saved. Hum leaves it out of the forecast and due points until someone confirms it or records a rollover or replacement.",
    );
  });

  it("counts the readings Save keeps on iPhone", () => {
    assert.equal(saveLabel(2, "ios"), "Save 2");
    assert.equal(saveLabel(0, "ios"), "Save");
    assert.equal(saveLabel(2, "android"), "Save");
  });
});

describe("meter forms that need a connection (#517)", () => {
  const last = reading("r-1", 8_412, 0);
  const waiting = reading("r-2", 140, 1, { status: "flagged", flag: "lower" });
  const history = view([last, waiting]).history;
  const typed = {
    kind: "replacement" as const,
    oldFinal: "8,455",
    newStart: "0",
    when: typedWhen(waiting.recorded_at, TZ),
  };

  it("starts the change time where Hum accepts it, after the last confirmed reading", () => {
    const later = {
      id: "r-3",
      value: 8_455,
      at: "2026-12-02T14:41:39.500Z",
      adjustment: 0,
    };
    assert.equal(
      changedAt(waiting, history.last_confirmed),
      waiting.recorded_at,
    );
    assert.equal(
      changedAt(undefined, history.last_confirmed, "2026-12-05T10:00:00.000Z"),
      "2026-12-05T10:00:00.000Z",
    );
    const initial = changedAt(
      { ...waiting, recorded_at: "2026-12-02T14:41:05.000Z" },
      later,
    );
    assert.equal(initial, later.at);
    const draft = resetDraft(
      { ...history, last_confirmed: later },
      waiting,
      { ...typed, when: typedWhen(initial, TZ) },
      initial,
      TZ,
    );
    assert.equal(draft.errors.when, undefined);
    assert.equal(draft.decision?.effective_at, later.at);
  });

  it("sends the reading's own time and names it when it counts on the new meter", () => {
    const draft = resetDraft(history, waiting, typed, waiting.recorded_at, TZ);
    assert.deepEqual(draft.errors, {
      oldFinal: undefined,
      newStart: undefined,
      when: undefined,
    });
    assert.deepEqual(draft.decision, {
      kind: "replacement",
      old_final: 8_455,
      new_start: 0,
      effective_at: waiting.recorded_at,
      reading_id: "r-2",
    });
    assert.equal(draft.preview?.use, 183);
    assert.equal(typed.when, "2026-12-02 09:41");
  });

  it("previews a linked PM's unchanged remaining use in both reset forms (#1129)", () => {
    const last = reading("r-1", 115, 0);
    const waiting = reading("r-2", 5, 1, { status: "flagged", flag: "lower" });
    const history = {
      ...view([last, waiting]).history,
      pm_plans: [
        {
          id: "pump-pm",
          code: "PM-0054",
          title: "Check shaft seal",
          mode: "fixed" as const,
          meter_interval: 50,
          next_due_reading: 150,
          next_due_on: null,
          state: "on" as const,
        },
      ],
    };
    for (const kind of ["rollover", "replacement"] as const) {
      const draft = resetDraft(
        history,
        waiting,
        {
          ...typed,
          kind,
          oldFinal: "125",
          when: typedWhen(waiting.recorded_at, TZ),
        },
        waiting.recorded_at,
        TZ,
      );
      assert.deepEqual(draft.duePoints, [
        {
          id: "pump-pm",
          name: "PM-0054 · Check shaft seal",
          change: "Due 150 → 25 hr",
        },
      ]);
      assert.equal(draft.preview?.before, 10);
      assert.equal(draft.preview?.after, 5);
      assert.equal(history.pm_plans[0]?.next_due_reading, 150);
    }
  });

  it("names a final below the last confirmed, a negative start and an early time", () => {
    const draft = resetDraft(
      history,
      waiting,
      { ...typed, oldFinal: "8,000", newStart: "-1", when: "2026-11-30 08:00" },
      waiting.recorded_at,
      TZ,
    );
    assert.deepEqual(draft.errors, {
      oldFinal:
        "Enter a final reading at least as high as the last confirmed reading.",
      newStart: "Enter zero or a positive reading.",
      when: "Enter a time on or after the last confirmed reading.",
    });
    assert.equal(draft.decision, null);
  });

  it("sends kind and unit only while they can change, and Flag at only from an Admin", () => {
    const start = (value: number) => ({
      id: "s-1",
      value,
      source: "typed" as const,
      recorded_at: at(0),
    });
    const typedMeter = {
      name: " Load cycles ",
      kind: "counter" as const,
      unit: "cycles",
      multiple: "3",
      start: "8,412",
    };
    assert.deepEqual(
      meterDraft(
        typedMeter,
        { adding: true, locked: false, flagAt: false, start: true },
        start,
      ).fields,
      {
        name: "Load cycles",
        kind: "counter",
        unit: "cycles",
        starting_reading: start(8_412),
      },
    );
    assert.deepEqual(
      meterDraft(
        { ...typedMeter, multiple: "4" },
        { adding: false, locked: true, flagAt: true, start: true },
        start,
      ).fields,
      { name: "Load cycles", flag_multiple: 4 },
    );
    assert.deepEqual(
      meterDraft(
        { ...typedMeter, kind: "hours", unit: "" },
        { adding: false, locked: false, flagAt: false, start: false },
        start,
      ).fields,
      { name: "Load cycles", kind: "hours", unit: "hr" },
    );
    assert.deepEqual(
      meterDraft(
        { ...typedMeter, name: "", unit: "", multiple: "0", start: "12a" },
        { adding: true, locked: false, flagAt: true, start: true },
        start,
      ).errors,
      {
        name: "Give the meter a name.",
        unit: "Give the meter a unit.",
        start: "Use numbers only, like 14,298.",
        multiple: "Enter a multiple greater than zero.",
      },
    );
  });

  it("says what went wrong in each form, and to refresh when the answer was lost", () => {
    assert.equal(
      problemText("failed", "void"),
      "Couldn’t void this reading. Your reason is still here. Try Void reading again.",
    );
    assert.equal(
      problemText("failed", "replacement"),
      "Couldn’t record the replacement. What you typed is still here. Try Record replacement again.",
    );
    assert.equal(
      problemText("unknown", "confirm"),
      "Hum couldn’t verify the save. Refresh the readings before trying again. What you typed stays here.",
    );
    assert.equal(
      problemText("unit_locked", "meter"),
      "This meter has readings now. Its kind and unit stay fixed.",
    );
  });
});
