import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  checkPmDraft,
  newPmDraft,
  type PmDraft,
  pmDraftOf,
  pmMeterChoices,
  pmMeterSetup,
  pmPickMeter,
  pmSaveBody,
} from "@hum/session";
import {
  pmAddedMeter,
  pmFixSummary,
  pmMeterBlock,
  pmMeterErrors,
  pmMeterSaveBlocked,
  pmPickTrigger,
  pmShowsMeter,
  pmShowsTime,
} from "../src/pm-meter-model.ts";
import {
  ADDED,
  ASSET,
  hourMeterB,
  meterOnlyRow,
  motorStarts,
  otherAssetMeter,
  pmRow,
  RUN_HOURS,
  runHours,
  today,
} from "./pm-meter-519-samples.ts";

// DESIGN.md "PM setup (meter and whichever-first triggers)": the setup's
// trigger part as plain form state (#519).

const meters = [runHours, motorStarts, hourMeterB];
const at = { today, siteShare: 0.1, meters };

/** Whichever comes first: every 90 days, lead 7, or every 500 hr of Run hours. */
function draftOf(extra: Partial<PmDraft> = {}): PmDraft {
  const choice = pmMeterChoices(meters, ASSET)[0];
  assert.ok(choice);
  const draft = pmPickMeter(
    {
      ...newPmDraft(today, ASSET),
      title: "Change compressor oil",
      interval_days: "90",
      lead_days: "7",
      trigger: "both",
      meter_interval: "500",
    },
    choice,
  );
  return { ...draft, ...extra };
}

describe("trigger cards (#519)", () => {
  it("starts a new PM on Time with lead 10 and the meter block blank", () => {
    const draft = newPmDraft(today, ASSET);
    assert.equal(draft.trigger, "time");
    assert.equal(draft.mode, "fixed");
    assert.equal(draft.meter_lead_percent, "10");
    assert.equal(draft.meter_id, "");
  });

  it("shows the time block, the meter block or both for the card picked", () => {
    assert.deepEqual(
      (["time", "meter", "both"] as const).map((t) => [
        pmShowsTime(t),
        pmShowsMeter(t),
      ]),
      [
        [true, false],
        [false, true],
        [true, true],
      ],
    );
  });

  it("keeps both blocks' values in the draft when the card changes", () => {
    const draft = draftOf();
    const meterOnly = pmPickTrigger(draft, "meter");
    const timeOnly = pmPickTrigger(meterOnly, "time");
    const back = pmPickTrigger(timeOnly, "both");
    assert.deepEqual(back, draft);
    assert.equal(timeOnly.meter_interval, "500");
    assert.equal(meterOnly.interval_days, "90");
  });

  it("saves only the picked trigger's values", () => {
    const draft = draftOf();
    const time = pmSaveBody(pmPickTrigger(draft, "time"), {
      editTolerance: false,
    });
    assert.equal(time.interval_days, 90);
    assert.equal("meter_id" in time, false);
    const meter = pmSaveBody(pmPickTrigger(draft, "meter"), {
      editTolerance: false,
    });
    assert.equal(meter.interval_days, null);
    assert.equal(meter.start_on, null);
    assert.equal(meter.lead_days, null);
    assert.equal(meter.meter_id, RUN_HOURS);
    assert.equal(meter.meter_interval, 500);
    assert.equal(meter.start_reading, 14_280);
    assert.equal(meter.meter_lead_percent, 10);
    const both = pmSaveBody(draft, { editTolerance: false });
    assert.equal(both.interval_days, 90);
    assert.equal(both.meter_interval, 500);
  });

  it("clears the meter trigger when an existing meter PM goes back to Time", () => {
    const pm = pmRow();
    const body = pmSaveBody(pmPickTrigger(pmDraftOf(pm), "time"), {
      editTolerance: false,
      current: pm,
    });
    assert.equal(body.meter_id, null);
    assert.equal(body.meter_interval, null);
    assert.equal(body.start_reading, null);
  });

  it("reads a saved PM back into the draft it was saved from", () => {
    const both = pmDraftOf(pmRow());
    assert.equal(both.trigger, "both");
    assert.equal(both.meter_interval, "500");
    assert.equal(both.start_reading, "14020");
    assert.equal(both.meter_lead_percent, "10");
    const meter = pmDraftOf(meterOnlyRow());
    assert.equal(meter.trigger, "meter");
    assert.equal(meter.interval_days, "");
    const saved = pmSaveBody(meter, {
      editTolerance: false,
      current: meterOnlyRow(),
    });
    assert.equal(saved.meter_interval, 500);
    assert.equal(saved.start_reading, 14_020);
  });
});

