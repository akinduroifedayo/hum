import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type ComponentsKnown,
  DEFAULT_PICK_LISTS,
  defaultCloseOutSetting,
  emptyCloseOut,
  type FailedComponent,
  MAX_COMPONENTS,
  type PickEntry,
  parseCloseOutSettingInput,
} from "@hum/session";
import {
  chooseComponent,
  choosePick,
  closeOutChanges,
  closeOutSummary,
  componentField,
  componentText,
  draftOfCloseOut,
  isCloseOutDirty,
  pickChoices,
  seenOf,
  valuesOfDraft,
} from "../src/close-out-model.ts";
import {
  addPick,
  draftOfSetting,
  hasRoom,
  isSettingDirty,
  listCountLine,
  mayRestore,
  movePick,
  renamePick,
  settingDraftError,
  toggleRetired,
  toSettingInput,
} from "../src/close-out-settings-model.ts";

// The failed component and Cause unknown on the web (#1725). Sample: Flow
// Wrapper FW-02 with its seal jaw; the site lists Casing.

const ORDER = "11111111-1111-4111-8111-111111111111";
const SITE = "22222222-2222-4222-8222-222222222222";
const WRAPPER = "33333333-3333-4333-8333-333333333333";
const JAW = "44444444-4444-4444-8444-444444444444";
const newId = () => "row";

const entry = (key: string, name: string, retired = false): PickEntry => ({
  key,
  name,
  retired_at: retired ? "2026-12-01T00:00:00.000Z" : null,
  retired_by: retired ? WRAPPER : null,
});
const known = (over: Partial<ComponentsKnown> = {}): ComponentsKnown => ({
  workType: "breakdown",
  assetId: WRAPPER,
  assets: [
    { id: WRAPPER, name: "Flow Wrapper", code: "FW-02", state: "in_service" },
    {
      id: JAW,
      parent_id: WRAPPER,
      name: "Seal jaw",
      code: "FW-02-SJ",
      state: "in_service",
    },
  ],
  entries: [entry("casing", "Casing"), entry("belt", "Belt", true)],
  ...over,
});
const jaw: FailedComponent = { kind: "asset", asset_id: JAW, text: "Seal jaw" };
const layout = {
  typeLabel: "Breakdown",
  failure: true,
  checklist: false,
  needs: "",
  pickCount: null,
  autoClose: false,
};
const rowOf = (closeOut: Parameters<typeof closeOutSummary>[0], k = known()) =>
  closeOutSummary(closeOut, layout, {}, [], k).find(
    (r) => r.label === "Failed component",
  )?.value;

describe("Cause unknown on the web", () => {
  const causes = DEFAULT_PICK_LISTS.breakdown.cause;

  it("is picked like any cause and told from Other, a named cause and no answer", () => {
    const empty = draftOfCloseOut(null, newId);
    const unknown = choosePick(empty, "cause", "unknown", causes);
    assert.deepEqual(unknown.cause, { key: "unknown", text: "Cause unknown" });
    assert.equal(
      closeOutSummary(valuesOfDraft(unknown), layout).find(
        (r) => r.label === "Cause",
      )?.value,
      "Cause unknown",
    );
    assert.equal(
      closeOutSummary(null, layout).find((r) => r.label === "Cause")?.value,
      "Not given",
    );
    assert.equal(
      choosePick(
        empty,
        "problem",
        "unknown",
        DEFAULT_PICK_LISTS.breakdown.problem,
      ),
      empty,
    );
  });

  it("isn't offered as a retired choice once recorded", () => {
    const offered = pickChoices(causes, "cause", {
      key: "unknown",
      text: "Cause unknown",
    });
    assert.equal(offered.filter((o) => /unknown/i.test(o.name)).length, 1);
  });
});

