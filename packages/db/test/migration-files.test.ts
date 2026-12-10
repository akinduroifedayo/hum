import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const DIR = fileURLToPath(new URL("../migrations/", import.meta.url));

/**
 * The migrations that already share a number on main, by exact filename.
 * They're applied, so they're never renamed. This list may only shrink: a
 * new file at one of these numbers still fails, and so does adding a name.
 */
const FROZEN = [
  "0007_location.sql",
  "0007_people.sql",
  "0013_asset_criticality.sql",
  "0013_conflict_inbox.sql",
  "0013_site_ai_setting.sql",
  "0027_asset_nameplate_ai.sql",
  "0027_crews_shifts_scheduling.sql",
  "0053_labour_cost.sql",
  "0053_late_work_order_entries.sql",
  "0054_labour_audit.sql",
  "0054_requester_edits.sql",
  "0055_hold_reason_icon.sql",
  "0055_hold_reason_names.sql",
  "0061_asset_meters.sql",
  "0061_requester_updates.sql",
];
const FROZEN_COUNT = 15;

/** Migration files grouped by number, for the numbers more than one uses. */
function sharedNumbers(files: string[]): Map<string, string[]> {
  const byNumber = new Map<string, string[]>();
  for (const file of files) {
    const number = /^(\d{4})_/.exec(file)?.[1];
    if (!number) continue;
    byNumber.set(number, [...(byNumber.get(number) ?? []), file]);
  }
  return new Map([...byNumber].filter(([, named]) => named.length > 1));
}

/** Shared numbers whose files aren't exactly a frozen group, as report lines. */
function numberProblems(files: string[]): string[] {
  return [...sharedNumbers(files)]
    .filter(([, named]) => !named.every((file) => FROZEN.includes(file)))
    .map(([number, named]) => `  ${number}: ${named.join(", ")}`);
}

const files = readdirSync(DIR)
  .filter((f) => f.endsWith(".sql"))
  .sort();

describe("migration files", () => {
  it("each take their own number", () => {
    const problems = numberProblems(files);
    assert.equal(
      problems.length,
      0,
      `Migrations share a number:\n${problems.join("\n")}\nRename to the next number after main's newest migration.`,
    );
  });

  it("only freeze today's shared files, each still present", () => {
    assert.ok(
      FROZEN.length <= FROZEN_COUNT,
      "FROZEN may only shrink: rename the new migration to the next number after main's newest.",
    );
    for (const file of FROZEN) {
      assert.ok(
        files.includes(file),
        `${file} is gone: remove it from FROZEN and lower FROZEN_COUNT.`,
      );
    }
  });

  it("catch a new file at a frozen number", () => {
    assert.deepEqual(numberProblems([...files, "0007_extra.sql"]), [
      "  0007: 0007_location.sql, 0007_people.sql, 0007_extra.sql",
    ]);
    assert.deepEqual(numberProblems([...files, "0008_twin.sql"]), [
      "  0008: 0008_sign_in_unlock.sql, 0008_twin.sql",
    ]);
  });

  it("are named NNNN_words.sql", () => {
    for (const file of files) {
      assert.match(file, /^\d{4}_[a-z0-9_]+\.sql$/, file);
    }
  });
});
