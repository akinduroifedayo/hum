import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { MachineMapping, MachineSent } from "@hum/session";
import { interpret, readSent } from "../src/machine-mapping.ts";

// How an event is read (#1735): one interpreter for a test and for a live
// event. A wrong unit is never converted, and doubt is never a good reading.

const receivedAt = new Date("2026-12-03T14:05:01.000Z");
const mapping = (over: Partial<MachineMapping>): MachineMapping => ({
  asset_id: "00000000-0000-4000-8000-000000000001",
  meaning: "condition",
  measures: "Bearing temperature",
  unit: "°C",
  words: [],
  ...over,
});
const sent = (over: Partial<MachineSent> = {}): MachineSent => ({
  signal: "m304.temp",
  observed_at: "2026-12-03T08:05:00-06:00",
  value: 71.5,
  unit: "°C",
  quality: "good",
  ...over,
});
const read = (
  event: Partial<MachineSent>,
  as: Partial<MachineMapping> = {},
  assetInUse = true,
) => interpret(sent(event), mapping(as), { receivedAt, assetInUse });

const state = {
  meaning: "state",
  measures: null,
  unit: null,
  words: [
    { value: "1", means: "running" },
    { value: "0", means: "stopped" },
  ],
} as const satisfies Partial<MachineMapping>;
const fault = {
  meaning: "fault",
  measures: null,
  unit: null,
  words: [{ value: "E12", text: "Air pressure low" }],
} as const satisfies Partial<MachineMapping>;
const total = (meaning: "hours" | "cycles", unit: string) => ({
  meaning,
  measures: null,
  unit,
});

