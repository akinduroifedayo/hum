import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  applyFlagCommands,
  attachChoices,
  can,
  type Flag,
  flagAddTypes,
  flagCommandAction,
  flagCommandProblem,
  flagNameProblem,
  flagOf,
  flagPhotoProblem,
  flagReasonProblem,
  flagsHeld,
  flagsOnAsset,
  flagsScope,
  flagsToHandle,
  keptPhotosOn,
  MAX_FLAG_PHOTO_LENGTH,
  mayChangeFlag,
  mayOpenFlag,
  OPENING_FLAG_FILTER,
  parseAssetFlagsView,
  parseFlagCommand,
  roles,
  suggestedParent,
  waitingCount,
  yourFlags,
} from "../src/index.ts";

const SITE = "00000000-0000-4000-8000-0000000000a1";
const L1 = "00000000-0000-4000-8000-000000000001";
const L2 = "00000000-0000-4000-8000-000000000002";
const A1 = "00000000-0000-4000-8000-0000000000b1";
const A2 = "00000000-0000-4000-8000-0000000000b2";
const A3 = "00000000-0000-4000-8000-0000000000b3";
const TECH = "00000000-0000-4000-8000-0000000000c1";
const PLANNER = "00000000-0000-4000-8000-0000000000c2";

function flag(id: string, over: Partial<Flag> = {}): Flag {
  return {
    id,
    site_id: SITE,
    name: "Small pump by the drain",
    location_id: L1,
    near_asset_id: null,
    note: null,
    photo_id: null,
    status: "waiting",
    asset_id: null,
    added_new: false,
    photo_on_asset: false,
    reason: null,
    withdrawn: false,
    raised_by: TECH,
    raised_by_name: "Marcus Bell",
    raised_at: "2026-12-01T09:00:00.000Z",
    handled_by: null,
    handled_by_name: null,
    handled_role: null,
    handled_at: null,
    version: 1,
    ...over,
  };
}

const F1 = "00000000-0000-4000-8000-0000000000f1";
const F2 = "00000000-0000-4000-8000-0000000000f2";
const F3 = "00000000-0000-4000-8000-0000000000f3";

describe("who may flag and handle (approved role table)", () => {
  it("lets every role but Requester and Viewer flag, and master data handle", () => {
    assert.deepEqual(
      roles.filter((r) => can(r, "flagEquipment")),
      roles.filter((r) => r !== "Requester" && r !== "Viewer"),
    );
    assert.deepEqual(
      roles.filter((r) => can(r, "handleEquipmentFlag")),
      ["Planner", "Storekeeper", "Supervisor", "Manager", "Admin"],
    );
  });

  it("puts edit and withdraw on the flag row, and add, attach and dismiss on the handle row", () => {
    assert.deepEqual(flagCommandAction, {
      edit: "flagEquipment",
      withdraw: "flagEquipment",
      add: "handleEquipmentFlag",
      attach: "handleEquipmentFlag",
      dismiss: "handleEquipmentFlag",
    });
  });
});

describe("flag commands on the wire", () => {
  it("reads exactly one command of each kind", () => {
    assert.deepEqual(
      parseFlagCommand({
        kind: "edit",
        changes: { name: "Pump", note: null, near_asset_id: null },
      }),
      {
        kind: "edit",
        changes: { name: "Pump", note: null, near_asset_id: null },
      },
    );
    assert.deepEqual(parseFlagCommand({ kind: "withdraw" }), {
      kind: "withdraw",
    });
    assert.deepEqual(
      parseFlagCommand({
        kind: "add",
        asset_id: A1.toUpperCase(),
        keep_photo: true,
      }),
      { kind: "add", asset_id: A1, keep_photo: true },
    );
    assert.deepEqual(
      parseFlagCommand({ kind: "attach", asset_id: A1, from: "dismissed" }),
      { kind: "attach", asset_id: A1, from: "dismissed" },
    );
    assert.deepEqual(parseFlagCommand({ kind: "dismiss", reason: "Dup" }), {
      kind: "dismiss",
      reason: "Dup",
    });
  });

  it("refuses unknown kinds, extra keys and bad ids", () => {
    for (const bad of [
      null,
      { kind: "merge" },
      { kind: "withdraw", reason: "x" },
      { kind: "add", asset_id: "nope", keep_photo: true },
      { kind: "add", asset_id: A1 },
      { kind: "attach", asset_id: A1, from: "added" },
      { kind: "edit", changes: {} },
      { kind: "edit", changes: { status: "added" } },
      { kind: "edit", changes: { location_id: null } },
      { kind: "dismiss" },
    ])
      assert.equal(parseFlagCommand(bad), null, JSON.stringify(bad));
  });

  it("names the text problem a person must fix", () => {
    assert.equal(flagNameProblem("   "), "blank");
    assert.equal(flagNameProblem("x".repeat(201)), "too_long");
    assert.equal(flagReasonProblem(""), "blank");
    assert.deepEqual(flagCommandProblem({ kind: "dismiss", reason: " " }), {
      field: "reason",
      problem: "blank",
    });
    assert.deepEqual(
      flagCommandProblem({ kind: "edit", changes: { name: "" } }),
      { field: "name", problem: "blank" },
    );
    assert.equal(flagPhotoProblem("/9j/4AAQSkZJRg=="), null);
    assert.equal(flagPhotoProblem("iVBORw0KGgo="), "not_jpeg");
    assert.equal(
      flagPhotoProblem(`/9j/${"A".repeat(MAX_FLAG_PHOTO_LENGTH)}`),
      "too_long",
    );
  });
});

