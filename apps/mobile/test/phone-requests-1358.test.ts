import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { platforms } from "./draw-part.ts";
import { at, heard } from "./phone-requests-1358-draw.ts";
import { shows } from "./phone-requests-1358-samples.ts";
import { today } from "./phone-requests-1358-today.ts";

// The request screens on phones (#1358). `today` was written from the screens
// before the redesign: a new look keeps every word, action and who sees it.

describe("the request screens keep what they said", () => {
  it("covers every state that was written down", () =>
    assert.deepEqual(Object.keys(shows), Object.keys(today)));
  for (const [name, show] of Object.entries(shows))
    for (const platform of platforms)
      it(`${name} on ${platform}`, async () => {
        const said = heard(await show(at, { platform })).filter(
          // Android's top bar says the page's title as well.
          (line, i, all) =>
            !(line.startsWith("# ") && all.slice(i + 1).includes(line)),
        );
        assert.deepEqual(said, today[name]);
      });
});
