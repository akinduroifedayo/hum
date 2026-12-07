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
  movePick,
  renamePick,
  requiredRows,
  resetRules,
  rulesAreDefault,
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

  it("moves a live choice past retired ones and keeps the order on save", () => {
    const keys = (d: ReturnType<typeof draftOfSetting>) =>
      d.corrective.lists.cause.map((r) => r.key);
    const start = draftOfSetting(setting);
    const [first, second, third] = keys(start);
    assert.ok(first && second && third);
    const down = movePick(start, "corrective", "cause", first, 1);
    assert.deepEqual(keys(down).slice(0, 3), [second, first, third]);
    const up = movePick(down, "corrective", "cause", first, -1);
    assert.deepEqual(keys(up), keys(start));

    const withRetired = toggleRetired(start, "corrective", "cause", second);
    const skipped = movePick(withRetired, "corrective", "cause", first, 1);
    assert.deepEqual(keys(skipped).slice(0, 3), [third, second, first]);
    assert.equal(
      skipped.corrective.lists.cause.find((r) => r.key === second)?.retired,
      true,
    );
    assert.deepEqual(
      toSettingInput(0, skipped)
        .lists.corrective.cause.slice(0, 3)
        .map((e) => e.key),
      [third, second, first],
    );
  });

  it("leaves the draft alone when a choice is already at an end", () => {
    const draft = draftOfSetting(setting);
    const rows = draft.corrective.lists.cause;
    const first = rows[0]?.id ?? "";
    const last = rows.at(-1)?.id ?? "";
    assert.equal(movePick(draft, "corrective", "cause", first, -1), draft);
    assert.equal(movePick(draft, "corrective", "cause", last, 1), draft);
    // A retired last row still counts as the end for the live one above it.
    const retiredLast = toggleRetired(draft, "corrective", "cause", last);
    const beforeLast = rows.at(-2)?.id ?? "";
    assert.equal(
      movePick(retiredLast, "corrective", "cause", beforeLast, 1),
      retiredLast,
    );
  });

  it("tells Hum's default rules from changed ones and resets only the rules", () => {
    const draft = draftOfSetting(setting);
    assert.equal(rulesAreDefault(draft, "corrective"), true);
    const fewer = toggleRequired(draft, "corrective", "parts");
    assert.equal(rulesAreDefault(fewer, "corrective"), false);
    assert.equal(rulesAreDefault(fewer, "preventive"), true);
    const auto = setCloseAutomatically(draft, "preventive", true);
    assert.equal(rulesAreDefault(auto, "preventive"), false);

    const edited = renamePick(fewer, "corrective", "cause", "wear", "Worn");
    const reset = resetRules(
      setCloseAutomatically(edited, "corrective", true),
      "corrective",
    );
    assert.equal(rulesAreDefault(reset, "corrective"), true);
    assert.equal(
      isSettingDirty(setting, resetRules(fewer, "corrective")),
      false,
    );
    assert.equal(
      reset.corrective.lists.cause.find((r) => r.key === "wear")?.name,
      "Worn",
    );
  });

  it("words Close automatically as #384 decided", () => {
    assert.equal(
      closeOutSettingsCopy.closeAutomaticallyHelp,
      "Closes once it’s Complete, its close-out is ready and no file is still uploading. Off: a supervisor reviews and closes it.",
    );
    assert.equal(
      closeOutSettingsCopy.closeAutomaticallyLater,
      "Applies from now on. Work already Complete closes once a later confirmation or file change leaves it ready with no file still uploading. Or close it by hand.",
    );
    assert.doesNotMatch(
      JSON.stringify(closeOutSettingsCopy),
      /Closed as soon as/,
    );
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