describe("a flag from a sync row", () => {
  it("reads created_by and created_at as who raised it and when", () => {
    const read = flagOf({
      id: F1,
      site_id: SITE,
      name: "Pump",
      location_id: L1,
      status: "waiting",
      created_by: TECH,
      created_at: "2026-12-01T09:00:00.000Z",
      raised_by_name: "Marcus Bell",
      version: 2,
    });
    assert.equal(read?.raised_by, TECH);
    assert.equal(read?.raised_at, "2026-12-01T09:00:00.000Z");
    assert.equal(read?.version, 2);
    assert.equal(flagOf({ id: F1, status: "lost" }), null);
  });

  it("reads an asset's flags apart from the photos kept on it", () => {
    const P1 = "00000000-0000-4000-8000-0000000000D1";
    assert.deepEqual(parseAssetFlagsView({ flags: [], kept_photos: [P1] }), {
      flags: [],
      kept_photos: [P1.toLowerCase()],
    });
    assert.equal(parseAssetFlagsView({ flags: [] }), null, "kept photos named");
    assert.equal(
      parseAssetFlagsView({ flags: [], kept_photos: ["not an id"] }),
      null,
    );
  });
});

describe("a phone's queued commands", () => {
  const me = { id: PLANNER, name: "Dana Ruiz", role: "Planner" as const };
  const at = "2026-12-01T10:00:00.000Z";

  it("shows a raiser's edit and withdraw while the flag waits", () => {
    const [edited] = applyFlagCommands(
      [flag(F1)],
      [
        {
          flag_id: F1,
          command: { kind: "edit", changes: { name: " Booster ", note: " " } },
          at,
        },
      ],
      me,
    );
    assert.equal(edited?.name, "Booster");
    assert.equal(edited?.note, null);
    const [withdrawn] = applyFlagCommands(
      [flag(F1)],
      [{ flag_id: F1, command: { kind: "withdraw" }, at }],
      { ...me, id: TECH, name: "Marcus Bell", role: "Technician" },
    );
    assert.equal(withdrawn?.status, "dismissed");
    assert.equal(withdrawn?.withdrawn, true);
    assert.equal(withdrawn?.handled_by_name, "Marcus Bell");
  });

  it("lets the first command stand and skips one that no longer fits", () => {
    const [shown] = applyFlagCommands(
      [flag(F1, { photo_id: A3 })],
      [
        {
          flag_id: F1,
          command: { kind: "add", asset_id: A1, keep_photo: true },
          at,
        },
        { flag_id: F1, command: { kind: "dismiss", reason: "Dup" }, at },
      ],
      me,
    );
    assert.equal(shown?.status, "added");
    assert.equal(shown?.asset_id, A1);
    assert.equal(shown?.added_new, true);
    assert.equal(shown?.photo_on_asset, true);
  });

  it("attaches a flag dismissed first only when the command says it saw that", () => {
    const dismissed = flag(F1, {
      status: "dismissed",
      reason: "Not plant equipment",
      handled_by: TECH,
      handled_at: at,
    });
    const attach = (from: "waiting" | "dismissed") =>
      applyFlagCommands(
        [dismissed],
        [{ flag_id: F1, command: { kind: "attach", asset_id: A2, from }, at }],
        me,
      )[0];
    assert.equal(attach("waiting")?.status, "dismissed");
    assert.equal(attach("dismissed")?.status, "added");
    assert.equal(attach("dismissed")?.reason, null);
    const withdrawn = { ...dismissed, reason: null, withdrawn: true };
    assert.equal(
      applyFlagCommands(
        [withdrawn],
        [
          {
            flag_id: F1,
            command: { kind: "attach", asset_id: A2, from: "dismissed" },
            at,
          },
        ],
        me,
      )[0]?.status,
      "dismissed",
    );
  });
});