describe("meter block state (#519 Meter states)", () => {
  const base = {
    assetId: ASSET,
    meterId: "",
    online: true,
    actions: { edit: true, editCopy: true },
  };

  it("waits for an asset, then shows Loading meters…", () => {
    assert.deepEqual(
      pmMeterBlock({ ...base, assetId: "", list: { failed: false } }),
      { kind: "no_asset" },
    );
    assert.deepEqual(pmMeterBlock({ ...base, list: { failed: false } }), {
      kind: "loading",
    });
  });

  it("offers Try again on a failed load, and none offline", () => {
    assert.deepEqual(pmMeterBlock({ ...base, list: { failed: true } }), {
      kind: "failed",
      retry: true,
    });
    assert.deepEqual(
      pmMeterBlock({ ...base, online: false, list: { failed: false } }),
      { kind: "failed", retry: false },
    );
  });

  it("offers Add meter, hides it offline, and points others to a Planner", () => {
    const empty = { saved: [otherAssetMeter], failed: false };
    assert.deepEqual(pmMeterBlock({ ...base, list: empty }), {
      kind: "empty",
      add: "add",
    });
    assert.deepEqual(
      pmMeterBlock({
        ...base,
        online: false,
        actions: { edit: false, editCopy: true },
        list: empty,
      }),
      { kind: "empty", add: "offline" },
    );
    assert.deepEqual(
      pmMeterBlock({
        ...base,
        actions: { edit: false, editCopy: false },
        list: empty,
      }),
      { kind: "empty", add: "ask" },
    );
  });

  it("lists only this asset's meters, with each one's reading state", () => {
    const block = pmMeterBlock({
      ...base,
      meterId: RUN_HOURS.toUpperCase(),
      list: { saved: [...meters, otherAssetMeter], failed: false },
    });
    assert.equal(block.kind, "choose");
    if (block.kind !== "choose") return;
    assert.deepEqual(
      block.choices.map((c) => [c.name, c.reading.kind]),
      [
        ["Run hours", "confirmed"],
        ["Motor starts", "no_readings"],
        ["Hour meter B", "no_confirmed"],
      ],
    );
    assert.equal(block.chosen?.id, RUN_HOURS);
  });

  it("keeps Save PM off while a meter trigger has no meter to pick", () => {
    const empty = pmMeterBlock({
      ...base,
      list: { saved: [], failed: false },
    });
    assert.equal(pmMeterSaveBlocked("meter", empty), true);
    assert.equal(pmMeterSaveBlocked("both", empty), true);
    assert.equal(pmMeterSaveBlocked("time", empty), false);
    const listed = pmMeterBlock({
      ...base,
      list: { saved: meters, failed: false },
    });
    assert.equal(pmMeterSaveBlocked("meter", listed), false);
  });

  it("finds the meter Add meter made, to select it", () => {
    const before = [RUN_HOURS];
    const added = { ...motorStarts, id: ADDED };
    assert.equal(
      pmAddedMeter(before, [runHours, otherAssetMeter, added], ASSET)?.id,
      ADDED,
    );
    assert.equal(pmAddedMeter(before, [runHours], ASSET), null);
  });
});

describe("meter fields and the save summary (#519 Validation)", () => {
  it("prefills the start reading from the last confirmed reading, or leaves it blank", () => {
    const [run, starts, b] = pmMeterChoices(meters, ASSET);
    assert.ok(run && starts && b);
    const draft = newPmDraft(today, ASSET);
    assert.equal(pmPickMeter(draft, run).start_reading, "14280");
    assert.equal(pmPickMeter(draft, starts).start_reading, "");
    assert.equal(pmPickMeter(draft, b).start_reading, "");
  });

  it("shows a field's problem only after a visit or a save try", () => {
    const draft = draftOf({ meter_interval: "0", start_reading: "" });
    const setup = pmMeterSetup(draft, undefined, meters);
    assert.deepEqual(
      pmMeterErrors(setup, { tried: false, touched: new Set() }),
      {},
    );
    assert.deepEqual(
      pmMeterErrors(setup, {
        tried: false,
        touched: new Set(["meter_interval"]),
      }),
      { meter_interval: "interval_above_zero" },
    );
    assert.deepEqual(
      pmMeterErrors(setup, { tried: true, touched: new Set() }),
      { meter_interval: "interval_above_zero", start_reading: "start_blank" },
    );
  });

  it("names each meter field's problem", () => {
    const reasons = (extra: Partial<PmDraft>) =>
      pmMeterErrors(pmMeterSetup(draftOf(extra), undefined, meters), {
        tried: true,
        touched: new Set(),
      });
    assert.deepEqual(reasons({ meter_id: "" }), {
      meter_id: "choose_meter",
    });
    assert.deepEqual(reasons({ start_reading: "-1" }), {
      start_reading: "start_zero_or_more",
    });
    assert.deepEqual(reasons({ start_reading: "a lot" }), {
      start_reading: "start_zero_or_more",
    });
    assert.deepEqual(reasons({ meter_lead_percent: "12.5" }), {
      meter_lead_percent: "whole_percent",
    });
    assert.deepEqual(reasons({ meter_lead_percent: "100" }), {
      meter_lead_percent: "whole_percent",
    });
    assert.deepEqual(reasons({ start_reading: "0" }), {});
  });

  it("counts the picked trigger's problems after a save try, first one first", () => {
    const draft = draftOf({ interval_days: "", meter_interval: "0" });
    const check = checkPmDraft(draft, at);
    assert.equal(pmFixSummary(check, "both", false), null);
    assert.deepEqual(pmFixSummary(check, "both", true), {
      count: 2,
      first: "interval_days",
    });
    const meterOnly = checkPmDraft(pmPickTrigger(draft, "meter"), at);
    assert.deepEqual(pmFixSummary(meterOnly, "meter", true), {
      count: 1,
      first: "meter_interval",
    });
    assert.equal(pmFixSummary(checkPmDraft(draftOf(), at), "both", true), null);
  });
});
