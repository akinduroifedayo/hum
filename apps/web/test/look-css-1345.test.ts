import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const SWITCH = '[data-look="next"]';

/** Every selector in a stylesheet, media blocks included, split at its commas. */
function selectors(css: string): string[] {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const found: string[] = [];
  const open: string[] = [];
  let from = 0;
  for (let at = 0; at < text.length; at++) {
    if (text[at] === "{") {
      const prelude = text.slice(from, at).trim();
      const inKeyframes = open.some((name) => name.startsWith("@keyframes"));
      if (!prelude.startsWith("@") && !inKeyframes)
        found.push(...listOf(prelude));
      open.push(prelude);
      from = at + 1;
    } else if (text[at] === "}") {
      open.pop();
      from = at + 1;
    } else if (text[at] === ";") {
      const statement = text.slice(from, at).trim();
      if (open.length === 0) found.push(statement);
      from = at + 1;
    }
  }
  assert.equal(open.length, 0, "every block closes");
  return found;
}

function listOf(prelude: string): string[] {
  const list: string[] = [];
  let depth = 0;
  let from = 0;
  for (let at = 0; at < prelude.length; at++) {
    if ("([".includes(prelude[at] ?? "")) depth++;
    else if (")]".includes(prelude[at] ?? "")) depth--;
    else if (prelude[at] === "," && depth === 0) {
      list.push(prelude.slice(from, at).trim());
      from = at + 1;
    }
  }
  return [...list, prelude.slice(from).trim()];
}

const unswitched = (css: string) =>
  selectors(css).filter(
    (selector) =>
      !/^(:root)?\[data-look="next"\]|^:where\(\[data-look="next"\]\) /.test(
        selector,
      ),
  );

describe("the new look's stylesheets do nothing with the switch off", () => {
  for (const file of [
    "look.css",
    "look-work-orders.css",
    "look-inbox.css",
    "look-panels.css",
    "look-registers.css",
  ])
    it(`${file} puts ${SWITCH} in every selector`, () => {
      const css = readFileSync(
        new URL(`../src/${file}`, import.meta.url),
        "utf8",
      );
      assert.deepEqual(unswitched(css), []);
    });

  it("names each selector that has no switch", () => {
    assert.deepEqual(
      unswitched(`
        @import "./more.css";
        ${SWITCH} .a, .b { color: red }
        @media (min-width: 1px) { ${SWITCH} .c { color: red } .d { color: red } }
        :is(${SWITCH} .e, .f) { color: red }
        @keyframes next-in { from { opacity: 0 } }
      `),
      ['@import "./more.css"', ".b", ".d", `:is(${SWITCH} .e, .f)`],
    );
  });
});
