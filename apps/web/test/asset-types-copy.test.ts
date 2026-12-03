import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { assetTypesCopy } from "../src/asset-types-copy.ts";
import { assertNoBannedTerms } from "./glossary.ts";

function strings(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (typeof value === "function") {
    const fn = value as (...args: unknown[]) => string;
    if (
      value === assetTypesCopy.choicesList ||
      value === assetTypesCopy.activityOrder
    )
      return [fn(["PVC", "Rubber"])];
    return [
      fn("Conveyor", 142, "Belt speed", "Dallas Plant 02"),
      fn(1, 1, "Conveyor", "Belt speed"),
    ].filter((s) => typeof s === "string");
  }
  if (value && typeof value === "object")
    return Object.values(value).flatMap(strings);
  return [];
}

const all = strings(assetTypesCopy);

describe("asset types copy", () => {
  it("avoids every term DESIGN.md bans", () => {
    assertNoBannedTerms(all);
  });

  it("uses typographic apostrophes and quotes", () => {
    for (const line of all) assert.doesNotMatch(line, /['"]/, line);
  });

  it("keeps the approved #54 lines", () => {
    const w = assetTypesCopy;
    assert.equal(
      w.subtitle(true, "Northfield Foods", 142, "Dallas Plant 02"),
      "Starter type · Shared across Northfield Foods · 142 assets at Dallas Plant 02",
    );
    assert.equal(
      w.levelBody("Production", 4),
      "Set by the highest answer: Production 4. 5 is A, 4 is B, 3 is C, 1 or 2 is D.",
    );
    assert.equal(
      w.removeCount(118, 142, "Conveyor", "Belt speed"),
      "118 of 142 Conveyor assets have a saved value for Belt speed",
    );
    assert.equal(
      w.lockedKind(138, "Conveyor"),
      "Locked because 138 Conveyor assets already have saved values here.",
    );
    assert.equal(
      w.readOnly,
      "Read-only · Company-level Manager or Admin can edit",
    );
    assert.equal(w.offlineTitle, "No connection · Asset types are read-only");
    assert.equal(w.usedOn(1204, 1248), "1,204 of 1,248");
  });

  it("never promises that copying a starter copies its defaults (54-10)", () => {
    const w = assetTypesCopy;
    assert.doesNotMatch(w.startFieldsHelp, /defaults/i);
    assert.match(
      w.startFieldsHelp,
      /extra fields from an existing starter type/,
    );
    assert.match(w.newNotScoredBody("Dosing station"), /Not scored/);
  });
});
