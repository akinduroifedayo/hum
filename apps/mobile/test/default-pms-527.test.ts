import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  type AssetTypeActivity,
  type DefaultPm,
  defaultPmFormText,
  defaultPmText,
} from "@hum/session";
import { defaultPmsCopy, typePage } from "../src/asset-types/copy.ts";
import {
  defaultPmFootLine,
  defaultPmGone,
  defaultPmMenu,
  defaultPmMovedSpoken,
  defaultPmSheetNow,
  defaultPmsLook,
  defaultPmVoiceActions,
  openDefaultPmSheet,
} from "../src/asset-types/default-pms.ts";
import { activityChanges, activityTitle } from "../src/asset-types/page.ts";
import { assetPmsFoot, assetPmsLook } from "../src/pms/asset-pms-look.ts";

const source = (path: string) =>
  readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");

const pms = [
  { id: "a", title: "Monthly belt and guard check" },
  { id: "b", title: "Quarterly roller and bearing check" },
  { id: "c", title: "Yearly drive alignment" },
];

describe("a default PM's row menu", () => {
  it("leaves out the moves that can't happen", () => {
    assert.deepEqual(
      defaultPmMenu(pms, 0).map((a) => a.id),
      ["edit", "down", "remove"],
    );
    assert.deepEqual(
      defaultPmMenu(pms, 1).map((a) => a.id),
      ["edit", "up", "down", "remove"],
    );
    assert.deepEqual(
      defaultPmMenu(pms, 2).map((a) => a.id),
      ["edit", "up", "remove"],
    );
    assert.deepEqual(
      defaultPmMenu(pms.slice(0, 1), 0).map((a) => a.id),
      ["edit", "remove"],
    );
  });

  it("offers the same moves to VoiceOver and TalkBack", () => {
    assert.deepEqual(defaultPmVoiceActions(pms, 1), [
      { name: "up", label: defaultPmFormText.moveUp() },
      { name: "down", label: defaultPmFormText.moveDown() },
    ]);
    assert.deepEqual(defaultPmVoiceActions(pms.slice(0, 1), 0), []);
  });

  it("says where a move puts the PM, from the list before the move", () => {
    assert.equal(
      defaultPmMovedSpoken(pms, "b", "up"),
      defaultPmFormText.placeIn("Quarterly roller and bearing check", 1, 3),
    );
    assert.equal(
      defaultPmMovedSpoken(pms, "b", "down"),
      defaultPmFormText.placeIn("Quarterly roller and bearing check", 3, 3),
    );
    assert.equal(
      defaultPmMovedSpoken(pms, "c", "down"),
      defaultPmFormText.placeIn("Yearly drive alignment", 3, 3),
    );
    assert.equal(defaultPmMovedSpoken(pms, "gone", "up"), null);
  });
});

describe("the line under the list", () => {
  const changed = { day: "2 Dec", by: "Sam Whitaker" };

  it("tells an Android reader a row opens, with who changed it last", () => {
    assert.equal(
      defaultPmFootLine({ platform: "android", mayEdit: false, changed }),
      `${defaultPmsCopy.tapToRead} · ${defaultPmText.lastChanged("2 Dec", "Sam Whitaker")}`,
    );
  });

  it("keeps the shared line for editors and on iPhone", () => {
    for (const at of [
      { platform: "android" as const, mayEdit: true },
      { platform: "ios" as const, mayEdit: false },
      { platform: "ios" as const, mayEdit: true },
    ])
      assert.equal(
        defaultPmFootLine({ ...at, changed: null }),
        defaultPmText.foot(),
      );
  });
});

describe("the section's look", () => {
  it("waits, then fails, only while nothing has answered", () => {
    assert.equal(
      defaultPmsLook({ answered: false, load: "asking", count: 0 }),
      "loading",
    );
    assert.equal(
      defaultPmsLook({ answered: false, load: "failed", count: 0 }),
      "failed",
    );
    assert.equal(
      defaultPmsLook({ answered: false, load: "unreachable", count: 2 }),
      "list",
    );
    assert.equal(
      defaultPmsLook({ answered: true, load: "failed", count: 0 }),
      "empty",
    );
    assert.equal(
      defaultPmsLook({ answered: true, load: "answered", count: 3 }),
      "list",
    );
  });
});

const belt: DefaultPm = {
  id: "a",
  title: "Monthly belt and guard check",
  interval_days: 30,
  lead_days: 3,
  steps: ["Check belt tension", "Check guard fixings"],
};
const roller: DefaultPm = { ...belt, id: "b", title: "Quarterly roller check" };

