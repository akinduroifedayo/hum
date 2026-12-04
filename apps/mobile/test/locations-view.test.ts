import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildTree } from "@hum/session";
import * as copy from "../src/locations/copy.ts";
import type { LocationNode } from "../src/locations/store.ts";
import {
  addLabel,
  levelOf,
  moveLevel,
  moveStart,
  newPath,
  pillFor,
  recordPill,
  rowActions,
  searchLocations,
  shortPath,
} from "../src/locations/view.ts";
import { assertNoBannedTerms, designMd } from "./glossary.ts";

const SITE = "Dallas Plant 02";

const node = (
  id: string,
  name: string,
  parent: string | null,
  code: string | null,
  more: Partial<LocationNode> = {},
): LocationNode => ({
  id,
  name,
  parent_id: parent,
  code,
  sync: "synced",
  refusal: null,
  ...more,
});

// An invented plant, the design's sample.
const tree = buildTree([
  node("hall", "Packaging Hall", null, "LOC-0201"),
  node("yard", "Yard", null, "LOC-0202"),
  node("l3", "Line 3", "hall", "LOC-0213"),
  node("l10", "Line 10", "hall", "LOC-0220"),
  node("l2", "Line 2", "hall", "LOC-0212"),
  node("infeed", "Infeed", "l3", "LOC-0230"),
  node("filling", "Filling Cell", "l3", "LOC-0231"),
  node("cage", "Line 3 Spares Cage", "l3", null, { sync: "queued" }),
  node("conv", "Infeed Conveyor IC-3", "infeed", "LOC-0240"),
  node("du", "Drive Unit DU-3", "conv", "LOC-0241", {
    sync: "needs_review",
    refusal: { reason: "not_allowed", detail: null },
  }),
]);

describe("a level of the location tree", () => {
  it("lists the site's top locations by code, at the site", () => {
    const level = levelOf(tree, SITE, null);
    assert.equal(level.location, null);
    assert.deepEqual(
      level.rows.map((r) => [r.name, r.code, r.inside]),
      [
        ["Packaging Hall", "LOC-0201", 8],
        ["Yard", "LOC-0202", 0],
      ],
    );
  });

  it("titles a location with its parent as back and its code and count as meta", () => {
    const level = levelOf(tree, SITE, "l3");
    assert.equal(level.location?.name, "Line 3");
    assert.equal(level.back, "Packaging Hall");
    assert.equal(level.meta, "LOC-0213 · 5 locations");
    assert.equal(level.path, null);
    assert.deepEqual(
      level.rows.map((r) => r.name),
      ["Infeed", "Filling Cell", "Line 3 Spares Cage"],
    );
  });

  it("sorts siblings by code regardless of the input order", () => {
    assert.deepEqual(
      levelOf(tree, SITE, "hall").rows.map((r) => r.name),
      ["Line 2", "Line 3", "Line 10"],
    );
  });

  it("goes back to the site from a top location", () => {
    assert.equal(levelOf(tree, SITE, "hall").back, SITE);
  });

  it("says a location not yet uploaded gets its code when it does", () => {
    const level = levelOf(tree, SITE, "cage");
    assert.equal(
      level.meta,
      "Code given when it uploads · No locations inside",
    );
    const row = levelOf(tree, SITE, "l3").rows.find((r) => r.id === "cage");
    assert.equal(row?.code, null);
    assert.equal(row?.pill?.label, "Queued");
    assert.equal(row?.pill?.tone, "amber");
  });

  it("shows deep paths cut in the middle, with the full path to tap open", () => {
    const level = levelOf(tree, SITE, "du");
    assert.deepEqual(level.path, {
      short: "Dallas Plant 02 › … › Infeed Conveyor IC-3 › Drive Unit DU-3",
      full: "Dallas Plant 02 › Packaging Hall › Line 3 › Infeed › Infeed Conveyor IC-3 › Drive Unit DU-3",
    });
    assert.equal(
      shortPath(["Dallas Plant 02", "Packaging Hall", "Line 3", "Infeed"]),
      "Dallas Plant 02 › Packaging Hall › Line 3 › Infeed",
    );
  });

  it("marks a refused change Needs review with Hum's reason", () => {
    assert.deepEqual(pillFor(tree.get("du") as LocationNode), {
      label: "Needs review",
      tone: "redline",
      reason: "Your role doesn’t allow changing locations.",
    });
    assert.equal(pillFor(tree.get("l3") as LocationNode), null);
  });

  it("shows Synced on a record's own page, where rows show nothing, and keeps every other state", () => {
    assert.deepEqual(recordPill(pillFor(tree.get("l3") as LocationNode)), {
      label: "Synced",
      tone: "clear",
      reason: null,
    });
    for (const sync of ["saved_on_device", "queued", "uploading"] as const)
      assert.equal(
        recordPill(pillFor({ ...(tree.get("l3") as LocationNode), sync }))
          .label,
        copy.rowPill[sync],
      );
    assert.equal(
      recordPill(pillFor(tree.get("du") as LocationNode)).label,
      "Needs review",
    );
  });
});

