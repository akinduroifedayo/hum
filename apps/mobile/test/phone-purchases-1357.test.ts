import assert from "node:assert/strict";
import { test } from "node:test";
import { platforms } from "./draw-part.ts";
import { read, shows } from "./phone-purchases-1357-samples.ts";
import { today } from "./phone-purchases-1357-today.ts";

// The purchase screens in the new look say and do what they did before: every
// fact is still there, and every action is there for the same person, in the
// same order and just as usable. What moved or got better words is listed here.

const plain = (line: string) =>
  line.replaceAll("‑", "-").replaceAll(/[  ]/g, " ");
/** The single facts in some lines: a code, a name, a number with its word. */
const facts = (lines: readonly string[]) =>
  lines.flatMap((line) =>
    plain(line)
      .replace(/^\[(.*)\].*$/, "$1")
      .replace(/^# /, "")
      .split(" · ")
      .filter((fact) => fact.trim() !== ""),
  );
type Action = { says: string; state: string };
const actions = (lines: readonly string[]): Action[] =>
  lines.flatMap((line) => {
    const found = /^\[(.*)\](.*)$/.exec(plain(line));
    return found
      ? [{ says: found[1] as string, state: (found[2] as string).trim() }]
      : [];
  });

/** Words that changed, for every screen: what it said, and what it says now. */
const swapped: Record<string, string> = {};
/** The same, in one state only. */
const swappedIn: Record<string, Record<string, string>> = {};
/** Actions that are in another place in a state now, in their new order. */
const reordered: Record<string, readonly string[]> = {
  // Android's button to receive floats, so it was always read last.
  "android: list, orders": [
    "Close",
    "Purchase requests",
    "Purchase orders",
    "PO-0009",
    "PO-0007",
    "Receive delivery",
  ],
};

const now = (state: string, fact: string) =>
  swappedIn[state]?.[fact] ?? swapped[fact] ?? fact;

for (const platform of platforms)
  for (const state of Object.keys(shows))
    test(`${platform}: ${state}, says and does what it did`, async () => {
      const before = today[state];
      assert.ok(before, "a state with no record of what it said");
      const lines = await read(state, platform);
      const said = plain(lines.join("\n"));
      assert.deepEqual(
        facts(before)
          .map((fact) => now(state, fact))
          .filter((fact) => !said.includes(fact)),
        [],
        `gone from:\n${lines.join("\n")}`,
      );
      const after = actions(lines);
      const wanted = actions(before).map(({ says, state: how }) => ({
        says: says.split(" · ").map((fact) => now(state, fact)),
        state: how,
      }));
      const order = reordered[`${platform}: ${state}`] ?? reordered[state];
      if (order)
        wanted.sort(
          (a, b) =>
            order.indexOf(a.says[0] as string) -
            order.indexOf(b.says[0] as string),
        );
      assert.equal(
        after.length,
        wanted.length,
        `other actions:\n${lines.join("\n")}`,
      );
      for (const [i, want] of wanted.entries()) {
        const got = after[i] as Action;
        assert.ok(
          want.says.every((fact) => got.says.includes(fact)),
          `"${want.says.join(" · ")}" is "${got.says}"`,
        );
        assert.equal(got.state, want.state, `how "${got.says}" stands`);
      }
    });

test("every state recorded before is still drawn", () => {
  assert.deepEqual(Object.keys(shows), Object.keys(today));
});
