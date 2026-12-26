import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type AssetEvent,
  applyAssetCommands,
  assetEventLine,
  assetReasonProblem,
  buildAssetTree,
  eventActor,
  movedOutOf,
  movedOutRows,
  namedArrival,
  parseAssetCommand,
  parseAssetEvent,
  recentArrival,
  retiredChildrenLine,
  retirement,
  retirePlan,
  type TreeAsset,
} from "../src/index.ts";

const L3 = "00000000-0000-4000-8000-000000000003";
const L4 = "00000000-0000-4000-8000-000000000004";
const C = "00000000-0000-4000-8000-0000000000c0";
const M = "00000000-0000-4000-8000-0000000000d0";
const G = "00000000-0000-4000-8000-0000000000e0";

describe("asset commands on the wire", () => {
  it("reads exactly one command of each kind", () => {
    assert.deepEqual(
      parseAssetCommand({
        kind: "state",
        from: "in_service",
        to: "in_storage",
      }),
      { kind: "state", from: "in_service", to: "in_storage", reason: null },
    );
    assert.deepEqual(
      parseAssetCommand({
        kind: "move",
        from: { location_id: L3, parent_id: C },
        to: { location_id: L4.toUpperCase(), parent_id: null },
      }),
      {
        kind: "move",
        from: { location_id: L3, parent_id: C },
        to: { location_id: L4, parent_id: null },
      },
    );
    assert.deepEqual(
      parseAssetCommand({
        kind: "retire",
        reason: "Replaced",
        children: "retire",
        child_ids: [G, G.toUpperCase()],
      }),
      {
        kind: "retire",
        reason: "Replaced",
        children: "retire",
        child_ids: [G],
      },
    );
    assert.deepEqual(parseAssetCommand({ kind: "restore", reason: "Back" }), {
      kind: "restore",
      reason: "Back",
    });
  });

  it("refuses anything else: Retired as a state, extra fields, bad places", () => {
    for (const body of [
      null,
      [],
      { kind: "delete" },
      { kind: "state", from: "in_service", to: "retired" },
      { kind: "state", from: "in_service", to: "in_service" },
      { kind: "state", from: "in_service", to: "in_storage", name: "x" },
      {
        kind: "move",
        from: { location_id: L3, parent_id: null },
        to: { location_id: "l4", parent_id: null },
      },
      {
        kind: "move",
        from: { location_id: L3 },
        to: { location_id: L4, parent_id: null },
      },
      { kind: "retire", reason: "x", children: "delete", child_ids: [] },
      { kind: "retire", reason: "x", children: "move_up", child_ids: ["g"] },
      { kind: "restore", reason: "x", state: "in_service" },
      { kind: "restore", reason: "a\0b" },
    ])
      assert.equal(parseAssetCommand(body), null, JSON.stringify(body));
  });

  it("asks a reason for Retire and Restore, never more than 500 characters", () => {
    assert.equal(assetReasonProblem(null, false), null);
    assert.equal(assetReasonProblem("  ", true), "blank");
    assert.equal(assetReasonProblem("x".repeat(500), true), null);
    assert.equal(assetReasonProblem("x".repeat(501), false), "too_long");
  });
});

const tree = (
  rows: Array<[string, string, string | null, TreeAsset["state"]?]>,
) =>
  rows.map(
    ([id, location_id, parent_id, state = "in_service"]): TreeAsset => ({
      id,
      location_id,
      parent_id,
      name: id,
      code: null,
      state,
      asset_type_id: null,
    }),
  );
const byId = (assets: TreeAsset[]) => new Map(assets.map((a) => [a.id, a]));

