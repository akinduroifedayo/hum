import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { platforms } from "./draw-part.ts";
import { complianceShows } from "./phone-reports-1350-compliance.ts";
import { customShows } from "./phone-reports-1350-custom.ts";
import { overviewShows } from "./phone-reports-1350-samples.ts";
import { parts, today } from "./phone-reports-1350-today.ts";

const shows = { ...overviewShows, ...customShows, ...complianceShows };

/** The recording with its named parts written out. */
const recorded = (name: string): string[] =>
  (today[name] ?? "")
    .trim()
    .split("\n")
    .flatMap((line) =>
      line.startsWith("(")
        ? (parts[line.slice(1, -1)]?.trim().split("\n") ?? [line])
        : [line],
    );

/** A sheet of choices has Cancel on an iPhone; Android closes it with Back. */
const noCancel = (lines: readonly string[]) =>
  lines.filter((line) => !/^\[(Cancel|Close)?\]$/.test(line));

describe("Reports and PM compliance keep their words, order and actions", () => {
  it("has every screen it had", () => {
    assert.deepEqual(Object.keys(shows), Object.keys(today));
  });
  for (const platform of platforms)
    for (const [name, show] of Object.entries(shows))
      it(`${name}, ${platform}`, async () => {
        const said = await show({ platform });
        const before = recorded(name);
        if (platform === "ios") return assert.deepEqual(said, before);
        // Android says a failed change of range as one line in its Snackbar.
        if (name === "PM compliance, a range that didn’t load") {
          const at = before.indexOf("# Couldn’t load PM compliance");
          const [title = "", why, again] = before.slice(at, at + 3);
          return assert.deepEqual(said, [
            "(over the page)",
            `${title.slice(2)}. ${why}`,
            again,
          ]);
        }
        assert.deepEqual(noCancel(said), noCancel(before));
      });
});
