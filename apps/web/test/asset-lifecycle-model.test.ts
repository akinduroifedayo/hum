import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type AssetRow,
  buildAssetTree,
  dayText,
  type LocationRow,
  moveTargets,
  placeName,
  whenParts,
} from "@hum/session";
import { commandProblem, whenText } from "../src/asset-lifecycle-model.ts";
import { lifecycleCopy } from "../src/assets-copy.ts";
import { assertNoBannedTerms } from "./glossary.ts";

const location = (id: string, parent_id: string | null): LocationRow => ({
  id,
  parent_id,
  site_id: "site",
  name: `Place ${id}`,
  code: `LOC-${id}`,
  version: 1,
  updated_at: "2026-12-03T12:00:00.000Z",
});
const asset = (
  id: string,
  location_id: string,
  parent_id: string | null,
  state: AssetRow["state"] = "in_service",
): AssetRow => ({
  id,
  site_id: "site",
  location_id,
  parent_id,
  name: `Asset ${id}`,
  code: `AST-${id}`,
  state,
  asset_type_id: null,
  version: 1,
  criticality: null,
});

const tree = buildAssetTree(
  [
    location("hall", null),
    location("line3", "hall"),
    location("line4", "hall"),
  ],
  [
    asset("conveyor", "line3", null),
    asset("motor", "line3", "conveyor"),
    asset("gearbox", "line3", "motor"),
    asset("old", "line3", null, "retired"),
    asset("pump", "line4", null),
  ],
);

describe("the Move dialog's places", () => {
  it("offers locations and assets in tree order, never the asset, its child assets or Retired ones", () => {
    const motor = tree.get("motor");
    assert.ok(motor);
    const targets = moveTargets(tree, motor, "");
    assert.deepEqual(
      targets.map((t) => [t.kind, t.id, t.depth, t.here]),
      [
        ["location", "hall", 0, false],
        ["location", "line3", 1, false],
        ["asset", "conveyor", 2, true],
        ["location", "line4", 1, false],
        ["asset", "pump", 2, false],
      ],
    );
    assert.deepEqual(targets[4]?.place, {
      location_id: "line4",
      parent_id: "pump",
    });
    assert.deepEqual(targets[3]?.place, {
      location_id: "line4",
      parent_id: null,
    });
  });

  it("searches names and codes, keeping where it is now", () => {
    const motor = tree.get("motor");
    assert.ok(motor);
    assert.deepEqual(
      moveTargets(tree, motor, "ast-pump").map((t) => t.id),
      ["conveyor", "pump"],
    );
    assert.equal(
      placeName(tree, { location_id: "line4", parent_id: null }),
      "Place line4",
    );
    assert.equal(
      placeName(tree, { location_id: "line3", parent_id: "conveyor" }),
      "Asset conveyor",
    );
  });
});

describe("what a refused command tells the person", () => {
  it("names what changed and how to go on", () => {
    assert.equal(
      commandProblem({ error: "no_connection" }, "move"),
      lifecycleCopy.noConnection,
    );
    assert.equal(
      commandProblem({ error: "asset_moved" }, "move"),
      lifecycleCopy.movedFirst,
    );
    assert.equal(
      commandProblem({ error: "asset_parent_retired" }, "restore"),
      lifecycleCopy.parentRetired,
    );
    assert.equal(
      commandProblem({ error: "asset_parent_retired" }, "move"),
      lifecycleCopy.intoRetired,
    );
    assert.equal(
      commandProblem(
        { error: "invalid", field: "reason", problem: "too_long" },
        "retire",
      ),
      lifecycleCopy.reasonLong,
    );
    assert.equal(
      commandProblem({ error: "role_refused" }, "retire"),
      lifecycleCopy.refused,
    );
  });
});

describe("times in the site's time zone", () => {
  const now = new Date("2026-12-03T23:30:00.000Z");
  it("says Today for the site's day, else the day", () => {
    assert.equal(
      whenText("2026-12-03T09:42:00.000Z", now, "UTC"),
      "Today 09:42",
    );
    assert.equal(
      whenText("2026-12-03T23:10:00.000Z", now, "Europe/Berlin"),
      "Today 00:10",
    );
    assert.equal(
      whenText("2026-12-02T10:42:00.000Z", now, "UTC"),
      "2 Dec 10:42",
    );
    assert.equal(dayText(new Date("2026-12-09T10:42:00.000Z"), "UTC"), "9 Dec");
    assert.equal(
      lifecycleCopy.arrived(
        "Line 3",
        whenParts("2026-12-03T10:42:00.000Z", now, "UTC"),
        "Dana Reyes",
      ),
      "Moved here from Line 3 today at 10:42 by Dana Reyes. Its history came with it.",
    );
  });
});

describe("lifecycle words", () => {
  it("keep the glossary", () => {
    const texts: string[] = [];
    for (const value of Object.values(lifecycleCopy)) {
      if (typeof value === "string") texts.push(value);
      else if (typeof value === "function")
        texts.push(
          String((value as (...a: unknown[]) => unknown)("X", "Y", "Z")),
        );
      else texts.push(...Object.values(value));
    }
    assertNoBannedTerms(texts);
    assert.ok(texts.every((t) => !t.includes("On hold")));
  });
});