describe("a phone shows queued commands the way the server applies them", () => {
  const start = tree([
    [C, L3, null],
    [M, L3, C],
    [G, L3, M, "retired"],
  ]);

  it("moves a whole tree, Retired children included", () => {
    const after = byId(
      applyAssetCommands(start, [
        {
          asset_id: M,
          command: {
            kind: "move",
            from: { location_id: L3, parent_id: C },
            to: { location_id: L4, parent_id: null },
          },
        },
      ]),
    );
    assert.deepEqual(
      [
        after.get(M)?.location_id,
        after.get(M)?.parent_id,
        after.get(G)?.location_id,
      ],
      [L4, null, L4],
    );
    assert.equal(start[1]?.location_id, L3, "the input is left as it was");
  });

  it("skips a command that no longer fits, as the server would refuse it", () => {
    const after = byId(
      applyAssetCommands(start, [
        {
          asset_id: M,
          command: {
            kind: "state",
            from: "in_storage",
            to: "out_of_service",
            reason: null,
          },
        },
        {
          asset_id: C,
          command: {
            kind: "move",
            from: { location_id: L3, parent_id: null },
            to: { location_id: L3, parent_id: M },
          },
        },
        { asset_id: G, command: { kind: "restore", reason: "Back" } },
      ]),
    );
    assert.equal(after.get(M)?.state, "in_service");
    assert.equal(after.get(C)?.parent_id, null);
    assert.equal(after.get(G)?.state, "in_storage", "its parent is in use");
  });

  it("retires with children moved up, or retires them too", () => {
    const up = byId(
      applyAssetCommands(start, [
        {
          asset_id: C,
          command: {
            kind: "retire",
            reason: "Old",
            children: "move_up",
            child_ids: [M],
          },
        },
      ]),
    );
    assert.deepEqual(
      [up.get(C)?.state, up.get(M)?.parent_id, up.get(M)?.state],
      ["retired", null, "in_service"],
    );
    const too = byId(
      applyAssetCommands(start, [
        {
          asset_id: C,
          command: {
            kind: "retire",
            reason: "Old",
            children: "retire",
            child_ids: [M],
          },
        },
      ]),
    );
    assert.deepEqual(
      [too.get(M)?.state, too.get(M)?.parent_id],
      ["retired", C],
    );
  });

  it("lists the children in use a Retire confirm names", () => {
    const rows = tree([
      [C, L3, null],
      [M, L3, C],
      [G, L3, M],
      ["x", L3, C, "retired"],
    ]);
    const plan = retirePlan((id) => rows.filter((a) => a.parent_id === id), C);
    assert.deepEqual(
      plan.children.map((a) => a.id),
      [M],
    );
    assert.equal(plan.inUseBelow, 2);
  });
});

const event = (over: Partial<AssetEvent>): AssetEvent => ({
  id: "e",
  site_id: "s",
  asset_id: M,
  kind: "move",
  cause_asset_id: null,
  from_state: "in_service",
  to_state: "in_service",
  from_location_id: L3,
  from_parent_id: C,
  to_location_id: L4,
  to_parent_id: null,
  reason: null,
  children: null,
  child_count: null,
  role: "Planner",
  company_role: false,
  actor_name: "Dana Reyes",
  created_at: "2026-12-02T10:42:00.000Z",
  ...over,
});
const names: Record<string, string> = {
  [L3]: "Line 3",
  [L4]: "Line 4",
  [C]: "Main Conveyor C-3",
  [M]: "Drive Motor M-304",
  [G]: "Gearbox G-12",
};
const nameOf = (id: string) => names[id] ?? "?";

it("describes the full retired subtree without calling every descendant a direct child", () => {
  assert.equal(
    retiredChildrenLine(
      event({ kind: "retire", children: "retired", child_count: 3 }),
      nameOf,
    ),
    "It was retired with 3 assets beneath it.",
  );
});

