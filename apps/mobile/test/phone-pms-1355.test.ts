import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import { at, heard } from "./phone-pms-1355-draw.ts";
import { shows } from "./phone-pms-1355-samples.ts";
import { today } from "./phone-pms-1355-today.ts";
import { now } from "./pm-meter-519-samples.ts";

// The PM screens on phones (#1355). `today` was written from the screens
// before the redesign: a new look keeps every name, order, action and who
// sees it.

mock.timers.enable({ apis: ["Date"], now: new Date(now) });

const contents = "# PM contents";
const platforms = ["ios", "android"] as const;

describe("PM screens keep what they said", () => {
  for (const [name, show] of Object.entries(shows))
    for (const platform of platforms)
      it(`${name} on ${platform}`, () => {
        // The code may stand in the top bar on one phone and under it on the other.
        const said = heard(show(at, { platform })).filter(
          (line) => !line.startsWith("bar: "),
        );
        const was = today[name] ?? [];
        const whole = was.includes(contents) || !name.startsWith("page");
        assert.deepEqual(
          whole ? said : said.slice(0, said.indexOf(contents)),
          was,
        );
        if (!whole) {
          const tail = today.pageDated ?? [];
          const last = tail.slice(tail.indexOf("[Work defaults]"));
          assert.deepEqual(said.slice(-last.length), last);
        }
      });
});