describe("search", () => {
  it("finds names and codes across the whole site, ignoring case, with each path", () => {
    assert.deepEqual(
      searchLocations(tree, SITE, "infeed").map((h) => [h.name, h.path]),
      [
        ["Infeed", "Dallas Plant 02 › Packaging Hall › Line 3"],
        [
          "Infeed Conveyor IC-3",
          "Dallas Plant 02 › Packaging Hall › Line 3 › Infeed",
        ],
      ],
    );
    assert.deepEqual(
      searchLocations(tree, SITE, " loc-0213 ").map((h) => h.name),
      ["Line 3"],
    );
  });

  it("finds nothing for a blank query or a code nobody has", () => {
    assert.deepEqual(searchLocations(tree, SITE, "  "), []);
    assert.deepEqual(searchLocations(tree, SITE, "PMP-9921"), []);
  });

  it("finds a single match 5,000 locations deep", () => {
    const deepTree = buildTree(
      Array.from({ length: 5_000 }, (_, i) =>
        node(
          String(i),
          i === 4_999 ? "Deep match" : `Level ${i}`,
          i === 0 ? null : String(i - 1),
          null,
        ),
      ),
    );
    assert.deepEqual(searchLocations(deepTree, SITE, "deep match"), [
      {
        id: "4999",
        name: "Deep match",
        code: null,
        inside: 0,
        pill: null,
        path: `${SITE} › … › Level 4997 › Level 4998`,
      },
    ]);
  });
});

describe("row actions", () => {
  it("offers add inside, rename and move to an editing role", () => {
    assert.deepEqual(
      rowActions("Line 3", true).map((a) => a.label),
      ["Add location inside Line 3", "Rename", "Move to another location…"],
    );
  });

  it("offers nothing to a role that can't edit, so there is no menu", () => {
    assert.deepEqual(rowActions("Line 3", false), []);
  });

  it("labels + for the level it adds to", () => {
    assert.equal(addLabel(tree, SITE, null), "Add location to Dallas Plant 02");
    assert.equal(addLabel(tree, SITE, "l3"), "Add location inside Line 3");
  });
});

describe("move picker", () => {
  it("opens where the location is now, itself disabled and not opening", () => {
    assert.equal(moveStart(tree, "l3"), "hall");
    const level = moveLevel(tree, SITE, "l3", "hall");
    assert.deepEqual(level.crumbs, [SITE, "Packaging Hall"]);
    assert.equal(level.up, null);
    assert.deepEqual(
      level.rows.map((r) => [r.name, r.disabled, r.here, r.opens]),
      [
        ["Line 2", false, false, false],
        ["Line 3", true, false, false],
        ["Line 10", false, false, false],
      ],
    );
  });

  it("marks the current parent Now here one level up, with the top level first", () => {
    const level = moveLevel(tree, SITE, "l3", null);
    assert.equal(level.up, undefined);
    assert.deepEqual(
      level.rows.map((r) => [r.target, r.name, r.here, r.opens]),
      [
        [null, SITE, false, false],
        ["hall", "Packaging Hall", true, true],
        ["yard", "Yard", false, false],
      ],
    );
    assert.equal(moveLevel(tree, SITE, "hall", null).rows[0]?.here, true);
  });

  it("previews the new path with the location last", () => {
    assert.deepEqual(newPath(tree, SITE, "l3", "l2"), [
      SITE,
      "Packaging Hall",
      "Line 2",
      "Line 3",
    ]);
    assert.deepEqual(newPath(tree, SITE, "l3", null), [SITE, "Line 3"]);
  });
});

describe("locations copy", () => {
  const all = [
    ...Object.values(copy.locations).flatMap(text),
    ...Object.values(copy.emptySite).flatMap(text),
    ...Object.values(copy.search).flatMap(text),
    ...Object.values(copy.rowPill),
    ...Object.values(copy.locationForm).flatMap(text),
    ...Object.values(copy.renameDialog).flatMap(text),
    ...Object.values(copy.movePicker).flatMap(text),
    ...[
      null,
      { reason: "not_allowed", detail: null },
      { reason: "not_a_member", detail: null },
      { reason: "invalid", detail: "location_cycle" },
      { reason: "invalid", detail: "location_parent_missing" },
      { reason: "invalid", detail: "location_parent_other_site" },
      { reason: "invalid", detail: "new row violates check constraint" },
      { reason: "unknown_record", detail: null },
    ].map((r) => copy.refusalText(r as Parameters<typeof copy.refusalText>[0])),
  ];

  function text(value: unknown): string[] {
    if (typeof value === "string") return [value];
    if (typeof value === "function")
      return [(value as (...a: unknown[]) => string)("Line 3", 4)];
    if (value && typeof value === "object")
      return Object.values(value).flatMap(text);
    return [];
  }

  it("avoids every term DESIGN.md bans", () => {
    assertNoBannedTerms(all);
  });

  it("uses typographic apostrophes and quotes", () => {
    for (const line of all) assert.doesNotMatch(line, /['"]/, line);
  });

  it("uses DESIGN.md's words for the tree's actions and states", () => {
    for (const line of [
      copy.locations.rename,
      copy.locations.move,
      copy.movePicker.moveHere,
      copy.search.reset,
    ])
      assert.ok(designMd.includes(line), line);
    assert.ok(designMd.includes("Add location inside <name>"));
    // The product lead's code decision (2026-12-03) and boards 52-29 to 52-32.
    assert.equal(copy.locationForm.codeLater, "Code given when it uploads");
    for (const state of Object.values(copy.rowPill))
      assert.ok(designMd.includes(`**${state}**`), state);
  });

  it("gives each refusal the phone shows its own reason", () => {
    assert.equal(
      copy.refusalText({ reason: "invalid", detail: "location_cycle" }),
      "Can’t move a location inside itself.",
    );
    assert.equal(new Set(all.slice(-8)).size, 8);
  });
});