describe("an open default PM sheet", () => {
  it("decides read or edit once, as it opens", () => {
    assert.deepEqual(openDefaultPmSheet(belt, true), {
      kind: "default-pm",
      pmId: "a",
      read: false,
      opened: belt,
    });
    assert.equal(openDefaultPmSheet(belt, false).read, true);
    assert.deepEqual(openDefaultPmSheet(null, true), {
      kind: "default-pm",
      pmId: null,
      read: false,
      opened: null,
    });
  });

  it("keeps the form, with saving on, when only the connection drops", () => {
    // Offline is not an input: the form says so itself and keeps its text.
    assert.deepEqual(
      defaultPmSheetNow({
        pms: [belt, roller],
        opened: belt,
        mayEdit: true,
        archived: false,
      }),
      { pm: belt, block: null },
    );
  });

  it("shows the saved PM once it changes, not the copy it opened with", () => {
    const renamed = { ...belt, title: "Monthly belt check" };
    assert.equal(
      defaultPmSheetNow({
        pms: [renamed],
        opened: belt,
        mayEdit: true,
        archived: false,
      }).pm,
      renamed,
    );
  });

  it("keeps the form when access is lost, with saving off", () => {
    for (const at of [
      { mayEdit: false, archived: false },
      { mayEdit: true, archived: true },
    ])
      assert.deepEqual(
        defaultPmSheetNow({ pms: [belt], opened: belt, ...at }),
        { pm: belt, block: "access" },
      );
  });

  it("stays on the PM it opened with when someone else removed it", () => {
    assert.deepEqual(
      defaultPmSheetNow({
        pms: [roller],
        opened: belt,
        mayEdit: true,
        archived: false,
      }),
      { pm: belt, block: "removed" },
    );
    assert.deepEqual(
      defaultPmSheetNow({
        pms: [],
        opened: null,
        mayEdit: true,
        archived: false,
      }),
      { pm: undefined, block: null },
    );
  });

  it("closes a remove confirm about a PM that is already gone", () => {
    assert.equal(defaultPmGone([roller], "a"), true);
    assert.equal(defaultPmGone([belt, roller], "a"), false);
    assert.match(
      source("asset-types/TypeScreen.tsx"),
      /defaultPmGone\(type\.defaultPms, overlay\.pmId\)/,
    );
  });

  it("never picks read or edit from the page's state while open", () => {
    assert.doesNotMatch(
      source("asset-types/TypeScreen.tsx"),
      /read=\{!editable\}/,
    );
  });
});

describe("the phone's words for default PMs", () => {
  it("has every new word in the catalog", () => {
    for (const text of [
      defaultPmsCopy.tapToRead,
      defaultPmsCopy.remove,
      defaultPmsCopy.save,
      defaultPmsCopy.newPm,
      defaultPmsCopy.goneTitle,
      defaultPmsCopy.goneBody,
      defaultPmsCopy.assetNone,
      typePage.criticalityAnswers,
    ])
      assert.doesNotMatch(text, /^mobile\./);
  });

  it("drops the later-version line from the type page", () => {
    assert.equal("laterPartsNote" in typePage, false);
    assert.doesNotMatch(source("asset-types/TypeScreen.tsx"), /laterPartsNote/);
  });

  it("names the four default PM actions in the type's local Activity", () => {
    for (const action of [
      "add-default-pm",
      "edit-default-pm",
      "move-default-pm",
      "remove-default-pm",
    ] as const) {
      const entry: AssetTypeActivity = {
        id: action,
        action,
        at: "2026-12-02T14:08:00Z",
        actor: "Sam Whitaker",
        before: { title: "Monthly belt and guard check" },
        after: { title: "Monthly belt and guard check" },
      };
      const title = activityTitle(entry);
      assert.doesNotMatch(title, /^mobile\./);
      assert.notEqual(title, activityTitle({ ...entry, action: "update" }));
      assert.deepEqual(activityChanges(entry), []);
    }
  });
});

describe("the asset's PMs section", () => {
  it("opens over the asset, and its Back names the asset", () => {
    const screen = source("pms/PmsScreen.tsx");
    assert.match(screen, /asset\s*\?\s*asset\.name/);
    assert.match(screen, /startAt \|\| asset \? null/);
    assert.match(
      source("pms/PmForm.tsx"),
      /newPmDraft\(data\.today, assetId\)/,
    );
  });

  it("sends a View defaults Back to the asset, not the type list", () => {
    const types = source("asset-types/AssetTypesScreen.tsx");
    assert.match(types, /backLabel=\{typeBack\}/);
    assert.match(types, /onBack=\{typeBack \? onClose :/);
  });

  it("says there are none, in one line, once the phone has the PMs", () => {
    for (const build of [true, false])
      assert.equal(assetPmsLook({ held: true, rows: 0, build }), "none");
    assert.equal(assetPmsLook({ held: true, rows: 2, build: false }), "list");
    assert.equal(assetPmsLook({ held: false, rows: 0, build: true }), "add");
    assert.equal(
      assetPmsLook({ held: false, rows: 0, build: false }),
      "hidden",
    );
  });

  it("shows the on and off line only while the PMs are fresh copies", () => {
    const at = { rows: 2, build: true, online: true, denied: false };
    assert.equal(assetPmsFoot({ ...at, copied: false }), null);
    assert.equal(assetPmsFoot({ ...at, copied: true, rows: 0 }), null);
    assert.deepEqual(assetPmsFoot({ ...at, copied: true }), {
      maySwitch: true,
    });
  });

  it("promises switching only when the button is there", () => {
    const at = {
      copied: true,
      rows: 2,
      build: true,
      online: true,
      denied: false,
    };
    for (const off of [{ build: false }, { online: false }, { denied: true }])
      assert.deepEqual(assetPmsFoot({ ...at, ...off }), { maySwitch: false });
  });
});
