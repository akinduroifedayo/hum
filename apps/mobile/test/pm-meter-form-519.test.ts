import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { newPmDraft, type PmDraft, type PmRow, pmDraftOf } from "@hum/session";
import {
  awaitedMeter,
  type MeterFormAt,
  meterBlock,
  meterPreview,
  meterSave,
  modeHelp,
  pickMeter,
  pickTrigger,
  toleranceHelp,
} from "../src/pms/meter-form.ts";
import {
  ADDED,
  ASSET,
  draft,
  HOUR_B,
  hourMeterB,
  meters,
  motorStarts,
  noTime,
  now,
  pmRow,
  RUN_HOURS,
  runHours,
  STARTS,
  timeZone,
  today,
} from "./pm-meter-519-samples.ts";

// #519 setup's trigger part: the draft, its errors by field, the save body
// and what a trigger switch keeps (DESIGN.md, PM setup (meter and
// whichever-first triggers): Trigger choice, Meter block, Meter states,
// Validation).

const at: MeterFormAt = { today, now, timeZone, siteShare: 0.1, meters };
const save = { ...at, editTolerance: false };
const unseen = { touched: [], attempted: false };
const tried = { touched: [], attempted: true };

const meterDraft = (over: Partial<PmDraft> = {}) => ({
  ...pickMeter(
    draft({ trigger: "meter", meter_interval: "500" }),
    meters,
    RUN_HOURS,
  ),
  ...over,
});

const ready = (block: ReturnType<typeof meterBlock>) => {
  assert.equal(block.kind, "ready");
  assert.ok(block.kind === "ready");
  return block;
};

describe("picking a trigger card", () => {
  it("starts a new PM on Time with a 10% meter lead", () => {
    const fresh = newPmDraft(today, ASSET);
    assert.equal(fresh.trigger, "time");
    assert.equal(fresh.meter_lead_percent, "10");
  });

  it("keeps the other block's values in the draft through a switch", () => {
    const meter = meterDraft();
    const back = pickTrigger(pickTrigger(meter, "time"), "meter");
    assert.deepEqual(back, meter);
    const time = pickTrigger(meter, "time");
    assert.equal(time.meter_id, RUN_HOURS);
    assert.equal(time.meter_interval, "500");
    assert.equal(time.interval_days, "90");
  });

  it("saves only the picked trigger's fields on a new PM", () => {
    const time = meterSave(pickTrigger(meterDraft(), "time"), save);
    assert.equal(time.kind, "save");
    assert.ok(time.kind === "save");
    assert.equal(time.body.interval_days, 90);
    assert.equal("meter_id" in time.body, false);
    assert.equal("meter_interval" in time.body, false);

    const meter = meterSave(meterDraft(), save);
    assert.ok(meter.kind === "save");
    assert.deepEqual(
      [meter.body.interval_days, meter.body.start_on, meter.body.lead_days],
      [null, null, null],
    );
    assert.deepEqual(
      [
        meter.body.meter_id,
        meter.body.meter_interval,
        meter.body.start_reading,
        meter.body.meter_lead_percent,
      ],
      [RUN_HOURS, 500, 14_280, 10],
    );

    const both = meterSave(pickTrigger(meterDraft(), "both"), save);
    assert.ok(both.kind === "save");
    assert.equal(both.body.interval_days, 90);
    assert.equal(both.body.lead_days, 7);
    assert.equal(both.body.meter_interval, 500);
  });

  it("clears a saved meter trigger when an edit picks Time", () => {
    const current = pmRow();
    const out = meterSave(pickTrigger(pmDraftOf(current), "time"), {
      ...save,
      current,
    });
    assert.ok(out.kind === "save");
    assert.equal(out.body.version, 1);
    assert.deepEqual(
      [out.body.meter_id, out.body.meter_interval, out.body.start_reading],
      [null, null, null],
    );
  });

  it("reads a saved PM back into the same draft", () => {
    for (const trigger of ["meter", "both"] as const) {
      const typed = pickTrigger(
        meterDraft({ meter_lead_percent: "15" }),
        trigger,
      );
      const out = meterSave(typed, save);
      assert.ok(out.kind === "save");
      const b = out.body as Record<string, never>;
      const saved: PmRow = pmRow({
        ...(trigger === "meter" ? noTime : {}),
        interval_days: b.interval_days,
        start_on: b.start_on,
        lead_days: b.lead_days,
        meter_id: b.meter_id,
        meter_interval: b.meter_interval,
        start_reading: b.start_reading,
        meter_lead_percent: b.meter_lead_percent,
      });
      const back = pmDraftOf(saved);
      assert.equal(back.trigger, trigger);
      for (const key of [
        "meter_id",
        "meter_interval",
        "start_reading",
        "meter_lead_percent",
      ] as const)
        assert.equal(back[key], typed[key], key);
      if (trigger === "both")
        assert.deepEqual(
          [back.interval_days, back.start_on, back.lead_days],
          [typed.interval_days, typed.start_on, typed.lead_days],
        );
    }
  });
});

