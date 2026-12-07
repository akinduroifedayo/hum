import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  defaultCloseOutSetting,
  parseCloseOutSettingInput,
  savedCloseOutSetting,
} from "@hum/session";
import { closeOutSettingsCopy } from "../src/close-out-settings-copy.ts";
import {
  addPick,
  draftOfSetting,
  hasRoom,
  isSettingDirty,
  listCountLine,
  MAX_CHOICES,
  renamePick,
  requiredRows,
  setCloseAutomatically,
  settingDraftError,
  settingFailureMessage,
  splitRows,
  toggleRequired,
  toggleRetired,
  toSettingInput,
} from "../src/close-out-settings-model.ts";
import { assertNoBannedTerms } from "./glossary.ts";

const setting = defaultCloseOutSetting;

describe("close-out settings draft", () => {
  it("starts clean and turns dirty on each kind of change", () => {
    const draft = draftOfSetting(setting);
    assert.equal(isSettingDirty(setting, draft), false);
    assert.equal(
      isSettingDirty(setting, toggleRequired(draft, "corrective", "parts")),
      true,
    );
    assert.equal(
      isSettingDirty(setting, setCloseAutomatically(draft, "preventive", true)),
      true,
    );
    assert.equal(
      isSettingDirty(
        setting,
        renamePick(draft, "corrective", "cause", "wear", "Worn out"),
      ),
      true,
    );
  });

  it("keeps required fields in the order people see them", () => {
    const draft = toggleRequired(
      toggleRequired(draftOfSetting(setting), "preventive", "parts"),
      "preventive",
      "problem",
    );
    assert.deepEqual(draft.preventive.required, [
      "problem",
      "time",
      "parts",
      "checklist",
    ]);
    assert.deepEqual(
      requiredRows(draft.preventive)
        .filter((r) => r.on)
        .map((r) => r.label),
      ["Problem", "Time worked", "Parts used", "Checklist"],
    );
  });

  it("holds 8 choices with Other, so a full list adds nothing until one retires", () => {
    let draft = draftOfSetting(setting);
    assert.equal(
      listCountLine(draft.corrective.lists.cause),
      `8 of ${MAX_CHOICES} choices · Other is always last`,
    );
    assert.equal(hasRoom(draft.corrective.lists.cause), false);
    const full = addPick(draft, "corrective", "cause", "Overload", "n1");
    assert.equal(full, draft);
    draft = toggleRetired(draft, "corrective", "cause", "operation");
    assert.equal(hasRoom(draft.corrective.lists.cause), true);
    draft = addPick(draft, "corrective", "cause", "  Overload ", "n1");
    const { live, retired } = splitRows(draft.corrective.lists.cause);
    assert.equal(live.at(-1)?.name, "Overload");
    assert.deepEqual(
      retired.map((r) => r.key),
      ["operation"],
    );
    // Full again: restoring the retired one waits for room.
    const same = toggleRetired(draft, "corrective", "cause", "operation");
    assert.equal(same, draft);
  });

  it("drops a choice added here instead of retiring it", () => {
    let draft = addPick(
      draftOfSetting(setting),
      "corrective",
      "problem",
      "Seized",
      "n1",
    );
    draft = toggleRetired(draft, "corrective", "problem", "n1");
    assert.equal(
      draft.corrective.lists.problem.some((r) => r.id === "n1"),
      false,
    );
  });

  it("names blank, duplicate and Other-shaped names by type and list", () => {
    const draft = draftOfSetting(setting);
    assert.equal(settingDraftError(draft), null);
    assert.equal(
      settingDraftError(renamePick(draft, "corrective", "cause", "wear", "  ")),
      "Give every choice on the Corrective cause list a name.",
    );
    assert.match(
      settingDraftError(
        renamePick(draft, "safety", "remedy", "reset", "other"),
      ) ?? "",
      /Safety remedy list read the same/,
    );
  });

  it("saves a body Hum's parser and save rule accept, keeping every key", () => {
    let draft = toggleRetired(
      draftOfSetting(setting),
      "breakdown",
      "problem",
      "noise",
    );
    draft = addPick(draft, "breakdown", "problem", "Seized", "n1");
    const input = toSettingInput(0, draft);
    const parsed = parseCloseOutSettingInput(JSON.parse(JSON.stringify(input)));
    assert.ok(parsed, "the server reads the body");
    const saved = savedCloseOutSetting(setting, input, {
      by: "admin",
      at: "2026-12-10T09:00:00.000Z",
      newKey: () => "e-new",
    });
    assert.ok(!("error" in saved));
    if ("error" in saved) return;
    const problems = saved.lists.breakdown.problem;
    assert.equal(problems.find((e) => e.key === "noise")?.retired_by, "admin");
    assert.equal(problems.at(-1)?.key, "e-new");
  });

  it("words save refusals", () => {
    assert.equal(
      settingFailureMessage({ error: "closeout_setting_changed" }),
      closeOutSettingsCopy.staleError,
    );
    assert.equal(
      settingFailureMessage("offline"),
      closeOutSettingsCopy.offlineNote,
    );
  });

  it("keeps banned words out of the copy", () => {
    const texts: string[] = [];
    const walk = (v: unknown) => {
      if (typeof v === "string") texts.push(v);
      else if (typeof v === "function")
        texts.push(String((v as (...a: unknown[]) => string)("X", "Y", 8)));
      else if (v && typeof v === "object") Object.values(v).forEach(walk);
    };
    walk(closeOutSettingsCopy);
    assertNoBannedTerms(texts);
  });
});