describe("reading a machine event", () => {
  it("reads each of the five meanings", () => {
    for (const [event, as, reading] of [
      [{ value: 1, unit: null }, state, { kind: "state", state: "running" }],
      [{ value: "0", unit: null }, state, { kind: "state", state: "stopped" }],
      [
        { value: "E12", unit: null },
        fault,
        { kind: "fault", code: "E12", text: "Air pressure low" },
      ],
      [
        { value: 3210.4, unit: "hr" },
        total("hours", "hr"),
        { kind: "number", value: 3210.4, unit: "hr" },
      ],
      [
        { value: 118, unit: "starts" },
        total("cycles", "starts"),
        { kind: "number", value: 118, unit: "starts" },
      ],
      [{}, {}, { kind: "number", value: 71.5, unit: "°C" }],
    ] as const) {
      const answer = read(event, as as Partial<MachineMapping>);
      assert.deepEqual(
        [answer.result, answer.reason, answer.reading],
        ["accepted", null, reading],
      );
      assert.equal(
        answer.observedAt?.toISOString(),
        "2026-12-03T14:05:00.000Z",
      );
    }
  });

  it("rejects a wrong unit and never converts it", () => {
    for (const [event, as] of [
      [{ value: 160.7, unit: "°F" }, {}],
      [{ value: 90, unit: "min" }, total("hours", "hr")],
      [{ value: 3, unit: "hr" }, total("cycles", "starts")],
      [{ value: 1, unit: "rpm" }, state],
      [{ value: "E12", unit: "°C" }, fault],
    ] as const) {
      const answer = read(event, as as Partial<MachineMapping>);
      assert.deepEqual(
        [answer.result, answer.reason, answer.reading],
        ["rejected", "unit_wrong", null],
      );
    }
  });

  it("holds a missing unit, and one Hum doesn't know", () => {
    for (const [unit, reason] of [
      [null, "unit_missing"],
      [" ", "unit_missing"],
      ["degC", "unit_uncertain"],
      ["°c", "unit_uncertain"],
    ] as const) {
      const answer = read({ unit });
      assert.deepEqual(
        [answer.result, answer.reason, answer.reading],
        ["held", reason, null],
      );
    }
  });

  it("holds anything but a good quality, and says which", () => {
    for (const [quality, reason] of [
      [null, "quality_missing"],
      ["", "quality_missing"],
      ["uncertain", "quality_uncertain"],
      ["bad", "quality_bad"],
      ["GOOD", "quality_uncertain"],
      ["192", "quality_uncertain"],
    ] as const) {
      const answer = read({ quality });
      assert.deepEqual([answer.result, answer.reason], ["held", reason]);
      assert.deepEqual(
        answer.reading,
        { kind: "number", value: 71.5, unit: "°C" },
        "what it would have said is kept for the Admin",
      );
    }
    assert.equal(
      read({ quality: "bad", unit: "°F" }).result,
      "rejected",
      "a wrong unit is wrong whatever the quality",
    );
  });

  it("rejects a value it can't read", () => {
    for (const [event, as, reason] of [
      [{ value: "71.5" }, {}, "value_invalid"],
      [{ value: null }, {}, "value_invalid"],
      [{ value: true }, {}, "value_invalid"],
      [{ value: -1, unit: "hr" }, total("hours", "hr"), "value_invalid"],
      [
        { value: -1, unit: "starts" },
        total("cycles", "starts"),
        "value_invalid",
      ],
      [{ value: 2, unit: null }, state, "value_not_set_up"],
      [{ value: null, unit: null }, state, "value_invalid"],
      [{ value: "E13", unit: null }, fault, "value_not_set_up"],
    ] as const) {
      const answer = read(event, as as Partial<MachineMapping>);
      assert.deepEqual([answer.result, answer.reason], ["rejected", reason]);
    }
    assert.equal(
      read({ value: -12.5 }).result,
      "accepted",
      "below zero is real",
    );
  });

  it("rejects a time it can't trust, and never uses the arrival time instead", () => {
    for (const [observed_at, reason] of [
      [null, "time_invalid"],
      ["yesterday", "time_invalid"],
      ["2026-12-03T08:05:00", "time_invalid"],
      ["2026-02-30T08:05:00Z", "time_invalid"],
      ["2026-12-03T25:05:00Z", "time_invalid"],
      ["1970-01-01T00:00:00Z", "time_invalid"],
      ["2026-12-03T14:10:02Z", "time_ahead"],
    ] as const)
      assert.deepEqual(
        [read({ observed_at }).result, read({ observed_at }).reason],
        ["rejected", reason],
        String(observed_at),
      );
    assert.equal(
      read({ observed_at: "2026-12-03T14:06:00Z" }).result,
      "accepted",
      "a clock a minute fast",
    );
    assert.equal(
      read({ observed_at: "2026-11-01T00:00:00.123456Z" }).result,
      "accepted",
      "an event sent late keeps its own time",
    );
  });

  it("rejects a signal nobody set up, and a machine no longer in use", () => {
    const at = { receivedAt, assetInUse: true };
    assert.deepEqual(interpret(sent(), null, at), {
      result: "rejected",
      reason: "unknown_signal",
      reading: null,
      observedAt: new Date("2026-12-03T14:05:00.000Z"),
    });
    assert.equal(read({}, {}, false).reason, "asset_unavailable");
  });
});

describe("taking an event in", () => {
  it("keeps what came, with a missing field as null", () => {
    assert.deepEqual(readSent({ event_id: "t-1", signal: "m304.temp" }), {
      eventId: "t-1",
      sent: {
        signal: "m304.temp",
        observed_at: null,
        value: null,
        unit: null,
        quality: null,
      },
    });
  });

  it("takes no event without a usable ID and signal, and no field it doesn't know", () => {
    const event = { event_id: "t-1", ...sent() };
    for (const raw of [
      null,
      [],
      "x",
      { ...event, event_id: undefined },
      { ...event, event_id: "" },
      { ...event, event_id: " t-1" },
      { ...event, event_id: 7 },
      { ...event, event_id: "x".repeat(201) },
      { ...event, event_id: "a\0b" },
      { ...event, signal: undefined },
      { ...event, signal: "" },
      { ...event, value: { a: 1 } },
      { ...event, value: Number.POSITIVE_INFINITY },
      { ...event, value: "x".repeat(501) },
      { ...event, unit: 4 },
      { ...event, asset_id: "someone else's" },
    ])
      assert.equal(readSent(raw).sent, null, JSON.stringify(raw));
  });
});