describe("flag lists", () => {
  const all = [
    flag(F1, { raised_at: "2026-12-01T09:00:00.000Z" }),
    flag(F2, {
      raised_at: "2026-12-02T09:00:00.000Z",
      status: "dismissed",
      reason: "Dup",
      location_id: L2,
    }),
    flag(F3, { raised_at: "2026-12-03T09:00:00.000Z", raised_by: PLANNER }),
  ];

  it("opens Your flags on waiting flags, newest first", () => {
    const mine = yourFlags(all, TECH);
    assert.deepEqual(
      mine.waiting.map((f) => f.id),
      [F1],
    );
    assert.deepEqual(
      mine.handled.map((f) => f.id),
      [F2],
    );
  });

  it("opens Flags to handle on waiting flags, and counts them", () => {
    assert.deepEqual(
      flagsToHandle(all, OPENING_FLAG_FILTER).map((f) => f.id),
      [F3, F1],
    );
    assert.deepEqual(
      flagsToHandle(all, { status: "all", location: L2 }).map((f) => f.id),
      [F2],
    );
    assert.equal(waitingCount(all), 2);
  });

  it("lets only the raiser change a waiting flag", () => {
    assert.equal(mayChangeFlag(flag(F1), TECH), true);
    assert.equal(mayChangeFlag(flag(F1), PLANNER), false);
    assert.equal(mayChangeFlag(flag(F1, { status: "added" }), TECH), false);
  });

  it("holds only the raiser's own flags once handling is taken away, before any pull", () => {
    const handler = { personId: TECH, siteId: SITE };
    const elsewhere = flag(A3, { site_id: L2 });
    assert.deepEqual(
      flagsHeld([...all, elsewhere], {
        ...handler,
        may: { flag: true, handle: true },
      }).map((f) => f.id),
      [F1, F2, F3],
    );
    const demoted = { ...handler, may: { flag: true, handle: false } };
    assert.deepEqual(
      flagsHeld(all, demoted).map((f) => f.id),
      [F1, F2],
    );
    assert.equal(mayOpenFlag(all[2] as Flag, demoted), false);
    assert.equal(mayOpenFlag(elsewhere, demoted), false);
    assert.deepEqual(
      flagsHeld(all, { ...handler, may: { flag: false, handle: false } }),
      [],
    );
    assert.notEqual(
      flagsScope(TECH, SITE, demoted.may),
      flagsScope(TECH, SITE, { flag: true, handle: true }),
    );
  });
});

describe("attaching and adding from a flag", () => {
  const assets = [
    {
      id: A1,
      name: "Booster pump",
      code: "AST-0010",
      location_id: L1,
      state: "in_service",
    },
    {
      id: A2,
      name: "Booster fan",
      code: "AST-0002",
      location_id: L2,
      state: "in_service",
    },
    {
      id: A3,
      name: "Old pump",
      code: "AST-0003",
      location_id: L1,
      state: "retired",
    },
  ];

  it("lists only the flag's location before anything is typed, then the whole site with it first", () => {
    assert.deepEqual(attachChoices(assets, L1, ""), {
      here: [assets[0]],
      elsewhere: [],
    });
    const found = attachChoices(assets, L1, "booster");
    assert.deepEqual(
      found.here.map((a) => a.id),
      [A1],
    );
    assert.deepEqual(
      found.elsewhere.map((a) => a.id),
      [A2],
    );
  });

  it("offers the near asset as parent only while it is live in the chosen location", () => {
    assert.equal(suggestedParent({ near_asset_id: A1 }, L1, assets), A1);
    assert.equal(suggestedParent({ near_asset_id: A1 }, L2, assets), null);
    assert.equal(suggestedParent({ near_asset_id: A3 }, L1, assets), null);
    assert.equal(suggestedParent({ near_asset_id: null }, L1, assets), null);
  });
});

describe("an added flag and its asset", () => {
  const P1 = "00000000-0000-4000-8000-0000000000d1";
  const P2 = "00000000-0000-4000-8000-0000000000d2";
  const added = (id: string, over: Partial<Flag>) =>
    flag(id, {
      status: "added",
      asset_id: A1,
      handled_by: PLANNER,
      handled_by_name: "Priya Nair",
      ...over,
    });

  it("lists the flags added as or attached to the asset, oldest first", () => {
    const flags = [
      added(F2, { handled_at: "2026-12-02T10:00:00.000Z" }),
      added(F1, { handled_at: "2026-12-01T10:00:00.000Z", added_new: true }),
      added(F3, { asset_id: A2, handled_at: "2026-12-01T09:00:00.000Z" }),
      flag("00000000-0000-4000-8000-0000000000f4"),
    ];
    assert.deepEqual(
      flagsOnAsset(flags, A1).map((f) => f.id),
      [F1, F2],
    );
    assert.deepEqual(flagsOnAsset(flags, A3), []);
  });

  it("keeps a photo on the asset only where the handler chose to, each once", () => {
    const flags = [
      added(F1, { photo_id: P1, photo_on_asset: true }),
      added(F2, { photo_id: P2, photo_on_asset: false }),
    ];
    assert.deepEqual(keptPhotosOn(flags, A1), [P1]);
    assert.deepEqual(keptPhotosOn(flags, A1, [P1]), [P1]);
    // A reader who holds no flag still sees what Hum named for the asset.
    assert.deepEqual(keptPhotosOn([], A1, [P2]), [P2]);
  });

  it("offers live types that need no value up front", () => {
    const types = [
      { id: "pump", archivedAt: null, fields: [{ required: false }] },
      { id: "old", archivedAt: "2026-11-01T00:00:00.000Z", fields: [] },
      { id: "strict", archivedAt: null, fields: [{ required: true }] },
      { id: "bare", archivedAt: null, fields: [] },
    ];
    assert.deepEqual(
      flagAddTypes(types).map((t) => t.id),
      ["pump", "bare"],
    );
  });
});
