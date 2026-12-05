import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  AI_FEATURES,
  aiFeatures,
  firstNameOf,
  type NameplateFinal,
  type NameplateResult,
  nameplateAiLine,
  nameplateAiSummary,
  nameplateLedger,
  nameplateWasRead,
  parseNameplateLedger,
  parseNameplateReading,
} from "../src/index.ts";

const MOTOR = "6f1d2c3b-0a4e-4f5a-9b8c-7d6e5f4a3b2c";
const SPEED = "1b2c3d4e-5f60-4718-8a9b-0c1d2e3f4a5b";
const POWER = "2c3d4e5f-6071-4829-9bac-1d2e3f4a5b6c";
const box = { x: 0.1, y: 0.1, w: 0.2, h: 0.05 };

/** Hum read 8: the type, make, model, serial and four type fields. */
const eight: NameplateResult = {
  outcome: "read",
  fields: [
    { n: 1, key: "asset_type", value: MOTOR, box: null },
    { n: 2, key: "make", value: "Sample Motors", box },
    { n: 3, key: "model", value: "SM-200", box },
    { n: 4, key: "serial_number", value: "SN-4410", box },
    { n: 5, key: `field:${SPEED}`, value: 1785, box },
    { n: 6, key: `field:${POWER}`, value: 7.5, box },
    {
      n: 7,
      key: "field:3d4e5f60-7182-4930-acbd-2e3f4a5b6c7d",
      value: "TEFC",
      box,
    },
    {
      n: 8,
      key: "field:4e5f6071-8293-4a41-bdce-3f4a5b6c7d8e",
      value: true,
      box,
    },
  ],
  not_read: [],
  also_on_plate: ["60 Hz"],
};

const asRead: NameplateFinal = {
  asset_type_id: MOTOR,
  make: "Sample Motors",
  model: "SM-200",
  serial_number: "SN-4410",
  field_values: {
    [SPEED]: 1785,
    [POWER]: 7.5,
    "3d4e5f60-7182-4930-acbd-2e3f4a5b6c7d": "TEFC",
    "4e5f6071-8293-4a41-bdce-3f4a5b6c7d8e": true,
  },
};

describe("nameplate ledger and AI line (#178)", () => {
  it("confirms every field saved as read", () => {
    const ledger = nameplateLedger(eight, asRead, false);
    assert.deepEqual(
      ledger.map((f) => f.decision),
      Array(8).fill("confirmed"),
    );
    assert.equal(ledger[4]?.read, 1785);
    assert.equal(
      nameplateAiLine(ledger, "Priya"),
      "Hum read 8 fields. Priya confirmed all 8 as read.",
    );
    assert.equal(nameplateAiSummary(ledger), "Hum read 8 · confirmed 8");
  });

  it("marks a changed value edited", () => {
    const ledger = nameplateLedger(
      eight,
      { ...asRead, field_values: { ...asRead.field_values, [SPEED]: 1765 } },
      false,
    );
    assert.deepEqual(ledger[4], {
      key: `field:${SPEED}`,
      read: 1785,
      decision: "edited",
    });
    assert.equal(
      nameplateAiLine(ledger, "Priya"),
      "Hum read 8 fields. Priya confirmed 7 as read and edited 1.",
    );
    assert.equal(
      nameplateAiSummary(ledger),
      "Hum read 8 · confirmed 7 · edited 1",
    );
  });

  it("counts a field Hum couldn’t read and the person typed, in the reading’s order", () => {
    const result: NameplateResult = {
      outcome: "read",
      fields: eight.fields.filter((f) => f.key !== "serial_number"),
      not_read: [{ n: 4, key: "serial_number", reason: "glare", box }],
      also_on_plate: [],
    };
    const ledger = nameplateLedger(
      result,
      { ...asRead, model: "SM-210", serial_number: "SN-9" },
      false,
    );
    assert.deepEqual(ledger[3], {
      key: "serial_number",
      read: null,
      decision: "typed",
    });
    assert.equal(
      nameplateAiLine(ledger, "Priya"),
      "Hum read 7 fields and couldn’t read 1. Priya confirmed 6 as read, edited 1 and typed 1.",
    );
    const empty = nameplateLedger(
      result,
      { ...asRead, serial_number: null },
      false,
    );
    assert.equal(empty[3]?.decision, "left_empty");
    assert.equal(
      nameplateAiLine(empty, "Priya"),
      "Hum read 7 fields and couldn’t read 1. Priya confirmed all 7 as read.",
    );
  });

  it("marks every read field cleared, whatever the values", () => {
    const ledger = nameplateLedger(eight, asRead, true);
    assert.ok(ledger.every((f) => f.decision === "cleared"));
    assert.equal(
      nameplateAiLine(ledger, "Priya"),
      "Hum read 8 fields. Priya cleared them and typed the values.",
    );
    assert.ok(nameplateWasRead(ledger));
  });

  it("has no line when Hum read nothing", () => {
    const ledger = nameplateLedger(
      { outcome: "unreadable", reason: "glare" },
      asRead,
      false,
    );
    assert.deepEqual(ledger, []);
    assert.equal(nameplateAiLine(ledger, "Priya"), null);
    assert.equal(nameplateWasRead(ledger), false);
  });

  it("uses the first word of a name", () => {
    assert.equal(firstNameOf("  Priya Nair "), "Priya");
  });

  it("lists the feature in Settings › AI with the data it sends", () => {
    assert.ok(aiFeatures.includes("nameplate_reading"));
    assert.equal(AI_FEATURES.nameplate_reading.label, "Nameplate reading");
    assert.deepEqual(
      AI_FEATURES.nameplate_reading.sends.map((s) => s.label),
      ["nameplate photo", "asset type names and their fields"],
    );
  });

  it("reads a reading and a ledger back from JSON", () => {
    const reading = parseNameplateReading(
      JSON.parse(
        JSON.stringify({
          id: "r1",
          site_id: "s1",
          created_at: "2026-12-05T10:14:00.000Z",
          result: eight,
        }),
      ),
    );
    assert.deepEqual(reading.result, eight);
    assert.throws(() =>
      parseNameplateReading({ ...reading, result: { outcome: "maybe" } }),
    );
    assert.equal(parseNameplateLedger(undefined), null);
    assert.throws(() =>
      parseNameplateLedger({
        reading_id: "r1",
        fields: [{ key: "make", read: "X", decision: "guessed" }],
      }),
    );
  });
});
