import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const DIR = fileURLToPath(new URL("../migrations/", import.meta.url));

/**
 * Numbers two migrations already share on main. They're applied, so they're
 * never renamed: this list may only shrink. A number here must still be
 * shared, and no number at or after 0062 may ever join it.
 */
const FROZEN_DUPLICATES = new Set([
  "0007",
  "0013",
  "0027",
  "0053",
  "0054",
  "0055",
  "0061",
]);
const FROZEN_BEFORE = 62;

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

const files = readdirSync(DIR).filter((f) => f.endsWith(".sql"));

describe("migration files", () => {
  it("each take their own number", () => {
    const problems = [...sharedNumbers(files)]
      .filter(([number]) => !FROZEN_DUPLICATES.has(number))
      .map(([number, named]) => `  ${number}: ${named.join(", ")}`);
    assert.equal(
      problems.length,
      0,
      `Migrations share a number:\n${problems.join("\n")}\nRename to the next number after main's newest migration.`,
    );
  });

  it("only freeze today's shared numbers, each still shared", () => {
    const shared = sharedNumbers(files);
    for (const number of FROZEN_DUPLICATES) {
      assert.ok(
        Number(number) < FROZEN_BEFORE,
        `${number} can't be frozen: rename to the next number after main's newest migration.`,
      );
      assert.ok(
        shared.has(number),
        `${number} is no longer shared: remove it from FROZEN_DUPLICATES.`,
      );
    }
  });

  it("are named NNNN_words.sql", () => {
    for (const file of files) {
      assert.match(file, /^\d{4}_[a-z0-9_]+\.sql$/, file);
    }
  });
});
