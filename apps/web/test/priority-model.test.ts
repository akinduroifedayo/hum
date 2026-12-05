import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { defaultPrioritySetting, type PrioritySetting } from "@hum/session";
import { priorityCopy } from "../src/priority-copy.ts";
import {
  draftOfSetting,
  isDirty,
  priorityFailureEffect,
  rebase,
  settingOfDraft,
  targetErrors,
  targetsSummary,
  withCell,
  withTarget,
} from "../src/priority-model.ts";
import { assertNoBannedTerms } from "./glossary.ts";

const saved: PrioritySetting = { ...defaultPrioritySetting, version: 3 };

describe("Priority settings (#151 interim entry)", () => {
  it("shows the saved targets the way people say them", () => {
    const draft = draftOfSetting(saved);
    assert.deepEqual(draft.targets[1], { typed: "4", unit: "hours" });
    assert.deepEqual(draft.targets[2], { typed: "24", unit: "hours" });
    assert.deepEqual(draft.targets[3], { typed: "7", unit: "days" });
    assert.equal(
      targetsSummary(draft),
      "4 hours · 24 hours · 7 days · 30 days",
    );
    assert.equal(isDirty(draft, saved), false);
  });

  it("sends a changed cell and target with the version it started from", () => {
    let draft = withCell(draftOfSetting(saved), "normal", "A", 1);
    draft = withTarget(draft, 2, { typed: "2", unit: "days" });
    assert.equal(isDirty(draft, saved), true);
    const sent = settingOfDraft(draft, saved.version);
    assert.equal(sent?.priority_table.normal.A, 1);
    assert.equal(sent?.priority_table.normal.B, 3);
    assert.equal(sent?.targets[2], 2 * 24 * 60);
    assert.equal(sent?.version, 3);
  });

  it("counts 1 day typed for 24 hours as no change", () => {
    const draft = withTarget(draftOfSetting(saved), 2, {
      typed: "1",
      unit: "days",
    });
    assert.equal(isDirty(draft, saved), false);
  });

  it("puts an error beside each unreadable target and keeps what was typed", () => {
    let draft = withTarget(draftOfSetting(saved), 1, { typed: "2.5" });
    draft = withTarget(draft, 4, { typed: "400", unit: "days" });
    assert.deepEqual(targetErrors(draft), {
      1: priorityCopy.notWhole,
      4: priorityCopy.tooLong,
    });
    assert.equal(draft.targets[1].typed, "2.5");
    assert.equal(settingOfDraft(draft, 3), null);
    assert.equal(isDirty(draft, saved), true);
    assert.equal(targetsSummary(draft), "– · 24 hours · 7 days · –");
  });

  it("after another Admin saves, shows theirs with this person's changes on top", () => {
    const mine = withTarget(withCell(draftOfSetting(saved), "low", "D", 3), 1, {
      typed: "6",
    });
    const theirs: PrioritySetting = {
      priority_table: {
        ...saved.priority_table,
        high: { ...saved.priority_table.high, D: 2 },
      },
      targets: { ...saved.targets, 4: 14 * 24 * 60 },
      version: 4,
    };
    const next = rebase(mine, saved, theirs);
    assert.equal(next.table.low.D, 3);
    assert.equal(next.table.high.D, 2);
    assert.deepEqual(next.targets[1], { typed: "6", unit: "hours" });
    assert.deepEqual(next.targets[4], { typed: "14", unit: "days" });
    assert.equal(settingOfDraft(next, theirs.version)?.version, 4);
  });

  it("reads Hum's refusals as the page shows them", () => {
    assert.equal(
      priorityFailureEffect({ error: "priority_setting_changed" }),
      "stale",
    );
    assert.equal(priorityFailureEffect({ error: "role_refused" }), "refused");
    assert.equal(
      priorityFailureEffect({ error: "no_connection" }),
      "no_connection",
    );
    assert.equal(
      priorityFailureEffect({ error: "server_error", status: 500 }),
      "error",
    );
  });

  it("keeps out the words the glossary bans", () => {
    assertNoBannedTerms(
      Object.values(priorityCopy).map((v) =>
        typeof v === "function"
          ? (v as (...a: unknown[]) => string)("Dallas Plant 02", "A")
          : v,
      ),
    );
  });
});