describe("both places show a move", () => {
  const moved = event({});

  it("lists it in the old place for exactly 7 days, unless it came back", () => {
    const at = Date.parse(moved.created_at);
    const week = 7 * 24 * 60 * 60 * 1000;
    const out = (now: number, here = false) =>
      movedOutOf(
        [moved],
        { kind: "location", id: L3 },
        new Date(now),
        () => here,
      );
    assert.equal(out(at + week - 1).length, 1);
    assert.equal(out(at + week).length, 0);
    assert.equal(out(at, true).length, 0);
    assert.equal(
      movedOutOf([moved], { kind: "asset", id: C }, new Date(at), () => false)
        .length,
      1,
    );
    assert.equal(
      movedOutOf(
        [moved],
        { kind: "location", id: L4 },
        new Date(at),
        () => false,
      ).length,
      0,
    );
    assert.equal(recentArrival([moved], M, new Date(at + week - 1))?.id, "e");
    assert.equal(recentArrival([moved], M, new Date(at + week)), null);
  });

  describe("when an undone import took a place or the asset away", () => {
    const now = new Date(moved.created_at);
    const line = (id: string, code: string) => ({
      id,
      parent_id: null,
      name: nameOf(id),
      code,
    });
    const line3 = { kind: "location", id: L3 } as const;
    const seen = (locations: string[], assets: TreeAsset[]) =>
      buildAssetTree(
        locations.map((id, i) => line(id, `LOC-${i}`)),
        assets,
      );

    it("names both ends while both are there", () => {
      const all = seen(
        [L3, L4],
        tree([
          [C, L3, null],
          [M, L4, null],
        ]),
      );
      assert.equal(namedArrival(all, [moved], M, now)?.from, C);
      assert.deepEqual(
        movedOutRows(all, [moved], line3, now).map((r) => [r.asset?.id, r.to]),
        [[M, "Line 4"]],
      );
    });

    it("leaves out where it came from, not where it went", () => {
      const parentGone = seen([L3, L4], tree([[M, L4, null]]));
      assert.equal(namedArrival(parentGone, [moved], M, now), null);
      const direct = event({ from_parent_id: null });
      const lineGone = seen([L4], tree([[M, L4, null]]));
      assert.equal(namedArrival(lineGone, [direct], M, now), null);
      assert.equal(namedArrival(parentGone, [direct], M, now)?.from, "Line 3");
    });

    it("still lists a move to a place since taken away, without a name", () => {
      const onward = event({
        id: "f",
        from_location_id: L4,
        to_location_id: "yard",
      });
      const lineGone = seen([L3, "yard"], tree([[M, "yard", null]]));
      assert.deepEqual(
        movedOutRows(lineGone, [onward, moved], line3, now).map((r) => [
          r.event.id,
          r.to,
        ]),
        [["e", null]],
      );
    });

    it("lists no move of an asset that is gone itself", () => {
      const assetGone = seen([L3, L4], []);
      assert.deepEqual(movedOutRows(assetGone, [moved], line3, now), []);
    });
  });

  it("says what happened from the asset, the old place and the new place", () => {
    assert.equal(
      assetEventLine(moved, { kind: "asset", id: M }, nameOf).title,
      "Moved from Main Conveyor C-3 to Line 4",
    );
    assert.equal(
      assetEventLine(moved, { kind: "asset", id: C }, nameOf).title,
      "Drive Motor M-304 moved out to Line 4",
    );
    assert.equal(
      assetEventLine(moved, { kind: "location", id: L4 }, nameOf).title,
      "Drive Motor M-304 moved here from Main Conveyor C-3",
    );
    assert.equal(
      eventActor({ ...moved, role: "Admin", company_role: true }),
      "Dana Reyes, Admin (company)",
    );
  });

  it("tells a retire's reason and where its children went", () => {
    const retired = event({
      kind: "retire",
      to_state: "retired",
      from_location_id: L3,
      from_parent_id: null,
      to_location_id: L3,
      reason: "Replaced by M-305",
      children: "moved_up",
      child_count: 2,
    });
    assert.deepEqual(
      assetEventLine(retired, { kind: "asset", id: M }, nameOf),
      {
        title: "Retired",
        detail: "“Replaced by M-305” Its 2 child assets moved up to Line 3.",
      },
    );
    assert.equal(retirement([moved, retired], M)?.reason, "Replaced by M-305");
    assert.equal(retirement([moved], M), null, "retired before #71: no event");
    assert.deepEqual(
      assetEventLine(
        event({
          kind: "restore",
          from_state: "retired",
          to_state: "in_storage",
          reason: "Back",
        }),
        { kind: "asset", id: M },
        nameOf,
      ),
      { title: "Restored to In storage", detail: "“Back”" },
    );
  });

  it("reads synced rows and refuses broken ones", () => {
    assert.equal(
      parseAssetEvent({ ...moved, version: 1, field_versions: {} }).id,
      "e",
    );
    assert.throws(() => parseAssetEvent({ ...moved, kind: "deleted" }));
    assert.throws(() => parseAssetEvent({ ...moved, role: "Boss" }));
  });
});
