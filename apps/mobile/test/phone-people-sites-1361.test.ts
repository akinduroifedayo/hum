import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { platforms } from "./draw-part.ts";
import { said } from "./phone-people-sites-1361-draw.ts";
import { moved } from "./phone-people-sites-1361-moved.ts";
import { shows } from "./phone-people-sites-1361-samples.ts";
import { android, today } from "./phone-people-sites-1361-today.ts";

// People & roles, Sites and More on phones (#1361). `today` was written from
// the screens before the redesign: a new look keeps every word, every action
// and who sees it. `moved` holds the few lines that read differently on
// purpose, with why.

/** What closes a sheet, which each phone puts in its own place. */
const leaves = (line: string) =>
  ["[Cancel]", "[Done]", "[Close]", "[]"].includes(line);

describe("people, sites and More keep what they said", () => {
  it("covers every state that was written down", () =>
    assert.deepEqual(Object.keys(shows), Object.keys(today)));
  for (const [name, show] of Object.entries(shows))
    for (const platform of platforms)
      it(`${name} on ${platform}`, async () => {
        const now = said(await show({ platform }));
        const written =
          (platform === "android" ? android[name] : undefined) ??
          today[name] ??
          [];
        const before = moved(name, written, platform);
        assert.deepEqual(
          now.filter((line) => !leaves(line)),
          before.filter((line) => !leaves(line)),
        );
        assert.equal(now.some(leaves), before.some(leaves), "a way out");
      });
});
