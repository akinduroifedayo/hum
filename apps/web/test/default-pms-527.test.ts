import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import type { AssetType, AssetTypeDetail, DefaultPm } from "@hum/session";
import {
  defaultPmFormAfter,
  defaultPmMoves,
  defaultPmsFoot,
  defaultPmsLook,
  focusAfterRemoval,
  nextDueDay,
  typeSubPageRows,
} from "../src/asset-types/default-pms-model.ts";
import { activityLine, levelSummary } from "../src/asset-types-model.ts";
import { defaultPmsCopy } from "../src/default-pms-copy.ts";
import { assertNoBannedTerms } from "./glossary.ts";

function pm(over: Partial<DefaultPm> = {}): DefaultPm {
  return {
    id: "dpm-belt",
    title: "Monthly belt and guard check",
    interval_days: 30,
    lead_days: 3,
    steps: ["Check belt tension", "Check guards are in place"],
    ...over,
  };
}

const belt = pm();
const roller = pm({ id: "dpm-roller", title: "Quarterly roller check" });
const motor = pm({ id: "dpm-motor", title: "Yearly motor inspection" });

function type(over: Partial<AssetType> = {}): AssetType {
  return {
    id: "t-conveyor",
    version: 4,
    name: "Conveyor",
    starter: true,
    drawing: "04",
    archivedAt: null,
    updatedAt: "2026-11-14T15:00:00.000Z",
    siteCount: 142,
    totalCount: 611,
    fields: [],
    removedFields: [],
    defaults: { safety: 3, production: 4, quality: 2, repairCost: 3 },
    defaultPms: [belt, roller, motor],
    frequentCheck: false,
    ...over,
  };
}

const detail = (t: AssetType): AssetTypeDetail => ({
  type: t,
  activity: [],
  mayEdit: true,
  defaultPmsChanged: null,
});

describe("default PM form after a save", () => {
  it("closes on a save, and when the person left before the answer", () => {
    assert.deepEqual(
      defaultPmFormAfter({ kind: "saved", detail: detail(type()) }, null),
      { kind: "close" },
    );
    assert.deepEqual(defaultPmFormAfter({ kind: "left" }, belt.id), {
      kind: "close",
    });
  });

  it("puts a server problem under the form field it names", () => {
    assert.deepEqual(
      defaultPmFormAfter(
        { kind: "invalid", field: "pm.title", problem: "pm_title_taken" },
        null,
      ),
      { kind: "invalid", field: "title", problem: "pm_title_taken" },
    );
  });

  it("shows the current values when someone else saved the PM first", () => {
    const now = pm({ interval_days: 28 });
    assert.deepEqual(
      defaultPmFormAfter(
        { kind: "conflict", detail: detail(type({ defaultPms: [now] })) },
        belt.id,
      ),
      { kind: "conflict", current: now, gone: false },
    );
  });

  it("says when someone else removed the PM being edited", () => {
    assert.deepEqual(
      defaultPmFormAfter(
        { kind: "conflict", detail: detail(type({ defaultPms: [roller] })) },
        belt.id,
      ),
      { kind: "conflict", current: null, gone: true },
    );
  });

  it("never calls an added PM gone when the type changed under it", () => {
    assert.deepEqual(
      defaultPmFormAfter({ kind: "conflict", detail: detail(type()) }, null),
      { kind: "conflict", current: null, gone: false },
    );
  });

  it("keeps the form open with what was typed on a failure or a refusal", () => {
    assert.deepEqual(
      defaultPmFormAfter(
        { kind: "failed", failure: { error: "no_connection" } },
        null,
      ),
      { kind: "failed" },
    );
    assert.deepEqual(defaultPmFormAfter({ kind: "refused" }, null), {
      kind: "refused",
    });
    assert.deepEqual(
      defaultPmFormAfter({ kind: "stale", error: "type_changed" }, belt.id),
      { kind: "stale" },
    );
  });
});

describe("default PM rows", () => {
  const pms = [belt, roller, motor];

  it("turns off Move up on the first row and Move down on the last", () => {
    assert.deepEqual(defaultPmMoves(pms, belt.id), { up: false, down: true });
    assert.deepEqual(defaultPmMoves(pms, roller.id), { up: true, down: true });
    assert.deepEqual(defaultPmMoves(pms, motor.id), { up: true, down: false });
    assert.deepEqual(defaultPmMoves([belt], belt.id), {
      up: false,
      down: false,
    });
  });

  it("moves focus to the next row after a removal, else the one before, else the add button", () => {
    assert.deepEqual(focusAfterRemoval(pms, roller.id), {
      kind: "row",
      id: motor.id,
    });
    assert.deepEqual(focusAfterRemoval(pms, motor.id), {
      kind: "row",
      id: roller.id,
    });
    assert.deepEqual(focusAfterRemoval([belt], belt.id), { kind: "add" });
  });

  it("names who last changed the list only when the server says", () => {
    const day = (iso: string) => (iso.startsWith("2026-12-02") ? "2 Dec" : iso);
    assert.equal(
      defaultPmsFoot(null, day),
      "Changing this list changes no existing asset’s PMs",
    );
    assert.equal(
      defaultPmsFoot(
        { at: "2026-12-02T14:08:00.000Z", by: "Sam Whitaker" },
        day,
      ),
      "Changing this list changes no existing asset’s PMs · Last changed 2 Dec by Sam Whitaker",
    );
  });
});