describe("the meter block", () => {
  it("lists each meter with its last confirmed reading, or why none", () => {
    const block = ready(meterBlock(draft({ trigger: "meter" }), at, unseen));
    assert.deepEqual(
      block.options.map((o) => [o.id, o.label, o.detail]),
      [
        [RUN_HOURS, "Run hours", "last 14,280 hr"],
        [STARTS, "Motor starts", "No readings yet"],
        [HOUR_B, "Hour meter B", "No confirmed reading yet"],
      ],
    );
    assert.equal(block.picked, null);
    assert.equal(block.value, "");
    assert.equal(
      block.help,
      "Meters on this asset with their last confirmed reading.",
    );
  });

  it("prefills the start reading with the last confirmed one, or leaves it blank", () => {
    assert.equal(meterDraft().start_reading, "14280");
    const starts = pickMeter(draft({ trigger: "meter" }), meters, STARTS);
    assert.equal(starts.meter_id, STARTS);
    assert.equal(starts.start_reading, "");
  });

  it("reads the picked meter in the closed select and its start help", () => {
    const run = ready(meterBlock(meterDraft(), at, unseen));
    assert.equal(run.value, "Run hours · last 14,280 hr");
    assert.equal(run.unit, "hr");
    assert.equal(
      run.startHelp,
      "Last confirmed 14,280 hr on 7 Dec. Can be above 0.",
    );
    assert.equal(run.spoken.interval, "Meter interval, hr");
    assert.equal(run.spoken.lead, "Meter lead, percent");

    const starts = ready(
      meterBlock(
        pickMeter(draft({ trigger: "meter" }), meters, STARTS),
        at,
        unseen,
      ),
    );
    assert.equal(starts.value, "Motor starts · No readings yet");
    assert.equal(
      starts.startHelp,
      "No readings yet. Enter the dial reading the PM counts from, or 0.",
    );
    const b = ready(
      meterBlock(
        pickMeter(draft({ trigger: "meter" }), meters, HOUR_B),
        at,
        unseen,
      ),
    );
    assert.equal(b.value, "Hour meter B · No confirmed reading yet");
    assert.equal(
      b.startHelp,
      "No confirmed reading yet. Enter the dial reading the PM counts from, or 0.",
    );
  });

  it("gives the live lead readout in the meter's unit", () => {
    assert.equal(
      ready(meterBlock(meterDraft(), at, unseen)).readout,
      "Automatic work order when a confirmed reading reaches 14,730 hr, 50 hr before the due reading.",
    );
    assert.equal(
      ready(
        meterBlock(
          meterDraft({ meter_interval: "1", meter_lead_percent: "1" }),
          at,
          unseen,
        ),
      ).readout,
      "Automatic work order when a confirmed reading reaches 14,280.99 hr, 0.01 hr before the due reading.",
    );
  });

  it("asks for a start reading, and clears the readout while a field is invalid", () => {
    const blank = ready(
      meterBlock(meterDraft({ start_reading: "" }), at, unseen),
    );
    assert.equal(blank.readout, "Enter a start reading to see the lead point.");
    const bad = ready(
      meterBlock(meterDraft({ meter_interval: "0" }), at, unseen),
    );
    assert.equal(bad.readout, null);
    const none = ready(meterBlock(draft({ trigger: "meter" }), at, unseen));
    assert.equal(none.readout, null);
  });

  it("shows a field's error only after it is left, or on save", () => {
    const typed = meterDraft({
      meter_interval: "0",
      start_reading: "-1",
      meter_lead_percent: "100",
    });
    assert.deepEqual(ready(meterBlock(typed, at, unseen)).errors, {});
    assert.deepEqual(
      ready(
        meterBlock(typed, at, {
          touched: ["meter_interval"],
          attempted: false,
        }),
      ).errors,
      { meter_interval: "Enter an interval above 0." },
    );
    assert.deepEqual(ready(meterBlock(typed, at, tried)).errors, {
      meter_interval: "Enter an interval above 0.",
      start_reading: "Enter a reading of 0 or more.",
      meter_lead_percent: "Enter a whole percent from 0 to 99.",
    });
  });

  it("names a blank meter, a blank start and a part percent", () => {
    assert.deepEqual(
      ready(
        meterBlock(
          draft({
            trigger: "meter",
            meter_interval: "500",
            meter_lead_percent: "5.5",
          }),
          at,
          tried,
        ),
      ).errors,
      {
        meter_id: "Choose a meter.",
        start_reading: "Enter the reading this PM counts from.",
        meter_lead_percent: "Enter a whole percent from 0 to 99.",
      },
    );
    assert.deepEqual(
      ready(meterBlock(meterDraft({ start_reading: "abc" }), at, tried)).errors,
      { start_reading: "Enter a reading of 0 or more." },
    );
  });

  it("accepts an explicit 0 start and decimals", () => {
    const out = meterSave(
      meterDraft({ start_reading: "0", meter_interval: "12.5" }),
      save,
    );
    assert.ok(out.kind === "save");
    assert.equal(out.body.start_reading, 0);
    assert.equal(out.body.meter_interval, 12.5);
  });

  it("waits while the meters load", () => {
    assert.deepEqual(
      meterBlock(draft({ trigger: "meter" }), { ...at, meters: null }, unseen),
      {
        kind: "loading",
      },
    );
  });
});

