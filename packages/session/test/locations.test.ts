import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SessionViewError } from "../src/auth.ts";
import {
  buildTree,
  type LocationRow,
  locationFromRecord,
  locationNameProblem,
  parseLocationError,
  parseLocationsView,
} from "../src/locations.ts";

const SITE = "site-1";

function row(
  id: string,
  name: string,
  parent: string | null = null,
): LocationRow {
  return {
    id,
    site_id: SITE,
    parent_id: parent,
    name,
    code: `LOC-${id}`,
    version: 1,
    updated_at: "2026-12-03T08:00:00.000Z",
  };
}

// Site
// ├── Hall 2
// │   └── Line 10
// ├── hall 10
// └── Hall 1      (sorted: Hall 1, Hall 2, hall 10)
//     ├── Line 2
//     │   └── Cell A
//     └── Line 1
const ROWS = [
  row("h2", "Hall 2"),
  row("l10", "Line 10", "h2"),
  row("h10", "hall 10"),
  row("h1", "Hall 1"),
  row("l2", "Line 2", "h1"),
  row("ca", "Cell A", "l2"),
  row("l1", "Line 1", "h1"),
];

const names = (rows: readonly LocationRow[]) => rows.map((r) => r.name);

describe("location name", () => {
  it("is required and at most 200 characters once trimmed", () => {
    assert.equal(locationNameProblem("Hall 1"), null);
    assert.equal(locationNameProblem("   "), "blank");
    assert.equal(locationNameProblem(""), "blank");
    assert.equal(locationNameProblem(` ${"x".repeat(200)} `), null);
    assert.equal(locationNameProblem("x".repeat(201)), "too_long");
  });

  it("counts characters the way the database does, not UTF-16 units", () => {
    assert.equal(locationNameProblem("🏭".repeat(200)), null);
    assert.equal(locationNameProblem("🏭".repeat(201)), "too_long");
  });
});

describe("locations API shapes", () => {
  it("reads a view and refuses a malformed one", () => {
    const body = { locations: [ROWS[0], ROWS[1]], may_edit: true };
    assert.deepEqual(
      parseLocationsView(JSON.parse(JSON.stringify(body))),
      body,
    );
    assert.throws(
      () =>
        parseLocationsView({
          locations: [{ ...ROWS[0], version: "1" }],
          may_edit: true,
        }),
      SessionViewError,
    );
    const { code: _, ...noCode } = ROWS[0] as LocationRow;
    assert.throws(
      () => parseLocationsView({ locations: [noCode], may_edit: true }),
      SessionViewError,
    );
    assert.throws(
      () => parseLocationsView({ locations: [] }),
      SessionViewError,
    );
  });

  it("reads each error the API answers, and nothing else", () => {
    for (const error of [
      "bad_request",
      "role_refused",
      "not_found",
      "id_taken",
      "location_cycle",
      "location_parent_missing",
      "location_parent_other_site",
      "signed_out",
    ])
      assert.deepEqual(parseLocationError({ error }), { error });
    assert.deepEqual(
      parseLocationError({
        error: "invalid",
        field: "name",
        problem: "too_long",
      }),
      { error: "invalid", field: "name", problem: "too_long" },
    );
    assert.deepEqual(
      parseLocationError({
        error: "invalid",
        field: "code",
        problem: "server_assigned",
      }),
      { error: "invalid", field: "code", problem: "server_assigned" },
    );
    assert.equal(parseLocationError({ error: "invalid", field: "code" }), null);
    assert.equal(parseLocationError({ error: "teapot" }), null);
    assert.equal(parseLocationError("nope"), null);
  });
});

