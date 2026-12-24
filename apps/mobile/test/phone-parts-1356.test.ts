import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { platforms } from "./draw-part.ts";
import { at, said } from "./phone-parts-1356-draw.ts";
import { moved } from "./phone-parts-1356-moved.ts";
import { shows } from "./phone-parts-1356-samples-moves.ts";
import { today } from "./phone-parts-1356-today.ts";

// Parts and stock on phones (#1356). `today` was written from the screens
// before the redesign: a new look keeps every word, action and who sees it.
// `moved` holds the few lines that read differently on purpose, with why.

/** What closes a sheet, which each phone puts in its own place. */
const leaves = (line: string) =>
  ["[Cancel]", "[Done]", "[Close]", "[]"].includes(line);

describe("parts and stock keep what they said", () => {
  it("covers every state that was written down", () =>
    assert.deepEqual(Object.keys(shows), Object.keys(today)));
  for (const [name, show] of Object.entries(shows))
    for (const platform of platforms)
      it(`${name} on ${platform}`, async () => {
        const now = said(await show(at, { platform }));
        const before = moved(name, today[name] ?? [], platform);
        assert.deepEqual(
          now.filter((line) => !leaves(line)),
          before.filter((line) => !leaves(line)),
        );
        assert.equal(now.some(leaves), before.some(leaves), "a way out");
      });
});