describe("default PMs while the type's own read is out", () => {
  const saved = detail(type());

  it("shows skeleton rows until the first answer, when nothing is saved", () => {
    assert.equal(defaultPmsLook(undefined, true), "loading");
    assert.equal(
      defaultPmsLook({ kind: "loading", saved: null }, true),
      "loading",
    );
  });

  it("shows the load-failed state when the read failed and nothing is saved", () => {
    assert.equal(
      defaultPmsLook({ kind: "failed", saved: null }, true),
      "failed",
    );
  });

  it("shows the list once answered, or from a saved copy", () => {
    assert.equal(
      defaultPmsLook({ kind: "loaded", detail: saved, saved: false }, true),
      "list",
    );
    assert.equal(defaultPmsLook({ kind: "loading", saved }, true), "list");
    assert.equal(defaultPmsLook({ kind: "failed", saved }, true), "list");
  });

  it("keeps the list, read-only, when Hum can't be reached", () => {
    assert.equal(
      defaultPmsLook({ kind: "failed", saved: null }, false),
      "list",
    );
    assert.equal(defaultPmsLook(undefined, false), "list");
  });
});

describe("an asset's PM rows", () => {
  it("names the next due day with its weekday, and the year when it isn't this one", () => {
    assert.equal(nextDueDay("2027-01-11", "2026-12-14"), "Mon 11 Jan 2027");
    assert.equal(nextDueDay("2026-12-21", "2026-12-14"), "Mon 21 Dec");
  });
});

describe("type page below 768px", () => {
  it("lists Extra fields, Default criticality answers and Details as rows", () => {
    const t = type({
      fields: [
        {
          id: "f-belt-speed",
          name: "Belt speed",
          kind: "number",
          required: false,
          unit: "m/s",
          usedOn: 0,
          samples: [],
        },
      ],
    });
    assert.deepEqual(typeSubPageRows(t), [
      { id: "fields", label: "Extra fields", value: "1" },
      {
        id: "criticality",
        label: "Default criticality answers",
        value: levelSummary(t.defaults)?.level,
      },
      { id: "details", label: "Details", value: null },
    ]);
  });

  it("says Not scored when the type has no default answers", () => {
    assert.equal(
      typeSubPageRows(type({ defaults: null }))[1]?.value,
      "Not scored",
    );
  });
});

describe("default PM activity on the type", () => {
  const entry = (action: string, before: unknown, after: unknown) => ({
    id: "a1",
    at: "2026-12-02T14:08:00.000Z",
    actor: "Sam Whitaker",
    action: action as "add-default-pm",
    before,
    after,
  });

  it("names the default PM added, edited, moved and removed", () => {
    assert.deepEqual(activityLine(entry("add-default-pm", null, belt)), {
      title: "Added default PM",
      detail: belt.title,
    });
    assert.deepEqual(
      activityLine(
        entry("edit-default-pm", belt, { ...belt, interval_days: 28 }),
      ),
      { title: "Edited default PM", detail: belt.title },
    );
    assert.deepEqual(
      activityLine(
        entry(
          "move-default-pm",
          { id: belt.id, title: belt.title, position: 2 },
          { id: belt.id, title: belt.title, position: 1 },
        ),
      ),
      { title: "Moved default PM", detail: belt.title },
    );
    assert.deepEqual(activityLine(entry("remove-default-pm", belt, null)), {
      title: "Removed default PM",
      detail: belt.title,
    });
  });

  it("never shows a raw key when an entry has no title", () => {
    assert.deepEqual(activityLine(entry("add-default-pm", null, {})), {
      title: "Added default PM",
      detail: null,
    });
  });
});

describe("default PMs copy", () => {
  const all = [
    defaultPmsCopy.back("Conveyor"),
    defaultPmsCopy.more("Conveyor"),
    defaultPmsCopy.toastAdded(belt.title, "Conveyor"),
    defaultPmsCopy.toastSaved(belt.title),
    defaultPmsCopy.toastRemoved(belt.title, "Conveyor"),
    defaultPmsCopy.leaveIntro(),
    defaultPmsCopy.changedTitle(),
    defaultPmsCopy.changedBody(),
    defaultPmsCopy.goneTitle(),
    defaultPmsCopy.goneBody(),
    defaultPmsCopy.current(),
    defaultPmsCopy.stepActions(2),
    defaultPmsCopy.assetHeading(),
    defaultPmsCopy.newPm(),
    defaultPmsCopy.assetNone(),
    defaultPmsCopy.assetLoadFailed(),
  ];

  it("avoids every term DESIGN.md bans", () => {
    assertNoBannedTerms(all);
  });

  it("uses typographic apostrophes and quotes", () => {
    for (const line of all) assert.doesNotMatch(line, /['"]/, line);
  });

  it("keeps the drawn lines", () => {
    assert.equal(defaultPmsCopy.assetHeading(), "PMs");
    assert.equal(defaultPmsCopy.newPm(), "New PM");
    assert.equal(
      defaultPmsCopy.toastRemoved(belt.title, "Conveyor"),
      "Monthly belt and guard check removed from the Conveyor defaults.",
    );
  });
});

describe("default PM row menus", () => {
  const read = (path: string) =>
    readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");
  const menus = [
    "asset-types/DefaultPms.tsx",
    "asset-types/DefaultPmDialog.tsx",
  ];

  it("open from the bordered `⋯`, through the menu that sits above a dialog", () => {
    for (const file of menus) {
      const code = read(file);
      assert.doesNotMatch(code, /context-menu|loc-row-more/, file);
      assert.match(code, /<RowMore\b/, file);
    }
    assert.match(read("asset-types/RowMore.tsx"), /hum-btn hum-btn--secondary/);
  });

  it("keeps the timing fields lined up when one shows an error", () => {
    assert.match(
      read("default-pms.css"),
      /\.dpm-timing \{[^}]*align-items: start;/,
    );
  });
});
