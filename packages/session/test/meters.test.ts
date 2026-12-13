import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type FoldDecision,
  type FoldReading,
  foldMeterHistory,
  storedStatus,
} from "../src/index.ts";

const DAY = 86_400_000;
const start = Date.parse("2026-11-20T08:00:00.000Z");
const at = (days: number) => new Date(start + days * DAY).toISOString();

let seq = 0;
function reading(
  id: string,
  value: number,
  day: number,
  flag: FoldReading["flag"] = null,
): FoldReading<string> {
  return {
    sync_seq: String(++seq),
    id,
    value,
    recorded_at: at(day),
    flag,
    flag_multiple: flag ? 3 : null,
    flag_rate: null,
    status: storedStatus({ held: false, flag }),
  };
}
function decision(
  kind: FoldDecision["kind"],
  readingId: string | null,
  day: number,
  more: Partial<FoldDecision<string>> = {},
): FoldDecision<string> {
  return {
    sync_seq: String(++seq),
    id: `d${seq}`,
    kind,
    reading_id: readingId,
    effective_at: at(day),
    old_final: null,
    new_start: null,
    flag: null,
    flag_multiple: null,
    flag_rate: null,
    ...more,
  };
}

describe("folding a meter's history (#517)", () => {
  it("reads a held, flagged or plain row's status", () => {
    assert.equal(storedStatus({ held: true, flag: null }), "held");
    assert.equal(storedStatus({ held: false, flag: "lower" }), "flagged");
    assert.equal(storedStatus({ held: false, flag: null }), "confirmed");
  });

  it("forecasts from confirmed readings and leaves out flagged ones", () => {
    const rows = [
      reading("a", 100, 0),
      reading("b", 120, 1),
      reading("c", 5, 2, "lower"),
      reading("d", 160, 3),
    ];
    const h = foldMeterHistory(rows, [], at(4));
    assert.deepEqual(
      h.confirmed.map((p) => p.id),
      ["a", "b", "d"],
    );
    assert.equal(h.last_confirmed?.value, 160);
    assert.equal(h.average_per_day, 20);
    assert.equal(h.readings.find((r) => r.id === "c")?.status, "flagged");
    assert.equal(
      rows[2]?.status,
      "flagged",
      "the rows passed in stay as they were",
    );
  });

  it("counts a confirmed flag and drops a void reading from the forecast", () => {
    const rows = [
      reading("a", 100, 0),
      reading("b", 400, 1, "high_use"),
      reading("c", 130, 2),
    ];
    const h = foldMeterHistory(
      rows,
      [decision("confirm", "b", 1), decision("void", "c", 2)],
      at(3),
    );
    assert.deepEqual(
      h.readings.map((r) => r.status),
      ["confirmed", "confirmed", "void"],
    );
    assert.deepEqual(
      h.confirmed.map((p) => p.id),
      ["a", "b"],
    );
    assert.equal(h.average_per_day, 300);
  });

  it("takes a released reading's new flag and basis", () => {
    const held = { ...reading("a", 100, 0), status: "held" as const };
    const h = foldMeterHistory(
      [held],
      [
        decision("release", "a", 0, {
          flag: "high_use",
          flag_multiple: 2,
          flag_rate: 90,
        }),
      ],
      at(1),
    );
    assert.deepEqual(
      {
        status: h.readings[0]?.status,
        flag: h.readings[0]?.flag,
        flag_multiple: h.readings[0]?.flag_multiple,
        flag_rate: h.readings[0]?.flag_rate,
      },
      { status: "flagged", flag: "high_use", flag_multiple: 2, flag_rate: 90 },
    );
  });

  it("carries use across a rollover and counts the checked reading after it", () => {
    const rows = [
      reading("a", 9_900, 0),
      reading("b", 9_990, 1),
      reading("c", 40, 2, "lower"),
    ];
    const rollover = decision("rollover", "c", 2, {
      old_final: 10_000,
      new_start: 0,
    });
    const h = foldMeterHistory(rows, [rollover], at(3));
    assert.deepEqual(
      h.confirmed.map((p) => [p.id, p.reset, p.adjustment]),
      [
        ["a", false, 0],
        ["b", false, 0],
        [rollover.id, true, -10_000],
        ["c", false, -10_000],
      ],
    );
    assert.equal(h.rollover_adjustment, -10_000);
    assert.equal(h.average_per_day, 70);
  });
});