describe("the failed component on the web", () => {
  it("offers the asset's own components with their codes, then the site list", () => {
    const field = componentField(known(), null);
    assert.deepEqual(
      field?.groups.map((g) => [g.label, g.choices.map(componentText)]),
      [
        ["On this asset", ["Seal jaw (FW-02-SJ)"]],
        ["Site list", ["Casing"]],
      ],
    );
  });

  it("stays off routine work, off a site with nothing to pick, and off until the list is read", () => {
    assert.equal(componentField(known({ workType: "preventive" }), null), null);
    assert.equal(
      componentField(known({ assets: [], entries: [] }), null),
      null,
    );
    assert.equal(componentField(null, null), null);
  });

  it("changes only the component, clears it, and leaves an untouched draft clean", () => {
    const field = componentField(known(), null);
    assert.ok(field);
    const empty = draftOfCloseOut(null, newId);
    assert.deepEqual(closeOutChanges(null, valuesOfDraft(empty)), {});
    const picked = chooseComponent(empty, `asset:${JAW}`, field);
    assert.deepEqual(closeOutChanges(null, valuesOfDraft(picked)), {
      component: jaw,
    });
    const saved = { ...emptyCloseOut(ORDER, SITE), component: jaw };
    const again = draftOfCloseOut(saved, newId);
    assert.equal(isCloseOutDirty(saved, again), false);
    assert.deepEqual(seenOf(saved).component, jaw);
    assert.deepEqual(
      closeOutChanges(saved, valuesOfDraft(chooseComponent(again, "", field))),
      { component: null },
    );
    assert.equal("component" in seenOf(emptyCloseOut(ORDER, SITE)), false);
  });

  it("keeps a recorded name that can no longer be picked", () => {
    const belt: FailedComponent = { kind: "entry", key: "belt", text: "Belt" };
    const field = componentField(known(), belt);
    assert.match(field?.kept?.name ?? "", /^Belt \(no longer/);
    assert.ok(field);
    const draft = { ...draftOfCloseOut(null, newId), component: belt };
    assert.equal(chooseComponent(draft, "entry:belt", field), draft);
  });

  it("reads as recorded, or Not given where one could be", () => {
    const base = emptyCloseOut(ORDER, SITE);
    assert.equal(
      rowOf({ ...base, component: { ...jaw, text: "Old jaw" } }),
      "Old jaw (FW-02-SJ)",
    );
    assert.equal(rowOf(base), "Not given");
    assert.equal(rowOf(base, known({ workType: "inspection" })), undefined);
    assert.equal(rowOf(base, known({ assets: [], entries: [] })), undefined);
  });
});

describe("the failed component list in Settings", () => {
  const setting = {
    ...defaultCloseOutSetting,
    components: [entry("casing", "Casing"), entry("belt", "Belt", true)],
  };

  it("adds, renames, moves and retires names without touching the three lists", () => {
    let draft = draftOfSetting(setting);
    assert.equal(isSettingDirty(setting, draft), false);
    draft = addPick(draft, "corrective", "component", " Gearbox ", "n1");
    draft = movePick(draft, "corrective", "component", "n1", -1);
    draft = renamePick(draft, "corrective", "component", "casing", "Housing");
    draft = toggleRetired(draft, "corrective", "component", "belt");
    const input = toSettingInput(0, draft);
    assert.deepEqual(input.components, [
      { key: null, name: "Gearbox", retired: false },
      { key: "belt", name: "Belt", retired: false },
      { key: "casing", name: "Housing", retired: false },
    ]);
    assert.deepEqual(
      input.lists,
      toSettingInput(0, draftOfSetting(setting)).lists,
    );
    assert.equal(isSettingDirty(setting, draft), true);
    assert.ok(parseCloseOutSettingInput(JSON.parse(JSON.stringify(input))));
  });

  it("isn't held to 8 choices, only to what Hum can store", () => {
    const rows = Array.from({ length: MAX_COMPONENTS }, (_, i) => ({
      id: `${i}`,
      key: `${i}`,
      name: `Part ${i}`,
      retired: i > 0,
    }));
    assert.equal(hasRoom(rows.slice(1), "component"), true);
    assert.equal(hasRoom(rows, "component"), false);
    assert.equal(mayRestore(rows, "component"), true);
    assert.equal(listCountLine(rows, "component"), null);
  });

  it("names a blank, long or repeated name, and a cause that repeats Hum's", () => {
    const draft = draftOfSetting(setting);
    const named = (name: string) =>
      settingDraftError(
        renamePick(draft, "breakdown", "component", "casing", name),
        setting,
      );
    assert.match(named(" ") ?? "", /failed component list/);
    assert.match(named("x".repeat(121)) ?? "", /120 characters/);
    assert.equal(named("Belt"), null, "a retired name can be used again");
    assert.match(
      settingDraftError(
        addPick(draft, "breakdown", "component", "casing", "n1"),
        setting,
      ) ?? "",
      /read the same/,
    );
    const taken = renamePick(draft, "safety", "cause", "wear", "cause unknown");
    assert.match(settingDraftError(taken, setting) ?? "", /Safety cause list/);
  });
});
