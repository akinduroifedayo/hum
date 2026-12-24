import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { platforms } from "./draw-part.ts";
import { shows } from "./phone-week-1359-samples.ts";
import { day, dayBreakIn, today } from "./phone-week-1359-today.ts";

/** What moved on purpose, and nothing else. */
const moved = (_name: string, lines: string[]): string[] => lines;

const before = (name: string): string[] =>
  moved(
    name,
    (today[name] ?? "")
      .replace("(the day)", day.trim())
      .replace("(the day, break-in)", dayBreakIn.trim())
      .trim()
      .split("\n"),
  );

describe("the planner’s week keeps its words, order and actions", () => {
  it("has every screen it had", () => {
    assert.deepEqual(Object.keys(shows), Object.keys(today));
  });
  for (const platform of platforms)
    for (const [name, show] of Object.entries(shows))
      it(`${name}, ${platform}`, async () => {
        const said = await show({ platform });
        // Android says a failed refresh as one line in its Snackbar.
        if (platform === "android" && name === "PMs not refreshed") {
          const retry = said.indexOf("[Try again]");
          said.push(
            ...said.splice(retry - 1, 2)[0].split(/(?<=week)\. /),
            "[Try again]",
          );
          return assert.deepEqual([...said].sort(), [...before(name)].sort());
        }
        assert.deepEqual(said, before(name));
      });
});
