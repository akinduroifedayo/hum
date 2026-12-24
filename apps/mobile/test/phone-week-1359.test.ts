import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { platforms } from "./draw-part.ts";
import { shows } from "./phone-week-1359-samples.ts";
import { day, dayBreakIn, today } from "./phone-week-1359-today.ts";

/**
 * What moved on purpose, and nothing else: hours as they were entered (one
 * decimal made 15 minutes `0.3 h`), a sheet's title as its heading, and a
 * code in Schedule changes that no longer breaks at its hyphen.
 */
const hours: readonly [RegExp, string][] = [
  [/(?<![\d.])9\.3 \/ 16 h/, "9.25 / 16 h"],
  [/(?<![\d.])13\.3 \/ 96 h/, "13.25 / 96 h"],
  [/(?<![\d.])10\.8 \/ 8 h · \+2\.8 h/, "10.75 / 8 h · +2.75 h"],
  [/(?<![\d.])0\.3 (?=\/ 8 h|hours|h$)/, "0.25 "],
  [/(?<![\d.])0\.8 h/, "0.75 h"],
  [/(?<![\d.])1\.8 h/, "1.75 h"],
  [/(?<![\d.])3\.8 h/, "3.75 h"],
];
const moved = (name: string, lines: string[]): string[] =>
  lines.map((line) => {
    if (/^(Backlog · \d+|Schedule WO-.+)$/.test(line)) return `# ${line}`;
    if (name.startsWith("schedule changes") && /^WO-\d+$/.test(line))
      return line.replace("-", "\u2011");
    return hours.reduce((said, [was, is]) => said.replace(was, is), line);
  });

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
            ...(said.splice(retry - 1, 2)[0] ?? "").split(/(?<=week)\. /),
            "[Try again]",
          );
          return assert.deepEqual([...said].sort(), [...before(name)].sort());
        }
        assert.deepEqual(said, before(name));
      });
});