describe("an asset with no meter", () => {
  const bare: MeterFormAt = { ...at, meters: [] };

  it("shows the empty state, keeps Save off and waits on a meter", () => {
    for (const trigger of ["meter", "both"] as const) {
      const typed = draft({ trigger });
      assert.deepEqual(meterBlock(typed, bare, tried), { kind: "none" });
      assert.deepEqual(meterSave(typed, { ...bare, editTolerance: false }), {
        kind: "off",
      });
      const preview = meterPreview(typed, bare);
      assert.deepEqual(preview, { kind: "none", why: "choose_meter" });
    }
  });

  it("can save once Time is picked", () => {
    const out = meterSave(pickTrigger(draft({ trigger: "meter" }), "time"), {
      ...bare,
      editTolerance: false,
    });
    assert.equal(out.kind, "save");
  });

  it("returns from Add meter with the new meter picked", () => {
    const added = {
      ...runHours,
      id: ADDED,
      name: "Fan hours",
      last_confirmed: {
        id: "p-9",
        value: 120,
        at: "2026-12-08T09:30:00.000Z",
        adjustment: 0,
      },
      recent_confirmed: [],
    };
    const typed = draft({ trigger: "meter", meter_interval: "250" });
    const awaited = {
      asset_id: typed.asset_id,
      meter_id: typed.meter_id,
      before: [],
    };
    assert.equal(awaitedMeter(typed, awaited, []), "waiting");
    const after = awaitedMeter(typed, awaited, [added]);
    assert.ok(after !== "waiting");
    assert.equal(after.meter_id, ADDED);
    assert.equal(after.start_reading, "120");
    assert.equal(after.meter_interval, "250");
    const before = { ...awaited, before: meters };
    assert.equal(awaitedMeter(typed, before, meters), "waiting");
    const picked = { ...typed, meter_id: RUN_HOURS };
    assert.equal(awaitedMeter(picked, awaited, [added]), picked);
    const moved = { ...typed, asset_id: "another" };
    assert.equal(awaitedMeter(moved, awaited, [added]), moved);
  });
});

