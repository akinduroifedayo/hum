import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { locationsCopy, nameMessage } from "../src/locations-copy.ts";
import { assertNoBannedTerms, designMd } from "./glossary.ts";

function strings(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (typeof value === "function") {
    const fn = value as (...args: unknown[]) => string;
    if (value === locationsCopy.fullPath)
      return [fn(["Dallas Plant 02", "Line 3"])];
    return [fn("Line 3", 4), fn("Line 3", 0)];
  }
  if (value && typeof value === "object")
    return Object.values(value).flatMap(strings);
  return [];
}

const all = [
  ...strings(locationsCopy),
  locationsCopy.inside(4, 4),
  locationsCopy.inside(4, 12),
  nameMessage("blank"),
  nameMessage("too_long"),
];

describe("locations copy", () => {
  it("avoids every term DESIGN.md bans and never mentions assets, labels or deleting", () => {
    assertNoBannedTerms(all);
    for (const line of all)
      assert.doesNotMatch(line, /\basset|QR|label|delete|remove/i, line);
  });

  it("uses typographic apostrophes and quotes in every line", () => {
    for (const line of all) assert.doesNotMatch(line, /['"]/, line);
    assert.equal(
      locationsCopy.noResults("PMP-9921"),
      "No results for “PMP-9921”",
    );
  });

  it("uses DESIGN.md's words where the design defines them", () => {
    const verbatim = [
      locationsCopy.addLocation,
      locationsCopy.addInside("<name>"),
      locationsCopy.rename,
      locationsCopy.move,
      locationsCopy.resetSearch,
      locationsCopy.historyStays("<name>"),
      locationsCopy.moveHere,
      locationsCopy.renameHelp("LOC-0213"),
      locationsCopy.tree,
      locationsCopy.refusedTitle,
      "Full path".toUpperCase(),
    ];
    for (const text of verbatim)
      assert.ok(designMd.includes(text), `“${text}” is not in DESIGN.md`);
  });

  it("states the product lead’s code rules: Hum gives the code, a rename keeps it", () => {
    assert.equal(
      locationsCopy.addHelp("Line 3"),
      "New location inside Line 3. Hum assigns a code when you add the location.",
    );
    assert.equal(
      locationsCopy.renameHelp("LOC-0213"),
      "Code LOC-0213 stays the same.",
    );
  });

  it("counts locations in plain words", () => {
    assert.equal(locationsCopy.locationCount(1), "1 location");
    assert.equal(locationsCopy.locationCount(214), "214 locations");
    assert.equal(locationsCopy.locationCount(10_010), "10,010 locations");
    assert.equal(locationsCopy.inside(4, 4), "4 locations directly inside");
    assert.equal(
      locationsCopy.inside(4, 12),
      "4 locations directly inside · 12 in all",
    );
    assert.equal(
      locationsCopy.moveIntro("Line 3", 4),
      "Choose where Line 3 goes. Its 4 locations move with it.",
    );
    assert.equal(
      locationsCopy.moveIntro("Line 3", 0),
      "Choose where Line 3 goes.",
    );
  });

  it("says no connection the way the rest of Hum does, and keeps what was typed", () => {
    for (const line of [
      locationsCopy.offlineBody,
      locationsCopy.addOffline,
      locationsCopy.renameOffline,
      locationsCopy.moveOffline,
      locationsCopy.loadNoConnection,
    ])
      assert.match(line, /Check Wi-Fi or the network, then try again\.$/);
    assert.match(locationsCopy.addOffline, /What you typed stays here\./);
  });

  it("names the site when a role refusal comes back", () => {
    assert.equal(
      locationsCopy.refusedBody("Dallas Plant 02"),
      "Your roles at Dallas Plant 02 no longer let you add, rename or move locations. Nothing was changed. This screen now shows what you can do.",
    );
  });
});