describe("location tree", () => {
  const tree = buildTree(ROWS);

  it("lists children by natural code order", () => {
    assert.deepEqual(names(tree.children(null)), [
      "Hall 1",
      "Hall 2",
      "hall 10",
    ]);
    assert.deepEqual(names(tree.children("h1")), ["Line 1", "Line 2"]);
    assert.deepEqual(names(tree.children("ca")), []);
  });

  it("puts uncoded siblings last by name and sorts past four code digits", () => {
    const mixed = buildTree([
      { ...row("a", "Alley"), code: "LOC-10000" },
      { ...row("b", "Zebra"), code: "LOC-0007" },
      { ...row("c", "Cell"), code: "LOC-0015" },
      { ...row("d", "Bench 10"), code: null },
      { ...row("e", "Bench 2"), code: null },
    ]);
    assert.deepEqual(
      mixed.children(null).map((r) => r.name),
      ["Zebra", "Cell", "Alley", "Bench 2", "Bench 10"],
    );
  });

  it("gives each location its path, depth and what is below it", () => {
    assert.deepEqual(names(tree.path("ca")), ["Hall 1", "Line 2"]);
    assert.deepEqual(tree.path("h1"), []);
    assert.equal(tree.depth("ca"), 2);
    assert.equal(tree.depth("h2"), 0);
    assert.deepEqual(tree.descendantIds("h1"), ["l1", "l2", "ca"]);
    assert.equal(tree.countBelow("h1"), 3);
    assert.equal(tree.countBelow("h2"), 1);
    assert.equal(tree.countBelow("ca"), 0);
    assert.equal(tree.get("l10")?.name, "Line 10");
  });

  it("never offers a move under the location itself or its descendants, and marks where it is now", () => {
    const targets = tree.moveTargets("l2");
    assert.deepEqual(
      targets.map((t) => [t.parent?.name ?? "(site)", t.indent, t.here]),
      [
        ["(site)", 0, false],
        ["Hall 1", 1, true],
        ["Line 1", 2, false],
        ["Hall 2", 1, false],
        ["Line 10", 2, false],
        ["hall 10", 1, false],
      ],
    );
    assert.equal(tree.canMoveTo("l2", "l2"), false);
    assert.equal(tree.canMoveTo("h1", "ca"), false);
    assert.equal(tree.canMoveTo("l2", "h1"), true);
    assert.equal(tree.canMoveTo("l2", "l10"), true);
    assert.equal(tree.canMoveTo("ca", null), true);
    assert.equal(tree.canMoveTo("ca", "nowhere"), false);
    assert.equal(tree.moveTargets("h10")[0]?.here, true);
  });

  it("shows every location once even when a phone's rows loop or lose a parent", () => {
    // b -> a -> c -> b is a loop; d hangs off it; e's parent is gone.
    const broken = buildTree([
      row("a", "A", "c"),
      row("b", "B", "a"),
      row("c", "C", "b"),
      row("d", "D", "c"),
      row("e", "E", "gone"),
    ]);
    assert.deepEqual(names(broken.children(null)), ["A", "E"]);
    assert.deepEqual(broken.descendantIds("a"), ["b", "c", "d"]);
    assert.deepEqual(names(broken.path("d")), ["A", "B", "C"]);
    assert.equal(broken.canMoveTo("a", "d"), false);
    assert.equal(broken.moveTargets("b").length, 3);
    const self = buildTree([row("s", "Self", "s")]);
    assert.deepEqual(names(self.children(null)), ["Self"]);
  });

  it("indexes 10,000 locations, a 2,000-deep chain among them, in well under a second", () => {
    const rows: LocationRow[] = [];
    for (let i = 0; i < 2000; i++)
      rows.push(row(`c${i}`, `Level ${i}`, i === 0 ? null : `c${i - 1}`));
    for (let i = 0; i < 8000; i++)
      rows.push(row(`w${i}`, `Room ${i}`, i < 100 ? null : `w${i % 100}`));
    const started = performance.now();
    const big = buildTree(rows);
    let total = 0;
    for (const r of rows) total += big.depth(r.id) + big.countBelow(r.id);
    const targets = big.moveTargets("c1000");
    const elapsed = performance.now() - started;
    assert.equal(big.depth("c1999"), 1999);
    assert.equal(big.countBelow("c0"), 1999);
    assert.equal(targets.length, 1 + 10000 - 1000);
    assert.ok(total > 0);
    assert.ok(elapsed < 1000, `took ${elapsed} ms`);
  });

  it("takes a phone's records, with no code until a location has uploaded", () => {
    const phone = buildTree(
      [
        {
          id: "p1",
          data: { name: "Hall 1", parent_id: null, code: "LOC-0001" },
        },
        { id: "p2", data: { name: "New room", parent_id: "p1" } },
      ].map(locationFromRecord),
    );
    assert.deepEqual(phone.children("p1"), [
      { id: "p2", parent_id: "p1", name: "New room", code: null },
    ]);
    assert.equal(phone.get("p1")?.code, "LOC-0001");
  });
});