describe("saving", () => {
  it("names the fields to fix, in form order, with focus on the first", () => {
    const out = meterSave(
      meterDraft({ meter_interval: "", meter_lead_percent: "" }),
      save,
    );
    assert.equal(out.kind, "fix");
    assert.ok(out.kind === "fix");
    assert.deepEqual(out.fields, ["meter_interval", "meter_lead_percent"]);
    assert.equal(out.title, "Fix 2 fields to save this PM");
    assert.equal(out.body, "The first one has focus.");
    const one = meterSave(meterDraft({ meter_interval: "0" }), save);
    assert.ok(one.kind === "fix");
    assert.equal(one.title, "Fix 1 field to save this PM");
  });

  it("leaves out the hidden block's problems", () => {
    const meterOnly = meterSave(
      meterDraft({ interval_days: "", lead_days: "x" }),
      save,
    );
    assert.equal(meterOnly.kind, "save");
    const timeOnly = meterSave(
      pickTrigger(meterDraft({ meter_interval: "0" }), "time"),
      save,
    );
    assert.equal(timeOnly.kind, "save");
    const both = meterSave(
      pickTrigger(
        meterDraft({ interval_days: "", meter_interval: "0" }),
        "both",
      ),
      save,
    );
    assert.ok(both.kind === "fix");
    assert.deepEqual(both.fields, ["interval_days", "meter_interval"]);
  });

  it("refuses a meter from another asset", () => {
    const elsewhere = {
      ...runHours,
      id: ADDED,
      asset_id: "a0000000-0000-4000-8000-000000000009",
    };
    const out = meterSave(
      draft({
        trigger: "meter",
        meter_id: ADDED,
        meter_interval: "5",
        start_reading: "0",
      }),
      { ...save, meters: [runHours, elsewhere] },
    );
    assert.ok(out.kind === "fix");
    assert.deepEqual(out.fields, ["meter_id"]);
  });
});

describe("the preview and copy around the blocks", () => {
  it("forecasts from the picked meter's confirmed readings", () => {
    const preview = meterPreview(pickTrigger(meterDraft(), "both"), at);
    assert.equal(preview.kind, "triggers");
    assert.ok(preview.kind === "triggers");
    assert.equal(preview.meter.due, 14_780);
    const f = preview.meter.forecast;
    assert.ok(f.kind === "date");
    assert.equal(f.on, "2027-01-21");
    assert.equal(Math.round(f.average * 10) / 10, 11.3);
    assert.deepEqual(preview.outlook, {
      kind: "likely_first",
      trigger: "meter",
    });
  });

  it("waits for a start reading or valid fields, keeping them", () => {
    assert.deepEqual(meterPreview(meterDraft({ start_reading: "" }), at), {
      kind: "none",
      why: "needs_start",
    });
    assert.deepEqual(meterPreview(meterDraft({ meter_interval: "0" }), at), {
      kind: "none",
      why: "invalid",
    });
  });

  it("gives the Fixed and Floating help for each trigger", () => {
    assert.equal(
      modeHelp("both", "fixed"),
      "The trigger that governs moves on one interval. The other restarts from where the cycle ends.",
    );
    assert.equal(
      modeHelp("both", "floating"),
      "Both restart from the completion date and reading.",
    );
    assert.equal(modeHelp("meter", "fixed"), "Keep the original due readings.");
    assert.equal(modeHelp("meter", "floating"), "Count from completion.");
    assert.equal(modeHelp("time", "fixed"), null);
    assert.equal(modeHelp("time", "floating"), null);
  });

  it("gives the tolerance help for each trigger and editor", () => {
    assert.equal(
      toleranceHelp("both", false),
      "Applies to the trigger that governs.",
    );
    assert.equal(
      toleranceHelp("both", true),
      "Applies on each side of the due point, for the trigger that governs.",
    );
    assert.equal(
      toleranceHelp("meter", true),
      "Applies on each side of the due reading.",
    );
    assert.equal(toleranceHelp("meter", false), null);
    assert.equal(toleranceHelp("time", true), null);
  });

  it("keeps Hour meter B's waiting reading out of the start", () => {
    assert.equal(hourMeterB.flagged, 1);
    assert.equal(
      pickMeter(draft({ trigger: "meter" }), meters, HOUR_B).start_reading,
      "",
    );
    assert.equal(motorStarts.has_readings, false);
  });
});
